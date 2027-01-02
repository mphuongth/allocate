import { describe, expect, it } from 'vitest'
import { editOf, legUnits, moveEverything, planSale, priceFor, receivedFor, saleImpact, undoImpact, type SaleContext, type SaleEdit, type SaleLeg } from '../saleEdit'

const TODAY = '2026-12-27'

const leg = (over: Partial<SaleLeg> = {}): SaleLeg => ({
  withdrawalId: 'w1', purchaseId: 'p1', type: 'bank', name: 'Agribank', goalId: 'g1', goalName: 'Hưu trí',
  amount: 9_850_000, units: null, unitPrice: null, fee: 0, price: null, rate: null, date: TODAY, expiry: null, taken: 0, locked: null, ...over,
})
const fundLeg = (over: Partial<SaleLeg> = {}) => leg({ type: 'fund', name: 'VESAF', units: 100, unitPrice: 20_000, amount: 2_000_000, price: 21_000, ...over })

/** 1 of 5 chỉ sold at 9.85m, cost 8.4m each, all of it into a deposit. */
const gold = (over: Partial<SaleContext> = {}, sale: Partial<SaleContext['sale']> = {}): SaleContext => ({
  type: 'gold', name: 'SJC', goalId: 'g1', goalName: 'Hưu trí',
  held: { units: 5, cost: 42_000_000, price: 9_800_000 },
  sale: { id: 'w1', date: TODAY, units: 1, unitPrice: 9_850_000, fee: 0, tax: 0, received: 9_850_000, principal: 8_400_000, notes: null, affectsProgress: true, ...sale },
  legs: [leg()], ...over,
})
const change = (ctx: SaleContext, over: Partial<SaleEdit>): SaleEdit => ({ ...editOf(ctx), ...over })
const at10m = (ctx = gold()) => change(ctx, { received: 10_000_000, unitPrice: 10_000_000 })

describe('quantity, price and total', () => {
  it('follow from one another', () => {
    expect(receivedFor(2, 9_850_000, 20_000, 5_000)).toBe(19_675_000)
    expect(priceFor(10_000_000, 1, 0, 0)).toBe(10_000_000)
    const price = priceFor(10_000_000, 3, 0, 0)
    expect(receivedFor(3, price, 0, 0)).toBe(10_000_000)
    expect(priceFor(1, 0, 0, 0)).toBe(0)
  })
  it('are refused when they contradict', () => {
    // The bug: the total changed alone.
    expect(planSale(gold(), change(gold(), { received: 10_000_000, legs: [{ amount: 10_000_000, units: null, unitPrice: null }] }), TODAY).error).toBe('mismatch')
  })
  it('a sale recorded without a price is read as what it fetched per unit, and stays valid untouched', () => {
    const ctx = gold({}, { unitPrice: null })
    expect(editOf(ctx).unitPrice).toBe(9_850_000)
    expect(planSale(ctx, editOf(ctx), TODAY).error).toBeNull()
    expect(editOf(gold({ type: 'bank' }, { units: null, unitPrice: null })).unitPrice).toBeNull()
  })
  it('names what is missing', () => {
    const errors = ([
      [{ received: 0 }, 'amount'], [{ date: '2026-12-28' }, 'date'], [{ date: '' }, 'date'],
      [{ units: 0 }, 'units'], [{ units: 6 }, 'units'], [{ unitPrice: 0 }, 'price'],
    ] as [Partial<SaleEdit>, string][]).map(([over, want]) => [planSale(gold(), change(gold(), over), TODAY).error, want])
    for (const [got, want] of errors) expect(got).toBe(want)
    expect(planSale(gold({ held: { units: null, cost: 0, price: null } }), editOf(gold()), TODAY).error).toBe('units')
  })
})

describe('the difference must be explained', () => {
  it('A: the whole move follows the new amount', () => {
    const edit = at10m()
    const plan = planSale(gold(), { ...edit, legs: moveEverything(gold(), edit) }, TODAY)
    expect(plan).toMatchObject({ error: null, moved: 10_000_000, difference: 0, withdrawals: [{ id: 'w1', purchaseId: 'p1', amount: 10_000_000, principal: 8_400_000 }] })
  })
  it('B: the amount moved stays, and what is left over was taken out', () => {
    expect(planSale(gold(), at10m(), TODAY)).toMatchObject({ error: 'unexplainedLeft', difference: 150_000 })
    expect(planSale(gold(), { ...at10m(), difference: 'withdrawn' }, TODAY)).toMatchObject({ error: null, withdrawals: [{ amount: 10_000_000 }] })
  })
  it('more moved than received needs money from outside', () => {
    const less = change(gold(), { received: 9_000_000, unitPrice: 9_000_000 })
    expect(planSale(gold(), less, TODAY)).toMatchObject({ error: 'unexplainedExtra', difference: -850_000 })
    expect(planSale(gold(), { ...less, difference: 'withdrawn' }, TODAY).error).toBe('unexplainedExtra')
    expect(planSale(gold(), { ...less, difference: 'added' }, TODAY).error).toBeNull()
  })
  it('a move that was already partial, or topped up, keeps its answer', () => {
    expect(editOf(gold({ legs: [leg({ amount: 5_000_000 })] })).difference).toBe('withdrawn')
    expect(editOf(gold({ legs: [leg({ amount: 11_000_000 })] })).difference).toBe('added')
  })
  it('a sale whose money left has nothing to match', () => {
    const ctx = gold({ legs: [] })
    expect(planSale(ctx, at10m(ctx), TODAY)).toMatchObject({ error: null, difference: 0, withdrawals: [{ id: 'w1', purchaseId: null, amount: 10_000_000, principal: 8_400_000 }] })
  })
})

describe('a deposit settled into several funds', () => {
  const ctx = gold({
    type: 'bank', held: { units: null, cost: 9_000_000, price: null },
    legs: [fundLeg({ withdrawalId: 'w1', purchaseId: 'p1', amount: 3_000_000, units: 150 }), fundLeg({ withdrawalId: 'w2', purchaseId: 'p2', amount: 6_000_000, units: 300 })],
  }, { units: null, unitPrice: null, received: 9_000_000, principal: 8_700_000 })

  it('keeps the split when all of it is updated, to the đồng', () => {
    const edit = change(ctx, { received: 10_000_000 })
    const legs = moveEverything(ctx, edit)
    expect(legs.map((l) => l.amount)).toEqual([3_333_333, 6_666_667])
    expect(legs.map((l) => l.units)).toEqual([166.67, 333.33])
    const plan = planSale(ctx, { ...edit, legs }, TODAY)
    expect(plan.error).toBeNull()
    expect(plan.withdrawals.reduce((s, w) => s + w.amount, 0)).toBe(10_000_000)
    expect(plan.withdrawals.reduce((s, w) => s + w.principal, 0)).toBe(8_700_000)
  })
  it('never lets a leftover read as new money, nor a shortfall as money taken out', () => {
    for (const received of [9_000_001, 9_100_000, 8_999_999, 8_000_000]) {
      const edit = change(ctx, { received, difference: received > 9_000_000 ? 'withdrawn' : 'added' })
      const i = saleImpact(ctx, edit, TODAY)
      expect([i.contributed, i.withdrawn]).toEqual(received > 9_000_000 ? [0, received - 9_000_000] : [9_000_000 - received, 0])
    }
  })
  it('leaves a purchase that has moved on alone, and gives the rest to the others', () => {
    const locked = { ...ctx, legs: [{ ...ctx.legs[0], locked: 'renewed' as const }, ctx.legs[1]] }
    const edit = change(locked, { received: 10_000_000 })
    const legs = moveEverything(locked, edit)
    expect(legs.map((l) => l.amount)).toEqual([3_000_000, 7_000_000])
    expect(planSale(locked, { ...edit, legs }, TODAY).error).toBeNull()
    expect(planSale(locked, change(locked, { legs: [{ ...edit.legs[0], amount: 1 }, edit.legs[1]] }), TODAY).error).toBe('locked')
  })
})

describe('what was bought', () => {
  it('keeps its price, and its quantity follows the money', () => {
    expect(legUnits(leg(), 5, 5)).toBeNull()
    expect(legUnits(fundLeg({ fee: 1_000 }), 2_001_000, 20_000)).toBe(100)
    expect(legUnits(fundLeg(), 1, null)).toBe(100)
    expect(legUnits(leg({ type: 'gold' }), 10_000_000, 9_000_000)).toBe(1.1111)
  })
  it('is refused when it cannot be', () => {
    const into = (l: SaleLeg, next: Partial<SaleEdit['legs'][number]>, over: Partial<SaleEdit> = {}) => {
      const ctx = gold({ legs: [l] })
      return planSale(ctx, change(ctx, { difference: 'withdrawn', legs: [{ ...editOf(ctx).legs[0], ...next }], ...over }), TODAY).error
    }
    expect(into(leg(), { amount: 0 })).toBe('legAmount')
    expect(into(leg({ taken: 5_000_000 }), { amount: 4_000_000 })).toBe('legAmount')
    expect(into(leg({ expiry: '2026-12-20' }), {}, { date: '2026-12-21' })).toBe('maturity')
    expect(into(fundLeg(), { units: 50 })).toBe('legMismatch')
    expect(into(fundLeg(), { units: 0 })).toBe('legMismatch')
    expect(into(fundLeg(), { units: 50, amount: 1_000_000 })).toBeNull()
    expect(into(leg({ type: 'gold', units: 1, unitPrice: 9_850_000 }), { units: 0.5, amount: 4_925_000 })).toBeNull()
  })
})

describe('what an edit changes', () => {
  it('A: 150,000 more was made, and it is in the deposit', () => {
    const edit = at10m()
    expect(saleImpact(gold(), { ...edit, legs: moveEverything(gold(), edit) }, TODAY)).toEqual({
      source: 0, destination: 150_000, realized: 150_000, unrealized: 0, total: 150_000, netWorth: 150_000,
      contributed: 0, withdrawn: 0, goals: [{ goalId: 'g1', value: 150_000 }],
    })
  })
  it('B: 150,000 more was made, and it left', () => {
    expect(saleImpact(gold(), { ...at10m(), difference: 'withdrawn' }, TODAY)).toMatchObject({ realized: 150_000, netWorth: 0, withdrawn: 150_000, contributed: 0, goals: [] })
  })
  it('selling more takes its cost and value out of what is held', () => {
    const edit = change(gold(), { units: 2, received: 19_700_000 })
    const i = saleImpact(gold(), { ...edit, legs: moveEverything(gold(), edit) }, TODAY)
    expect(i).toMatchObject({ source: -9_800_000, destination: 9_850_000, realized: 1_450_000, netWorth: 50_000, unrealized: -1_400_000, contributed: 0 })
    expect(planSale(gold(), edit, TODAY).principal).toBe(16_800_000)
    expect(planSale(gold(), change(gold(), { units: 5, received: 49_250_000, difference: 'withdrawn' }), TODAY).principal).toBe(42_000_000)
  })
  it('always adds up: total = net worth + taken out − put in', () => {
    const cases: [SaleContext, Partial<SaleEdit>][] = [
      [gold(), { received: 10_000_000, unitPrice: 10_000_000, difference: 'withdrawn' }],
      [gold(), { received: 9_000_000, unitPrice: 9_000_000, difference: 'added' }],
      [gold({ held: { units: 5, cost: 42_000_000, price: null } }), { units: 3, received: 29_550_000, difference: 'withdrawn' }],
      [gold({ legs: [leg({ rate: 6, date: '2026-01-01', expiry: '2027-06-01' })] }), { legs: [{ amount: 9_000_000, units: null, unitPrice: null }], difference: 'withdrawn' }],
      [gold({ legs: [fundLeg({ amount: 9_850_000, units: 492.5, goalId: 'g2' })] }), { legs: [{ amount: 8_000_000, units: 400, unitPrice: 20_000 }], difference: 'withdrawn' }],
      [gold({ legs: [] }), { units: 2, received: 19_700_000 }],
    ]
    for (const [ctx, over] of cases) {
      const i = saleImpact(ctx, change(ctx, over), TODAY)
      expect(i.total).toBe(i.netWorth + i.withdrawn - i.contributed)
      expect(i.total).toBe(i.realized + i.unrealized)
    }
  })
  it('a deposit opened on another day has earned another interest', () => {
    const ctx = gold({ legs: [leg({ amount: 9_850_000, rate: 7.3, date: '2026-12-17', expiry: '2027-12-17' })] }, { date: '2026-12-17' })
    expect(saleImpact(ctx, change(ctx, { date: '2026-12-22' }), TODAY).destination).toBe(-9_850)
  })
  it('a sale kept on the goal bar moves no progress, and one with no goal moves none', () => {
    const ctx = gold({ legs: [] }, { affectsProgress: false })
    expect(saleImpact(ctx, change(ctx, { units: 2, received: 19_700_000 }), TODAY).goals).toEqual([])
    const unpriced = { ...ctx, held: { ...ctx.held, price: null } }
    expect(saleImpact(unpriced, change(unpriced, { units: 2, received: 19_700_000 }), TODAY).goals).toEqual([])
    expect(saleImpact(gold({ goalId: null, legs: [] }), change(gold({ legs: [] }), { units: 2, received: 19_700_000 }), TODAY).goals).toEqual([])
  })
  it('a purchase that has moved on is worth what it was', () => {
    const ctx = gold({ legs: [leg({ locked: 'renewed' })] })
    expect(saleImpact(ctx, { ...at10m(ctx), difference: 'withdrawn' }, TODAY)).toMatchObject({ destination: 0, netWorth: 0, realized: 150_000 })
  })
})

describe('undoing a move', () => {
  it('takes back every figure the sale and its purchases brought in', () => {
    // Sold for 9.85m at a price of 9.8m today: the 50k above it goes again.
    expect(undoImpact(gold(), TODAY)).toMatchObject({ source: 9_800_000, destination: -9_850_000, netWorth: -50_000, realized: -1_450_000, unrealized: 1_400_000, total: -50_000, contributed: 0, withdrawn: 0 })
  })
  it('gives a matured deposit back with the interest it had, in its own goal', () => {
    // 7,000,000 for a year at 6%: 420,000, all of which went into two funds.
    const ctx: SaleContext = {
      type: 'bank', name: 'Sổ gom', goalId: 'g1', goalName: 'Hưu trí',
      held: { units: null, cost: 7_000_000, price: null, term: { rate: 6, date: '2025-12-01', expiry: '2026-12-01' } },
      sale: { id: 'w1', date: '2026-12-02', units: null, unitPrice: null, fee: 0, tax: 0, received: 7_420_000, principal: 7_000_000, notes: null, affectsProgress: true },
      legs: [fundLeg({ amount: 5_420_000, units: 271, unitPrice: 20_000, price: 20_000 }), fundLeg({ withdrawalId: 'w2', purchaseId: 'p2', goalId: null, units: 100, price: 20_000 })],
    }
    expect(undoImpact(ctx, TODAY)).toEqual({
      source: 7_420_000, destination: -7_420_000, netWorth: 0, realized: -420_000, unrealized: 420_000, total: 0, contributed: 0, withdrawn: 0,
      goals: [{ goalId: 'g1', value: 2_000_000 }],
    })
  })
  it('adds up with the net worth on screen to the đồng, whatever the fractions', () => {
    const at = (now: number, price: number) => {
      const i = undoImpact(gold({ legs: [leg({ type: 'fund', units: 100.01, unitPrice: 98_500, price, expiry: null, rate: null })] }), TODAY, now)
      expect(i.source + i.destination).toBe(i.netWorth)
      expect(Math.round(now) + i.netWorth).toBe(Math.round(now + 9_800_000 - 100.01 * price))
    }
    for (const now of [1e9, 1e9 + 0.2, 1e9 + 0.49, 1e9 + 0.5, 1e9 + 0.8]) for (const price of [98_450, 98_437, 98_461.3]) at(now, price)
  })
  it('money taken out, or added from outside, was never moved', () => {
    expect(undoImpact(gold({}, { received: 10_000_000 }), TODAY)).toMatchObject({ withdrawn: -150_000, contributed: 0 })
    expect(undoImpact(gold({ legs: [leg({ amount: 10_000_000 })] }), TODAY)).toMatchObject({ withdrawn: 0, contributed: -150_000 })
  })
})
