import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The bonus part of a purchase: written with it by one call, or not at all.
const h = vi.hoisted(() => ({
  inserts: 0,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  error: null as { message: string } | null,
}))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => { h.rpc.push({ fn, args }); return { data: h.error ? null : { transaction_id: 't' }, error: h.error } },
    from: () => {
      const c: Record<string, unknown> = {}
      for (const f of ['select', 'is', 'in', 'or', 'order', 'range', 'gte', 'lte', 'eq']) c[f] = () => c
      c.insert = () => { h.inserts++; return c }
      c.single = c.maybeSingle = async () => ({ data: { transaction_id: 't', completed_at: null }, error: null })
      c.then = (r: (v: unknown) => void) => r({ data: [], error: null, count: 0 })
      return c
    },
  }),
}))
const { POST } = await import('../route')
const gold = { asset_type: 'gold', investment_date: '2026-01-05', amount_vnd: 30_000_000, units: 2, unit_price: 15_000_000, notes: 'SJC' }
const send = (body: object) => POST(new NextRequest('https://app.test/api/v1/investment-transactions', { method: 'POST', body: JSON.stringify(body) }))
beforeEach(() => { h.inserts = 0; h.rpc = []; h.error = null })

describe('a purchase a bonus pays for', () => {
  it('writes the purchase whole and the bonus part in one call, and inserts nothing else', async () => {
    expect((await send({ ...gold, bonus_vnd: 20_000_000 })).status).toBe(201)
    expect(h.inserts).toBe(0)
    expect(h.rpc).toHaveLength(1)
    expect(h.rpc[0]).toMatchObject({ fn: 'record_from_bonus', args: { p_table: 'investment_transactions', p_bonus_vnd: 20_000_000, p_row: { amount_vnd: 30_000_000, user_id: 'user-1' } } })
    expect(h.rpc[0].args.p_row).not.toHaveProperty('bonus_vnd')
  })
  it('is an ordinary purchase without one', async () => {
    expect((await send(gold)).status).toBe(201)
    expect(h).toMatchObject({ inserts: 1, rpc: [] })
  })
  it('refuses a part larger than the purchase, and a sale', async () => {
    expect((await send({ ...gold, bonus_vnd: 30_000_001 })).status).toBe(400)
    expect((await send({ ...gold, transaction_type: 'withdrawal', bonus_vnd: 1_000_000 })).status).toBe(400)
    expect(h).toMatchObject({ inserts: 0, rpc: [] })
  })
  it('says when the balance does not reach', async () => {
    h.error = { message: 'bonus_balance: 5000000 short' }
    const res = await send({ ...gold, bonus_vnd: 20_000_000 })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('bonus_balance')
  })
})
