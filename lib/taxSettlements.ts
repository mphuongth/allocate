import { FIRST_BONUS_YEAR, yearOf } from './bonuses'
import { ValidationError, validateAmount, validateEnum, validateInteger, validateNotes, validateUUID } from './validation'

// Income tax settled for a year and taken from, or paid with, a later salary. It may
// come from any income of that year, so it belongs to a bonus only when the user says so.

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
  /** The bonus it is the tax of; null when it is of none. */
  bonusId: string | null
  note: string | null
  /** While `included`: the salary it was last taken off, when it ever was (20270109000001). */
  baseBefore?: number | null
}

export interface SettlementRow { settlement_id: string; tax_year: number; kind: TaxSettlement['kind']; amount_vnd: number; pay_year: number | null; pay_month: number | null; income_status: IncomeStatus; note: string | null; bonus_id: string | null; income_before_vnd?: number | null }
export const SETTLEMENT_COLUMNS = 'settlement_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status, note, bonus_id, income_before_vnd'
export const settlementOf = (r: SettlementRow): TaxSettlement => ({
  id: r.settlement_id, taxYear: r.tax_year, kind: r.kind, amount: Number(r.amount_vnd), incomeStatus: r.income_status, bonusId: r.bonus_id, note: r.note, ...(r.income_before_vnd != null && { baseBefore: Number(r.income_before_vnd) }),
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

/**
 * The salary before a settlement that `salary` holds already: where to start when it is
 * to be taken off after all, since `salary` itself would take it twice. `known` only
 * while the salary is still what came of the one written down; otherwise it is no more
 * than a suggestion, and the user has to say.
 */
export function incomeBefore(s: TaxSettlement, salary: number) {
  const amount = salary - settlementEffect(s)
  return { amount, known: s.baseBefore === amount }
}

/** The tax of one bonus, oldest first; what has no month stands before the rest. */
export const settlementsOf = (settlements: TaxSettlement[], bonusId: string) => settlements.filter((s) => s.bonusId === bonusId).sort((a, b) => (a.payYm ?? '').localeCompare(b.payYm ?? ''))

/** Its pay period has not begun, so nothing was taken or paid yet. */
export const isAhead = (s: Pick<TaxSettlement, 'payYm'>, today: string) => !!s.payYm && s.payYm > today.slice(0, 7)

/**
 * What a bonus came to after its tax: only what really happened, however the month's
 * income takes it in. `lowest` is the least it gets to as the months ahead begin, which
 * the database keeps at zero or more (20270108000001).
 */
export function bonusNet(amount: number, own: TaxSettlement[], today: string) {
  const net = own.filter((s) => !isAhead(s, today)).reduce((sum, s) => sum + settlementEffect(s), amount)
  const months = [...new Set(own.filter((s) => isAhead(s, today)).map((s) => s.payYm!))]
  const until = (ym: string) => own.filter((s) => isAhead(s, today) && s.payYm! <= ym).reduce((sum, s) => sum + settlementEffect(s), net)
  return { net, lowest: Math.min(net, ...months.map(until)) }
}
export const withNet = <B extends { id: string; amount: number }>(bonuses: B[], settlements: TaxSettlement[], today: string): (B & { net: number })[] =>
  bonuses.map((b) => ({ ...b, net: bonusNet(b.amount, settlementsOf(settlements, b.id), today).net }))

export const waitingSettlements = (settlements: TaxSettlement[]) => settlements.filter((s) => s.incomeStatus === 'pending').sort((a, b) => (a.payYm ?? '').localeCompare(b.payYm ?? ''))

/** Every settlement of one tax year, newest pay period first. What still waits for its month is summed apart. */
export function settledYear(settlements: TaxSettlement[], year: number) {
  const own = settlements.filter((s) => s.taxYear === year).sort((a, b) => (b.payYm ?? '').localeCompare(a.payYm ?? ''))
  const of = (kind: TaxSettlement['kind']) => own.filter((s) => s.kind === kind && s.incomeStatus !== 'pending').reduce((sum, s) => sum + s.amount, 0)
  const deducted = of('deduction'), refunded = of('refund')
  return { year, deducted, refunded, net: refunded - deducted, waiting: waitingSettlements(own).reduce((sum, s) => sum + settlementEffect(s), 0), settlements: own }
}

/** Validate a settlement body, or throw ValidationError. A body that does not name a bonus, as from an older page, leaves the link as it is. */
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
    ...(body.bonus_id !== undefined && { bonus_id: body.bonus_id === null ? null : validateUUID(body.bonus_id, 'bonus_id') }),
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
