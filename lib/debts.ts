// Debts: loans and installment purchases (vay / mua trả góp).
//
// A debt is the agreement as signed — principal, interest method, rate, term,
// the agreed monthly payment and the first due date. Payments are what the user
// actually recorded. What is still owed is DERIVED here by replaying the
// payments against the terms; it is never stored, so an edited or deleted
// payment can't leave a cached balance disagreeing with the ledger.
//
// Three interest methods, which look alike on a contract and owe different
// amounts:
//
//   none      0 % installment: every payment is principal.
//   reducing  dư nợ giảm dần: a month's interest is rate × what is still owed.
//   flat      lãi phẳng: a month's interest is rate × the ORIGINAL principal,
//             every month, however much has been repaid.
//
// Interest falls due on each installment date that passes; a payment settles
// interest due first and the rest goes to principal. Money is whole VND.

import { addDaysIso, addMonths, daysUntilIso, todayIso } from './dates'
import type { DebtData } from '@/features/dashboard/contracts'
import type { DebtInstallment } from '@/features/planning/contracts'
import { ValidationError, validateAmount, validateDate, validateEnum, validateInteger, validateText } from './validation'

export type InterestMethod = 'none' | 'reducing' | 'flat'
export type DebtKind = 'loan' | 'installment'

const INTEREST_METHODS: readonly InterestMethod[] = ['none', 'reducing', 'flat']
const DEBT_KINDS: readonly DebtKind[] = ['loan', 'installment']

export interface DebtTerms {
  principal: number
  method: InterestMethod
  annualRatePct: number
  termMonths: number
  monthlyPayment: number
  firstDueDate: string // YYYY-MM-DD
}

export interface DebtPaymentInput {
  id: string
  paidDate: string // YYYY-MM-DD
  amount: number
  /** When the payment was recorded — orders payments made on the same day. */
  createdAt?: string
}

export interface PaymentSplit extends DebtPaymentInput {
  interest: number
  principal: number
  balanceAfter: number
}

export interface ScheduleRow {
  period: number
  dueDate: string
  payment: number
  interest: number
  principal: number
  balanceAfter: number
}

export type DebtStatusKind = 'on_track' | 'due_soon' | 'overdue' | 'paid_off'

/** Days before a due date at which an installment reads as "due soon". */
const DUE_SOON_DAYS = 7

function monthlyRate(terms: Pick<DebtTerms, 'method' | 'annualRatePct'>): number {
  return terms.method === 'none' ? 0 : terms.annualRatePct / 100 / 12
}

// The interest one period charges, given what is still owed going into it.
function periodInterest(terms: DebtTerms, balance: number): number {
  if (balance <= 0) return 0
  const r = monthlyRate(terms)
  if (r === 0) return 0
  return Math.round((terms.method === 'flat' ? terms.principal : balance) * r)
}

/**
 * The monthly payment that clears `principal` in `termMonths` — a suggestion for
 * the create form; the stored payment is whatever the contract says. Rounded UP
 * so paying the suggestion every month never leaves a shortfall.
 */
export function suggestedMonthlyPayment(
  principal: number, method: InterestMethod, annualRatePct: number, termMonths: number,
): number {
  if (principal <= 0 || termMonths <= 0) return 0
  const r = method === 'none' ? 0 : annualRatePct / 100 / 12
  if (r === 0) return Math.ceil(principal / termMonths)
  if (method === 'flat') return Math.ceil(principal / termMonths + principal * r)
  return Math.ceil((principal * r) / (1 - Math.pow(1 + r, -termMonths)))
}

/**
 * Replay the debt up to `asOf` (a business date — pass todayIso()). Interest
 * falls due on each installment date that has passed, one period per due date,
 * up to the end of the term, whether or not anything was paid: an installment
 * skipped is interest owed all the same. Each payment settles interest due
 * first, then principal; whatever interest is left unpaid stays owed and counts
 * toward what is outstanding. The balance never goes below zero, and once it
 * reaches zero no more interest accrues.
 */
export function replayPayments(terms: DebtTerms, payments: readonly DebtPaymentInput[], asOf: string): {
  splits: PaymentSplit[]
  /** Principal still owed plus interest that has fallen due and gone unpaid. */
  outstanding: number
  unpaidInterest: number
  principalPaid: number
  interestPaid: number
} {
  // Date, then when it was recorded, then id. On a reducing balance two
  // same-day payments split differently depending on which goes first, so the
  // order must not be whatever the database happened to return.
  const ordered = [...payments].sort((a, b) =>
    a.paidDate.localeCompare(b.paidDate)
    || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
    || a.id.localeCompare(b.id))
  let balance = terms.principal
  let unpaid = 0 // interest fallen due and not yet paid
  let interestPaid = 0
  let period = 1
  // Interest for every due date on or before `date`. A due date and a payment
  // on the same day: the interest is due first, so the payment can settle it.
  const accrueThrough = (date: string) => {
    for (; period <= terms.termMonths; period++) {
      if (addMonths(terms.firstDueDate, period - 1) > date) break
      unpaid += periodInterest(terms, balance)
    }
  }
  const splits = ordered.map((p) => {
    accrueThrough(p.paidDate)
    const interest = Math.min(p.amount, unpaid)
    unpaid -= interest
    const principal = Math.min(p.amount - interest, balance)
    balance -= principal
    interestPaid += interest
    return { ...p, interest, principal, balanceAfter: balance }
  })
  accrueThrough(asOf)
  return {
    splits,
    outstanding: balance + unpaid,
    unpaidInterest: unpaid,
    principalPaid: terms.principal - balance,
    interestPaid,
  }
}

/**
 * What the recorded payments paid beyond the debt: the part of the ledger that
 * settled neither interest due nor principal. 0 for a ledger that reconciles.
 * Terms edited down (a lower principal) can push existing payments over.
 */
export function ledgerExcess(terms: DebtTerms, payments: readonly DebtPaymentInput[], asOf: string): number {
  const { splits } = replayPayments(terms, payments, asOf)
  return splits.reduce((sum, s) => sum + (s.amount - s.interest - s.principal), 0)
}

/**
 * How far a new payment would overpay the debt, replayed with the others (last
 * among same-day payments, being the newest). A backdated payment can push a
 * later one over, so the whole ledger is counted. The payment route refuses
 * anything above 0 — an excess has no place in the ledger.
 */
export function overpaidBy(
  terms: DebtTerms, payments: readonly DebtPaymentInput[], next: DebtPaymentInput, asOf: string,
): number {
  return ledgerExcess(terms, [...payments, { ...next, createdAt: '\uffff' }], asOf)
}

/**
 * The planned repayment schedule if the agreed payment is made every month. The
 * final period pays off whatever is left, so lender rounding in the agreed
 * payment never leaves a residue; a payment large enough to clear the debt
 * early ends the schedule early.
 */
export function debtSchedule(terms: DebtTerms): ScheduleRow[] {
  const rows: ScheduleRow[] = []
  let balance = terms.principal
  for (let period = 1; period <= terms.termMonths && balance > 0; period++) {
    const interest = periodInterest(terms, balance)
    const principal = period === terms.termMonths
      ? balance
      : Math.min(Math.max(terms.monthlyPayment - interest, 0), balance)
    balance -= principal
    rows.push({
      period,
      dueDate: addMonths(terms.firstDueDate, period - 1),
      payment: interest + principal,
      interest,
      principal,
      balanceAfter: balance,
    })
  }
  return rows
}

/**
 * Where a debt stands on `today` (a business date — pass todayIso()): what is
 * still owed, how many installments are recorded, when the next one falls due
 * and whether that is soon or already past. One recorded payment counts as one
 * installment, so the next due date steps forward a month per payment.
 */
export function debtStatus(terms: DebtTerms, payments: readonly DebtPaymentInput[], today: string): {
  outstanding: number
  unpaidInterest: number
  principalPaid: number
  interestPaid: number
  paidCount: number
  nextDueDate: string | null
  daysUntilDue: number | null
  status: DebtStatusKind
  progressPct: number
} {
  const { outstanding, unpaidInterest, principalPaid, interestPaid } = replayPayments(terms, payments, today)
  const paidCount = payments.length
  const progressPct = (principalPaid / terms.principal) * 100
  if (outstanding <= 0) {
    return { outstanding: 0, unpaidInterest: 0, principalPaid, interestPaid, paidCount, nextDueDate: null, daysUntilDue: null, status: 'paid_off', progressPct: 100 }
  }
  const nextDueDate = addMonths(terms.firstDueDate, paidCount)
  const daysUntilDue = daysUntilIso(nextDueDate, today)
  const status: DebtStatusKind = daysUntilDue < 0 ? 'overdue' : daysUntilDue <= DUE_SOON_DAYS ? 'due_soon' : 'on_track'
  return { outstanding, unpaidInterest, principalPaid, interestPaid, paidCount, nextDueDate, daysUntilDue, status, progressPct }
}

export interface PaymentPreview {
  /** What this payment settles; 0 when one is taken out. */
  interest: number
  principal: number
  owedBefore: number
  owedAfter: number
  nextDueDate: string | null
  /** Beyond what is owed: the route refuses it. */
  excess: number
}

/**
 * What recording a payment would leave, by the same replay the server stores it
 * with. `replaces` names the payment being corrected; without `next` it is taken out.
 */
export function previewPayment(
  debt: DebtData, today: string, next: { paidDate: string; amount: number } | null, replaces?: string,
): PaymentPreview {
  const terms: DebtTerms = {
    principal: debt.principal, method: debt.interestMethod, annualRatePct: debt.annualRatePct,
    termMonths: debt.termMonths, monthlyPayment: debt.monthlyPayment, firstDueDate: debt.firstDueDate,
  }
  // Listed newest first, already in replay order: the place in the list stands in
  // for the time of recording, which a correction keeps.
  const all = [...debt.payments].reverse().map((p, i) => ({
    id: p.paymentId, paidDate: p.paidDate, amount: p.amount, createdAt: String(i).padStart(6, '0'),
  }))
  const payments = all
    .filter((p) => next || p.id !== replaces)
    .map((p) => (next && p.id === replaces ? { ...p, ...next } : p))
  const id = replaces ?? 'new'
  if (next && !replaces) payments.push({ id, ...next, createdAt: '\uffff' })
  const split = replayPayments(terms, payments, today).splits.find((s) => s.id === id)
  const after = debtStatus(terms, payments, today)
  return {
    interest: split?.interest ?? 0,
    principal: split?.principal ?? 0,
    owedBefore: debtStatus(terms, all, today).outstanding,
    owedAfter: after.outstanding,
    nextDueDate: after.nextDueDate,
    excess: ledgerExcess(terms, payments, today),
  }
}

// ── the dashboard's view of the debts ────────────────────────────────────────

/** A debts row as read from the database, with its payments embedded. */
export interface DebtRow {
  debt_id: string
  debt_name: string
  kind: DebtKind
  lender: string | null
  principal_vnd: number
  interest_method: InterestMethod
  // numeric(6,3): PostgREST may hand it back as a string.
  annual_rate_pct: number | string
  term_months: number
  monthly_payment_vnd: number
  first_due_date: string
  debt_payments?: { payment_id: string; paid_date: string; amount_vnd: number; created_at?: string }[] | null
}

export function debtPaymentsOf(row: DebtRow): DebtPaymentInput[] {
  return (row.debt_payments ?? []).map((p) => ({
    id: p.payment_id, paidDate: p.paid_date, amount: Number(p.amount_vnd), createdAt: p.created_at,
  }))
}

export function debtTermsOf(row: DebtRow): DebtTerms {
  return {
    principal: Number(row.principal_vnd),
    method: row.interest_method,
    annualRatePct: Number(row.annual_rate_pct),
    termMonths: Number(row.term_months),
    monthlyPayment: Number(row.monthly_payment_vnd),
    firstDueDate: row.first_due_date,
  }
}

/**
 * Each debt with where it stands on `today`, open debts first (soonest due on
 * top) and paid-off debts last. Payments come back split into interest and
 * principal, newest first, as the detail view lists them.
 */
export function buildDebtsOverview(rows: readonly DebtRow[], today: string): DebtData[] {
  const out = rows.map((row): DebtData => {
    const terms = debtTermsOf(row)
    const payments = debtPaymentsOf(row)
    const status = debtStatus(terms, payments, today)
    const { splits } = replayPayments(terms, payments, today)
    return {
      debtId: row.debt_id,
      debtName: row.debt_name,
      kind: row.kind,
      lender: row.lender,
      principal: terms.principal,
      interestMethod: terms.method,
      annualRatePct: terms.annualRatePct,
      termMonths: terms.termMonths,
      monthlyPayment: terms.monthlyPayment,
      firstDueDate: terms.firstDueDate,
      ...status,
      payments: splits.reverse().map(({ id, paidDate, amount, interest, principal, balanceAfter }) => ({
        paymentId: id, paidDate, amount, interest, principal, balanceAfter,
      })),
    }
  })
  // Paid off sinks; among open debts the next due date leads.
  return out.sort((a, b) => {
    if ((a.nextDueDate === null) !== (b.nextDueDate === null)) return a.nextDueDate === null ? 1 : -1
    return (a.nextDueDate ?? '').localeCompare(b.nextDueDate ?? '')
  })
}

export interface DebtChange {
  /** Owed at the end of the opening day. */
  owed: number
  /** Principal of the debts begun since. */
  borrowed: number
  /** Principal repaid since. Interest is what is left of the difference to today. */
  repaid: number
}

/**
 * What was owed on an opening day and what moved it since. A debt has no start
 * date of its own: it began a month before its first installment, or when it was
 * recorded if that was earlier. One written down late was owed all the same.
 */
export function debtChange(rows: readonly (DebtRow & { created_at: string })[], openingDate: string): DebtChange {
  const out: DebtChange = { owed: 0, borrowed: 0, repaid: 0 }
  for (const row of rows) {
    const terms = debtTermsOf(row)
    const payments = debtPaymentsOf(row)
    const began = addMonths(terms.firstDueDate, -1) <= openingDate || todayIso(new Date(row.created_at)) <= openingDate
    if (began) out.owed += replayPayments(terms, payments.filter((p) => p.paidDate <= openingDate), openingDate).outstanding
    else out.borrowed += terms.principal
    const { splits } = replayPayments(terms, payments, openingDate)
    out.repaid += splits.filter((s) => !began || s.paidDate > openingDate).reduce((sum, s) => sum + s.principal, 0)
  }
  return out
}

// ── the monthly plan's view of the debts ─────────────────────────────────────

/**
 * The installments a plan month (`ym`, "YYYY-MM") budgets for: every debt with
 * a scheduled period due that month (debtSchedule — so a payment that clears
 * the debt early ends the window early) that was not yet paid off going into
 * the month. The amount is the agreed monthly payment: the schedule's final
 * period may be smaller, but the plan sets aside what the contract asks for.
 *
 * "Paid off" is judged on the payments dated before the month starts, so the
 * month a debt is cleared still shows its installment and past months keep the
 * plan they had; only the months after it drop the line.
 *
 * `paid` follows debtStatus: each recorded payment settles the oldest open
 * installment, whenever it was made. So a payment made early or late marks the
 * month it is for, and a month the dashboard still calls overdue is never shown
 * as paid here.
 */
export function debtInstallmentsForMonth(rows: readonly DebtRow[], ym: string): DebtInstallment[] {
  const monthStart = `${ym}-01`
  const dayBefore = addDaysIso(monthStart, -1)
  const out: DebtInstallment[] = []
  for (const row of rows) {
    const terms = debtTermsOf(row)
    const schedule = debtSchedule(terms)
    if (schedule.length === 0) continue
    if (ym < schedule[0].dueDate.slice(0, 7) || ym > schedule[schedule.length - 1].dueDate.slice(0, 7)) continue
    const before = debtPaymentsOf(row).filter((p) => p.paidDate < monthStart)
    if (replayPayments(terms, before, dayBefore).outstanding <= 0) continue
    const payments = debtPaymentsOf(row)
    const due = schedule.filter((s) => s.dueDate.slice(0, 7) <= ym).length
    const lastPaid = payments.reduce((d, p) => (p.paidDate > d ? p.paidDate : d), '')
    const paid = payments.length >= due
      || (payments.length > 0 && replayPayments(terms, payments, lastPaid).outstanding <= 0)
    out.push({ debt_id: row.debt_id, debt_name: row.debt_name, amount_vnd: terms.monthlyPayment, ...(paid && { paid }) })
  }
  return out
}

// ── input from the forms ─────────────────────────────────────────────────────

/** A debt as the create/edit routes store it. */
export interface DebtInput {
  debt_name: string
  kind: DebtKind
  lender: string | null
  principal_vnd: number
  interest_method: InterestMethod
  annual_rate_pct: number
  term_months: number
  monthly_payment_vnd: number
  first_due_date: string
}

/**
 * Validate a create/edit body into the row to store, or throw ValidationError.
 * Mirrors the table's checks (20261208000001) so a bad form is a 400 with a
 * message, not a constraint error: in particular a 0 % debt carries rate 0 and
 * an interest method carries a positive rate.
 */
export function parseDebtInput(body: Record<string, unknown>): DebtInput {
  const method = validateEnum(body.interest_method, INTEREST_METHODS, 'interest_method')
  let rate = 0
  if (method === 'none') {
    if (body.annual_rate_pct !== undefined && body.annual_rate_pct !== null && Number(body.annual_rate_pct) !== 0) {
      throw new ValidationError('A 0 % debt cannot carry an interest rate.')
    }
  } else {
    rate = validateAmount(body.annual_rate_pct, 'annual_rate_pct')
    if (rate <= 0 || rate > 100) throw new ValidationError('annual_rate_pct must be above 0 and at most 100')
  }
  const lenderRaw = body.lender
  const lender = lenderRaw === undefined || lenderRaw === null || (typeof lenderRaw === 'string' && lenderRaw.trim() === '')
    ? null
    : validateText(lenderRaw, 'lender', { max: 200 })
  return {
    debt_name: validateText(body.debt_name, 'debt_name', { max: 200 }),
    kind: validateEnum(body.kind, DEBT_KINDS, 'kind'),
    lender,
    principal_vnd: validateAmount(body.principal_vnd, 'principal_vnd', { positive: true, integer: true }),
    interest_method: method,
    annual_rate_pct: rate,
    term_months: validateInteger(body.term_months, 'term_months', { min: 1, max: 600 }),
    monthly_payment_vnd: validateAmount(body.monthly_payment_vnd, 'monthly_payment_vnd', { positive: true, integer: true }),
    first_due_date: validateDate(body.first_due_date, 'first_due_date'),
  }
}

/**
 * Validate a payment body, or throw ValidationError. `today` is the business
 * date (todayIso()): a payment can't be recorded as made tomorrow.
 */
export function parsePaymentInput(body: Record<string, unknown>, today: string): { paid_date: string; amount_vnd: number } {
  const paidDate = validateDate(body.paid_date, 'paid_date')
  if (paidDate > today) throw new ValidationError('paid_date cannot be in the future')
  return {
    paid_date: paidDate,
    amount_vnd: validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
  }
}
