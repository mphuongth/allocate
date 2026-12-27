import { describe, expect, it } from 'vitest'
import { assetChange, type ChangeRow } from '../assetChange'
import { valueNonFundHolding } from '../depositValuation'

const TODAY = '2026-07-01'
const opening = { date: '2026-01-01', createdAt: '2026-01-01T03:00:00Z' }
const row = (over: Partial<ChangeRow>): ChangeRow => ({
  transaction_id: 'a', asset_type: 'bank', transaction_type: 'investment', amount_vnd: 100_000_000, units: null, interest_rate: 6,
  investment_date: '2025-10-01', expiry_date: '2026-10-01', created_at: `${over.investment_date ?? '2025-10-01'}T05:00:00Z`,
  parent_transaction_id: null, principal_withdrawn: null, renewed_from_transaction_id: null, interest_earned_vnd: null, ...over,
})
const out = (over: Partial<ChangeRow>) => row({ transaction_id: 'w', transaction_type: 'withdrawal', parent_transaction_id: 'a', interest_rate: null, expiry_date: null, ...over })
const run = (rows: ChangeRow[], loans: Parameters<typeof assetChange>[1] = []) => assetChange(rows, loans, opening, TODAY)
const value = (r: ChangeRow, asOf: string, principalOut = 0) =>
  valueNonFundHolding(r, new Map([[r.transaction_id, { principal: principalOut, units: 0 }]]), null, new Date(asOf).getTime())?.currentValue ?? 0
const explained = (c: ReturnType<typeof run>) => c.moneyIn - c.moneyOut + c.lent + c.interest + c.lateEntries

describe('assetChange', () => {
  it('a deposit held all along moved by its interest alone', () => {
    const a = row({})
    const c = run([a])
    expect(c).toMatchObject({ moneyIn: 0, countIn: 0, moneyOut: 0, lateEntries: 0 })
    expect(explained(c)).toBeCloseTo(value(a, TODAY) - value(a, opening.date))
  })

  it('counts what was put in and taken out, and the interest a withdrawal paid', () => {
    const a = row({}), b = row({ transaction_id: 'b', investment_date: '2026-03-01' })
    const c = run([a, b, out({ investment_date: '2026-04-01', amount_vnd: 41_000_000, principal_withdrawn: 40_000_000 })])
    expect(c).toMatchObject({ moneyIn: 100_000_000, countIn: 1, moneyOut: 41_000_000, countOut: 1 })
    expect(explained(c)).toBeCloseTo(value(a, TODAY, 40_000_000) + value(b, TODAY) - value(a, opening.date))
  })

  it('leaves out what was already in the opening total, and what is only planned', () => {
    expect(explained(run([row({ asset_type: 'fund', units: 3, interest_rate: null }), row({ transaction_id: 'p', asset_type: 'fund', units: null, investment_date: '2026-05-01' }),
      out({ investment_date: '2025-12-01', amount_vnd: 5, principal_withdrawn: 5 })]))).toBe(0)
  })

  it('a sale put into something else is not new money', () => {
    const c = run([row({ asset_type: 'fund', units: 3 }), out({ asset_type: 'fund', investment_date: '2026-02-01', amount_vnd: 30 }),
      row({ transaction_id: 'g', asset_type: 'gold', units: 1, investment_date: '2026-02-01', amount_vnd: 30 })])
    expect(c.moneyIn - c.moneyOut).toBe(0)
    expect(c.interest).toBe(0)
  })

  // The link is what says so; two unlinked rows are two flows that cancel out.
  it('money moved to another tracked asset is neither put in nor taken out', () => {
    const held = row({ asset_type: 'fund', units: 3 })
    const sale = out({ asset_type: 'fund', investment_date: '2026-02-01', amount_vnd: 30, moved_to_fund_tx_id: 'g' })
    const bought = row({ transaction_id: 'g', asset_type: 'gold', units: 1, investment_date: '2026-02-01', amount_vnd: 30 })
    expect(run([held, sale, bought])).toMatchObject({ moneyIn: 0, countIn: 0, moneyOut: 0, countOut: 0 })
    // Only what was left over from the sale has gone.
    expect(run([held, sale, { ...bought, amount_vnd: 20 }])).toMatchObject({ moneyIn: 0, countIn: 0, moneyOut: 10, countOut: 1 })
    // A purchase already in the opening total still ends the sale it came from there.
    expect(run([held, { ...sale, investment_date: '2025-12-01' }, { ...bought, investment_date: '2025-12-01' }])).toMatchObject({ moneyIn: 0, moneyOut: 0, lateEntries: 0 })
  })

  const renewed = (over: Partial<ChangeRow> = {}, closed: Partial<ChangeRow> = {}) => [
    row({ amount_vnd: 103_000_000, investment_date: '2026-04-01', created_at: '2025-10-01T05:00:00Z', ...over }),
    row({ transaction_id: 's', renewed_from_transaction_id: 'a', expiry_date: '2026-04-01', interest_earned_vnd: 3_000_000, created_at: '2026-04-01T05:00:00Z', ...closed }),
  ]

  it('a renewal is not new money: only its interest counts', () => {
    const [live, closed] = renewed()
    const c = run([live, closed])
    expect(c).toMatchObject({ moneyIn: 0, countIn: 0, moneyOut: 0, countOut: 0 })
    expect(explained(c)).toBeCloseTo(value(live, TODAY) - value(closed, opening.date))
  })

  it('counts what a renewal added or paid out', () => {
    expect(run(renewed({ amount_vnd: 110_000_000 }))).toMatchObject({ moneyIn: 7_000_000, countIn: 1 })
    expect(run(renewed({ amount_vnd: 100_000_000 }))).toMatchObject({ moneyOut: 3_000_000, countOut: 1 })
    // No interest recorded: nothing says it was interest.
    expect(run(renewed({}, { interest_earned_vnd: null }))).toMatchObject({ moneyIn: 3_000_000 })
  })

  it('a renewal before the period only sets where interest starts', () => {
    const [live, closed] = renewed({ investment_date: '2025-12-01' }, { investment_date: '2025-06-01', created_at: '2025-12-01T05:00:00Z' })
    expect(explained(run([live, closed]))).toBeCloseTo(value(live, TODAY) - value(live, opening.date))
  })

  it('a renewal recorded late, from a maturity before the period', () => {
    const [live, closed] = renewed({ investment_date: '2025-12-20' }, { expiry_date: '2025-12-20' })
    const c = run([live, closed])
    expect(c).toMatchObject({ moneyIn: 0, moneyOut: 0 })
    expect(explained(c)).toBeCloseTo(value(live, TODAY) - value(closed, opening.date))
  })

  it('renewed twice in the period', () => {
    const live = row({ amount_vnd: 105_000_000, investment_date: '2026-05-01', created_at: '2025-10-01T05:00:00Z' })
    const one = row({ transaction_id: 's1', renewed_from_transaction_id: 'a', expiry_date: '2026-02-01', interest_earned_vnd: 2_000_000, created_at: '2026-02-01T05:00:00Z' })
    const two = row({ transaction_id: 's2', renewed_from_transaction_id: 'a', amount_vnd: 102_000_000, investment_date: '2026-02-01', expiry_date: '2026-05-01', interest_earned_vnd: 3_000_000, created_at: '2026-05-01T05:00:00Z' })
    const c = run([live, two, one])
    expect(c).toMatchObject({ moneyIn: 0, moneyOut: 0 })
    expect(explained(c)).toBeCloseTo(value(live, TODAY) - value(one, opening.date))
  })

  it("a book's top-ups collapsed into one deposit", () => {
    const at = '2026-04-01T05:00:00Z'
    const live = row({ amount_vnd: 154_000_000, investment_date: '2026-04-01', created_at: '2025-10-01T05:00:00Z' })
    const s1 = row({ transaction_id: 's1', renewed_from_transaction_id: 'a', expiry_date: '2026-04-01', interest_earned_vnd: 3_000_000, created_at: at })
    const s2 = row({ transaction_id: 's2', renewed_from_transaction_id: 'a', amount_vnd: 50_000_000, investment_date: '2026-02-01', expiry_date: '2026-04-01', interest_earned_vnd: 1_000_000, created_at: at })
    const c = run([live, s1, s2])
    expect(c).toMatchObject({ moneyIn: 50_000_000, countIn: 1, moneyOut: 0 })
    expect(explained(c)).toBeCloseTo(value(live, TODAY) - value(s1, opening.date))
  })

  it('a deposit folded into another is a move, not money out and in', () => {
    const b = row({ transaction_id: 'b' })
    const fold = out({ parent_transaction_id: 'b', investment_date: '2026-04-01', amount_vnd: 102_000_000, principal_withdrawn: 100_000_000, consumed_by_inv_id: 'a' })
    const [live, closed] = renewed({ amount_vnd: 205_000_000 })
    const c = run([live, closed, b, fold])
    expect(c).toMatchObject({ moneyIn: 0, countIn: 0, moneyOut: 0, countOut: 0 })
    expect(explained(c)).toBeCloseTo(value(live, TODAY) - value(closed, opening.date) - value(b, opening.date))
  })

  it('money held for a merge has not left; folded later into a new deposit it is not new', () => {
    const held = out({ investment_date: '2026-02-01', amount_vnd: 102_000_000, principal_withdrawn: 100_000_000, held_for_merge: true })
    const c = run([row({}), held])
    expect(c).toMatchObject({ moneyOut: 0 })
    expect(explained(c)).toBeCloseTo(102_000_000 - value(row({}), opening.date))
    const target = row({ transaction_id: 't', amount_vnd: 102_000_000, investment_date: '2026-03-01' })
    expect(run([row({}), { ...held, consumed_by_inv_id: 't', updated_at: '2026-03-01T05:00:00Z' }, target]).moneyIn).toBe(0)
    // Held before the period, folded in it.
    const early = { ...held, investment_date: '2025-12-01', created_at: '2025-12-01T05:00:00Z', consumed_by_inv_id: 't', updated_at: '2026-03-01T05:00:00Z' }
    expect(run([row({}), early, target]).moneyIn).toBe(0)
    expect(run([row({}), { ...early, updated_at: undefined }, target]).moneyIn).toBe(102_000_000)
  })

  it('keeps entries added later for earlier days apart', () => {
    const late = row({ created_at: '2026-03-01T05:00:00Z' })
    const c = run([late, out({ investment_date: '2025-12-01', created_at: '2026-03-01T05:00:00Z', amount_vnd: 10, principal_withdrawn: 10 })])
    expect(c).toMatchObject({ moneyIn: 0, moneyOut: 0, lateEntries: 99_999_990 })
    // Later the same day: that day's total was updated with it.
    expect(run([row({ investment_date: '2026-01-01', created_at: '2026-01-01T09:00:00Z' })]).lateEntries).toBe(0)
  })

  it('money lent is still the user’s, and principal coming back is not income', () => {
    const at = (d: string) => ({ createdAt: `${d}T05:00:00Z` })
    const c = run([], [
      { principal: 50, lentDate: '2026-02-01', ...at('2026-02-01'), receipts: [{ principal: 20, receivedDate: '2026-03-01', ...at('2026-03-01') }] },
      { principal: 9, lentDate: '2025-02-01', ...at('2026-03-01'), receipts: [{ principal: 4, receivedDate: '2025-03-01', ...at('2026-03-01') }] },
      { principal: 7, lentDate: '2025-02-01', ...at('2025-02-01'), receipts: [{ principal: 1, receivedDate: '2025-03-01', ...at('2025-03-01') }] },
    ])
    expect(c).toMatchObject({ lent: 30, lateEntries: 5 })
  })
})
