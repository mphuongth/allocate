import { describe, expect, it } from 'vitest'
import { bucketOf, moneyFlows, profitOf, type CycleRow, type FlowRow } from '../profit'

const row = (o: Partial<FlowRow> & { transaction_id: string; amount_vnd: number }): FlowRow => ({
  goal_id: 'g', asset_type: 'gold', fund_id: null, transaction_type: 'investment', parent_transaction_id: null, units: null,
  held_for_merge: false, consumed_by_inv_id: null, merge_target_goal_id: null, moved_to_fund_tx_id: null, ...o,
})
const out = (id: string, parent: string, amount: number, o: Partial<FlowRow> = {}) =>
  row({ transaction_id: id, transaction_type: 'withdrawal', parent_transaction_id: parent, amount_vnd: amount, ...o })
const cycle = (id: string, live: string, amount: number, earned: number | null, at = '2026-01-01', principalOut = 0): CycleRow & { principalOut: number } =>
  ({ transaction_id: id, renewed_from_transaction_id: live, amount_vnd: amount, interest_earned_vnd: earned, created_at: at, principalOut })

/** The figures for everything, or for one goal, given what is still held. */
function figures(rows: FlowRow[], held: Record<string, { cost: number; value: number }>, goalId?: string | null, cycles: ReturnType<typeof cycle>[] = []) {
  const flows = moneyFlows(rows, cycles, (id) => cycles.find((c) => c.transaction_id === id)?.principalOut ?? 0)
  const inScope = [...flows.holdings].filter(([, h]) => goalId === undefined || h.goalId === goalId).map(([k]) => held[k]).filter(Boolean)
  const sum = (f: 'cost' | 'value') => inScope.reduce((s, h) => s + h[f], 0)
  return profitOf(flows, { cost: sum('cost'), value: sum('value') }, goalId)
}

describe('money put in, cost held, profit made and profit on paper', () => {
  const gold = row({ transaction_id: 'gold', amount_vnd: 42_000_000 }) // 5 chỉ at 8.4M

  it('an asset bought and gone up has only profit on paper', () => {
    expect(figures([gold], { gold: { cost: 42_000_000, value: 49_250_000 } })).toEqual({
      contributed: 42_000_000, withdrawn: 0, costHeld: 42_000_000, realized: 0, unrealized: 7_250_000, total: 7_250_000, percentage: (7_250_000 / 42_000_000) * 100,
    })
  })

  it('selling part and moving the money to a bank keeps the profit and adds no capital', () => {
    const p = figures([gold, row({ transaction_id: 'bank', asset_type: 'bank', amount_vnd: 9_850_000 }), out('s', 'gold', 9_850_000, { moved_to_fund_tx_id: 'bank' })],
      { gold: { cost: 33_600_000, value: 39_400_000 }, bank: { cost: 9_850_000, value: 9_850_000 } })
    expect(p).toMatchObject({ contributed: 42_000_000, withdrawn: 0, costHeld: 43_450_000, realized: 1_450_000, unrealized: 5_800_000, total: 7_250_000 })
  })

  it('selling part at a loss keeps the loss', () => {
    const p = figures([gold, out('s', 'gold', 8_000_000)], { gold: { cost: 33_600_000, value: 32_000_000 } })
    expect(p).toMatchObject({ realized: -400_000, unrealized: -1_600_000, total: -2_000_000, withdrawn: 8_000_000 })
  })

  it('selling everything and taking the money out leaves the profit made', () => {
    expect(figures([gold, out('s', 'gold', 50_000_000)], {})).toMatchObject({ contributed: 42_000_000, withdrawn: 50_000_000, costHeld: 0, unrealized: 0, realized: 8_000_000, total: 8_000_000 })
  })

  it('moving part of the money: the rest left', () => {
    const p = figures([gold, row({ transaction_id: 'bank', asset_type: 'bank', amount_vnd: 6_000_000 }), out('s', 'gold', 9_850_000, { moved_to_fund_tx_id: 'bank' })],
      { gold: { cost: 33_600_000, value: 39_400_000 }, bank: { cost: 6_000_000, value: 6_000_000 } })
    expect(p).toMatchObject({ contributed: 42_000_000, withdrawn: 3_850_000, realized: 1_450_000, total: 7_250_000 })
  })

  it('a purchase topped up beyond the sale counts only the difference as new', () => {
    const p = figures([gold, row({ transaction_id: 'bank', asset_type: 'bank', amount_vnd: 10_000_000 }), out('s', 'gold', 9_850_000, { moved_to_fund_tx_id: 'bank' })],
      { gold: { cost: 33_600_000, value: 39_400_000 }, bank: { cost: 10_000_000, value: 10_000_000 } })
    expect(p).toMatchObject({ contributed: 42_150_000, withdrawn: 0, realized: 1_450_000 })
  })

  it('moved to another goal: it leaves one and enters the other, and is not new overall', () => {
    const rows = [gold, row({ transaction_id: 'bank', goal_id: 'h', asset_type: 'bank', amount_vnd: 9_850_000 }), out('s', 'gold', 9_850_000, { moved_to_fund_tx_id: 'bank' })]
    const held = { gold: { cost: 33_600_000, value: 39_400_000 }, bank: { cost: 9_850_000, value: 9_850_000 } }
    expect(figures(rows, held, 'g')).toMatchObject({ contributed: 42_000_000, withdrawn: 9_850_000, realized: 1_450_000, total: 7_250_000 })
    expect(figures(rows, held, 'h')).toMatchObject({ contributed: 9_850_000, withdrawn: 0, realized: 0, total: 0 })
    expect(figures(rows, held)).toMatchObject({ contributed: 42_000_000, withdrawn: 0, total: 7_250_000 })
  })

  it('a fund counts by goal and fund, sold out or not; fees are in the amounts, so once', () => {
    const buy = (id: string, amount: number, goal: string | null = null) => row({ transaction_id: id, goal_id: goal, asset_type: 'fund', fund_id: 'f', units: 10, amount_vnd: amount })
    const sell = out('s', '', 1_190_000, { goal_id: null, asset_type: 'fund', fund_id: 'f', parent_transaction_id: null })
    expect(bucketOf(buy('a', 1))).toBe('unallocated::f')
    // Bought for 1,010,000 with the fee; sold for 1,200,000 less 10,000 in fee and tax.
    expect(figures([buy('a', 1_010_000), sell], {}, null)).toMatchObject({ realized: 180_000, total: 180_000, unrealized: 0 })
    // An old sale recorded against the purchase itself draws on the same holding.
    expect(figures([buy('a', 1_010_000), out('s', 'a', 1_190_000, { goal_id: null, asset_type: 'fund' })], {}, null).realized).toBe(180_000)
    // A sale from a goal holding none of the fund took nothing out of any figure.
    expect(figures([buy('a', 1_000_000, 'g'), sell], { 'g::f': { cost: 1_000_000, value: 1_000_000 } }).total).toBe(0)
  })

  it('a planned purchase is no money, and a sale that names one is not matched to it', () => {
    const p = figures([gold, row({ transaction_id: 'dca', asset_type: 'fund', fund_id: 'f', amount_vnd: 5_000_000 }), out('s', 'gold', 9_850_000, { moved_to_fund_tx_id: 'dca' })],
      { gold: { cost: 33_600_000, value: 39_400_000 } })
    expect(p).toMatchObject({ contributed: 42_000_000, withdrawn: 9_850_000 })
  })
})

describe('deposits', () => {
  const live = (amount: number, o: Partial<FlowRow> = {}) => row({ transaction_id: 'd', asset_type: 'bank', amount_vnd: amount, ...o })

  it('settled: the interest is profit made', () => {
    expect(figures([live(100), out('w', 'd', 106)], {})).toMatchObject({ contributed: 100, withdrawn: 106, realized: 6 })
  })

  it('interest rolled in at a renewal stays in the deposit until it is taken out', () => {
    const cycles = [cycle('c1', 'd', 100, 6)]
    expect(figures([live(106)], { d: { cost: 100, value: 107 } }, undefined, cycles)).toMatchObject({ contributed: 100, realized: 0, unrealized: 7 })
    expect(figures([live(106), out('w', 'd', 108)], {}, undefined, cycles)).toMatchObject({ contributed: 100, realized: 8, unrealized: 0 })
  })

  it('interest paid out, money added and principal taken at a renewal', () => {
    expect(figures([live(100)], { d: { cost: 100, value: 100 } }, undefined, [cycle('c1', 'd', 100, 6)])).toMatchObject({ contributed: 100, withdrawn: 6, realized: 6 })
    expect(figures([live(126)], { d: { cost: 120, value: 126 } }, undefined, [cycle('c1', 'd', 100, 6)])).toMatchObject({ contributed: 120, realized: 0, unrealized: 6 })
    // Half the principal was withdrawn during the first cycle, then renewed as is.
    expect(figures([live(50), out('w', 'c1', 51)], { d: { cost: 50, value: 50 } }, undefined, [cycle('c1', 'd', 100, 0, '2026-01-01', 50)])).toMatchObject({ contributed: 100, withdrawn: 51, realized: 1 })
  })

  it('a book collapsed into one deposit is its top-ups, then further renewals', () => {
    const cycles = [cycle('c3', 'd', 160, 10, '2026-06-01'), cycle('c1', 'd', 100, 6), cycle('c2', 'd', 50, 4)]
    expect(figures([live(170)], { d: { cost: 160, value: 170 } }, undefined, cycles)).toMatchObject({ contributed: 150, withdrawn: 0, realized: 10, unrealized: 10 })
  })

  it('counts the cycles whose interest was never recorded: their growth reads as money put in', () => {
    const flows = moneyFlows([live(106)], [cycle('c1', 'd', 100, null)], () => 0)
    expect(flows.unknownInterest).toBe(1)
    expect(profitOf(flows, { cost: 106, value: 106 })).toMatchObject({ contributed: 106, total: 0 })
  })

  it('money waiting to merge has not left, and is not new when it is folded in', () => {
    const a = row({ transaction_id: 'a', asset_type: 'bank', amount_vnd: 50 })
    const waiting = [live(100), a, out('w', 'a', 53, { held_for_merge: true, merge_target_goal_id: 'g' })]
    const flows = moneyFlows(waiting, [], () => 0)
    expect(profitOf(flows, { cost: 153, value: 153 })).toMatchObject({ contributed: 150, withdrawn: 0, realized: 3 })
    expect(profitOf(flows, { cost: 153, value: 153 }, 'g')).toMatchObject({ contributed: 150, withdrawn: 0, realized: 3 })

    const merged = [live(159), a, out('w', 'a', 53, { held_for_merge: true, merge_target_goal_id: 'g', consumed_by_inv_id: 'd' })]
    expect(figures(merged, { d: { cost: 153, value: 159 } }, undefined, [cycle('c1', 'd', 100, 6)])).toMatchObject({ contributed: 150, withdrawn: 0, realized: 3, unrealized: 6 })
    // Folded in while part was taken out: only the net is known, the profit is the same.
    expect(figures([live(140), ...merged.slice(1)], { d: { cost: 140, value: 140 } }, undefined, [cycle('c1', 'd', 100, 6)])).toMatchObject({ contributed: 131, withdrawn: 0, total: 9 })
  })

  it('a balance counted without a deposit is money put in', () => {
    const flows = moneyFlows([], [], () => 0, [{ goalId: 'g', amount: 5 }, { goalId: null, amount: 2 }])
    expect(profitOf(flows, { cost: 7, value: 7 })).toMatchObject({ contributed: 7, total: 0, percentage: 0 })
    expect(profitOf(flows, { cost: 5, value: 5 }, 'g')).toMatchObject({ contributed: 5, total: 0 })
    expect(profitOf(moneyFlows([], [], () => 0), { cost: 0, value: 0 }).percentage).toBe(0)
  })
})
