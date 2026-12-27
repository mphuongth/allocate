import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The chart draws recorded days only. It used to make a line up from purchases when
// fewer than two days were recorded; an account that new now gets what it has.

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  results: {} as Record<string, { data: unknown; error: unknown }>,
}))

vi.mock('@/lib/supabase-server', () => {
  const chainFor = (table: string) => {
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      gte: () => chain,
      gt: () => chain,
      order: () => chain,
      then: (resolve: (v: unknown) => void) =>
        resolve(h.results[table] ?? { data: [], error: null }),
    }
    return chain
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: (table: string) => chainFor(table),
    }),
  }
})

const { GET } = await import('../route')

const req = () => new Request('https://app.test/api/v1/dashboard/history?range=all')

describe('GET /api/v1/dashboard/history', () => {
  beforeEach(() => {
    h.user = { id: 'user-1' }
    h.results = {}
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns 401 when unauthenticated', async () => {
    h.user = null
    const res = await GET(req())
    expect(res.status).toBe(401)
  })

  it('returns real snapshots when there are at least two', async () => {
    h.results.net_worth_snapshots = {
      data: [
        { snapshot_date: '2026-06-01', total_assets: 100 },
        { snapshot_date: '2026-07-01', total_assets: 150 },
      ],
      error: null,
    }
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([
      { date: '2026-06-01', value: 100, netWorth: 100 },
      { date: '2026-07-01', value: 150, netWorth: 150 },
    ])
  })

  it('takes off what was owed on each day, from the debt and its dated payments', async () => {
    h.results.net_worth_snapshots = { data: ['2026-01-31', '2026-02-20', '2026-03-20'].map((snapshot_date) => ({ snapshot_date, total_assets: 100_000 })), error: null }
    h.results.debts = { data: [{
      debt_id: 'd', debt_name: 'x', kind: 'installment', lender: null, principal_vnd: 12_000, interest_method: 'none', annual_rate_pct: 0, term_months: 12, monthly_payment_vnd: 1_000,
      first_due_date: '2026-03-15', created_at: '2026-02-15T03:00:00Z', debt_payments: [{ payment_id: 'p', paid_date: '2026-03-15', amount_vnd: 1_000, created_at: '2026-03-15T03:00:00Z' }],
    }], error: null }
    expect((await (await GET(req())).json()).map((p: { netWorth: number }) => p.netWorth)).toEqual([100_000, 88_000, 89_000])
  })

  it('still gives total assets, without a net worth, when the debts cannot be read', async () => {
    h.results.net_worth_snapshots = { data: [{ snapshot_date: '2026-06-01', total_assets: 100 }], error: null }
    h.results.debts = { data: null, error: { message: 'timeout' } }
    expect(await (await GET(req())).json()).toEqual([{ date: '2026-06-01', value: 100 }])
  })

  it('fails closed with 500 when the snapshot read errors', async () => {
    h.results.net_worth_snapshots = { data: null, error: { message: 'timeout' } }
    const res = await GET(req())
    expect(res.status).toBe(500)
  })

  it('makes nothing up for an account without recorded days', async () => {
    h.results.net_worth_snapshots = { data: [], error: null }
    const res = await GET(req())
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual([])
  })
})
