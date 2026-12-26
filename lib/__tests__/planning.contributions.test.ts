// Planned, actual and what is left are three numbers: recording money never
// rewrites the plan, and what counts is what was linked to that very line.
import { describe, it, expect } from 'vitest'
import { buildByGoal, contributionProgress, type DcaPlanLine, type GoalInvestment, type ResolvedSaving } from '../planning'

const M = 1_000_000
const goals = new Map([['house', 'Mua nhà'], ['car', 'Mua xe']])
const plan: DcaPlanLine = { fund_id: 'vesaf', goal_id: 'house', amount_vnd: 3 * M, funds: { name: 'VESAF' } }
const buy = (amount: number, over: Partial<GoalInvestment> = {}): GoalInvestment =>
  ({ goal_id: 'house', fund_id: 'vesaf', amount_vnd: amount, units: amount / 30000, transaction_id: `t${amount}`, ...over })
const pending = buy(3 * M, { units: null, is_dca_seeded: true, transaction_id: 'pending' })
const dca = (investments: GoalInvestment[], plans = [plan]) => {
  const rows = buildByGoal(investments, [], [], goals, undefined, undefined, plans)
  const house = rows.find((r) => r.goalId === 'house')!
  return { rows, house, line: house.items.find((i) => i.fundId === 'vesaf')! }
}

describe('contributionProgress', () => {
  it.each([
    [3 * M, 0, 'none', 3 * M, 0, 0],
    [3 * M, 2 * M, 'partial', 1 * M, 0, 66.7],
    [3 * M, 3 * M, 'full', 0, 0, 100],
    [3 * M, 4 * M, 'over', 0, 1 * M, 100],
  ])('%i planned, %i in: %s', (planned, actual, status, remaining, over, pct) => {
    const p = contributionProgress(planned, actual)
    expect(p).toMatchObject({ status, remaining, over })
    expect(p.pct).toBeCloseTo(pct, 1)
  })
})

describe('a fund DCA line', () => {
  it('keeps its planned amount when less is bought', () => {
    const { house, line } = dca([buy(2 * M, { is_dca_seeded: true })])
    expect(line).toMatchObject({ amount: 3 * M, contributed: 2 * M, recorded: false })
    expect(house).toMatchObject({ totalAllocated: 3 * M, contributed: 2 * M })
  })

  it('adds a top-up to the first purchase', () => {
    const { house, line } = dca([buy(2 * M, { is_dca_seeded: true }), buy(1 * M)])
    expect(line).toMatchObject({ amount: 3 * M, contributed: 3 * M, recorded: true })
    expect(house.contributed).toBe(3 * M)
    expect(house.items).toHaveLength(1)
  })

  it('waits on its pending row until something is bought', () => {
    expect(dca([pending]).line).toMatchObject({ amount: 3 * M, contributed: 0, recorded: false, transactionId: 'pending' })
  })

  it('still counts the top-up when the first purchase is deleted', () => {
    const { line } = dca([buy(1 * M)])
    expect(line).toMatchObject({ amount: 3 * M, contributed: 1 * M })
    expect(line.transactionId).toBeUndefined()
  })

  it('does not count a purchase of another fund, or for another goal', () => {
    const { rows, line } = dca([buy(2 * M, { fund_id: 'dcds' }), buy(2 * M, { goal_id: 'car' })])
    expect(line.contributed).toBe(0)
    expect(rows.find((r) => r.goalId === 'car')!.contributed).toBe(2 * M)
  })

  it('follows its purchase when the whole holding was moved to another goal', () => {
    const rows = buildByGoal([buy(2 * M, { is_dca_seeded: true, goal_id: 'car' })], [], [], goals, undefined, undefined, [plan])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ goalId: 'car', totalAllocated: 3 * M, contributed: 2 * M })
  })

  it('says when the month has an amount of its own', () => {
    expect(dca([buy(2 * M, { is_dca_seeded: true })], [{ ...plan, amount_vnd: 2 * M, is_override: true }]).line)
      .toMatchObject({ amount: 2 * M, recorded: true, overridden: true })
  })
})

describe('a recurring saving line', () => {
  const saving = { id: 's1', name: 'Quỹ nhà', goalId: 'house', goalName: 'Mua nhà', baseAmount: 3 * M, amount: 3 * M, skipped: false, overridden: false, linkedDepositTxId: null, linkLost: false, linkLostFromBook: undefined, linkLostReason: 'deleted' } as ResolvedSaving
  const dep = (id: string, amount: number, linked = true) =>
    ({ goal_id: 'house', amount_vnd: amount, transaction_id: id, recurring_saving_id: linked ? 's1' : null })
  const line = (deps: ReturnType<typeof dep>[], f?: Parameters<typeof buildByGoal>[5]) => {
    const [row] = buildByGoal([], deps, [saving], goals, undefined, f)
    return { row, item: row.items[0] }
  }

  it('counts every linked deposit, whatever its amount', () => {
    expect(line([dep('a', 2 * M)]).item).toMatchObject({ amount: 3 * M, contributed: 2 * M, recorded: false })
    const both = line([dep('a', 2 * M), dep('b', 1 * M)])
    expect(both.item).toMatchObject({ contributed: 3 * M, recorded: true })
    expect(both.row.contributed).toBe(3 * M)
  })

  it('does not count the linked deposit twice through its fulfillment', () => {
    const f = new Map([['s1', { amount: 2 * M, countedAsDeposit: false, depositTxId: 'a' }]])
    const { row, item } = line([dep('a', 2 * M), dep('b', 1 * M)], f)
    expect(item.contributed).toBe(3 * M)
    expect(row.contributed).toBe(3 * M)
  })

  it('adds a top-up to a month settled before deposits were linked', () => {
    const f = new Map([['s1', { amount: 2 * M, countedAsDeposit: true, depositTxId: null }]])
    const { row, item } = line([dep('old', 2 * M, false), dep('b', 1 * M)], f)
    expect(item).toMatchObject({ contributed: 3 * M, recorded: true })
    expect(row.contributed).toBe(3 * M)
  })

  it('follows an edited amount of the deposit that settled the month', () => {
    const f = new Map([['s1', { amount: 3 * M, countedAsDeposit: false, depositTxId: 'a' }]])
    expect(line([dep('a', 1 * M, false)], f).item).toMatchObject({ contributed: 1 * M, recorded: false })
  })

  it('still recognises an unlinked deposit of exactly the planned amount, unless one is linked', () => {
    expect(line([dep('x', 3 * M, false)]).item).toMatchObject({ contributed: 3 * M, recorded: true })
    expect(line([dep('a', 2 * M), dep('x', 3 * M, false)]).item).toMatchObject({ contributed: 2 * M })
  })
})
