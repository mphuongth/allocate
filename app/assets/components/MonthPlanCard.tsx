'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { CalendarDays, ChevronRight } from 'lucide-react'
import { businessYearMonth } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import { planIncome } from '@/features/planning/planModel'

/**
 * This month's income in the plan; null without one, undefined while not known.
 * It asks for the plan row only. The full plan would also create the month's
 * planned DCA buys, and looking at the dashboard must not write anything.
 */
export function useMonthIncome(refreshKey?: number | string): number | null | undefined {
  const { year, month } = businessYearMonth()
  // undefined: not known, or it could not be read — then nothing is claimed.
  const [salary, setSalary] = useState<number | null | undefined>(undefined)

  useEffect(() => {
    let current = true
    fetch(`/api/v1/monthly-plans?month=${month}&year=${year}`)
      .then(async (r) => {
        if (r.status === 404) return null
        if (!r.ok) return undefined
        const plan = await r.json()
        const income = Number(plan?.salary_vnd)
        return Number.isFinite(income) ? planIncome({ ...plan, salary_vnd: income }).available : undefined
      })
      .then((v) => { if (current) setSalary(v) })
      .catch(() => {})
    return () => { current = false }
  }, [month, year, refreshKey])
  return salary
}

/** This month's plan on the phone dashboard: whether there is one, and the way to it. */
export default function MonthPlanCard({ refreshKey }: { refreshKey?: number | string }) {
  const { year, month } = businessYearMonth()
  return <MonthPlanLink salary={useMonthIncome(refreshKey)} year={year} month={month} />
}

export function MonthPlanLink({ salary, year, month }: { salary: number | null | undefined; year: number; month: number }) {
  const t = useTranslations('dashboard')
  if (salary === undefined) return null
  return (
    <Link
      href="/planning"
      data-testid="month-plan-card"
      className="cn-card"
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, minHeight: 44, color: 'inherit', textDecoration: 'none' }}
    >
      <span style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0, background: 'var(--c-navy-tint)', color: 'var(--c-navy)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CalendarDays size={17} strokeWidth={1.9} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{t('monthPlanTitle', { month: `${String(month).padStart(2, '0')}/${year}` })}</span>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>
          {salary === null ? t('monthPlanNone') : t('monthPlanIncome', { amount: fmt(salary) })}
        </span>
      </span>
      <ChevronRight size={18} color="var(--c-muted-2)" style={{ flexShrink: 0 }} />
    </Link>
  )
}
