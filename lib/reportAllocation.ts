/** The kinds of holding that make up the current value, in the order the report prints them. */
const KINDS = ['funds', 'bank', 'gold', 'stock', 'lent'] as const
export type AllocationKind = (typeof KINDS)[number]

interface AllocationRow {
  kind: AllocationKind
  /** Whole VND. */
  value: number
  /** Share of the current value, to one decimal. */
  percentage: number
}

/**
 * Round `values` to whole numbers that add up to `total`, giving the leftover
 * units to the largest fractions. When the gap is more than rounding can
 * explain, each value is rounded on its own: a real mismatch must stay visible,
 * not be spread over rows that are right.
 */
function roundToTotal(values: number[], total: number): number[] {
  const floors = values.map(Math.floor)
  const leftover = total - floors.reduce((sum, n) => sum + n, 0)
  if (leftover < 0 || leftover > values.length) return values.map(Math.round)
  const bumped = new Set(
    values
      .map((value, i) => ({ i, fraction: value - floors[i] }))
      .sort((a, b) => b.fraction - a.fraction)
      .slice(0, leftover)
      .map(({ i }) => i),
  )
  return floors.map((n, i) => (bumped.has(i) ? n + 1 : n))
}

/**
 * The asset-allocation rows of the PDF report. Holdings are valued in fractions
 * of a đồng (NAV × units, accrued interest), so rows rounded one at a time can
 * miss the printed total by a đồng or two — here they always add up to it.
 */
export function reportAllocation(
  amounts: Record<AllocationKind, number>,
  currentValue: number,
): { rows: AllocationRow[]; total: number } {
  const total = Math.round(currentValue)
  const kinds = KINDS.filter((kind) => amounts[kind] > 0)
  const values = roundToTotal(kinds.map((kind) => amounts[kind]), total)
  const permille = roundToTotal(
    kinds.map((kind) => (currentValue > 0 ? (amounts[kind] / currentValue) * 1000 : 0)),
    1000,
  )
  return {
    rows: kinds.map((kind, i) => ({ kind, value: values[i], percentage: permille[i] / 10 })),
    total,
  }
}
