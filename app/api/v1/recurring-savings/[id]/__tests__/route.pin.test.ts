import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

// #899: editing a recurring saving after logging its month counted the month
// twice. The route must tie logged months to their deposits BEFORE the edit.

const SAVING = '22222222-2222-4222-8222-222222222222'
const OTHER = '33333333-3333-4333-8333-333333333333'
const GOAL = '44444444-4444-4444-8444-444444444444'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failRead: null as string | null,
  writes: [] as { table: string; op: string; payload: unknown; opts?: unknown }[],
}))

// A small in-memory store: filters apply, so the test sees what each query asks.
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    rpc: async (fn: string, args: unknown) => { h.writes.push({ table: fn, op: 'rpc', payload: args }); return { data: null, error: null } },
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = []
      let write = false
      const result = () => table === h.failRead && !write
        ? { data: null, error: { message: 'read failed' } }
        : { data: (h.tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }
      const one = async () => { const r = result(); return { data: r.data?.[0] ?? null, error: r.error } }
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (c: string, v: unknown) => { if (c !== 'user_id') filters.push((r) => r[c] === v); return chain },
        is: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return chain },
        in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return chain },
        update: (payload: unknown) => { write = true; h.writes.push({ table, op: 'update', payload }); return chain },
        upsert: (payload: unknown, opts: unknown) => { write = true; h.writes.push({ table, op: 'upsert', payload, opts }); return chain },
        single: one,
        maybeSingle: one,
        then: (resolve: (v: unknown) => void) => resolve(result()),
      }
      return chain
    },
  }),
}))
vi.mock('@/lib/assertOwned', () => ({ ownershipError: async () => null, archivedGoalError: async () => null }))

const { PUT } = await import('../route')
const put = (body: unknown) =>
  PUT(new Request('https://app.test/x', { method: 'PUT', body: JSON.stringify(body) }) as unknown as NextRequest,
    { params: Promise.resolve({ id: SAVING }) })

const saving = (saving_id: string) => ({
  saving_id, goal_id: GOAL, name: 'Vikki', amount_vnd: 2_000_000, effective_from: null, effective_to: null, auto_counted_through: '2999-12-01',
})
const deposit = (transaction_id: string, investment_date: string, amount_vnd = 2_000_000) => ({
  transaction_id, goal_id: GOAL, asset_type: 'bank', transaction_type: 'investment', investment_date, amount_vnd,
})

beforeEach(() => {
  h.failRead = null
  h.writes = []
  h.tables = {
    recurring_savings: [saving(OTHER), saving(SAVING)],
    monthly_plans: [{ id: 'p11', year: 2026, month: 11 }, { id: 'p12', year: 2026, month: 12 }],
    recurring_saving_overrides: [],
    recurring_saving_fulfillments: [],
    active_investment_transactions: [deposit('d12', '2026-12-05'), deposit('extra', '2026-12-06', 700_000)],
  }
})

describe('PUT /api/v1/recurring-savings/[id] — logged months (#899)', () => {
  it('ties the logged month to its deposit, then changes the amount', async () => {
    expect((await put({ amount_vnd: 2_500_000 })).status).toBe(200)
    expect(h.writes.map((w) => `${w.op} ${w.table}`)).toEqual([
      'upsert recurring_saving_fulfillments', 'rpc keep_amount_before', 'update recurring_savings',
    ])
    // Only December, only its own deposit, at the amount really paid.
    expect(h.writes[0].payload).toEqual([{
      user_id: 'user-1', recurring_saving_id: SAVING, ym: '2026-12', amount_vnd: 2_000_000,
      source: 'deposit-match', deposit_tx_id: 'd12',
    }])
    expect(h.writes[0].opts).toEqual({ onConflict: 'recurring_saving_id,ym', ignoreDuplicates: true })
  })

  it('does the same when the goal changes', async () => {
    await put({ goal_id: null })
    expect(h.writes[0]).toMatchObject({ op: 'upsert', table: 'recurring_saving_fulfillments' })
  })

  it('writes no pin when nothing was logged, or on a rename', async () => {
    await put({ name: 'New name' })
    h.tables.active_investment_transactions = []
    await put({ amount_vnd: 2_500_000 })
    expect(h.writes.map((w) => w.op)).toEqual(['update', 'rpc', 'update'])
  })

  it.each(['monthly_plans', 'active_investment_transactions', 'recurring_saving_overrides', 'recurring_saving_fulfillments'])(
    'leaves the saving alone when %s cannot be read', async (table) => {
      h.failRead = table
      expect((await put({ amount_vnd: 2_500_000 })).status).toBe(500)
      expect(h.writes).toEqual([])
    })
})

// What the months keep is the database's work (supabase/tests/recurring_periods.test.sql).
describe('PUT /api/v1/recurring-savings/[id] — a new amount from one month on (#905)', () => {
  const kept = () => h.writes.find((w) => w.table === 'keep_amount_before')?.payload

  it('keeps the months before, and does so before the amount changes', async () => {
    expect((await put({ amount_vnd: 2_500_000, amount_from: '2027-01' })).status).toBe(200)
    expect(kept()).toEqual({ p_saving_id: SAVING, p_fund_id: null, p_month: '2027-01-01', p_new_amount: 2_500_000 })
    expect(h.writes.at(-1)).toMatchObject({ table: 'recurring_savings', op: 'update', payload: { amount_vnd: 2_500_000 } })
  })

  it('keeps none when the edit is for every month', async () => {
    await put({ amount_vnd: 2_500_000 })
    expect(kept()).toMatchObject({ p_month: null })
  })

  it('refuses a malformed month and leaves the saving alone', async () => {
    expect((await put({ amount_vnd: 2_500_000, amount_from: 'soon' })).status).toBe(400)
    expect(h.writes).toEqual([])
  })
})
