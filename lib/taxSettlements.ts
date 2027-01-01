import { FIRST_BONUS_YEAR, yearOf } from './bonuses'
import { ValidationError, validateAmount, validateEnum, validateInteger, validateNotes } from './validation'

// Income tax settled for a year and taken from, or paid with, a later salary. It is
// not part of any bonus: the tax may come from any income of that year.

export const SETTLEMENT_KINDS = ['deduction', 'refund'] as const
const INCOME_STATUSES = ['adjusted', 'included', 'pending', 'history'] as const
export type IncomeStatus = (typeof INCOME_STATUSES)[number]

export interface TaxSettlement {
  id: string
  /** The year being settled. */
  taxYear: number
  kind: (typeof SETTLEMENT_KINDS)[number]
  /** Always above zero; `kind` says which way it went. */
  amount: number
  /** The pay period it came through, YYYY-MM; null when only the year is remembered. */
  payYm: string | null
  /** How that month's income takes it in (the column says more). */
  incomeStatus: IncomeStatus
  note: string | null
}

export interface SettlementRow { settlement_id: string; tax_year: number; kind: TaxSettlement['kind']; amount_vnd: number; pay_year: number | null; pay_month: number | null; income_status: IncomeStatus; note: string | null }
export const SETTLEMENT_COLUMNS = 'settlement_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status, note'
export const settlementOf = (r: SettlementRow): TaxSettlement => ({
  id: r.settlement_id, taxYear: r.tax_year, kind: r.kind, amount: Number(r.amount_vnd), incomeStatus: r.income_status, note: r.note,
  payYm: r.pay_year && r.pay_month ? `${r.pay_year}-${String(r.pay_month).padStart(2, '0')}` : null,
})

/** What it does to an income: below zero when tax was taken. */
export const settlementEffect = (s: Pick<TaxSettlement, 'kind' | 'amount'>) => (s.kind === 'refund' ? s.amount : -s.amount)

/**
 * A month's income with its settlements. `salary` is what the user typed and is never
 * rewritten, so changing a settlement from 8 to 6 starts again from it, not from what
 * the 8 had left.
 */
export function monthIncome(salary: number, settlements: TaxSettlement[]) {
  const adjustment = settlements.filter((s) => s.incomeStatus === 'adjusted').reduce((sum, s) => sum + settlementEffect(s), 0)
  return { base: salary, adjustment, available: salary + adjustment }
}

export const waitingSettlements = (settlements: TaxSettlement[]) => settlements.filter((s) => s.incomeStatus === 'pending').sort((a, b) => (a.payYm ?? '').localeCompare(b.payYm ?? ''))

/** Every settlement of one tax year, newest pay period first. What still waits for its month is summed apart. */
export function settledYear(settlements: TaxSettlement[], year: number) {
  const own = settlements.filter((s) => s.taxYear === year).sort((a, b) => (b.payYm ?? '').localeCompare(a.payYm ?? ''))
  const of = (kind: TaxSettlement['kind']) => own.filter((s) => s.kind === kind && s.incomeStatus !== 'pending').reduce((sum, s) => sum + s.amount, 0)
  const deducted = of('deduction'), refunded = of('refund')
  return { year, deducted, refunded, net: refunded - deducted, waiting: waitingSettlements(own).reduce((sum, s) => sum + settlementEffect(s), 0), settlements: own }
}

/** Validate a settlement body, or throw ValidationError. */
export function parseSettlementInput(body: Record<string, unknown>, today: string) {
  const status = validateEnum(body.income_status, INCOME_STATUSES, 'income_status')
  const noMonth = body.pay_ym === null || body.pay_ym === undefined || body.pay_ym === ''
  if (noMonth && status !== 'history') throw new ValidationError('pay_ym is required')
  const [, y, m] = /^(\d{4})-(\d{2})$/.exec(String(body.pay_ym)) ?? []
  return {
    tax_year: validateInteger(body.tax_year, 'tax_year', { min: FIRST_BONUS_YEAR, max: yearOf(today) }),
    kind: validateEnum(body.kind, SETTLEMENT_KINDS, 'kind'),
    amount_vnd: validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
    pay_year: noMonth ? null : validateInteger(y, 'pay_ym', { min: 2000, max: yearOf(today) + 1 }),
    pay_month: noMonth ? null : validateInteger(Number(m), 'pay_ym', { min: 1, max: 12 }),
    income_status: status,
    note: validateNotes(body.note),
  }
}

/** What a typed income holds of each of its month's settlements, by id. */
export type TaxAnswers = Record<string, 'adjusted' | 'included'>

/** Null when the body does not say. */
export function parseIncomeStatuses(value: unknown): TaxAnswers | null {
  if (value === undefined || value === null) return null
  const entries = typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : null
  if (!entries || entries.some(([id, s]) => !/^[0-9a-f-]{36}$/i.test(id) || (s !== 'adjusted' && s !== 'included'))) throw new ValidationError('tax_statuses is not valid')
  return Object.fromEntries(entries)
}
