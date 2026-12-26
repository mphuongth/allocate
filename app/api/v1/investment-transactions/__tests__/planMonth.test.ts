import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// A purchase recorded from December's plan but dated 26 November raised
// December's actual. The day decides the month, unless the user names one.

const NOV = '33333333-3333-4333-8333-333333333311'
const DEC = '33333333-3333-4333-8333-333333333312'
const FUND = '22222222-2222-4222-8222-222222222222'
const TX = '11111111-1111-4111-8111-111111111111'

const h = vi.hoisted(() => ({
  written: null as Record<string, unknown> | null,
  existing: {} as Record<string, unknown>,
  months: {} as Record<string, string>,
  rpc: 0,
}))

vi.mock('@/lib/supabase-server', () => {
  const chain = (table: string) => {
    let op = 'select'
    const where: Record<string, unknown> = {}
    const c: Record<string, unknown> = {
      select: () => c,
      eq: (col: string, val: unknown) => { where[col] = val; return c },
      insert: (p: Record<string, unknown>) => { op = 'write'; h.written = p; return c },
      update: (p: Record<string, unknown>) => { op = 'write'; h.written = p; return c },
      single: async () => {
        if (op === 'write') return { data: { transaction_id: TX }, error: null }
        if (table === 'funds') return { data: { id: FUND }, error: null }
        if (table === 'monthly_plans') return { data: { id: DEC, year: 2026, month: 12 }, error: null }
        return { data: h.existing, error: null }
      },
      maybeSingle: async () => {
        const id = h.months[`${where.year}-${where.month}`]
        return { data: id ? { id } : null, error: null }
      },
      then: (ok: (v: unknown) => unknown) => ok({ data: null, error: null }),
    }
    return c
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
      from: chain,
      rpc: () => { h.rpc += 1; return { single: async () => ({ data: { transaction_id: TX }, error: null }) } },
    }),
  }
})

const { POST } = await import('../route')
const { PUT } = await import('../[id]/route')
const url = 'https://app.test/api/v1/investment-transactions'
const body = (over: Record<string, unknown>) => JSON.stringify({ asset_type: 'fund', fund_id: FUND, amount_vnd: 100_000, unit_price: 20_000, units: 5, ...over })
const post = (over: Record<string, unknown>) => POST(new NextRequest(url, { method: 'POST', body: body({ plan_id: DEC, ...over }) }))
const put = (over: Record<string, unknown>) => PUT(new NextRequest(`${url}/${TX}`, { method: 'PUT', body: body(over) }), { params: Promise.resolve({ id: TX }) })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-26T03:00:00Z'))
  h.written = null
  h.rpc = 0
  h.months = { '2026-11': NOV, '2026-12': DEC }
  h.existing = { asset_type: 'fund', transaction_type: 'investment', fund_id: FUND, goal_id: null, investment_date: '2026-12-10', plan_month: '2026-12-01', units: 5 }
})
afterEach(() => { vi.useRealTimers() })

describe('POST — the month a contribution counts for', () => {
  it('is the plan it was recorded from, when its day is in that month', async () => {
    await post({ investment_date: '2026-12-26' })
    expect(h.written).toMatchObject({ plan_id: DEC, plan_month: '2026-12-01' })
  })
  it('is the month of its day, even recorded from another plan', async () => {
    await post({ investment_date: '2026-11-26' })
    expect(h.written).toMatchObject({ plan_id: NOV, plan_month: '2026-11-01' })
  })
  it('is another one only when the user names it', async () => {
    await post({ investment_date: '2026-11-26', plan_month: '2026-12' })
    expect(h.written).toMatchObject({ plan_id: DEC, plan_month: '2026-12-01' })
  })
  it('is remembered while that month has no plan', async () => {
    await post({ investment_date: '2026-10-26' })
    expect(h.written).toMatchObject({ plan_id: null, plan_month: '2026-10-01' })
  })
  it('refuses a malformed month', async () => {
    expect((await post({ investment_date: '2026-11-26', plan_month: '2026-13' })).status).toBe(400)
  })
})

describe('PUT — an edited day', () => {
  it('takes the contribution to the other month', async () => {
    await put({ investment_date: '2026-11-26' })
    expect(h.written).toMatchObject({ investment_date: '2026-11-26', plan_month: '2026-11-01' })
  })
  it('leaves it where the user keeps it', async () => {
    await put({ investment_date: '2026-11-26', plan_month: '2026-12' })
    expect(h.written).not.toHaveProperty('plan_month')
  })
  it('gives no month to a transaction that is no plan contribution', async () => {
    h.existing.plan_month = null
    await put({ investment_date: '2026-11-26', plan_month: '2026-11' })
    expect(h.written).not.toHaveProperty('plan_month')
  })
  it('moves a book tranche too, whose own update knows no plans', async () => {
    h.existing = { ...h.existing, asset_type: 'bank', deposit_group_id: TX }
    const res = await put({ asset_type: 'bank', fund_id: null, investment_date: '2026-11-26' })
    expect(res.status).toBe(200)
    expect(h.rpc).toBe(1)
    expect(h.written).toEqual({ plan_month: '2026-11-01' })
  })
})
