import { describe, expect, it } from 'vitest'
import type { GoalRow } from '@/lib/planning'
import { adjustableLines, adjustmentOf, spreadCut, type AdjustLine } from '../adjustModel'

const goal = (items: GoalRow['items']): GoalRow => ({ goalId: 'g', goalName: 'Mua nhà', totalAllocated: 0, contributed: 0, isUnallocated: false, items })
const byGoal = [goal([
  { name: 'TCB', type: 'bank', amount: 5_000_000, baseAmount: 5_000_000, isRecurring: true, recurringId: 'r1', contributed: 1_000_000 },
  { name: 'VESAF', type: 'fund', amount: 3_000_000, isFundDca: true, fundId: 'f1' },
  { name: 'Skipped', type: 'fund', amount: 0, isFundDca: true, fundId: 'f2', skipped: true },
  { name: 'Loose deposit', type: 'bank', amount: 0 },
])]
const other = [{ id: 'o1', plan_id: 'p', description: 'Quà', amount_vnd: 700_000, created_at: '' }]
const lines = adjustableLines(byGoal, other)

describe('adjustableLines', () => {
  it('offers savings, DCA and one-offs still planned', () => {
    expect(lines.map((l) => [l.key, l.amount, l.contributed])).toEqual([['rec:r1', 5_000_000, 1_000_000], ['dca:f1', 3_000_000, 0], ['other:o1', 700_000, 0]])
  })
})

describe('adjustmentOf', () => {
  it('balances the month once the missing amount is taken off a line', () => {
    // Income 58M, allocated 60.7M.
    const a = adjustmentOf(lines, { 'dca:f1': '300000' }, 'month', -2_700_000)
    expect(a).toMatchObject({ remainingAfter: 0, errors: {} })
    expect(a.changes.map((c) => [c.line.key, c.amount])).toEqual([['dca:f1', 300_000]])
  })
  it('has nothing to change while nothing differs', () => {
    expect(adjustmentOf(lines, { 'dca:f1': '3000000' }, 'month', -1)).toEqual({ changes: [], errors: {}, remainingAfter: -1 })
  })
  it('refuses to plan less than what is already in, and to stop a recurring plan for good', () => {
    expect(adjustmentOf(lines, { 'rec:r1': '900000' }, 'month', 0).errors).toEqual({ 'rec:r1': 'below_contributed' })
    expect(adjustmentOf(lines, { 'dca:f1': '', 'other:o1': '0' }, 'from', 0).errors).toEqual({ 'dca:f1': 'zero_recurring' })
    expect(adjustmentOf(lines, { 'dca:f1': '' }, 'month', 0).errors).toEqual({})
  })
})

describe('spreadCut', () => {
  const l = (key: string, amount: number, contributed = 0): AdjustLine => ({ key, kind: 'rec', id: key, name: key, goalName: null, amount, base: amount, contributed })

  it('takes exactly the cut, by what each line can give', () => {
    const lines = [l('a', 5_000_000), l('b', 3_000_000, 2_000_000), l('c', 1_000_000, 1_000_000)]
    const after = spreadCut(lines, {}, 2_665_512, false)!
    expect(lines.reduce((s, x) => s + x.amount - after[x.key], 0)).toBe(2_665_512)
    expect(after.c).toBe(1_000_000)
    expect(after.b).toBeGreaterThanOrEqual(2_000_000)
    expect(after.a).toBeLessThan(5_000_000)
  })

  it('starts from what is typed already', () => {
    expect(spreadCut([l('a', 5), l('b', 5)], { a: 1 }, 6, false)).toEqual({ a: 0, b: 0 })
  })

  it('refuses a cut the group cannot give, or one that would end a recurring plan', () => {
    expect(spreadCut([l('a', 5, 3)], {}, 3, false)).toBeNull()
    expect(spreadCut([l('a', 5)], {}, 5, true)).toBeNull()
    expect(spreadCut([l('a', 5)], {}, 5, false)).toEqual({ a: 0 })
  })
})
