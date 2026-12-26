import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { matchRecurringDeposits } from '@/lib/finance'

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
      'upsert recurring_saving_fulfillments', 'update recurring_savings',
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
    expect(h.writes.map((w) => w.op)).toEqual(['update', 'update'])
  })

  it.each(['monthly_plans', 'active_investment_transactions', 'recurring_saving_overrides', 'recurring_saving_fulfillments'])(
    'leaves the saving alone when %s cannot be read', async (table) => {
      h.failRead = table
      expect((await put({ amount_vnd: 2_500_000 })).status).toBe(500)
      expect(h.writes).toEqual([])
    })
})

describe('PUT /api/v1/recurring-savings/[id] — a new amount from one month on (#905)', () => {
  const payloads = (table: string, op: string) =>
    h.writes.filter((w) => w.table === table && w.op === op).flatMap((w) => w.payload as Row[])

  beforeEach(() => {
    h.tables.recurring_savings = [saving(SAVING)]
    h.tables.monthly_plans = [10, 11, 12].map((month) => ({ id: `p${month}`, year: 2026, month })).concat({ id: 'p13', year: 2027, month: 1 })
    // October was given its own amount; December is recorded.
    h.tables.recurring_saving_overrides = [{ plan_id: 'p10', recurring_saving_id: SAVING, monthly_amount_override_vnd: 1_000_000 }]
  })

  it('keeps every earlier month, recorded or not, at what it counted before', async () => {
    const count = (amount: number, overrides: Row[], fulfillments: Row[]) => matchRecurringDeposits(
      [{ ...saving(SAVING), amount_vnd: amount }],
      h.tables.monthly_plans as never, overrides as never,
      [{ id: 'd12', month: '2026-12', goalId: GOAL, amount: 2_000_000 }], fulfillments as never,
    ).contributions.map((c) => [c.date.slice(0, 7), c.amount])
    const overrides = h.tables.recurring_saving_overrides
    expect(count(2_000_000, overrides, [])).toEqual([['2026-10', 1_000_000], ['2026-11', 2_000_000], ['2027-01', 2_000_000]])

    expect((await put({ amount_vnd: 2_500_000, amount_from: '2027-01' })).status).toBe(200)
    const kept = h.writes.find((w) => w.table === 'recurring_saving_overrides')!
    expect(kept.opts).toEqual({ onConflict: 'plan_id,recurring_saving_id', ignoreDuplicates: true })
    // Kept before the amount changes, so a failure in between moves no figure.
    expect(h.writes.at(-1)).toMatchObject({ table: 'recurring_savings', op: 'update', payload: { amount_vnd: 2_500_000 } })

    const added = payloads('recurring_saving_overrides', 'upsert').filter((o) => o.plan_id !== 'p10')
    expect(count(2_500_000, [...overrides, ...added], payloads('recurring_saving_fulfillments', 'upsert')))
      .toEqual([['2026-10', 1_000_000], ['2026-11', 2_000_000], ['2027-01', 2_500_000]])
  })

  it('writes no month amounts when the edit is for every month', async () => {
    await put({ amount_vnd: 2_500_000 })
    expect(payloads('recurring_saving_overrides', 'upsert')).toEqual([])
  })

  it('refuses a malformed month and leaves the saving alone', async () => {
    expect((await put({ amount_vnd: 2_500_000, amount_from: 'soon' })).status).toBe(400)
    expect(h.writes).toEqual([])
  })
})
