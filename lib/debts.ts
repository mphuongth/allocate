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
// Each recorded payment is one period's worth: its interest is charged first
// and the rest goes to principal. Money is whole VND throughout.

import { addMonths, daysUntilIso } from './dates'
import type { DebtData } from '@/features/dashboard/contracts'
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
 * Replay the recorded payments, oldest first, against the terms: each charges
 * its period's interest, then pays principal with the rest. The balance never
 * goes below zero, and once it reaches zero later payments split as nothing.
 */
export function replayPayments(terms: DebtTerms, payments: readonly DebtPaymentInput[]): {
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
  // Interest that fell due but a short payment didn't cover. It is owed now —
  // unlike future interest — so it carries into the next payment, which settles
  // it first, and counts toward what is outstanding.
  let carried = 0
  let interestPaid = 0
  const splits = ordered.map((p) => {
    const due = carried + periodInterest(terms, balance)
    const interest = Math.min(p.amount, due)
    carried = due - interest
    const principal = Math.min(p.amount - interest, balance)
    balance -= principal
    interestPaid += interest
    return { ...p, interest, principal, balanceAfter: balance }
  })
  return {
    splits,
    outstanding: balance + carried,
    unpaidInterest: carried,
    principalPaid: terms.principal - balance,
    interestPaid,
  }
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
  const { outstanding, unpaidInterest, principalPaid, interestPaid } = replayPayments(terms, payments)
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

/** Net worth's liabilities: principal still owed, plus interest due and unpaid, across every debt. */
export function totalOutstanding(
  debts: readonly { terms: DebtTerms; payments: readonly DebtPaymentInput[] }[],
): number {
  return debts.reduce((sum, d) => sum + replayPayments(d.terms, d.payments).outstanding, 0)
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

function debtTermsOf(row: DebtRow): DebtTerms {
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
    const payments = (row.debt_payments ?? []).map((p) => ({ id: p.payment_id, paidDate: p.paid_date, amount: Number(p.amount_vnd), createdAt: p.created_at }))
    const status = debtStatus(terms, payments, today)
    const { splits } = replayPayments(terms, payments)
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
