// How a goal's progress is written, the same on every screen and in the report.

/**
 * "99,6%" — one decimal when it says something, and 100% only once the target is
 * really reached: 149.3m of 150m used to round up to "100%". Likewise a goal with
 * something in it never reads 0%.
 */
export function fmtProgressPct(pct: number | null | undefined, isVi: boolean): string {
  if (pct == null || !Number.isFinite(pct) || pct <= 0) return '0%'
  if (pct >= 100) return '100%'
  const shown = Math.min(99.9, Math.max(0.1, Math.round(pct * 10) / 10))
  return `${shown.toLocaleString(isVi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })}%`
}

/** VND past the target; 0 while short of it or when there is no target. */
export function goalExcess(progressValue: number, targetAmount: number | null | undefined): number {
  return targetAmount && targetAmount > 0 ? Math.max(0, Math.round(progressValue - targetAmount)) : 0
}
