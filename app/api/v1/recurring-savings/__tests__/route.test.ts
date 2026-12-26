import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'

// When a month is requested, the GET flags each recurring saving as already
// settled for that month via recurring_saving_fulfillments. That second query
// dropped its error, so a failed read marked *every* saving unfulfilled (#533).
//
// That is the dangerous direction: the maturity "combine" picker uses this flag
// to avoid re-folding a recurring that has already been folded into a renewed
// deposit. Reporting a fulfilled saving as unfulfilled offers it for folding a
// second time — the exact double-count the flag exists to prevent. A read
// failure must fail closed, not degrade into the unsafe default.

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  results: {} as Record<string, { data: unknown; error: unknown }>,
}))

vi.mock('@/lib/supabase-server', () => {
  const chainFor = (table: string) => {
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      not: () => chain,
      or: () => chain,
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

const SAVING = {
  saving_id: 'saving-1',
  name: 'Monthly deposit',
  goal_id: 'goal-1',
  amount_vnd: 5_000_000,
  effective_from: null,
  effective_to: null,
  linked_deposit_tx_id: null,
  savings_goals: { goal_name: 'House' },
}

const req = (query = '') =>
  new Request(`https://app.test/api/v1/recurring-savings${query}`) as unknown as NextRequest

describe('GET /api/v1/recurring-savings', () => {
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

  // The maturity sheet folds the month into the renewed deposit. Money already
  // recorded for the month is in a deposit of its own, and must not go in twice.
  it('says what the month still misses once some of it is recorded', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    h.results.monthly_plans = { data: [{ id: 'plan-6' }], error: null }
    h.results.recurring_saving_overrides = { data: [{ recurring_saving_id: 'saving-1', monthly_amount_override_vnd: 2_334_488 }], error: null }
    h.results.active_investment_transactions = { data: [{ recurring_saving_id: 'saving-1', amount_vnd: 1_000_000 }], error: null }
    const one = await (await GET(req('?month=6&year=2026'))).json()
    expect(one.savings[0]).toMatchObject({ remaining_vnd: 1_334_488, fulfilled: false })

    h.results.active_investment_transactions = { data: [{ recurring_saving_id: 'saving-1', amount_vnd: 2_334_488 }], error: null }
    const all = await (await GET(req('?month=6&year=2026'))).json()
    expect(all.savings[0]).toMatchObject({ remaining_vnd: 0, fulfilled: true })
  })

  it('fails closed when what was recorded cannot be read', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    h.results.monthly_plans = { data: [{ id: 'plan-6' }], error: null }
    h.results.active_investment_transactions = { data: null, error: { message: 'boom' } }
    expect((await GET(req('?month=6&year=2026'))).status).toBe(500)
  })

  it('returns the savings when no month is requested', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    const res = await GET(req())
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ savings: [SAVING] })
  })

  it('returns an empty list for a user with no recurring savings', async () => {
    h.results.recurring_savings = { data: [], error: null }
    const res = await GET(req('?month=6&year=2026'))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ savings: [] })
  })

  it('flags a saving already fulfilled for the requested month', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    h.results.recurring_saving_fulfillments = {
      data: [{ recurring_saving_id: 'saving-1' }],
      error: null,
    }
    const res = await GET(req('?month=6&year=2026'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.savings[0].fulfilled).toBe(true)
  })

  it('leaves a saving unfulfilled when no fulfillment row exists', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    h.results.recurring_saving_fulfillments = { data: [], error: null }
    const res = await GET(req('?month=6&year=2026'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.savings[0].fulfilled).toBe(false)
  })

  it('fails closed with 500 when the fulfillment read errors', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    h.results.recurring_saving_fulfillments = { data: null, error: { message: 'timeout' } }
    const res = await GET(req('?month=6&year=2026'))
    expect(res.status).toBe(500)
  })

  it('never reports a saving as unfulfilled when the fulfillment read failed', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    h.results.recurring_saving_fulfillments = { data: null, error: { message: 'timeout' } }
    const res = await GET(req('?month=6&year=2026'))
    const body = await res.json()
    expect(body.savings).toBeUndefined()
  })

  // ── month/year are interpolated into a PostgREST .or(...) filter (#534) ──────
  it('rejects a malformed month before querying', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    const res = await GET(req('?month=6abc&year=2026'))
    expect(res.status).toBe(400)
  })

  it('rejects a month outside 1-12', async () => {
    const res = await GET(req('?month=13&year=2026'))
    expect(res.status).toBe(400)
  })

  it('rejects a year outside the supported range', async () => {
    const res = await GET(req('?month=6&year=1999'))
    expect(res.status).toBe(400)
  })

  it('rejects a value carrying PostgREST filter syntax', async () => {
    const res = await GET(req('?month=6&year=2026,effective_from.gte.1900-01-01'))
    expect(res.status).toBe(400)
  })

  it('rejects month without year rather than silently dropping the filter', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    const res = await GET(req('?month=6'))
    expect(res.status).toBe(400)
  })

  it('rejects year without month', async () => {
    const res = await GET(req('?year=2026'))
    expect(res.status).toBe(400)
  })

  it('still serves the unfiltered list when neither is supplied', async () => {
    h.results.recurring_savings = { data: [SAVING], error: null }
    const res = await GET(req())
    expect(res.status).toBe(200)
  })

  it('fails closed with 500 when the savings read errors', async () => {
    h.results.recurring_savings = { data: null, error: { message: 'timeout' } }
    const res = await GET(req())
    expect(res.status).toBe(500)
  })
})
