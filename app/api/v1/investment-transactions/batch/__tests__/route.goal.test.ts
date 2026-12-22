import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// An import can be filed under a goal (#906). The picker offers only the user's
// active goals, but the request is what has to be refused.
const FUND_ID = '550e8400-e29b-41d4-a716-446655440000'
const GOAL_ID = '550e8400-e29b-41d4-a716-446655440001'

const h = vi.hoisted(() => ({
  goal: null as { goal_id: string; completed_at: string | null } | null,
  insertError: null as { message: string } | null,
  inserted: [] as { goal_id: string | null }[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => {
      const c: Record<string, unknown> = {
        select: () => c, eq: () => c, in: () => c,
        maybeSingle: async () => ({ data: h.goal, error: null }),
        insert: async (rows: typeof h.inserted) => {
          if (!h.insertError) h.inserted = rows
          return { error: h.insertError }
        },
        then: (resolve: (v: unknown) => void) => resolve({ data: [{ id: '550e8400-e29b-41d4-a716-446655440000' }], error: null }),
      }
      return c
    },
  }),
}))

const { POST } = await import('../route')
const post = (goal_id?: unknown) => POST(new NextRequest('https://app.test/api/v1/investment-transactions/batch', {
  method: 'POST',
  body: JSON.stringify({ goal_id, transactions: [{ fund_id: FUND_ID, investment_date: '2026-01-01', amount_vnd: 1000, unit_price: 10, units: 100 }] }),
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
