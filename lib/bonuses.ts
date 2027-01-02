import { ValidationError, validateAmount, validateDate, validateEnum, validateInteger, validateNotes, validateText, validateUUID } from './validation'

// Bonuses are a source of money of their own, outside everything Cairn counts as an
// asset. What is shown is worked out here from the rows on every read; the database
// (20270107000001) refuses what would take the balance below zero on any day.

/** What a bonus can pay for. The first four are linked to the row that records it. */
export const USE_CATEGORIES = ['savings', 'fund', 'gold', 'debt', 'spending', 'gift', 'other'] as const
export type UseCategory = (typeof USE_CATEGORIES)[number]
export const OWN_CATEGORIES = ['spending', 'gift', 'other'] as const

export interface Bonus {
  id: string
  name: string
  /** What came in on the day, after any tax the company had already taken. The balance goes by this. */
  amount: number
  /** `amount` after the tax filed under it since. Worked out on every read (lib/taxSettlements). The years go by this. */
  net: number
  /** YYYY-MM-DD. Decides when the money is there to use. */
  receivedDate: string
  note: string | null
  /** The year it is for. Decides which year it is counted in. */
  year: number
  /** The user says no more tax will be taken or refunded for it. */
  taxDone: boolean
  /** The total typed for its year already holds it. */
  inYearTotal: boolean
}

/** A year remembered only as a sum. */
interface BonusYearTotal { year: number; amount: number; note: string | null }

interface BonusTracking { startYear: number; opening: number }

export interface BonusUse {
  id: string
  date: string
  amount: number
  category: UseCategory
  label: string | null
  note: string | null
  /** The purchase or debt payment it is part of, which is where the money is counted. */
  source: { kind: 'transaction' | 'payment'; id: string; debtId: string | null; name: string | null; amount: number } | null
}

export interface BonusData {
  bonuses: Bonus[]
  yearTotals: BonusYearTotal[]
  /** Null until the user says from which year the money is followed. */
  tracking: BonusTracking | null
  uses: BonusUse[]
}

/** The earliest year a bonus can be filed under; the latest is next year, for a Tết bonus paid in December. */
export const FIRST_BONUS_YEAR = 1900
export const yearOf = (iso: string) => Number(iso.slice(0, 4))
const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0)
const netOf = (bonuses: Bonus[]) => bonuses.reduce((s, b) => s + b.net, 0)

// ── money in and out ────────────────────────────────────────────────────────

export interface FlowEntry {
  id: string
  date: string
  kind: 'opening' | 'received' | 'used'
  /** Below zero when it went out. */
  amount: number
  bonus?: Bonus
  use?: BonusUse
}

/** Every move of bonus money by date. On one day, what came in goes first. Empty until tracking starts. */
export function bonusFlow({ bonuses, tracking, uses }: BonusData): FlowEntry[] {
  if (!tracking) return []
  const start = `${tracking.startYear}-01-01`
  const order = { opening: 0, received: 1, used: 2 }
  return [
    ...(tracking.opening > 0 ? [{ id: 'opening', date: start, kind: 'opening' as const, amount: tracking.opening }] : []),
    ...bonuses.filter((b) => b.receivedDate >= start).map((b) => ({ id: b.id, date: b.receivedDate, kind: 'received' as const, amount: b.amount, bonus: b })),
    ...uses.map((u) => ({ id: u.id, date: u.date, kind: 'used' as const, amount: -u.amount, use: u })),
  ].sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind])
}

/** What is left now, and of how much. `pct` is null while there has been nothing to use. */
export function bonusBalance(data: BonusData) {
  const flow = bonusFlow(data)
  const used = sum(data.uses)
  const sources = sum(flow) + used
  return { sources, used, left: sources - used, pct: sources > 0 ? (used / sources) * 100 : null }
}

/** The balance after each day on which something moved. */
function daily(data: BonusData): { date: string; balance: number }[] {
  const days: { date: string; balance: number }[] = []
  let balance = 0
  for (const e of bonusFlow(data)) {
    balance += e.amount
    if (days.at(-1)?.date === e.date) days[days.length - 1].balance = balance
    else days.push({ date: e.date, balance })
  }
  return days
}

/**
 * The most a use dated `date` may take. Not the balance of that day alone: what a later
 * use already took must still have been there.
 */
export function availableOn(data: BonusData, date: string): number {
  const days = daily(data)
  const from = days.filter((d) => d.date <= date).slice(-1)
  if (from.length === 0) return 0
  return Math.max(0, Math.min(...[...from, ...days.filter((d) => d.date > date)].map((d) => d.balance)))
}

/** The first day these rows do not add up, and by how much at worst. Null when they do. */
export function bonusShortfall(data: BonusData): { date: string; short: number } | null {
  const below = daily(data).filter((d) => d.balance < 0)
  const start = data.tracking && `${data.tracking.startYear}-01-01`
  const early = data.uses.filter((u) => !start || u.date < start)
  if (early.length > 0) return { date: early.map((u) => u.date).sort()[0], short: sum(early) }
  return below.length > 0 ? { date: below[0].date, short: -Math.min(...below.map((d) => d.balance)) } : null
}

/** One calendar year of the money: what was carried in, what came and went, what is carried out. */
export function flowYear(data: BonusData, year: number) {
  const flow = bonusFlow(data)
  const entries = flow.filter((e) => e.kind !== 'opening' && yearOf(e.date) === year)
  const carried = sum(flow.filter((e) => yearOf(e.date) < year || (e.kind === 'opening' && yearOf(e.date) === year)))
  const received = sum(entries.filter((e) => e.kind === 'received'))
  const used = -sum(entries.filter((e) => e.kind === 'used'))
  const byCategory = USE_CATEGORIES
    .map((category) => ({ category, amount: sum(data.uses.filter((u) => u.category === category && yearOf(u.date) === year)) }))
    .filter((c) => c.amount > 0)
  return { year, carried, received, used, left: carried + received - used, byCategory, entries: entries.reverse() }
}

/** The calendar years the money has moved in, or can: the start to now, newest first. */
export function flowYears({ tracking, bonuses, uses }: BonusData, thisYear: number): number[] {
  if (!tracking) return []
  const last = Math.max(thisYear, ...bonuses.map((b) => yearOf(b.receivedDate)), ...uses.map((u) => yearOf(u.date)))
  return Array.from({ length: last - tracking.startYear + 1 }, (_, i) => last - i)
}

// ── a year's bonuses ────────────────────────────────────────────────────────

/**
 * What a year's bonuses come to after tax. A bonus its typed total already holds is
 * counted once: the typed total is after tax too, so that bonus's tax does not move it.
 */
export function yearStat({ bonuses, yearTotals }: Pick<BonusData, 'bonuses' | 'yearTotals'>, year: number) {
  const own = bonuses.filter((b) => b.year === year).sort((a, b) => b.receivedDate.localeCompare(a.receivedDate))
  const typed = yearTotals.find((t) => t.year === year) ?? null
  const included = netOf(own.filter((b) => b.inYearTotal))
  return { year, total: (typed?.amount ?? 0) + netOf(own.filter((b) => !typed || !b.inYearTotal)), typed, bonuses: own, included, itemized: netOf(own), taxOpen: own.some((b) => !b.taxDone) }
}

/** Every year with something written down, newest first. */
export function bonusYears(data: Pick<BonusData, 'bonuses' | 'yearTotals'>): number[] {
  return [...new Set([...data.bonuses.map((b) => b.year), ...data.yearTotals.map((t) => t.year)])].sort((a, b) => b - a)
}

/**
 * A year beside the one before it. The year still running is only set against the same
 * days of the last one, and not at all when that one is known only as a sum: a sum has
 * no days. A finished year is compared whole. Nulls: nothing to compare with.
 */
export function compareBonusYears(data: Pick<BonusData, 'bonuses' | 'yearTotals'>, year: number, today: string) {
  const running = year >= yearOf(today)
  const own = yearStat(data, year), before = yearStat(data, year - 1)
  const known = before.bonuses.length > 0 || before.typed !== null
  // A leap day has no counterpart: the last day of February stands for it.
  const until = `${year - 1}${today.slice(4).replace('-02-29', '-02-28')}`
  const datedOnly = before.typed === null && own.typed === null
  const base = !known ? null : !running ? before.total : datedOnly ? netOf(before.bonuses.filter((b) => b.receivedDate <= until)) : null
  const change = base === null ? null : own.total - base
  return {
    year, running, total: own.total, until, base, change,
    changePct: change !== null && base ? (change / base) * 100 : null,
    /** All of the year before, for reference. */
    wholeBefore: known ? before.total : null,
  }
}

// ── what the API takes ──────────────────────────────────────────────────────

const notAfter = (date: string, today: string, field: string) => {
  if (date > today) throw new ValidationError(`${field} cannot be in the future`)
  return date
}
const optionalBoolean = (v: unknown, field: string) => {
  if (v !== undefined && v !== null && typeof v !== 'boolean') throw new ValidationError(`${field} must be true or false`)
  return (v ?? null) as boolean | null
}
const money = (v: unknown, field: string) => validateAmount(v, field, { positive: true, integer: true })
const bonusYear = (v: unknown, today: string) => validateInteger(v, 'bonus_year', { min: FIRST_BONUS_YEAR, max: yearOf(today) + 1 })

/**
 * Validate a bonus body, or throw ValidationError. `today` is the business date. The
 * year and the tax status are left out when the body has none, as from a page opened
 * before they existed: an edit then keeps what is stored.
 */
export function parseBonusInput(body: Record<string, unknown>, today: string) {
  return {
    name: validateText(body.name, 'name', { max: 200 }),
    amount_vnd: money(body.amount_vnd, 'amount_vnd'),
    received_date: notAfter(validateDate(body.received_date, 'received_date'), today, 'received_date'),
    note: validateNotes(body.note),
    ...(body.bonus_year !== undefined && { bonus_year: bonusYear(body.bonus_year, today) }),
    ...(typeof optionalBoolean(body.tax_done, 'tax_done') === 'boolean' && { tax_done: body.tax_done as boolean }),
  }
}

/** Whether the year's typed total holds this bonus; null when the body does not say. */
export const parseInYearTotal = (body: Record<string, unknown>) => optionalBoolean(body.in_year_total, 'in_year_total')

export function parseYearTotalInput(year: unknown, body: Record<string, unknown>, today: string) {
  return { p_year: bonusYear(year, today), p_amount_vnd: money(body.amount_vnd, 'amount_vnd'), p_note: validateNotes(body.note), p_covers: optionalBoolean(body.covers, 'covers') }
}

export function parseTrackingInput(body: Record<string, unknown>, today: string) {
  return {
    start_year: validateInteger(body.start_year, 'start_year', { min: FIRST_BONUS_YEAR, max: yearOf(today) }),
    opening_balance_vnd: validateAmount(body.opening_balance_vnd ?? 0, 'opening_balance_vnd', { integer: true }),
  }
}

/** A use that is no purchase and no debt payment: the bonus balance is all it changes. */
export function parseUseInput(body: Record<string, unknown>, today: string) {
  return {
    label: validateText(body.label, 'label', { max: 200 }),
    category: validateEnum(body.category, OWN_CATEGORIES, 'category'),
    amount_vnd: money(body.amount_vnd, 'amount_vnd'),
    used_date: notAfter(validateDate(body.used_date, 'used_date'), today, 'used_date'),
    note: validateNotes(body.note),
  }
}

/** Link a purchase or payment already recorded, or (without a source) change the part of one that is. */
export function parseLinkInput(body: Record<string, unknown>) {
  return { sourceId: validateUUID(body.source_id, 'source_id'), amount_vnd: money(body.amount_vnd, 'amount_vnd') }
}

/** The part of a new purchase or payment that a bonus pays; null when none does. */
export function parseBonusPart(value: unknown, paid: number): number | null {
  if (value === undefined || value === null) return null
  const part = money(value, 'bonus_vnd')
  if (part > paid) throw new ValidationError('bonus_vnd cannot be more than the amount paid')
  return part
}

const REFUSALS: Record<string, string> = {
  bonus_balance: 'There is not enough bonus money on that day, or a later use needs it.',
  bonus_start: 'A use is dated before the bonus money is followed.',
  bonus_part: 'The bonus part is more than the amount paid. Change the bonus part first.',
  bonus_source: 'This cannot have been paid for with a bonus.',
  bonus_year: 'Say whether the year\'s total holds the bonuses already written down.',
  bonus_net: 'The tax filed under this bonus is more than the bonus.',
  bonus_year_total: 'The year\'s total is smaller than the bonuses it holds.',
  tax_income: 'The month has no plan to hold this against.',
  tax_income_negative: 'The tax is more than the income of that month.',
}

/** A refusal of the database in words the page can show, or null for a real failure. */
export function bonusRefusal(error: { message?: string } | null | undefined): { error: string; code: string } | null {
  const code = error?.message?.match(/^(\w+): /)?.[1] ?? ''
  return REFUSALS[code] ? { error: REFUSALS[code], code } : null
}
