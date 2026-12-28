import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// A deposit recorded over the opening balance is corrected together with its month.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const [TX, GOAL, OTHER, BALANCE] = [1, 2, 3, 4].map(id)
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ calls: [] as { name: string; args: Record<string, unknown> }[], direct: 0, links: {} as { data: unknown; error: unknown }, rows: [] as Record<string, unknown>[], rowsError: null as unknown, rpcError: null as unknown }))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    from: (table: string) => {
      const q: Row = {}
      let paid = false
      for (const m of ['select', 'or', 'is']) q[m] = () => q
      q.eq = (column: string) => { if (column === 'moved_to_fund_tx_id') paid = true; return q }
      q.update = () => { h.direct++; return q }
      q.single = async () => ({ data: table === 'savings_goals' ? { goal_id: OTHER } : h.rows[0], error: null })
      q.then = (resolve: (v: unknown) => void) => resolve(table === 'opening_balance_deposits' ? h.links : paid ? { data: [], error: null } : { data: h.rows, error: h.rowsError })
      return q
    },
    rpc: (name: string, args: Row) => { h.calls.push({ name, args }); return { single: async () => ({ data: h.rpcError ? null : { transaction_id: TX }, error: h.rpcError }) } },
  }),
}))
const { PUT } = await import('../route')
const opening = await import('../opening-balance/route')

const params = { params: Promise.resolve({ id: TX }) }
const put = async (body: unknown) => { const r = await PUT(new NextRequest('https://app.test/x', { method: 'PUT', body: JSON.stringify(body) }), params); return [r.status, (await r.json()).code] }
const get = async (p = params) => { const r = await opening.GET(new NextRequest('https://app.test/x'), p); return { status: r.status, body: await r.json() } }
const row = (over: Row = {}): Row => ({ transaction_id: TX, asset_type: 'bank', transaction_type: 'investment', goal_id: GOAL, amount_vnd: 5e6, investment_date: '2026-11-05', expiry_date: null, interest_rate: 4, plan_month: '2026-11-01', recurring_saving_id: 's', renewed_from_transaction_id: null, ...over })
const link = (over: Row = {}) => ({ amount_vnd: 5e6, recurring_opening_balances: { id: BALANCE, month: '2026-11-01', amount_vnd: 0, removed_at: null, ...over } })

beforeEach(() => { h.calls = []; h.direct = 0; h.links = { data: [link()], error: null }; h.rows = [row()]; h.rowsError = null; h.rpcError = null })

describe('PUT on a deposit recorded over the opening balance', () => {
  it('sends the amount and how much of it was already there in one call', async () => {
    expect(await put({ asset_type: 'bank', goal_id: GOAL, amount_vnd: 3e6, investment_date: '2026-12-05', opening_part_vnd: 3e6 })).toEqual([200, undefined])
    expect(h.calls).toEqual([{ name: 'edit_over_opening_balance', args: { p_balance_id: BALANCE, p_transaction_id: TX, p_part_vnd: 3e6, p_changes: expect.objectContaining({ amount_vnd: 3e6, investment_date: '2026-12-05' }) } }])
    // It stays the month's, whatever day it is moved to.
    expect(h.calls[0].args.p_changes).not.toHaveProperty('plan_month')
    expect(h.direct).toBe(0)
  })

  it('corrects a tranche of a book the same way', async () => {
    h.rows = [row({ deposit_group_id: OTHER })]
    expect(await put({ amount_vnd: 3e6, opening_part_vnd: 3e6 })).toEqual([200, undefined])
    expect(h.calls).toEqual([{ name: 'edit_over_opening_balance', args: expect.objectContaining({ p_part_vnd: 3e6, p_book: expect.objectContaining({ set_amount: true, amount_vnd: 3e6, set_goal: false, set_rate: false }) }) }])
    h.rpcError = { message: 'opening balance: not enough left' }
    expect(await put({ amount_vnd: 3e6, opening_part_vnd: 3e6 })).toEqual([409, 'opening_balance_changed'])
  })

  it('needs no answer when the amount stays', async () => {
    expect(await put({ amount_vnd: 5e6, interest_rate: 6 })).toEqual([200, undefined])
    expect(h.calls[0].args.p_part_vnd).toBe(5e6)
  })

  it('refuses an amount without its answer, or with one that does not fit', async () => {
    expect(await put({ amount_vnd: 3e6 })).toEqual([409, 'opening_balance_changed'])
    expect(await put({ amount_vnd: 3e6, opening_part_vnd: 1e6 })).toEqual([409, 'opening_balance_changed'])
    expect(await put({ amount_vnd: 7e6, opening_part_vnd: 7e6 })).toEqual([409, 'opening_balance_changed'])
    expect((await put({ amount_vnd: 3e6, opening_part_vnd: 1.5 }))[0]).toBe(400)
    expect(h.calls).toEqual([])
  })

  it('refuses another kind of asset, goal or plan month', async () => {
    for (const body of [{ asset_type: 'gold' }, { goal_id: OTHER }, { goal_id: null }, { plan_month: '2026-12' }]) expect(await put(body)).toEqual([409, 'opening_balance_linked'])
    expect(h.calls).toEqual([])
  })

  it('refuses to go below, or past the day of, what was withdrawn since', async () => {
    h.rows = [row(), row({ transaction_id: 'w', transaction_type: 'withdrawal', investment_date: '2026-11-20', principal_withdrawn: 4e6 })]
    expect(await put({ amount_vnd: 3e6, opening_part_vnd: 3e6 })).toEqual([409, 'opening_balance_dependents'])
    expect(await put({ investment_date: '2026-11-21' })).toEqual([409, 'opening_balance_dependents'])
    expect(await put({ amount_vnd: 4e6, opening_part_vnd: 4e6 })).toEqual([200, undefined])
  })

  it('passes a refusal of the database on, and writes nothing when it cannot be read', async () => {
    h.rpcError = { message: 'opening balance: linked' }
    expect(await put({ interest_rate: 6 })).toEqual([409, 'opening_balance_linked'])
    h.links = { data: null, error: { code: 'X' } }
    expect((await put({ interest_rate: 6 }))[0]).toBe(500)
  })

  it('leaves every other deposit as it was, also before the table is there', async () => {
    for (const links of [{ data: [], error: null }, { data: null, error: { code: 'PGRST205' } }]) {
      h.links = links
      expect(await put({ amount_vnd: 3e6 })).toEqual([200, undefined])
    }
    expect(h.calls).toEqual([])
    expect(h.direct).toBe(2)
  })
})

describe('GET the opening balance behind a deposit', () => {
  it('says what it stands for and what rests on it', async () => {
    h.links.data = [{ ...link({ amount_vnd: 2e6 }), amount_vnd: 3e6 }]
    h.rows = [row({ amount_vnd: 3e6 }), row({ transaction_id: 'w2', transaction_type: 'withdrawal', investment_date: '2026-12-02', principal_withdrawn: 1e6, moved_to_fund_tx_id: 'f' }),
      row({ transaction_id: 'w1', transaction_type: 'withdrawal', investment_date: '2026-12-01', amount_vnd: 5e5 })]
    const { body: { recorded } } = await get()
    expect(recorded).toMatchObject({ balanceId: BALANCE, month: '2026-11', part: 3e6, left: 2e6, countedYm: '2026-11', fixed: null, deposit: { amount: 3e6, rate: 4 },
      dependents: [{ kind: 'withdrawal', date: '2026-12-01', amount: 5e5 }, { kind: 'move', date: '2026-12-02', amount: 1e6 }] })
  })

  it('marks an amount that is no longer the recorded one', async () => {
    h.rows = [row({ plan_month: null }), row({ transaction_id: 'c', renewed_from_transaction_id: TX })]
    expect((await get()).body.recorded).toMatchObject({ fixed: 'renewed', contributed: 5e6, dependents: [{ kind: 'renewal' }] })
    h.rows = [row(), row({ transaction_id: 't' })]
    h.links.data = [link({ removed_at: 'x', amount_vnd: 9 }), link()]
    expect((await get()).body.recorded).toMatchObject({ fixed: 'several', part: 1e7, left: 0, dependents: [{ kind: 'topup' }] })
  })

  it('is null for any other deposit, and says when it could not be read', async () => {
    h.links.data = []
    expect((await get()).body).toEqual({ recorded: null })
    h.links.data = [link()]; h.rows = []
    expect((await get()).body).toEqual({ recorded: null })
    h.rowsError = { code: 'X' }
    expect((await get()).status).toBe(500)
    expect((await get({ params: Promise.resolve({ id: 'x' }) })).status).toBe(400)
  })
})
