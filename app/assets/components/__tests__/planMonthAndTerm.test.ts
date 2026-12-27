import { describe, expect, it } from 'vitest'
import { otherPlanYm } from '@/lib/planPeriod'
import { depositTerm } from '../addTransactionModel'

describe('otherPlanYm', () => {
  it('names the plan month only when it is not the month of the day', () => {
    expect(otherPlanYm({ plan_month: '2026-12-01', investment_date: '2027-01-03' })).toBe('2026-12')
    expect(otherPlanYm({ plan_month: '2026-12-01', investment_date: '2026-12-31' })).toBe('')
    expect(otherPlanYm({ plan_month: null, investment_date: '2026-12-31' })).toBe('')
  })
})

describe('depositTerm', () => {
  it('counts whole months, else days', () => {
    expect(depositTerm('2026-12-27', '2027-12-27')).toEqual({ unit: 'months', n: 12 })
    expect(depositTerm('2026-12-20', '2027-12-27')).toEqual({ unit: 'days', n: 372 })
    expect(depositTerm('2026-12-27', '2026-12-20')).toBeNull()
    expect(depositTerm('2026-12-27', '')).toBeNull()
  })
})
