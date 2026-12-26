import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { addDaysIso, todayIso } from '@/lib/dates'

// An import can be filed under a goal (#906). The picker offers only the user's
// active goals, but the request is what has to be refused.
const FUND_ID = '550e8400-e29b-41d4-a716-446655440000'
const GOAL_ID = '550e8400-e29b-41d4-a716-446655440001'

const h = vi.hoisted(() => ({
  goal: null as { goal_id: string; completed_at: string | null } | null,
  insertError: null as { message: string } | null,
  inserted: [] as Record<string, unknown>[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => {
      const c: Record<string, unknown> = {
        select: () => c, eq: () => c, in: () => c,
        maybeSingle: async () => ({ data: h.goal, error: null }),
        insert: (rows: typeof h.inserted) => ({ select: async () => {
          if (!h.insertError) h.inserted = rows
          return { data: h.insertError ? null : rows.map((_, i) => ({ transaction_id: `t${i}` })), error: h.insertError }
        } }),
        then: (resolve: (v: unknown) => void) => resolve({ data: [{ id: '550e8400-e29b-41d4-a716-446655440000' }], error: null }),
      }
      return c
    },
  }),
}))

const { POST } = await import('../route')
const fundRow = { fund_id: FUND_ID, investment_date: '2026-01-01', amount_vnd: 1000, unit_price: 10, units: 100 }
const post = (goal_id?: unknown, transactions: object[] = [fundRow]) => POST(new NextRequest('https://app.test/api/v1/investment-transactions/batch', {
  method: 'POST',
  body: JSON.stringify({ goal_id, transactions }),
}))

beforeEach(() => { h.goal = null; h.insertError = null; h.inserted = [] })

describe('POST batch — the goal of an import', () => {
  it('files every row under the goal', async () => {
    h.goal = { goal_id: GOAL_ID, completed_at: null }
    expect((await post(GOAL_ID)).status).toBe(201)
    expect(h.inserted).toEqual([expect.objectContaining({ goal_id: GOAL_ID })])
  })

  it('files rows under no goal when none is sent', async () => {
    expect((await post()).status).toBe(201)
    expect(h.inserted).toEqual([expect.objectContaining({ goal_id: null })])
  })

  it('refuses a goal the user does not own', async () => {
    expect((await post(GOAL_ID)).status).toBe(403)
    expect(h.inserted).toEqual([])
  })

  it('refuses a finished goal', async () => {
    h.goal = { goal_id: GOAL_ID, completed_at: '2026-01-01' }
    const res = await post(GOAL_ID)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('goal_completed')
    expect(h.inserted).toEqual([])
  })

  it('names a goal finished between the check and the insert', async () => {
    h.goal = { goal_id: GOAL_ID, completed_at: null }
    h.insertError = { message: 'completed goal: reopen it first' }
    expect((await post(GOAL_ID)).status).toBe(409)
  })

  it('refuses a goal id that is not one', async () => {
    expect((await post('nope')).status).toBe(400)
  })
})

describe('POST batch — deposits and gold (#864)', () => {
  const deposit = { asset_type: 'bank', investment_date: '2026-01-15', amount_vnd: 50_000_000, interest_rate: 6, expiry_date: '2026-07-15', notes: ' VCB ' }
  const gold = { asset_type: 'gold', investment_date: '2026-01-15', amount_vnd: 30_000_000, unit_price: 15_000_000, units: 2 }

  it('records each kind with only its own columns', async () => {
    expect((await post(undefined, [{ ...deposit, units: 5, fund_id: FUND_ID }, { ...gold, interest_rate: 6 }])).status).toBe(201)
    expect(h.inserted).toEqual([
      expect.objectContaining({ asset_type: 'bank', interest_rate: 6, expiry_date: '2026-07-15', notes: 'VCB', units: null, unit_price: null, fund_id: null }),
      expect.objectContaining({ asset_type: 'gold', units: 2, unit_price: 15_000_000, interest_rate: null, expiry_date: null, fund_id: null }),
    ])
  })

  it.each([
    ['a maturity on the first day', { ...deposit, expiry_date: '2026-01-15' }],
    ['a maturity without a rate', { ...deposit, interest_rate: null }],
    ['a negative rate', { ...deposit, interest_rate: -1 }],
    ['gold without a quantity', { ...gold, units: 0 }],
    ['a fund row without a fund', { ...fundRow, fund_id: undefined }],
    ['a kind the import does not take', { ...gold, asset_type: 'stock' }],
  ])('refuses %s', async (_what, tx) => {
    const res = await post(undefined, [tx])
    expect(res.status).toBe(400)
    expect((await res.json()).errors).toHaveLength(1)
    expect(h.inserted).toEqual([])
  })

  it('refuses only the row dated after today, and lets a deposit mature later (#930)', async () => {
    const today = todayIso()
    const res = await post(undefined, [{ ...gold, investment_date: today }, { ...gold, investment_date: addDaysIso(today, 1) }])
    expect(await res.json()).toEqual({ inserted: 1, ids: ['t0'], errors: [{ index: 1, message: 'Investment date cannot be in the future.' }] })
    expect(h.inserted).toEqual([expect.objectContaining({ investment_date: today })])

    expect((await post(undefined, [{ ...deposit, investment_date: today, expiry_date: addDaysIso(today, 180) }])).status).toBe(201)
  })
})
