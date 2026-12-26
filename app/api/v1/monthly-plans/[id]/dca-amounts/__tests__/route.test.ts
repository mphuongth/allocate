import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  plan: { id: 'plan-1' } as { id: string } | null,
  fund: { dca_monthly_amount_vnd: 3_000_000 } as { dca_monthly_amount_vnd: number | null } | null,
  line: { fund_id: 'f' } as unknown,
  ownership: null as Response | null,
  history: [] as { until_month: string; amount_vnd: number }[],
  writes: [] as { table: string; payload: Record<string, unknown>; filters: [string, unknown][] }[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => { h.writes.push({ table: fn, payload: args, filters: [] }); return { error: null } },
    from: (table: string) => {
      const filters: [string, unknown][] = []
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (c: string, v: unknown) => { filters.push([c, v]); return chain },
        update: (payload: Record<string, unknown>) => { h.writes.push({ table, payload, filters }); return chain },
        in: (c: string, v: unknown) => { filters.push([c, v]); return chain },
        upsert: (payload: Record<string, unknown>) => { h.writes.push({ table, payload, filters }); return chain },
        single: async () => ({ data: h.plan, error: null }),
        maybeSingle: async () => ({ data: table === 'funds' ? h.fund : table === 'monthly_plans' ? { month: 1, year: 2027 } : h.line, error: null }),
        then: (r: (v: unknown) => void) => r({ data: table === 'recurring_amount_history' ? h.history : null, error: null }),
      }
      return chain
    },
  }),
}))
vi.mock('@/lib/assertOwned', () => ({ ownershipError: async () => h.ownership }))

const { POST } = await import('../route')
const { DELETE } = await import('../[fundId]/route')
const PLAN = '11111111-1111-4111-8111-111111111111'
const FUND = '22222222-2222-4222-8222-222222222222'
const post = (body: unknown) => POST(
  new Request('https://app.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as unknown as NextRequest,
  { params: Promise.resolve({ id: PLAN }) },
)
const del = () => DELETE({} as NextRequest, { params: Promise.resolve({ id: PLAN, fundId: FUND }) })

beforeEach(() => {
  Object.assign(h, { user: { id: 'user-1' }, plan: { id: 'plan-1' }, fund: { dca_monthly_amount_vnd: 3_000_000 }, line: { fund_id: 'f' }, ownership: null, history: [], writes: [] })
})

describe('a month\'s own DCA amount', () => {
  it('writes only this plan\'s line, never the fund or a purchase', async () => {
    expect((await post({ fund_id: FUND, amount_vnd: 2_000_000 })).status).toBe(200)
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]).toMatchObject({ table: 'plan_dca_amounts', payload: { amount_vnd: 2_000_000, is_override: true } })
    expect(h.writes[0].filters).toEqual([['plan_id', PLAN], ['fund_id', FUND]])
  })

  it.each([0, -1, 'x', undefined])('refuses %s', async (amount_vnd) => {
    expect((await post({ fund_id: FUND, amount_vnd })).status).toBe(400)
    expect(h.writes).toEqual([])
  })

  it('refuses a stranger, someone else\'s plan or fund, and a fund with no line', async () => {
    h.user = null
    expect((await post({ fund_id: FUND, amount_vnd: 1 })).status).toBe(401)
    h.user = { id: 'user-1' }; h.plan = null
    expect((await post({ fund_id: FUND, amount_vnd: 1 })).status).toBe(404)
    h.plan = { id: 'plan-1' }; h.ownership = new Response(null, { status: 403 })
    expect((await post({ fund_id: FUND, amount_vnd: 1 })).status).toBe(403)
    h.ownership = null; h.line = null
    expect((await post({ fund_id: FUND, amount_vnd: 1 })).status).toBe(404)
  })

  it('goes back to the fund\'s amount', async () => {
    expect((await del()).status).toBe(204)
    expect(h.writes[0]).toMatchObject({ payload: { amount_vnd: 3_000_000, is_override: false } })
    // A month before the fund's last change goes back to what it was then, and stays there.
    h.history = [{ until_month: '2027-02-01', amount_vnd: 2_500_000 }]; h.writes = []
    expect((await del()).status).toBe(204)
    expect(h.writes[0]).toMatchObject({ payload: { amount_vnd: 2_500_000, is_override: true } })
    h.fund = { dca_monthly_amount_vnd: null }
    expect((await del()).status).toBe(409)
  })

  it('from this month on: keeps the months before, then changes the fund', async () => {
    expect((await post({ fund_id: FUND, amount_vnd: 2_000_000, from_this_month: true })).status).toBe(200)
    expect(h.writes.map((w) => w.table)).toEqual(['keep_amount_before', 'funds', 'plan_dca_amounts'])
    expect(h.writes[0].payload).toEqual({ p_saving_id: null, p_fund_id: FUND, p_month: '2027-01-01', p_new_amount: 2_000_000 })
    expect(h.writes[1]).toMatchObject({ payload: { dca_monthly_amount_vnd: 2_000_000 } })
    expect(h.writes[2]).toMatchObject({ payload: { amount_vnd: 2_000_000, is_override: false } })
  })
})
