import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  writes: [] as { op: string; row: Record<string, unknown> }[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: { data: { transaction_id: 'wd', purchase_id: 'buy' } as unknown, error: null as unknown },
  deleteError: null as unknown,
  filters: [] as string[],
  existing: { asset_type: 'fund', transaction_type: 'withdrawal' } as Record<string, unknown>,
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => { h.rpc.push({ fn, args }); return h.rpcResult },
    from: () => {
      let op = 'select'
      const c: Record<string, unknown> = {}
      for (const f of ['select', 'is', 'in', 'or', 'order', 'range', 'gte', 'lte']) c[f] = () => c
      c.eq = (col: string, v: string) => { h.filters.push(`${col}=${v}`); return c }
      c.insert = (row: Record<string, unknown>) => { op = 'insert'; h.writes.push({ op, row }); return c }
      c.update = (row: Record<string, unknown>) => { op = 'update'; h.writes.push({ op, row }); return c }
      c.delete = () => { op = 'delete'; return c }
      const done = async () => ({ data: { transaction_id: 't', completed_at: null, ...h.existing }, error: null })
      c.single = done
      c.maybeSingle = done
      c.then = (r: (v: unknown) => void) => r(op === 'delete' ? { data: null, error: h.deleteError } : { data: [], error: null, count: 0 })
      return c
    },
  }),
}))

const { POST, GET } = await import('../route')
const { PUT, DELETE } = await import('../[id]/route')

const GOAL = '11111111-1111-4111-8111-111111111111'
const FUND = '22222222-2222-4222-8222-222222222222'
const FUND2 = '33333333-3333-4333-8333-333333333333'
const TX = '44444444-4444-4444-8444-444444444444'
const url = 'https://app.test/api/v1/investment-transactions'
const send = (body: object) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }))
const params = { params: Promise.resolve({ id: TX }) }

const sale = {
  transaction_type: 'withdrawal', asset_type: 'fund', fund_id: FUND, goal_id: GOAL, investment_date: '2026-01-05',
  amount_vnd: 9_990_000, unit_price: 100_000, units_withdrawn: 100, principal_withdrawn: 9_000_000,
  fee_vnd: 0, tax_vnd: 10_000, units_estimated: true,
}
const into = { asset_type: 'fund', fund_id: FUND2, goal_id: null, amount_vnd: 9_990_000, units: 499.5, unit_price: 20_000 }

beforeEach(() => {
  h.writes = []; h.rpc = []; h.filters = []; h.deleteError = null
  h.rpcResult = { data: { transaction_id: 'wd', purchase_id: 'buy' }, error: null }
  h.existing = { asset_type: 'fund', transaction_type: 'withdrawal' }
})

describe('trade details', () => {
  it('stores the price, fee and tax of a sale beside the cash that arrived', async () => {
    expect((await send(sale)).status).toBe(201)
    expect(h.writes[0].row).toMatchObject({ amount_vnd: 9_990_000, unit_price: 100_000, fee_vnd: 0, tax_vnd: 10_000, units_estimated: true })
  })
  it('stores the kind of gold apart from its brand', async () => {
    await send({ asset_type: 'gold', investment_date: '2026-01-05', amount_vnd: 20_000_000, units: 2, unit_price: 10_000_000, notes: 'SJC', gold_kind: 'ring' })
    expect(h.writes[0].row).toMatchObject({ notes: 'SJC', gold_kind: 'ring' })
  })
  it('refuses a negative fee', async () => {
    expect((await send({ ...sale, fee_vnd: -5 })).status).toBe(400)
    expect(h.writes).toEqual([])
  })
})

describe('a sale that pays for another tracked asset', () => {
  it('writes both rows through one call and no row by itself', async () => {
    const res = await send({ ...sale, move_into: into })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ transaction_id: 'wd', purchase_id: 'buy' })
    expect(h.writes).toEqual([])
    expect(h.rpc[0].fn).toBe('record_transfer')
    expect(h.rpc[0].args.p_withdrawal).toMatchObject({ amount_vnd: 9_990_000, units_withdrawn: 100, tax_vnd: 10_000 })
    expect(h.rpc[0].args.p_purchase).toMatchObject({ fund_id: FUND2, units: 499.5 })
  })
  it('refuses an incomplete purchase before anything is written', async () => {
    expect((await send({ ...sale, move_into: { ...into, units: null } })).status).toBe(400)
    expect(h.rpc).toEqual([])
  })
  it('belongs to a sale only', async () => {
    expect((await send({ ...into, investment_date: '2026-01-05', move_into: into })).status).toBe(400)
  })
  it('passes the balance refusal on, and names a refused transfer', async () => {
    h.rpcResult = { data: null, error: { message: 'withdrawal invariant: more than the remaining balance' } }
    expect((await send({ ...sale, move_into: into })).status).toBe(400)
    h.rpcResult = { data: null, error: { message: 'transfer: the purchase needs its quantity' } }
    const res = await send({ ...sale, move_into: into })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('transfer_refused')
  })
})

describe('editing and deleting', () => {
  const put = (body: object) => PUT(new NextRequest(`${url}/${TX}`, { method: 'PUT', body: JSON.stringify(body) }), params)
  it('corrects the fee and tax, and keeps an estimate an estimate when told to', async () => {
    await put({ amount_vnd: 9_900_000, fee_vnd: 90_000, tax_vnd: 10_000, units_estimated: true })
    expect(h.writes[0].row).toMatchObject({ fee_vnd: 90_000, tax_vnd: 10_000, units_estimated: true })
    await put({ amount_vnd: 9_900_000 })
    expect(h.writes[1].row.units_estimated).toBe(false)
    expect(h.writes[1].row).not.toHaveProperty('fee_vnd')
  })
  it('drops what only the old type had when the type changes', async () => {
    h.existing = { asset_type: 'gold', transaction_type: 'investment' }
    await put({ asset_type: 'fund', fund_id: FUND, units_estimated: false })
    expect(h.writes[0].row.gold_kind).toBeNull()
  })
  it('says a withdrawal that paid for a purchase goes with that purchase', async () => {
    h.deleteError = { message: 'move to fund: this withdrawal paid for a fund purchase — delete the purchase to undo the move' }
    const res = await DELETE(new NextRequest(`${url}/${TX}`, { method: 'DELETE' }), params)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('transfer_linked')
  })
  it('finds the sale that paid for a purchase', async () => {
    await GET(new NextRequest(`${url}?paid_for=${TX}`))
    expect(h.filters).toContain(`moved_to_fund_tx_id=${TX}`)
  })
})
