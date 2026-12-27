import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  fund: null as unknown,
  ended: null as { from_month: string } | null,
  tables: {} as Record<string, unknown[]>,
  recorded: [] as unknown[],
  calls: [] as unknown[],
  rpcError: null as { message: string } | null,
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      if (name === 'last_recorded_months') return { data: h.recorded, error: null }
      h.calls.push([name, args])
      return { data: null, error: h.rpcError }
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain, eq: () => chain, is: () => chain, order: () => chain,
        update: (payload: unknown) => { h.calls.push([table, payload]); return chain },
        maybeSingle: async () => ({ data: table === 'funds' ? h.fund : h.ended, error: null }),
        then: (r: (v: unknown) => void) => r({ data: h.tables[table] ?? [], error: null }),
      }
      return chain
    },
  }),
}))
vi.mock('@/lib/assertOwned', () => ({ ownershipError: async () => null, archivedGoalError: async () => null }))

const { GET } = await import('../route')
const { PUT, DELETE } = await import('../[fundId]/route')
const ID = '22222222-2222-4222-8222-222222222222'
const GOAL = '44444444-4444-4444-8444-444444444444'
const put = (body: unknown) => PUT(
  new Request('https://app.test/x', { method: 'PUT', body: JSON.stringify(body) }) as unknown as NextRequest,
  { params: Promise.resolve({ fundId: ID }) },
)

beforeEach(() => {
  Object.assign(h, { user: { id: 'user-1' }, ended: null, tables: {}, recorded: [], calls: [], rpcError: null, fund: { is_dca: true, dca_monthly_amount_vnd: 3_000_000, dca_goal_id: GOAL } })
})

describe('the DCA plans', () => {
  it('lists each fund with its earlier amounts, its months off and its last recorded month', async () => {
    h.tables = {
      funds: [{ id: ID, name: 'VESAF' }, { id: 'other', name: 'X' }],
      recurring_amount_history: [{ fund_id: ID, until_month: '2026-12-01', amount_vnd: 2 }],
      recurring_off_periods: [{ fund_id: 'other', kind: 'paused', from_month: '2027-01-01', to_month: null }],
    }
    h.recorded = [{ item_id: ID, last_month: '2026-12-01' }]
    const { funds } = await (await GET()).json()
    expect(funds).toEqual([
      { id: ID, name: 'VESAF', history: [{ until_month: '2026-12-01', amount_vnd: 2 }], off_periods: [], last_recorded_month: '2026-12' },
      { id: 'other', name: 'X', history: [], off_periods: [{ kind: 'paused', from_month: '2027-01-01', to_month: null }], last_recorded_month: null },
    ])
    h.user = null
    expect((await GET()).status).toBe(401)
  })

  it('changes the amount from a month on, keeping the months before first', async () => {
    expect((await put({ amount_vnd: 4_000_000, goal_id: GOAL, from_month: '2026-12' })).status).toBe(204)
    expect(h.calls).toEqual([
      ['keep_amount_before', { p_saving_id: null, p_fund_id: ID, p_month: '2026-12-01', p_new_amount: 4_000_000 }],
      ['funds', { is_dca: true, dca_monthly_amount_vnd: 4_000_000, dca_goal_id: GOAL }],
    ])
  })

  it('turns the DCA off again when its first month cannot be saved', async () => {
    h.fund = { is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null }
    h.rpcError = { message: 'function not found' }
    expect((await put({ amount_vnd: 4_000_000, goal_id: null, from_month: '2026-12' })).status).toBe(500)
    expect(h.calls.at(-1)).toEqual(['funds', { is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null }])
  })

  it('leaves the amounts alone when only the goal changes', async () => {
    expect((await put({ amount_vnd: 3_000_000, goal_id: null, from_month: '2026-12' })).status).toBe(204)
    expect(h.calls).toEqual([['funds', { is_dca: true, dca_monthly_amount_vnd: 3_000_000, dca_goal_id: null }]])
  })

  it('starts a DCA in its first month, up to its last', async () => {
    h.fund = { is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null }
    expect((await put({ amount_vnd: 1_000_000, goal_id: GOAL, from_month: '2027-01', to_month: '2027-12' })).status).toBe(204)
    expect(h.calls.slice(1)).toEqual([
      ['set_recurring_off', { p_saving_id: null, p_fund_id: ID, p_kind: 'not_started', p_from: null, p_to: '2027-01-01' }],
      ['set_recurring_off', { p_saving_id: null, p_fund_id: ID, p_kind: 'ended', p_from: '2028-01-01', p_to: null }],
    ])
  })

  it('takes the end off again', async () => {
    h.ended = { from_month: '2028-01-01' }
    expect((await put({ amount_vnd: 3_000_000, goal_id: GOAL, from_month: null, to_month: null })).status).toBe(204)
    expect(h.calls.slice(1)).toEqual([['resume_recurring', { p_saving_id: null, p_fund_id: ID, p_from: '2028-01-01' }]])
  })

  it('refuses a bad request, an unknown fund and a stranger', async () => {
    expect((await put({ amount_vnd: 0 })).status).toBe(400)
    expect((await put({ amount_vnd: 1, from_month: '2027-02', to_month: '2027-01' })).status).toBe(400)
    h.fund = null
    expect((await put({ amount_vnd: 1 })).status).toBe(404)
    h.user = null
    expect((await put({ amount_vnd: 1 })).status).toBe(401)
    expect(h.calls).toEqual([])
  })

  it('deletes only a DCA that was never bought in', async () => {
    const del = (id = ID) => DELETE(new Request('https://app.test/x') as unknown as NextRequest, { params: Promise.resolve({ fundId: id }) })
    h.fund = { name: 'VESAF', code: 'VESAF', fund_type: 'equity', nav: 30_000, nav_auto_sync: true }
    h.recorded = [{ item_id: ID, last_month: '2026-12-01' }]
    const refused = await del()
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'has_records' })
    expect(h.calls).toEqual([])

    h.recorded = []
    expect((await del()).status).toBe(204)
    expect(h.calls).toEqual([['disable_fund_dca', { p_fund_id: ID, p_name: 'VESAF', p_code: 'VESAF', p_fund_type: 'equity', p_nav: 30_000, p_nav_auto_sync: true }]])

    expect((await del('nope')).status).toBe(400)
    h.fund = null
    expect((await del()).status).toBe(404)
    h.user = null
    expect((await del()).status).toBe(401)
  })
})
