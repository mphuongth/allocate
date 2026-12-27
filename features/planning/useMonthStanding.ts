'use client'

import { useEffect, useMemo, useState } from 'react'
import { businessYearMonth } from '@/lib/dates'
import { derivePlanning } from './derivePlanning'
import { planDataFrom, type PlanData } from './planData'

/**
 * How this month's plan stands, for the dashboard: worked out by the plan page's
 * own derivation, from a read that writes nothing. `undefined` until known or when
 * it could not be read, `null` when the month has no plan.
 */
export function useMonthStanding(refreshKey: number | string, isVI: boolean, challengeSavedVnd: number) {
  const { year, month } = businessYearMonth()
  const [data, setData] = useState<PlanData | null | undefined>(undefined)

  useEffect(() => {
    let current = true
    fetch(`/api/v1/monthly-plans?month=${month}&year=${year}&full=true&readonly=true`, { cache: 'no-store' })
      .then(async (r) => (r.status === 404 ? null : r.ok ? planDataFrom(await r.json()) : undefined))
      .then((v) => { if (current) setData(v) })
      .catch(() => { if (current) setData(undefined) })
    return () => { current = false }
  }, [month, year, refreshKey])

  return useMemo(() => {
    if (!data) return data
    const { remaining, byGoal } = derivePlanning({
      ...data, isVI, ym: `${year}-${String(month).padStart(2, '0')}`, challengeSavedVnd,
    })
    return { remaining, byGoal }
  }, [data, isVI, year, month, challengeSavedVnd])
}
