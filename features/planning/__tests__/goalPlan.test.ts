import { describe, it, expect } from 'vitest'
import type { GoalItem, GoalRow } from '@/lib/planning'
import { goalPlan, goalsWithoutPlan, lineAction, lineActionLabel, lineState, monthPlan, percentText } from '../goalPlan'

const line = (over: Partial<GoalItem>): GoalItem => ({ name: 'x', type: 'bank', amount: 5_000_000, isRecurring: true, ...over })
const goal = (items: GoalItem[], contributed: number, over: Partial<GoalRow> = {}): GoalRow => ({
  goalId: 'g', goalName: 'Mua nhà', isUnallocated: false, items, contributed,
  totalAllocated: items.reduce((s, i) => s + (i.skipped ? 0 : i.amount), 0), ...over,
})
const vesaf = line({ type: 'fund', amount: 3_000_000, contributed: 3_000_000 })

describe('goalPlan', () => {
  it('reads the house example: 8M planned, 3M in, 5M missing, 37,5%', () => {
    const g = goalPlan(goal([vesaf, line({ contributed: 0 })], 3_000_000))
    expect(g).toMatchObject({ planned: 8_000_000, contributed: 3_000_000, missing: 5_000_000, beyond: 0, status: 'partial' })
    expect(percentText(g.pct, true)).toBe('37,5%')
  })

  it('does not let money beyond one line cover another', () => {
    const g = goalPlan(goal([line({ ...vesaf, contributed: 9_000_000 }), line({ contributed: 0 })], 9_000_000))
    expect(g).toMatchObject({ missing: 5_000_000, beyond: 6_000_000, status: 'partial' })
    expect(percentText(g.pct, true)).toBe('37,5%')
  })

  it('tells a met plan from one gone beyond, and one not started', () => {
    expect(goalPlan(goal([vesaf], 3_000_000)).status).toBe('full')
    expect(goalPlan(goal([vesaf], 4_000_000))).toMatchObject({ status: 'over', beyond: 1_000_000 })
    expect(goalPlan(goal([line({})], 0)).status).toBe('none')
    expect(goalPlan(goal([line({})], 0), true).status).toBe('upcoming')
  })

  it('misses nothing in a month skipped or paused, and counts a deposit parked instead as done', () => {
    expect(goalPlan(goal([line({ skipped: true, amount: 0 })], 0))).toMatchObject({ missing: 0, status: 'skipped' })
    expect(goalPlan(goal([line({ skipped: true, amount: 0, off: 'paused' })], 0)).status).toBe('paused')
    expect(goalPlan(goal([line({ parkedIn: { transactionId: 't', name: null, amount: 5_000_000 } })], 5_000_000))).toMatchObject({ missing: 0, beyond: 0, status: 'full' })
  })

  it('adds the month up from its goals', () => {
    const m = monthPlan([goalPlan(goal([vesaf, line({})], 3_000_000)), goalPlan(goal([line({ amount: 7_000_000, contributed: 7_000_000 })], 7_000_000))])
    expect(m).toMatchObject({ planned: 15_000_000, contributed: 10_000_000, missing: 5_000_000 })
    expect(monthPlan([])).toMatchObject({ planned: 0, missing: 0, pct: 0 })
  })
})

describe('a line', () => {
  it('of 2.334.488 with 1.000.000 in is at 42,8% and misses 1.334.488', () => {
    const s = lineState(line({ amount: 2_334_488, contributed: 1_000_000 }))
    expect(s).toMatchObject({ status: 'partial', missing: 1_334_488, planned: 2_334_488 })
    expect(percentText(s.pct, true)).toBe('42,8%')
  })

  it('offers one next step per status', () => {
    const next = (i: Partial<GoalItem>) => lineActionLabel(lineAction(lineState(line(i)).status), line(i), true)
    expect(next({})).toBe('Ghi nhận đã gửi')
    expect(next({ type: 'fund' })).toBe('Ghi nhận đã mua')
    expect(next({ contributed: 1 })).toBe('Ghi nhận phần còn thiếu')
    expect(next({ contributed: 5_000_000 })).toBe('Xem giao dịch')
    expect(next({ contributed: 6_000_000 })).toBe('Xem giao dịch')
    expect(next({ skipped: true, amount: 0 })).toBe('Khôi phục kế hoạch tháng')
    expect(next({ skipped: true, amount: 0, off: 'paused' })).toBe('Tiếp tục định kỳ')
  })
})

it('never rounds a share up to done, or down to nothing', () => {
  expect(percentText(99.99, true)).toBe('99,9%')
  expect(percentText(0.01, false)).toBe('0.1%')
  expect(percentText(100, true)).toBe('100%')
  expect(percentText(0, true)).toBe('0%')
})

it('lists the goals with nothing planned and nothing in', () => {
  expect(goalsWithoutPlan([{ goal_id: 'g', goal_name: 'A' }, { goal_id: 'h', goal_name: 'B' }], [goal([vesaf], 0)])).toEqual([{ goal_id: 'h', goal_name: 'B' }])
})
