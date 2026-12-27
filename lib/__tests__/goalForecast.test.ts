import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { goalOutlook, plannedLinesByGoal, plannedMonthly, type PlannedLine } from '../goalForecast'

const line = (amount: number): PlannedLine => ({ name: 'x', amount, kind: 'bank', until: null })
const house = { targetAmount: 2_000_000_000, targetDate: '2031-12', currentValue: 616_201_870, plannedLines: [line(3_000_000), line(5_000_000)] }

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-26T05:00:00Z')) })
afterEach(() => vi.useRealTimers())

describe('plannedLinesByGoal', () => {
  const funds = [
    { name: 'Quỹ VESAF', code: 'VESAF', is_dca: true, dca_monthly_amount_vnd: 3_000_000, dca_goal_id: 'g' },
    { name: 'Off', code: 'OFF', is_dca: false, dca_monthly_amount_vnd: 9_000_000, dca_goal_id: 'g' },
    { name: 'Loose', code: 'L', is_dca: true, dca_monthly_amount_vnd: 1_000_000, dca_goal_id: null },
  ]
  it('adds the DCA of a fund and the recurring savings in force', () => {
    const lines = plannedLinesByGoal(funds, [
      { name: 'TCB', goal_id: 'g', amount_vnd: 5_000_000, effective_from: '2026-01-01', effective_to: '2027-06-01' },
      { name: 'Later', goal_id: 'g', amount_vnd: 7_000_000, effective_from: '2027-01-01' },
      { name: 'Ended', goal_id: 'g', amount_vnd: 7_000_000, effective_to: '2026-11-01' },
    ], '2026-12').get('g')!
    expect(lines.map((l) => [l.name, l.amount, l.until])).toEqual([['VESAF', 3_000_000, null], ['TCB', 5_000_000, '2027-06']])
    expect(plannedMonthly(lines)).toBe(8_000_000)
  })
})

describe('goalOutlook', () => {
  it('works out the house example: 8M a month reaches 1.096 of 2 billion', () => {
    const o = goalOutlook(house)!
    expect(o).toMatchObject({ status: 'behind', monthly: 8_000_000, monthsLeft: 60, projected: 1_096_201_870, difference: -903_798_130 })
    expect(Math.round(o.neededPerMonth)).toBe(23_063_302)
  })
  it.each([[24_000_000, 'on_track'], [21_000_000, 'at_risk'], [15_000_000, 'behind'], [0, 'behind']])('%d a month is %s', (m, status) => {
    expect(goalOutlook({ ...house, plannedLines: [line(m)] })!.status).toBe(status)
  })
  it('puts the line between at risk and behind at 90% of the target', () => {
    const g = { targetAmount: 1000, targetDate: '2027-01', currentValue: 0 }
    expect(goalOutlook({ ...g, plannedLines: [line(900)] })!.status).toBe('at_risk')
    expect(goalOutlook({ ...g, plannedLines: [line(899)] })!.status).toBe('behind')
  })
  it('gives no status without a deadline, a target or a known plan', () => {
    expect(goalOutlook({ ...house, targetDate: null })).toBeNull()
    expect(goalOutlook({ ...house, targetAmount: null })).toBeNull()
    expect(goalOutlook({ ...house, plannedLines: undefined })).toBeNull()
  })
  it('is reached whatever the deadline, and behind once the deadline is past', () => {
    expect(goalOutlook({ ...house, targetDate: null, currentValue: 2_000_000_000 })!.status).toBe('reached')
    expect(goalOutlook({ ...house, targetDate: '2026-11' })).toMatchObject({ status: 'behind', monthsLeft: 0, projected: 616_201_870 })
  })
  it('gives no status when only money already withdrawn fills the bar', () => {
    expect(goalOutlook({ ...house, progressValue: 2_000_000_000 })).toBeNull()
  })
  it('starts from nothing without dividing by it', () => {
    expect(goalOutlook({ ...house, currentValue: 0, plannedLines: [] })).toMatchObject({ status: 'behind', projected: 0 })
  })
})

describe('plannedLinesByGoal over time', () => {
  const funds = [{ id: 'f', name: 'VESAF', is_dca: true, dca_monthly_amount_vnd: 4, dca_goal_id: 'g' }]
  const recurring = [{ saving_id: 's', name: 'TCB', goal_id: 'g', amount_vnd: 6 }]
  it('counts the amount in force this month and leaves out what is paused', () => {
    const history = [{ saving_id: 's', until_month: '2027-01-01', amount_vnd: 5 }]
    const off = [{ fund_id: 'f', kind: 'paused' as const, from_month: '2027-01-01', to_month: null }]
    expect(plannedLinesByGoal(funds, recurring, '2026-12', { history, off }).get('g')).toEqual([
      { name: 'VESAF', amount: 4, kind: 'fund', until: '2026-12' }, { name: 'TCB', amount: 5, kind: 'bank', until: null },
    ])
    expect(plannedLinesByGoal(funds, recurring, '2027-01', { history, off }).get('g')).toEqual([{ name: 'TCB', amount: 6, kind: 'bank', until: null }])
  })
})
