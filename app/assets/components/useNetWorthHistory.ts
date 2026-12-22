'use client'

import { useEffect, useState } from 'react'
import { fetchNetWorthHistory, type ChartPoint, type TimeRange } from './netWorthHistory'

const NO_POINTS: ChartPoint[] = []

/**
 * The net-worth chart's points for a range, and whether the answer for exactly
 * that range and refresh is still on its way (#832).
 *
 * `loading` is derived by comparing what was asked with what was answered, so it
 * is already true on the render that asks. A refetch of the same range keeps the
 * points it has; a new range starts empty rather than show another range's line.
 */
export function useNetWorthHistory(range: TimeRange, refreshKey: number): { history: ChartPoint[]; loading: boolean } {
  const [answer, setAnswer] = useState<{ range: TimeRange; refreshKey: number; points: ChartPoint[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchNetWorthHistory(range).then((points) => { if (!cancelled) setAnswer({ range, refreshKey, points }) })
    return () => { cancelled = true }
  }, [range, refreshKey])

  const sameRange = answer?.range === range
  return {
    history: sameRange ? answer.points : NO_POINTS,
    loading: !sameRange || answer.refreshKey !== refreshKey,
  }
}
