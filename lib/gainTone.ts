// Whether a percentage prints as 0.00% — the one question fmtPct's sign and the
// colour of a profit/loss figure both have to answer the same way (#833).
export const isZeroPct = (pct: number) => Number(pct.toFixed(2)) === 0

// Text and chip colours for a profit/loss percentage. One that rounds to zero is
// neutral: a loss too small to print used to read "-0.00%" in red.
export function gainTone(pct: number): { color: string; background: string } {
  if (isZeroPct(pct)) return { color: 'var(--c-muted)', background: 'var(--c-card-2)' }
  return pct > 0
    ? { color: 'var(--c-pos)', background: 'var(--c-pos-tint)' }
    : { color: 'var(--c-neg)', background: 'var(--c-neg-tint)' }
}
