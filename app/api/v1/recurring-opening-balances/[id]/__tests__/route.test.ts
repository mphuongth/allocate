import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  result: { data: null as unknown, error: null as unknown },
  update: null as Record<string, unknown> | null,
  filters: [] as unknown[],
}))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => {
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (c: string, v: unknown) => { h.filters.push([c, v]); return chain },
      gt: (c: string, v: unknown) => { h.filters.push([c, '>', v]); return chain },
      is: (c: string, v: unknown) => { h.filters.push([c, v]); return chain },
      update: (v: Record<string, unknown>) => { h.update = v; return chain },
      maybeSingle: async () => h.result,
      then: (r: (v: unknown) => void) => r(h.result),
    }
    return { auth: { getUser: async () => ({ data: { user: h.user } }) }, from: () => chain }
  },
}))
const { PATCH } = await import('../route')
const { GET } = await import('../../route')

const ID = '22222222-2222-4222-8222-222222222222'
const patch = (body: unknown, id = ID) => PATCH(new Request('https://app.test/x', { method: 'PATCH', body: JSON.stringify(body) }) as unknown as NextRequest, { params: Promise.resolve({ id }) })
const get = (q: string) => GET(new Request(`https://app.test/x${q}`) as unknown as NextRequest)

beforeEach(() => { Object.assign(h, { user: { id: 'user-1' }, result: { data: { id: ID }, error: null }, update: null, filters: [] }) })

describe('PATCH /api/v1/recurring-opening-balances/[id]', () => {
  it('takes the month out, and puts it back', async () => {
    expect((await patch({ removed: true })).status).toBe(204)
    expect(h.update).toEqual({ removed_at: expect.any(String) })
    expect(h.filters).toEqual([['id', ID], ['user_id', 'user-1']])
    expect((await patch({ removed: false })).status).toBe(204)
    expect(h.update).toEqual({ removed_at: null })
  })

  it('refuses what it cannot do', async () => {
    expect((await patch({})).status).toBe(400)
    expect((await patch({ removed: true }, 'nope')).status).toBe(400)
    h.result = { data: null, error: null }
    expect((await patch({ removed: true })).status).toBe(404)
    h.result = { data: null, error: { message: 'down' } }
    expect((await patch({ removed: true })).status).toBe(500)
    h.user = null
    expect((await patch({ removed: true })).status).toBe(401)
  })
})

describe('GET /api/v1/recurring-opening-balances', () => {
  it('answers for one month, without what was taken out or recorded whole', async () => {
    h.result = { data: [{ id: ID, amount_vnd: 5_000_000 }], error: null }
    expect(await (await get('?month=2026-11')).json()).toEqual({ balances: [{ id: ID, amount_vnd: 5_000_000 }] })
    expect(h.filters).toEqual([['user_id', 'user-1'], ['month', '2026-11-01'], ['removed_at', null], ['amount_vnd', '>', 0]])
  })

  it('has none while the table is on its way, and fails when it cannot be read', async () => {
    h.result = { data: null, error: { code: 'PGRST205' } }
    expect(await (await get('?month=2026-11')).json()).toEqual({ balances: [] })
    h.result = { data: null, error: { code: 'XX000' } }
    expect((await get('?month=2026-11')).status).toBe(500)
    expect((await get('?month=soon')).status).toBe(400)
    h.user = null
    expect((await get('?month=2026-11')).status).toBe(401)
  })
})
