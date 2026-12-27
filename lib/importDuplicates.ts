/** What makes two purchases look like the same one, besides the fund or kind they are of. */
interface Purchase {
  investment_date: string
  amount_vnd: number
  units: number | null
  unit_price?: number | null
}

/**
 * `ledger`: already recorded. `paste`: the same as a row above it. `maybe`: one of
 * the two, with a figure that rounding alone could have moved.
 */
export type DuplicateOf = 'ledger' | 'paste' | 'maybe'

// The forms store units to four decimals; a sheet may hold more.
const same = (a: Purchase, b: Purchase) =>
  a.investment_date === b.investment_date && Math.round(a.amount_vnd) === Math.round(b.amount_vnd) && (a.units?.toFixed(4) ?? '') === (b.units?.toFixed(4) ?? '')

const within = (a: number | null | undefined, b: number | null | undefined, by: number) => a != null && b != null && Math.abs(a - b) <= by + 1e-9

/**
 * Two of amount, units and NAV agree. The third is what the app works out when a
 * sheet leaves it blank, to fewer decimals than the confirmation it was first
 * recorded from — or what a fee moves.
 */
function alike(a: Purchase, b: Purchase, unitStep: number): boolean {
  if (a.investment_date !== b.investment_date) return false
  const units = within(a.units, b.units, unitStep)
  const nav = within(a.unit_price, b.unit_price, 0.01)
  const amount = within(a.amount_vnd, b.amount_vnd, 1)
  return (amount && (units || nav)) || (units && nav)
}

/**
 * Which pasted rows repeat a purchase (#906). Marks, never drops: buying the
 * same amount twice in a day is unusual, not impossible, so the user decides.
 * `unitStep` is the finest the fund counts its units in.
 */
export function findDuplicates(rows: (Purchase & { error?: string })[], recorded: Purchase[], unitStep: number): (DuplicateOf | undefined)[] {
  const above: Purchase[] = []
  return rows.map((row) => {
    if (row.error) return undefined
    const found = recorded.some((r) => same(r, row)) ? 'ledger'
      : above.some((r) => same(r, row)) ? 'paste'
        : [...recorded, ...above].some((r) => alike(r, row, unitStep)) ? 'maybe' : undefined
    if (!found) above.push(row)
    return found
  })
}
