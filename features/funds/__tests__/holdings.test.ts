import { describe, expect, it } from 'vitest'
import { fundHoldings } from '../holdings'
import type { DashboardData } from '@/features/dashboard/contracts'

const f = (fundId: string, quantity: number, currentValue: number, profitLoss = 0) => ({ fundId, fundName: fundId, fundType: 'equity', quantity, currentValue, profitLoss })
const data = (goals: unknown[], unallocated: unknown[] = []) => ({ goals, unallocated: { funds: unallocated } }) as unknown as DashboardData

describe('fundHoldings', () => {
  it('adds one fund up over the goals that hold it, counting each unit once', () => {
    const { total, holdings } = fundHoldings(data([
      { goalId: 'a', goalName: 'House', funds: [f('VESAF', 100, 3000, 300), f('DCDS', 10, 1000)] },
      { goalId: 'b', goalName: 'Retirement', funds: [f('VESAF', 150, 4500, -100)] },
    ], [f('VESAF', 50, 1500), f('VESAF', 0, 0)]))
    expect(total).toBe(10000)
    expect(holdings.map((h) => [h.fundId, h.units, h.value, h.share, h.profitLoss])).toEqual([['VESAF', 300, 9000, 90, 200], ['DCDS', 10, 1000, 10, 0]])
    expect(holdings[0].goals).toEqual([
      { goalId: 'b', goalName: 'Retirement', units: 150, value: 4500 },
      { goalId: 'a', goalName: 'House', units: 100, value: 3000 },
      { goalId: null, goalName: null, units: 50, value: 1500 },
    ])
  })
  it('takes what a fund’s sales have made from every goal at once', () => {
    const d = { ...data([{ goalId: 'a', goalName: 'House', funds: [f('X', 1, 10)] }]), realizedByFund: { X: 7, Gone: 3 } } as unknown as DashboardData
    expect(fundHoldings(d).holdings.map((h) => [h.fundId, h.realized])).toEqual([['X', 7]])
  })
  it('joins two rows of the same fund in one goal, and leaves out what was sold', () => {
    const { holdings } = fundHoldings(data([{ goalId: 'a', goalName: 'House', funds: [f('X', 1, 10), f('X', 2, 20), f('Y', 0, 0)] }]))
    expect(holdings).toHaveLength(1)
    expect(holdings[0].goals).toEqual([{ goalId: 'a', goalName: 'House', units: 3, value: 30 }])
  })
  it('is empty with nothing held, and does not divide by nothing', () => {
    expect(fundHoldings(data([]))).toEqual({ total: 0, holdings: [] })
    expect(fundHoldings(data([], [f('X', 1, 0)])).holdings[0].share).toBe(0)
  })
})
