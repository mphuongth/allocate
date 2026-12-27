// Loans given (cho vay): money the user lent to someone, repaid in any amounts,
// at any time.
//
// The agreement is deliberately simple, the way it is between friends: a
// principal, a yearly rate, a term, and the TOTAL to get back —
//
//   totalDue = principal + principal × rate × termMonths / 12
//
// suggested here and editable (people round). The total does not move if the
// borrower pays early or late; a late loan just reads "overdue", and the owner
// can extend it (more months, more interest on the principal still out —
// extensionInterest), which is an edit of term and total.
//
// What has been received is DERIVED from the receipts. Each receipt is part
// principal, part interest, in the proportion the two have in what is still owed
// the day it is recorded — and that split is STORED with it. Extending the loan
// changes what is still to come, never what already came back. Only principal not yet back counts toward
// net worth: interest not received yet is not money the user has.
//
// Money is whole VND.

import { addMonths, daysUntilIso } from './dates'
import type { LoanGivenData } from '@/features/dashboard/contracts'
import { ValidationError, validateAmount, validateDate, validateInteger, validateNotes, validateText } from './validation'

export interface LoanTerms {
  principal: number
  annualRatePct: number
  termMonths: number
  totalDue: number
  lentDate: string // YYYY-MM-DD
}

export interface LoanReceiptInput {
  id: string
  receivedDate: string // YYYY-MM-DD
  amount: number
  /** When the receipt was recorded — orders receipts on the same day. */
  createdAt?: string
  /** The part that was principal, fixed when it was recorded. */
  principal?: number | null
}

export type LoanStatusKind = LoanGivenData['status']

/** Days before the due date at which a loan reads as "due soon". */
const DUE_SOON_DAYS = 7

function simpleInterest(amount: number, annualRatePct: number, months: number): number {
  if (amount <= 0 || annualRatePct <= 0 || months <= 0) return 0
  return Math.round((amount * annualRatePct * months) / 1200)
}

/** The total to get back: principal plus simple interest on it for the term. */
export function suggestedTotalDue(principal: number, annualRatePct: number, termMonths: number): number {
  if (principal <= 0 || termMonths <= 0) return 0
  return principal + simpleInterest(principal, annualRatePct, termMonths)
}

/**
 * Interest to add when a loan is extended by `months`: the same rate, on the
 * principal still out — not on what was already paid back.
 */
export function extensionInterest(principalOutstanding: number, annualRatePct: number, months: number): number {
  return simpleInterest(principalOutstanding, annualRatePct, months)
}

export function loanDueDate(lentDate: string, termMonths: number): string {
  return addMonths(lentDate, termMonths)
}

// Date, then when it was recorded, then id: balances run along the receipts, so
// the order must not be whatever the database returned.
function ordered(receipts: readonly LoanReceiptInput[]): LoanReceiptInput[] {
  return [...receipts].sort((a, b) =>
    a.receivedDate.localeCompare(b.receivedDate)
    || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
    || a.id.localeCompare(b.id))
}

/**
 * How much of `amount` is principal, decided against what is still owed when it
 * comes in: the part principal takes of the rest of the total. Stored with the
 * receipt, so later changes to the agreement leave it alone.
 */
export function splitReceipt(terms: LoanTerms, receipts: readonly LoanReceiptInput[], amount: number): { principal: number; interest: number } {
  const { principalOutstanding, remaining } = loanBalance(terms, receipts)
  return splitOf(principalOutstanding, remaining, amount)
}

/** splitReceipt from the two balances alone — what the receipt form previews. */
export function splitOf(principalOutstanding: number, remaining: number, amount: number): { principal: number; interest: number } {
  if (amount <= 0 || remaining <= 0) return { principal: 0, interest: 0 }
  const principal = amount >= remaining
    ? Math.min(principalOutstanding, amount)
    : Math.min(amount, Math.round((amount * principalOutstanding) / remaining))
  return { principal, interest: amount - principal }
}

// Walk the receipts in order. One without a stored split (written before splits
// were stored) is split the same way a new one would be at that point.
function loanBalance(terms: LoanTerms, receipts: readonly LoanReceiptInput[]) {
  let received = 0
  let principalRecovered = 0
  const splits = ordered(receipts).map((r) => {
    const principal = r.principal
      ?? splitOf(terms.principal - principalRecovered, Math.max(0, terms.totalDue - received), r.amount).principal
    received += r.amount
    principalRecovered += principal
    return { ...r, principal, interest: r.amount - principal, remainingAfter: Math.max(0, terms.totalDue - received) }
  })
  const remaining = Math.max(0, terms.totalDue - received)
  return {
    received, remaining, principalRecovered, splits,
    // Paid off means nothing is out, whatever a đồng of rounding says.
    principalOutstanding: remaining === 0 ? 0 : Math.max(0, terms.principal - principalRecovered),
  }
}

/**
 * True when edited terms can't hold the split already recorded: more principal
 * came back than was lent, or less is left to pay than the principal still out.
 */
export function termsContradictSplit(terms: LoanTerms, receipts: readonly LoanReceiptInput[]): boolean {
  if (receipts.length === 0) return false
  const { received, principalRecovered } = loanBalance(terms, receipts)
  const principalLeft = terms.principal - principalRecovered
  return principalLeft < 0 || terms.totalDue - received < principalLeft
}

/** How far the receipts go past the agreed total; 0 while they fit. */
export function receiptsExcess(terms: LoanTerms, receipts: readonly LoanReceiptInput[]): number {
  const received = receipts.reduce((s, r) => s + r.amount, 0)
  return Math.max(0, received - terms.totalDue)
}

/** Where a loan stands on `today` (a business date — pass todayIso()). */
export function loanStatus(terms: LoanTerms, receipts: readonly LoanReceiptInput[], today: string): {
  received: number
  remaining: number
  principalRecovered: number
  interestReceived: number
  principalOutstanding: number
  dueDate: string
  daysUntilDue: number | null
  status: LoanStatusKind
  progressPct: number
} {
  const { received, remaining, principalRecovered, principalOutstanding } = loanBalance(terms, receipts)
  const dueDate = loanDueDate(terms.lentDate, terms.termMonths)
  const base = {
    received,
    remaining,
    principalRecovered,
    interestReceived: received - principalRecovered,
    principalOutstanding,
    dueDate,
  }
  if (remaining === 0) return { ...base, daysUntilDue: null, status: 'paid_off', progressPct: 100 }
  const daysUntilDue = daysUntilIso(dueDate, today)
  const status: LoanStatusKind = daysUntilDue < 0 ? 'overdue' : daysUntilDue <= DUE_SOON_DAYS ? 'due_soon' : 'on_track'
  return { ...base, daysUntilDue, status, progressPct: (received / terms.totalDue) * 100 }
}

// ── the dashboard's view ─────────────────────────────────────────────────────

/** A loans_given row as read from the database, with its receipts embedded. */
export interface LoanGivenRow {
  loan_id: string
  borrower_name: string
  note: string | null
  principal_vnd: number
  // numeric(6,3): PostgREST may hand it back as a string.
  annual_rate_pct: number | string
  term_months: number
  total_due_vnd: number
  lent_date: string
  loan_receipts?: { receipt_id: string; received_date: string; amount_vnd: number; principal_vnd?: number | null; created_at?: string }[] | null
}

export function loanTermsOf(row: LoanGivenRow): LoanTerms {
  return {
    principal: Number(row.principal_vnd),
    annualRatePct: Number(row.annual_rate_pct),
    termMonths: Number(row.term_months),
    totalDue: Number(row.total_due_vnd),
    lentDate: row.lent_date,
  }
}

export function loanReceiptsOf(row: LoanGivenRow): LoanReceiptInput[] {
  return (row.loan_receipts ?? []).map((r) => ({
    id: r.receipt_id, receivedDate: r.received_date, amount: Number(r.amount_vnd), createdAt: r.created_at,
    principal: r.principal_vnd == null ? null : Number(r.principal_vnd),
  }))
}

/**
 * Each loan with where it stands on `today`: open loans first (soonest due on
 * top), paid-off loans last. Receipts come back newest first, each with its
 * share of principal and interest.
 */
export function buildLoansGivenOverview(rows: readonly LoanGivenRow[], today: string): LoanGivenData[] {
  const out = rows.map((row): LoanGivenData => {
    const terms = loanTermsOf(row)
    const receipts = loanReceiptsOf(row)
    const split = loanBalance(terms, receipts).splits.map(({ id, receivedDate, amount, principal, interest, remainingAfter }) => (
      { receiptId: id, receivedDate, amount, principal, interest, remainingAfter }
    ))
    return {
      loanId: row.loan_id,
      borrowerName: row.borrower_name,
      note: row.note,
      principal: terms.principal,
      annualRatePct: terms.annualRatePct,
      termMonths: terms.termMonths,
      totalDue: terms.totalDue,
      lentDate: terms.lentDate,
      ...loanStatus(terms, receipts, today),
      receipts: split.reverse(),
    }
  })
  return out.sort((a, b) => {
    const aDone = a.status === 'paid_off'
    const bDone = b.status === 'paid_off'
    if (aDone !== bDone) return aDone ? 1 : -1
    return a.dueDate.localeCompare(b.dueDate)
  })
}

// ── input from the forms ─────────────────────────────────────────────────────

/** A loan as the create/edit routes store it. */
export interface LoanGivenInput {
  borrower_name: string
  note: string | null
  principal_vnd: number
  annual_rate_pct: number
  term_months: number
  total_due_vnd: number
  lent_date: string
}

/**
 * Validate a create/edit body, or throw ValidationError. Mirrors the table's
 * checks so a bad form is a 400 with a message, not a constraint error. `today`
 * is the business date (todayIso()): money can't be lent tomorrow.
 */
export function parseLoanGivenInput(body: Record<string, unknown>, today: string): LoanGivenInput {
  const principal = validateAmount(body.principal_vnd, 'principal_vnd', { positive: true, integer: true })
  const rateRaw = body.annual_rate_pct
  const rate = rateRaw === undefined || rateRaw === null || rateRaw === '' ? 0 : validateAmount(rateRaw, 'annual_rate_pct')
  if (rate > 100) throw new ValidationError('annual_rate_pct must be at most 100')
  const total = validateAmount(body.total_due_vnd, 'total_due_vnd', { positive: true, integer: true })
  if (total < principal) throw new ValidationError('total_due_vnd cannot be less than principal_vnd')
  const lentDate = validateDate(body.lent_date, 'lent_date')
  if (lentDate > today) throw new ValidationError('lent_date cannot be in the future')
  return {
    borrower_name: validateText(body.borrower_name, 'borrower_name', { max: 200 }),
    note: validateNotes(body.note),
    principal_vnd: principal,
    annual_rate_pct: rate,
    term_months: validateInteger(body.term_months, 'term_months', { min: 1, max: 600 }),
    total_due_vnd: total,
    lent_date: lentDate,
  }
}

/**
 * Validate a receipt body, or throw ValidationError. `today` is the business
 * date: money can't be recorded as received tomorrow. Whether it came back
 * before it was lent needs the loan — see receivedBeforeLent.
 */
export function parseReceiptInput(body: Record<string, unknown>, today: string): { received_date: string; amount_vnd: number } {
  const date = validateDate(body.received_date, 'received_date')
  if (date > today) throw new ValidationError('received_date cannot be in the future')
  return {
    received_date: date,
    amount_vnd: validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
  }
}

/**
 * True when a receipt is dated before the money went out. Checked on a new
 * receipt and on an edit that moves the lent date later than receipts already
 * recorded.
 */
export function receivedBeforeLent(lentDate: string, receipts: readonly Pick<LoanReceiptInput, 'receivedDate'>[]): boolean {
  return receipts.some((r) => r.receivedDate < lentDate)
}
