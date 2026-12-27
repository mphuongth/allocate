import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// A deposit that records money the opening balance already counts is written together
// with the change to that month, or not at all.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const [GOAL, SAVING, PLAN, BALANCE, BOOK] = [1, 2, 3, 4, 5].map(id)
const h = vi.hoisted(() => ({ calls: [] as { name: string; args: Record<string, unknown> }[], result: {} as { data: unknown; error: { message: string } | null } }))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => {
    const rows: Record<string, unknown> = {
      savings_goals: { goal_id: GOAL, completed_at: null }, monthly_plans: { id: PLAN, year: 2026, month: 11 },
      recurring_savings: { goal_id: GOAL, linked_deposit_tx_id: BOOK },
    }
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
      from: (table: string) => {
        const q: Record<string, unknown> = {}
        for (const m of ['select', 'eq', 'not', 'is', 'in']) q[m] = () => q
        q.single = q.maybeSingle = async () => ({ data: rows[table] ?? null, error: null })
        q.insert = () => { throw new Error('written on its own') }
        return q
      },
      rpc: (name: string, args: Record<string, unknown>) => { h.calls.push({ name, args }); return { single: async () => h.result } },
    }
  },
}))
const { POST } = await import('../route')
const topup = await import('../../recurring-savings/[id]/topup/route')

const DEPOSIT = { asset_type: 'bank', investment_date: '2026-11-05', amount_vnd: 5_000_000, goal_id: GOAL, plan_id: PLAN, recurring_saving_id: SAVING, replaces_opening_balance_id: BALANCE }
const request = (body: unknown) => new NextRequest('https://app.test/x', { method: 'POST', body: JSON.stringify(body) })
const post = (body: unknown) => POST(request(body))
const pay = (body: unknown) => topup.POST(request(body), { params: Promise.resolve({ id: SAVING }) })
const TOPUP = { book_id: BOOK, amount_vnd: 5_000_000, interest_rate: 5, investment_date: '2026-11-05', ym: '2026-11', plan_id: PLAN, replaces_opening_balance_id: BALANCE }

beforeEach(() => { h.calls = []; h.result = { data: { transaction_id: 't' }, error: null } })

describe('a deposit in place of an opening balance', () => {
  it('goes through one call that also takes the month out', async () => {
    expect((await post(DEPOSIT)).status).toBe(201)
    expect(h.calls).toEqual([{ name: 'record_over_opening_balance', args: { p_balance_id: BALANCE, p_deposit: expect.objectContaining({ amount_vnd: 5_000_000, recurring_saving_id: SAVING, goal_id: GOAL, plan_month: '2026-11-01' }) } }])
  })

  it('does the same for a top-up of the linked book', async () => {
    expect((await pay(TOPUP)).status).toBe(201)
    expect(h.calls).toEqual([{ name: 'record_over_opening_balance', args: { p_balance_id: BALANCE, p_topup: { book_id: BOOK, amount_vnd: 5_000_000, interest_rate: 5, investment_date: '2026-11-05', saving_id: SAVING, ym: '2026-11', plan_id: PLAN } } }])
  })

  it('says why it was refused', async () => {
    for (const [message, code] of [['opening balance: too small', 'opening_balance_too_large'], ['opening balance: gone', 'opening_balance_changed'], ['opening balance: another goal', 'opening_balance_changed']]) {
      h.result = { data: null, error: { message } }
      for (const res of [await post(DEPOSIT), await pay(TOPUP)]) {
        expect(res.status).toBe(409)
        expect((await res.json()).code).toBe(code)
      }
    }
  })

  it('is only for a deposit of a recurring saving', async () => {
    expect((await post({ ...DEPOSIT, recurring_saving_id: undefined })).status).toBe(400)
    expect((await post({ ...DEPOSIT, replaces_opening_balance_id: 'x' })).status).toBe(400)
    expect(h.calls).toEqual([])
  })
})
