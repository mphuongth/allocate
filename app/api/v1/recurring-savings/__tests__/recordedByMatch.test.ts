import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

// A deposit logged before deposits named their saving, or outside "Record", settles
// a month by goal and amount alone. The Planning page shows that month as paid, so
// the list must not call the saving unrecorded, nor let it be deleted or stopped
// from that month on.

const SAVING = '22222222-2222-4222-8222-222222222222'
const GOAL = '44444444-4444-4444-8444-444444444444'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  recorded: [] as { item_id: string; last_month: string }[],
  failRead: null as string | null,
  writes: [] as string[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    rpc: async (fn: string) => {
      if (fn === 'last_recorded_months') return { data: h.recorded, error: null }
      h.writes.push(fn)
      return { data: null, error: null }
    },
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = []
      const result = () => table === h.failRead
        ? { data: null, error: { message: 'read failed' } }
        : { data: (h.tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }
      const chain: Record<string, unknown> = {
        select: () => chain,
        order: () => chain,
        eq: (c: string, v: unknown) => { if (c !== 'user_id') filters.push((r) => r[c] === v); return chain },
        in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return chain },
        update: () => { h.writes.push(`update ${table}`); return chain },
        delete: () => { h.writes.push(`delete ${table}`); return chain },
        maybeSingle: async () => { const r = result(); return { data: r.data?.[0] ?? null, error: r.error } },
        then: (resolve: (v: unknown) => void) => resolve(result()),
      }
      return chain
    },
  }),
}))

const { GET } = await import('../route')
const { DELETE } = await import('../[id]/route')
const { POST } = await import('../../recurring-off/route')

const request = (init?: RequestInit) => new Request('https://app.test/x?periods=true', init) as unknown as NextRequest
const list = () => GET(request())
const lastRecorded = async () => (await (await list()).json()).savings[0].last_recorded_month
const remove = () => DELETE(request({ method: 'DELETE' }), { params: Promise.resolve({ id: SAVING }) })
const stop = (action: string, from_month: string) => POST(request({ method: 'POST', body: JSON.stringify({ action, saving_id: SAVING, from_month }) }))

beforeEach(() => {
  h.failRead = null
  h.recorded = []
  h.writes = []
  h.tables = {
    recurring_savings: [{ saving_id: SAVING, goal_id: GOAL, name: 'TCB', amount_vnd: 16_190_000, effective_from: '2026-12-01', effective_to: null, auto_counted_through: null }],
    monthly_plans: [{ id: 'p12', year: 2026, month: 12 }],
    // December has an amount of its own, and that is what was paid.
    recurring_saving_overrides: [{ plan_id: 'p12', recurring_saving_id: SAVING, monthly_amount_override_vnd: 6_160_000 }],
    active_investment_transactions: [{ transaction_id: 'd12', goal_id: GOAL, asset_type: 'bank', transaction_type: 'investment', investment_date: '2026-12-04', amount_vnd: 6_160_000 }],
  }
})

describe('a month settled by a deposit that does not name its saving', () => {
  it('is the last recorded month in the list', async () => {
    expect(await lastRecorded()).toBe('2026-12')
  })

  it('keeps the later month when another one is on record', async () => {
    h.recorded = [{ item_id: SAVING, last_month: '2027-01-01' }]
    expect(await lastRecorded()).toBe('2027-01')
    h.recorded = [{ item_id: SAVING, last_month: '2026-11-01' }]
    expect(await lastRecorded()).toBe('2026-12')
  })

  it('keeps the saving from being deleted', async () => {
    const res = await remove()
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'has_records' })
    expect(h.writes).toEqual([])
  })

  it.each(['pause', 'end'])('allows %s only from a later month', async (action) => {
    const res = await stop(action, '2026-12')
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ last_recorded_month: '2026-12' })
    expect(h.writes).toEqual([])
    expect((await stop(action, '2027-01')).status).toBe(204)
  })

  it('leaves everything alone when the deposits cannot be read', async () => {
    h.failRead = 'active_investment_transactions'
    expect((await list()).status).toBe(500)
    expect((await remove()).status).toBe(500)
    expect((await stop('end', '2027-01')).status).toBe(500)
    expect(h.writes).toEqual([])
  })
})

it('a saving nothing was put into can still be deleted', async () => {
  h.tables.active_investment_transactions = []
  expect(await lastRecorded()).toBeNull()
  expect((await remove()).status).toBe(200)
  expect(h.writes).toEqual(['delete recurring_savings'])
})
