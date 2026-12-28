import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import { todayIso } from '@/lib/dates'

// Reading a recorded sale with what it paid for, and saving both together. The
// figures are lib/saleEdit's; here: what is read into them, what is written, and
// which answer each refusal gives.

const id = (n: number) => `${n}${'0'.repeat(7)}-0000-4000-8000-000000000000`
const [W, P, W2, P2, GOLD] = [1, 2, 3, 4, 5].map(id)

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  tx: [] as { data: unknown; error: unknown }[],
  gold: { data: { price_per_chi: 9_800_000 } as unknown, error: null as unknown },
  rpc: null as { name: string; args: { p_legs: Record<string, Record<string, unknown>>[] } } | null,
  rpcError: null as unknown,
  overviewOk: true,
}))
vi.mock('@/lib/supabase-server', () => {
  const chain = (answer: () => unknown) => {
    const c: Record<string, unknown> = { maybeSingle: async () => answer(), then: (r: (v: unknown) => void) => r(answer()) }
    for (const m of ['select', 'eq', 'is', 'in', 'or']) c[m] = () => c
    return c
  }
  return { createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: (table: string) => { const got = table === 'investment_transactions' ? h.tx.shift() ?? { data: [], error: null } : h.gold; return chain(() => got) },
    rpc: async (name: string, args: never) => { h.rpc = { name, args }; return { error: h.rpcError } },
  }) }
})
vi.mock('@/lib/dashboardOverview', () => ({ buildDashboardOverview: async () => (h.overviewOk
  ? { ok: true, data: { netWorth: { netWorth: 100, profit: { total: 1 } }, goals: [{ goalId: 'g1', goalName: 'Hưu trí', currentValue: 5, targetAmount: 10 }, { goalId: 'g2', completedAt: 'x' }] } }
  : { ok: false }) }))

const { GET, PATCH } = await import('../route')
const call = (fn: typeof PATCH, body: unknown = {}, txId = W) =>
  fn(new Request('https://app.test/x', { method: 'PATCH', body: JSON.stringify(body) }) as unknown as NextRequest, { params: Promise.resolve({ id: txId }) })

const row = (over: Record<string, unknown>) => ({
  goal_id: 'g1', asset_type: 'gold', transaction_type: 'investment', parent_transaction_id: null, fund_id: null, investment_date: '2026-12-01', plan_month: null,
  unit_price: null, units: null, interest_rate: null, expiry_date: null, notes: null, fee_vnd: null, tax_vnd: null, units_estimated: false,
  principal_withdrawn: null, units_withdrawn: null, affects_progress: true, held_for_merge: false, consumed_by_inv_id: null, moved_to_fund_tx_id: null,
  deposit_group_id: null, renewed_from_transaction_id: null, created_at: '2026-12-01', savings_goals: { goal_name: 'Hưu trí' }, funds: null, ...over,
})
const sale = (over = {}) => row({ transaction_id: W, transaction_type: 'withdrawal', parent_transaction_id: GOLD, amount_vnd: 9_850_000, unit_price: 9_850_000, units_withdrawn: 1, principal_withdrawn: 8_400_000, moved_to_fund_tx_id: P, ...over })
const gold = row({ transaction_id: GOLD, amount_vnd: 42_000_000, units: 5, notes: 'SJC' })
const deposit = (over = {}) => row({ transaction_id: P, asset_type: 'bank', amount_vnd: 9_850_000, notes: 'Agribank', ...over })
const ok = (...data: unknown[]) => ({ data, error: null })
const goldMove = (into = deposit(), since: unknown[] = []) => { h.tx = [ok(sale()), ok(gold, sale()), ok(into), ok(...since)] }
const body = (over = {}) => ({ date: '2026-12-01', units: 1, unit_price: 10_000_000, received_vnd: 10_000_000, legs: [{ purchase_id: P, amount_vnd: 10_000_000 }], ...over })

beforeEach(() => { h.user = { id: 'user-1' }; h.rpc = null; h.rpcError = null; h.overviewOk = true; h.gold = { data: { price_per_chi: 9_800_000 }, error: null }; h.tx = []; vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('GET', () => {
  it('reads the sale, its holding without it, what it paid for, and the figures now', async () => {
    goldMove()
    const res = await call(GET as never)
    expect(res.status).toBe(200)
    const { sale: s, now } = await res.json()
    expect(s).toMatchObject({
      type: 'gold', name: 'SJC', goalName: 'Hưu trí', held: { units: 5, cost: 42_000_000, price: 9_800_000 },
      sale: { id: W, units: 1, received: 9_850_000, principal: 8_400_000 },
      legs: [{ withdrawalId: W, purchaseId: P, type: 'bank', name: 'Agribank', amount: 9_850_000, locked: null, taken: 0 }],
    })
    expect(now).toEqual({ netWorth: 100, profit: { total: 1 }, goals: [{ goalId: 'g1', name: 'Hưu trí', value: 5, target: 10 }] })
  })

  it('reads a deposit settled into several funds as one move, whichever of them is asked for', async () => {
    const slice = (w: string, p: string, amount: number) => sale({ transaction_id: w, asset_type: 'bank', moved_to_fund_tx_id: p, amount_vnd: amount, principal_withdrawn: amount, units_withdrawn: null, unit_price: null })
    const fund = (p: string, amount: number) => row({ transaction_id: p, asset_type: 'fund', amount_vnd: amount, units: amount / 20_000, unit_price: 20_000, funds: { name: 'Quỹ', code: 'VESAF', fund_type: 'equity', nav: 21_000 } })
    const dep = row({ transaction_id: GOLD, asset_type: 'bank', amount_vnd: 9_000_000 })
    h.tx = [ok(fund(P2, 6_000_000), slice(W2, P2, 6_000_000)), ok(dep, slice(W2, P2, 6_000_000), slice(W, P, 3_000_000), sale({ transaction_id: id(9), asset_type: 'bank', created_at: '2026-12-01T01:00', principal_withdrawn: 500_000 })), ok(fund(P, 3_000_000), fund(P2, 6_000_000)), ok()]
    const { sale: s } = await (await call(GET as never, {}, P2)).json()
    expect(s.sale.received).toBe(9_000_000)
    expect(s.held).toMatchObject({ units: null, cost: 8_500_000, price: null })
    expect(s.legs).toMatchObject([{ withdrawalId: W, amount: 3_000_000, name: 'VESAF', price: 21_000, fund: { type: 'equity' } }, { withdrawalId: W2, amount: 6_000_000 }])
  })

  it('locks a purchase that was renewed or became a book, at the amount first moved', async () => {
    goldMove(deposit({ amount_vnd: 10_300_000 }), [row({ transaction_id: id(8), renewed_from_transaction_id: P, amount_vnd: 9_850_000 })])
    expect((await (await call(GET as never)).json()).sale.legs[0]).toMatchObject({ locked: 'renewed', amount: 9_850_000 })
    goldMove(deposit({ deposit_group_id: P }), [sale({ parent_transaction_id: P, principal_withdrawn: 7 })])
    expect((await (await call(GET as never)).json()).sale.legs[0]).toMatchObject({ locked: 'book', taken: 7 })
  })

  it('reads a fund sale against its bucket, in a goal or in none', async () => {
    for (const goal_id of ['g1', null]) {
      const f = { asset_type: 'fund', fund_id: 'f', goal_id, funds: { name: 'Quỹ A', code: null, fund_type: null, nav: 12_000 } }
      const s = sale({ ...f, parent_transaction_id: null, moved_to_fund_tx_id: null, units_withdrawn: 10 })
      h.tx = [ok(s), ok(s, row({ ...f, transaction_id: P, units: 100, amount_vnd: 1_000_000 }), row({ ...f, transaction_id: P2, units: null, amount_vnd: 5 }), { ...s, transaction_id: W2, units_withdrawn: 20, principal_withdrawn: 200_000 })]
      expect((await (await call(GET as never)).json()).sale).toMatchObject({ name: 'Quỹ A', held: { units: 80, cost: 800_000, price: 12_000 }, legs: [] })
    }
  })

  it('says what stands in the way of undoing the move, and what undoing it changes', async () => {
    const undo = async () => (await (await call(GET as never)).json()).undo
    goldMove()
    expect(await undo()).toMatchObject({ blocked: null, impact: { source: 9_800_000, destination: -9_850_000, realized: -1_450_000, contributed: 0 } })
    goldMove(deposit(), [sale({ transaction_id: id(7), parent_transaction_id: P, amount_vnd: 5, investment_date: '2026-12-09' }), sale({ transaction_id: id(8), parent_transaction_id: P, amount_vnd: 7, investment_date: '2026-12-05' })])
    expect((await undo()).blocked).toEqual({ reason: 'withdrawn', name: 'Agribank', type: 'bank', by: [{ date: '2026-12-05', amount: 7 }, { date: '2026-12-09', amount: 5 }] })
    goldMove(deposit(), [row({ transaction_id: id(8), renewed_from_transaction_id: P, amount_vnd: 1 })])
    expect((await undo()).blocked.reason).toBe('renewed')
    goldMove(deposit({ deposit_group_id: P }), [deposit({ deposit_group_id: P })])
    expect((await undo()).blocked).toBeNull()
    goldMove(deposit({ deposit_group_id: P }), [deposit({ deposit_group_id: P }), deposit({ transaction_id: id(7), deposit_group_id: P })])
    expect((await undo()).blocked.reason).toBe('book')
    h.tx = [ok(sale({ asset_type: 'bank' })), ok(row({ transaction_id: GOLD, asset_type: 'bank', amount_vnd: 9, renewed_from_transaction_id: id(9) }), sale({ asset_type: 'bank' })), ok(deposit()), ok()]
    expect((await undo()).blocked.reason).toBe('source_renewed')
  })

  it('a fund sold since blocks undoing only when the rest of it does not cover what was sold', async () => {
    const f = { asset_type: 'fund', fund_id: 'f', funds: { name: 'Quỹ', code: 'VESAF', fund_type: 'equity', nav: 10_000 } }
    const buy = row({ ...f, transaction_id: P, units: 985, unit_price: 10_000, amount_vnd: 9_850_000 })
    const out = (over = {}) => sale({ ...f, transaction_id: id(7), parent_transaction_id: null, moved_to_fund_tx_id: null, investment_date: '2026-12-02', amount_vnd: 1_100_000, units_withdrawn: 100, principal_withdrawn: 1_000_000, ...over })
    const other = (over = {}) => row({ ...f, transaction_id: id(8), units: 100, amount_vnd: 1_000_000, investment_date: '2026-11-01', ...over })
    const blocked = async (...bucket: unknown[]) => { h.tx = [ok(sale()), ok(gold, sale()), ok(buy), ok(), ok(buy, ...bucket)]; return (await (await call(GET as never)).json()).undo.blocked }
    expect(await blocked()).toBeNull()
    expect(await blocked(out())).toEqual({ reason: 'sold', name: 'VESAF', type: 'fund', by: [{ date: '2026-12-02', amount: 1_100_000 }] })
    expect(await blocked(out(), other())).toBeNull()
    expect((await blocked(out(), other({ goal_id: null }))).reason).toBe('sold')
    expect((await blocked(out(), other({ amount_vnd: 500_000 }))).reason).toBe('sold')
    expect((await blocked(out({ investment_date: '2026-11-15' }))).by).toHaveLength(1)
    h.tx = [ok(sale()), ok(gold, sale()), ok(buy), ok(), { data: null, error: { message: 'x' } }]
    expect((await call(GET as never)).status).toBe(500)
  })

  it('answers what cannot be opened', async () => {
    h.user = null; expect((await call(GET as never)).status).toBe(401)
    h.user = { id: 'user-1' }
    expect((await call(GET as never, {}, 'x')).status).toBe(400)
    h.tx = [ok(gold)]; expect((await call(GET as never)).status).toBe(404)
    for (const over of [{ held_for_merge: true }, { asset_type: 'stock' }, { units_withdrawn: null }]) { h.tx = [ok(sale(over))]; expect((await call(GET as never)).status).toBe(409) }
    const bad = { data: null, error: { message: 'x' } }
    for (const tx of [[bad], [ok(sale()), bad], [ok(sale()), ok(gold), bad], [ok(sale()), ok(gold), ok()]]) { h.tx = tx; expect((await call(GET as never)).status).toBe(500) }
    goldMove(); h.overviewOk = false; expect((await call(GET as never)).status).toBe(500)
  })
})

describe('PATCH', () => {
  it('writes the sale and its purchase in one call', async () => {
    goldMove()
    expect((await call(PATCH, body())).status).toBe(200)
    expect(h.rpc).toEqual({ name: 'edit_sale', args: { p_legs: [{
      withdrawal: { transaction_id: W, amount_vnd: 10_000_000, principal_withdrawn: 8_400_000, investment_date: '2026-12-01', notes: null, affects_progress: true, units_estimated: false, units_withdrawn: 1, unit_price: 10_000_000, fee_vnd: null, tax_vnd: null },
      purchase: { transaction_id: P, amount_vnd: 10_000_000, investment_date: '2026-12-01' },
    }] } })
  })

  it('moves the purchase to the month of its new day, and keeps an estimate its price is not put right for', async () => {
    goldMove(deposit({ asset_type: 'fund', units: 492.5, unit_price: 20_000, units_estimated: true, plan_month: '2026-12-01', funds: { nav: 20_000 } }))
    expect((await call(PATCH, body({ date: '2026-11-30', unit_price: 9_850_000, received_vnd: 9_850_000, notes: 'n', legs: [{ purchase_id: P, amount_vnd: 9_850_000, units: 492.5, unit_price: 20_000 }] }))).status).toBe(200)
    expect(h.rpc!.args.p_legs[0].purchase).toEqual({ transaction_id: P, amount_vnd: 9_850_000, investment_date: '2026-11-30', plan_month: '2026-11-01', units: 492.5, unit_price: 20_000, units_estimated: true })
    expect(h.rpc!.args.p_legs[0].withdrawal.notes).toBe('n')
  })

  it('leaves a purchase that has moved on untouched', async () => {
    goldMove(deposit(), [row({ transaction_id: id(8), renewed_from_transaction_id: P, amount_vnd: 9_850_000 })])
    expect((await call(PATCH, body({ legs: [{ purchase_id: P, amount_vnd: 9_850_000 }], difference: 'withdrawn' }))).status).toBe(200)
    expect(h.rpc!.args.p_legs[0].purchase).toEqual({ transaction_id: P })
  })

  it('writes a sale whose money left on its own, with its progress flag', async () => {
    h.tx = [ok(sale({ moved_to_fund_tx_id: null, unit_price: null, units_estimated: true })), ok(gold)]
    expect((await call(PATCH, body({ legs: [], affects_progress: false, fee_vnd: 1000, received_vnd: 9_999_000 }))).status).toBe(200)
    expect(h.rpc!.args.p_legs).toMatchObject([{ withdrawal: { affects_progress: false, fee_vnd: 1000, units_estimated: false }, purchase: null }])
  })

  it('writes nothing while the figures disagree or a difference is unexplained', async () => {
    for (const [over, code] of [
      [{ legs: [{ purchase_id: P, amount_vnd: 9_850_000 }] }, 'unexplainedLeft'],
      [{ legs: [{ purchase_id: P, amount_vnd: 11_000_000 }] }, 'unexplainedExtra'],
      [{ unit_price: 9_850_000 }, 'mismatch'],
      [{ date: `${Number(todayIso().slice(0, 4)) + 1}-01-01` }, 'date'],
    ] as const) {
      goldMove()
      const res = await call(PATCH, body(over))
      expect([res.status, (await res.json()).code]).toEqual([400, code])
    }
    goldMove(); expect((await call(PATCH, body({ received_vnd: -1 }))).status).toBe(400)
    expect(h.rpc).toBeNull()
  })

  it('says so when the move is no longer the one that was opened', async () => {
    for (const legs of [undefined, [{ purchase_id: P2, amount_vnd: 1 }]]) { goldMove(); expect((await call(PATCH, body({ legs }))).status).toBe(409) }
    h.tx = [ok()]; expect((await call(PATCH, body())).status).toBe(404)
  })

  it('answers each refusal of the write', async () => {
    for (const [error, status, code] of [
      [{ code: '40001', message: 'edit sale: the move changed since it was opened' }, 409, 'changed'],
      [{ code: '40P01', message: 'deadlock' }, 409, 'holding_busy'],
      [{ code: '23514', message: 'withdrawal invariant: 6 units' }, 409, 'withdrawal_invariant'],
      [{ code: 'XX000', message: 'boom' }, 500, 'failed'],
    ] as const) {
      goldMove(); h.rpcError = error
      const res = await call(PATCH, body())
      expect([res.status, (await res.json()).code]).toEqual([status, code])
    }
  })
})
