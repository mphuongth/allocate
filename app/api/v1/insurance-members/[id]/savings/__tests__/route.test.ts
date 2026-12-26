import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'

// The savings history lists what the user recorded for an insurance member, and
// nothing else: the monthly plan is an intention, not money put aside (#845).
// `totalSaved` must reconcile with the dashboard's "Saved" amount, so a failed
// read is a 500, never an empty history behind a 200 (#529).

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  results: {} as Record<string, { data: unknown; error: unknown }>,
}))

vi.mock('@/lib/supabase-server', () => {
  const get = (table: string) => h.results[table] ?? { data: [], error: null }
  const chainFor = (table: string) => {
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      single: async () => get(table),
      then: (resolve: (v: unknown) => void) => resolve(get(table)),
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

const MEMBER_ID = '11111111-1111-4111-8111-111111111111'
const PLAN_ID = '22222222-2222-4222-8222-222222222222'

const call = () =>
  GET(new Request(`https://app.test/api/v1/insurance-members/${MEMBER_ID}/savings`) as unknown as NextRequest, {
    params: Promise.resolve({ id: MEMBER_ID }),
  })

const member = { user_id: 'user-1', last_payment_date: null as string | null, annual_payment_vnd: 12_000_000, created_at: '2025-06-01T00:00:00Z' }

function seedHappyPath() {
  h.results.insurance_members = { data: member, error: null }
  h.results.insurance_savings = {
    data: [{ id: 'saving-1', amount_saved_vnd: 500_000, saved_date: '2026-01-15', created_at: null }],
    error: null,
  }
  h.results.monthly_plans = { data: [{ id: PLAN_ID, month: 1, year: 2026 }], error: null }
}

describe('GET /api/v1/insurance-members/[id]/savings', () => {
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
    expect((await call()).status).toBe(401)
  })

  it('returns 404 when the member does not exist', async () => {
    h.results.insurance_members = { data: null, error: { message: 'no rows' } }
    expect((await call()).status).toBe(404)
  })

  it('returns 403 when the member belongs to another user', async () => {
    h.results.insurance_members = { data: { ...member, user_id: 'user-2' }, error: null }
    expect((await call()).status).toBe(403)
  })

  it('counts recorded amounts only, not the month the plan set aside', async () => {
    seedHappyPath()
    const res = await call()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.entries).toEqual([{ id: 'saving-1', amount: 500_000, date: '2026-01-15' }])
    expect(body.totalSaved).toBe(500_000)
  })

  it('lists money that funded a paid premium apart from the open total', async () => {
    seedHappyPath()
    h.results.insurance_members = { data: { ...member, last_payment_date: '2026-02-01' }, error: null }
    const body = await (await call()).json()
    expect(body.entries).toEqual([])
    expect(body.totalSaved).toBe(0)
    expect(body.past).toEqual([{ id: 'saving-1', amount: 500_000, date: '2026-01-15' }])
    expect(body.pending).toEqual([{ month: '2026-01', amount: 500_000, closed: true }])
    expect(body.payments).toEqual([{ date: '2026-02-01', period: null }])
  })

  it('says which period each payment settled, not only the day it was made', async () => {
    seedHappyPath()
    h.results.insurance_members = { data: { ...member, payment_date: '2028-04-15', last_payment_date: '2026-12-26', prev_payment_date: '2027-04-15', prev_last_payment_date: '2026-04-10' }, error: null }
    const body = await (await call()).json()
    expect(body.payments).toEqual([{ date: '2026-12-26', period: '2027-04-15' }, { date: '2026-04-10', period: '2026-04-15' }])
  })

  it('leaves out a month skipped in the plan and uses its changed amount', async () => {
    seedHappyPath()
    h.results.insurance_savings = { data: [], error: null }
    h.results.plan_insurance_member_overrides = { data: [{ plan_id: PLAN_ID, monthly_amount_override_vnd: 700_000 }], error: null }
    expect((await (await call()).json()).pending).toEqual([{ month: '2026-01', amount: 700_000, closed: false }])
    h.results.plan_excluded_insurance_members = { data: [{ plan_id: PLAN_ID }], error: null }
    expect((await (await call()).json()).pending).toEqual([])
  })

  // Any of these missing would offer the wrong months or amounts to record.
  it.each(['monthly_plans', 'plan_excluded_insurance_members', 'plan_insurance_member_overrides'])('fails closed with 500 when %s cannot be read', async (table) => {
    seedHappyPath()
    h.results[table] = { data: null, error: { message: 'timeout' } }
    expect((await call()).status).toBe(500)
  })

  it('returns a valid empty history for a member with no savings, plan or not', async () => {
    h.results.insurance_members = { data: member, error: null }
    h.results.insurance_savings = { data: [], error: null }
    h.results.monthly_plans = { data: [{ id: PLAN_ID, month: 1, year: 2026 }], error: null }
    const res = await call()
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      entries: [], totalSaved: 0, past: [], payments: [], pending: [{ month: '2026-01', amount: 1_000_000, closed: false }],
    })
  })

  it('fails closed with 500 when the manual-savings read errors', async () => {
    seedHappyPath()
    h.results.insurance_savings = { data: null, error: { message: 'timeout' } }
    expect((await call()).status).toBe(500)
  })

  it('never returns a partial total alongside a 200', async () => {
    seedHappyPath()
    h.results.insurance_savings = { data: null, error: { message: 'timeout' } }
    const res = await call()
    const body = await res.json()
    expect(body.totalSaved).toBeUndefined()
    expect(body.entries).toBeUndefined()
  })

  it('does not leak the database message to the client', async () => {
    seedHappyPath()
    h.results.insurance_savings = { data: null, error: { message: 'relation "insurance_savings" does not exist' } }
    const res = await call()
    expect(JSON.stringify(await res.json())).not.toContain('does not exist')
  })
})
