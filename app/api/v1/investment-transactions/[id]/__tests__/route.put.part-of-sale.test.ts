import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

// Money that moved from one asset into another is one figure on two rows, and a
// sale's amount follows from its quantity and price. Neither is changed alone.
const TX = '11111111-1111-4111-8111-111111111111'
const h = vi.hoisted(() => ({ existing: {} as Record<string, unknown>, paidBy: { data: [] as unknown[], error: null as unknown }, updated: false }))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    from: (table: string) => {
      let op = 'select'
      const c: Record<string, unknown> = {
        select: () => c, eq: () => c, update: () => { op = 'update'; h.updated = true; return c },
        then: (resolve: (v: unknown) => void) => resolve(table === 'opening_balance_deposits' ? { data: [], error: null } : h.paidBy),
        single: async () => ({ data: op === 'update' ? { transaction_id: TX } : h.existing, error: null }),
      }
      return c
    },
  }),
}))
const { PUT } = await import('../route')
const put = (body: unknown) => PUT(new Request('https://app.test/x', { method: 'PUT', body: JSON.stringify(body) }) as unknown as NextRequest, { params: Promise.resolve({ id: TX }) })
const base = { asset_type: 'bank', transaction_type: 'investment', investment_date: '2026-06-01', expiry_date: null, amount_vnd: 9_850_000 }
beforeEach(() => { h.existing = { ...base }; h.paidBy = { data: [], error: null }; h.updated = false })

describe('PUT on one half of a move', () => {
  it('refuses the amount, the day and the kind of a purchase a sale paid for', async () => {
    h.paidBy.data = [{ transaction_id: 'w' }]
    for (const body of [{ amount_vnd: 10_000_000 }, { investment_date: '2026-06-02' }, { asset_type: 'gold' }]) {
      const res = await put(body)
      expect([res.status, (await res.json()).code]).toEqual([409, 'part_of_sale'])
    }
    expect(h.updated).toBe(false)
  })
  it('refuses the withdrawal of a move, and the amount of a sale by quantity', async () => {
    h.existing = { ...base, transaction_type: 'withdrawal', moved_to_fund_tx_id: 'p' }
    expect((await put({ amount_vnd: 1 })).status).toBe(409)
    h.existing = { ...base, asset_type: 'gold', transaction_type: 'withdrawal', units_withdrawn: 1 }
    expect((await put({ amount_vnd: 1 })).status).toBe(409)
  })
  it('lets everything else through', async () => {
    h.paidBy.data = [{ transaction_id: 'w' }]
    expect((await put({ amount_vnd: 9_850_000, investment_date: '2026-06-01', notes: 'Agribank' })).status).toBe(200)
    h.paidBy.data = []
    expect((await put({ amount_vnd: 10_000_000 })).status).toBe(200)
    h.existing = { ...base, transaction_type: 'withdrawal' }
    expect((await put({ amount_vnd: 1 })).status).toBe(200)
    h.paidBy.error = { message: 'x' }; h.existing = { ...base }
    expect((await put({ amount_vnd: 1 })).status).toBe(500)
  })
})
