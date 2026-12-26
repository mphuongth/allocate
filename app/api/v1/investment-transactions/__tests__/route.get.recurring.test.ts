import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

// The history of one recurring saving: what was recorded for it, and the older
// deposits that settle one of its months without naming it.

const SAVING = '11111111-1111-4111-8111-111111111111'
const h = vi.hoisted(() => ({
  settled: { data: [] as { deposit_tx_id: string }[] | null, error: null as unknown },
  matched: [] as { deposit: { id: string } }[] | null,
  or: [] as string[],
  eq: [] as [string, unknown][],
}))

vi.mock('@/app/api/v1/recurring-savings/pinRecordedMonths', () => ({ matchRecordedMonths: async () => h.matched }))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: (table: string) => {
      const settled = table === 'recurring_saving_fulfillments'
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'is', 'in', 'gte', 'lte', 'not', 'order', 'range']) q[m] = () => q
      q.eq = (c: string, v: unknown) => { if (!settled) h.eq.push([c, v]); return q }
      q.or = (f: string) => { h.or.push(f); return q }
      q.then = (resolve: (v: unknown) => unknown) => resolve(settled ? h.settled : { data: [], error: null, count: 0 })
      return q
    },
  }),
}))

const { GET } = await import('../route')
const get = () => GET(new Request(`https://app.test/api/v1/investment-transactions?recurring_saving_id=${SAVING}`) as unknown as NextRequest)

beforeEach(() => {
  h.settled = { data: [], error: null }
  h.matched = []
  h.or = []
  h.eq = []
})

describe('GET /api/v1/investment-transactions — one recurring saving', () => {
  it('filters on the deposits recorded for it', async () => {
    expect((await get()).status).toBe(200)
    expect(h.eq).toContainEqual(['recurring_saving_id', SAVING])
  })
  it('adds the deposits that settled a month without naming it, each once', async () => {
    h.settled = { data: [{ deposit_tx_id: 'd1' }], error: null }
    h.matched = [{ deposit: { id: 'd1' } }, { deposit: { id: 'd2' } }]
    await get()
    expect(h.or).toContain(`recurring_saving_id.eq.${SAVING},transaction_id.in.(d1,d2)`)
  })
  it('fails rather than show a history with holes in it', async () => {
    h.matched = null
    expect((await get()).status).toBe(500)
    h.matched = []
    h.settled = { data: null, error: { message: 'boom' } }
    expect((await get()).status).toBe(500)
  })
})
