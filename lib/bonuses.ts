import { ValidationError, validateAmount, validateDate, validateNotes, validateText } from './validation'

/** Money received on top of the salary. A log for comparing years: no asset, plan or goal counts it. */
export interface Bonus {
  id: string
  name: string
  amount: number
  /** YYYY-MM-DD */
  receivedDate: string
  note: string | null
}

const sum = (bonuses: Bonus[]) => bonuses.reduce((s, b) => s + b.amount, 0)
const yearOf = (iso: string) => Number(iso.slice(0, 4))

/**
 * This year up to `today` beside last year up to the same day, so that a year still
 * running is not set against a whole one. `lastYear` is all of last year, because the
 * same bonus can come in January one year and in February the next. Nulls: nothing is
 * recorded for last year, which is not the same as having received nothing.
 */
export function compareBonusYears(bonuses: Bonus[], today: string) {
  const year = yearOf(today)
  // A leap day has no counterpart: the last day of February stands for it.
  const lastYearUntil = `${year - 1}${today.slice(4).replace('-02-29', '-02-28')}`
  const soFar = sum(bonuses.filter((b) => yearOf(b.receivedDate) === year && b.receivedDate <= today))
  const before = bonuses.filter((b) => yearOf(b.receivedDate) === year - 1)
  if (before.length === 0) return { year, lastYearUntil, soFar, lastYearSoFar: null, lastYear: null, change: null, changePct: null }
  const lastYearSoFar = sum(before.filter((b) => b.receivedDate <= lastYearUntil))
  const change = soFar - lastYearSoFar
  return { year, lastYearUntil, soFar, lastYearSoFar, lastYear: sum(before), change, changePct: lastYearSoFar > 0 ? (change / lastYearSoFar) * 100 : null }
}

/** Newest year first, and in each the newest bonus first. */
export function groupBonusesByYear(bonuses: Bonus[]): { year: number; total: number; bonuses: Bonus[] }[] {
  const sorted = [...bonuses].sort((a, b) => b.receivedDate.localeCompare(a.receivedDate))
  return [...new Set(sorted.map((b) => yearOf(b.receivedDate)))].map((year) => {
    const own = sorted.filter((b) => yearOf(b.receivedDate) === year)
    return { year, total: sum(own), bonuses: own }
  })
}

/** Validate a bonus body, or throw ValidationError. `today` is the business date. */
export function parseBonusInput(body: Record<string, unknown>, today: string) {
  const date = validateDate(body.received_date, 'received_date')
  if (date > today) throw new ValidationError('received_date cannot be in the future')
  return {
    name: validateText(body.name, 'name', { max: 200 }),
    amount_vnd: validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
    received_date: date,
    note: validateNotes(body.note),
  }
}
