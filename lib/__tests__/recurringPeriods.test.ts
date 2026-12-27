import { describe, it, expect } from 'vitest'
import { amountInMonth, comingAmount, offKindIn, plannedUntil, startsIn } from '../recurringPeriods'

describe('a recurring plan over time', () => {
  // 5M until 11/2026, 6M from 12/2026, 7M from 03/2027 (today's amount).
  const history = [{ until_month: '2027-03-01', amount_vnd: 6_000_000 }, { until_month: '2026-12-01', amount_vnd: 5_000_000 }]

  it.each([['2026-01', 5_000_000], ['2026-11', 5_000_000], ['2026-12', 6_000_000], ['2027-02', 6_000_000], ['2027-03', 7_000_000], ['2030-01', 7_000_000]])(
    'gives %s the amount of that time', (ym, amount) => expect(amountInMonth(history, 7_000_000, ym)).toBe(amount))

  it('says what comes next, and nothing when nothing does', () => {
    expect(comingAmount(history, 7_000_000, '2026-11')).toEqual({ from: '2026-12', amount: 6_000_000 })
    expect(comingAmount(history, 7_000_000, '2026-12')).toEqual({ from: '2027-03', amount: 7_000_000 })
    expect(comingAmount(history, 7_000_000, '2027-03')).toBeNull()
  })

  it('knows the months it is off in', () => {
    const periods = [
      { kind: 'not_started' as const, from_month: null, to_month: '2026-03-01' },
      { kind: 'paused' as const, from_month: '2026-06-01', to_month: '2026-08-01' },
      { kind: 'ended' as const, from_month: '2027-01-01', to_month: null },
    ]
    expect(['2026-02', '2026-03', '2026-06', '2026-07', '2026-08', '2026-12', '2027-01'].map((m) => offKindIn(periods, m)))
      .toEqual(['not_started', null, 'paused', 'paused', null, null, 'ended'])
    expect(plannedUntil(periods)).toBe('2026-12')
    expect(startsIn(periods)).toBe('2026-03')
    expect(plannedUntil(periods.slice(0, 2))).toBeNull()
  })
})
