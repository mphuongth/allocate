/** What makes two purchases look like the same one, besides the fund or kind they are of. */
interface Purchase {
  investment_date: string
  amount_vnd: number
  units: number | null
}

/** `ledger`: already recorded. `paste`: the same as a row above it. */
export type DuplicateOf = 'ledger' | 'paste'

// The forms store units to four decimals; a sheet may hold more.
const keyOf = (p: Purchase) => [p.investment_date, Math.round(p.amount_vnd), p.units?.toFixed(4) ?? ''].join('|')

/**
 * Which pasted rows repeat a purchase (#906). Marks, never drops: buying the
 * same amount twice in a day is unusual, not impossible, so the user decides.
 */
export function findDuplicates(rows: (Purchase & { error?: string })[], recorded: Purchase[]): (DuplicateOf | undefined)[] {
  const inLedger = new Set(recorded.map(keyOf))
  const above = new Set<string>()
  return rows.map((row) => {
    if (row.error) return undefined
    const key = keyOf(row)
    if (inLedger.has(key)) return 'ledger'
    if (above.has(key)) return 'paste'
    above.add(key)
    return undefined
  })
}
