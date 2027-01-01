import { ValidationError, validateAmount, validateDate, validateEnum, validateInteger, validateNotes, validateText } from './validation'

export const TAX_AT_RECEIPT = ['not_withheld', 'withheld', 'unknown'] as const
export type TaxAtReceipt = (typeof TAX_AT_RECEIPT)[number]
export const TAX_LINE_KINDS = ['deduction', 'refund'] as const

/** Tax taken from a bonus after it came in, or given back. */
export interface BonusTaxLine {
  id: string
  /** YYYY-MM-DD */
  date: string
  kind: (typeof TAX_LINE_KINDS)[number]
  /** Always above zero; `kind` says which way it went. */
  amount: number
  note: string | null
}

/** Money received on top of the salary. A log for comparing years: no asset, plan or goal counts it. */
export interface Bonus {
  id: string
  name: string
  /** What came in on `receivedDate`. What was kept is netReceived. */
  amount: number
  /** YYYY-MM-DD */
  receivedDate: string
  note: string | null
  /** The year it is for, which its tax lines follow whatever their dates. */
  year: number
  taxAtReceipt: TaxAtReceipt
  /** Set by hand: until then the net figure is not final. */
  taxSettled: boolean
  taxLines: BonusTaxLine[]
}

/** The earliest year a bonus can be filed under; the latest is next year, for a Tết bonus paid in December. */
export const FIRST_BONUS_YEAR = 1900
export const yearOf = (iso: string) => Number(iso.slice(0, 4))

const signed = (l: BonusTaxLine) => (l.kind === 'refund' ? l.amount : -l.amount)

/** Received − tax taken + tax given back. Derived on every read, never stored. */
export const netReceived = (b: Pick<Bonus, 'amount' | 'taxLines'>) => b.taxLines.reduce((s, l) => s + signed(l), b.amount)

/** Every move of money on one bonus, by date. On one day, the bonus itself comes first. */
export function bonusCashFlow(b: Bonus): { id: string; date: string; kind: 'received' | BonusTaxLine['kind']; amount: number; note: string | null }[] {
  return [
    { id: b.id, date: b.receivedDate, kind: 'received' as const, amount: b.amount, note: null },
    ...b.taxLines.map((l) => ({ id: l.id, date: l.date, kind: l.kind, amount: signed(l), note: l.note })),
  ].sort((x, y) => x.date.localeCompare(y.date))
}

const sum = (bonuses: Bonus[]) => bonuses.reduce((s, b) => s + netReceived(b), 0)
const unsettled = (bonuses: Bonus[]) => bonuses.filter((b) => !b.taxSettled).length

/**
 * What was kept of this year's bonuses up to `today`, beside last year's up to the same
 * day, so that a year still running is not set against a whole one. A bonus brings all
 * its tax lines with it. `lastYear` is all of last year, because the same bonus can come
 * in January one year and in February the next. Nulls: nothing is recorded for last
 * year, which is not the same as having received nothing.
 */
export function compareBonusYears(bonuses: Bonus[], today: string) {
  const year = yearOf(today)
  // A leap day has no counterpart: the last day of February stands for it.
  const lastYearUntil = `${year - 1}${today.slice(4).replace('-02-29', '-02-28')}`
  const now = bonuses.filter((b) => b.year === year && b.receivedDate <= today)
  const before = bonuses.filter((b) => b.year === year - 1)
  const byThen = before.filter((b) => b.receivedDate <= lastYearUntil)
  const soFar = sum(now)
  const counts = { recorded: now.length, lastYearByThen: byThen.length, unsettled: unsettled(now), lastYearUnsettled: unsettled(before) }
  if (before.length === 0) return { year, lastYearUntil, soFar, lastYearSoFar: null, lastYear: null, change: null, changePct: null, ...counts }
  const lastYearSoFar = sum(byThen)
  const change = soFar - lastYearSoFar
  return { year, lastYearUntil, soFar, lastYearSoFar, lastYear: sum(before), change, changePct: lastYearSoFar > 0 ? (change / lastYearSoFar) * 100 : null, ...counts }
}

/** Newest year first, and in each the newest bonus first. */
export function groupBonusesByYear(bonuses: Bonus[]): { year: number; total: number; unsettled: number; bonuses: Bonus[] }[] {
  const sorted = [...bonuses].sort((a, b) => b.year - a.year || b.receivedDate.localeCompare(a.receivedDate))
  return [...new Set(sorted.map((b) => b.year))].map((year) => {
    const own = sorted.filter((b) => b.year === year)
    return { year, total: sum(own), unsettled: unsettled(own), bonuses: own }
  })
}

const notAfter = (date: string, today: string, field: string) => {
  if (date > today) throw new ValidationError(`${field} cannot be in the future`)
  return date
}

/**
 * Validate a bonus body, or throw ValidationError. `today` is the business date. The
 * year and the tax fields are left out when the body has none, as from a page opened
 * before they existed: an edit then keeps what is stored.
 */
export function parseBonusInput(body: Record<string, unknown>, today: string) {
  if (body.tax_settled !== undefined && typeof body.tax_settled !== 'boolean') throw new ValidationError('tax_settled must be true or false')
  return {
    name: validateText(body.name, 'name', { max: 200 }),
    amount_vnd: validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
    received_date: notAfter(validateDate(body.received_date, 'received_date'), today, 'received_date'),
    note: validateNotes(body.note),
    ...(body.bonus_year !== undefined && { bonus_year: validateInteger(body.bonus_year, 'bonus_year', { min: FIRST_BONUS_YEAR, max: yearOf(today) + 1 }) }),
    ...(body.tax_at_receipt !== undefined && { tax_at_receipt: validateEnum(body.tax_at_receipt, TAX_AT_RECEIPT, 'tax_at_receipt') }),
    ...(body.tax_settled !== undefined && { tax_settled: body.tax_settled }),
  }
}

/** Validate a tax line body, or throw ValidationError. */
export function parseTaxLineInput(body: Record<string, unknown>, today: string) {
  return {
    line_date: notAfter(validateDate(body.line_date, 'line_date'), today, 'line_date'),
    kind: validateEnum(body.kind, TAX_LINE_KINDS, 'kind'),
    amount_vnd: validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
    note: validateNotes(body.note),
  }
}
