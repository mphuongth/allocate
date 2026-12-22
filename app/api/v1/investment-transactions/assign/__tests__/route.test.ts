import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// What the route owns: the shape of the request, the goal checks, and the answer
// for each refusal. That the move is all or nothing belongs to the function, and
// is covered in supabase/tests/assign_holdings_to_goal.test.sql (#863).

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  goal: { data: null as unknown, error: null as unknown },
  error: null as { code?: string; message: string } | null,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase-server', () => {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => h.goal }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: () => chain,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        h.rpc.push({ fn, args })
        return { data: null, error: h.error }
      },
    }),
  }
})

const { POST } = await import('../route')

const GOAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const FUND = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const TX = '11111111-1111-4111-8111-111111111111'

const call = (body: unknown) =>
  POST(new NextRequest('https://app.test/api/v1/investment-transactions/assign', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.goal = { data: { goal_id: GOAL, completed_at: null }, error: null }
  h.error = null
  h.rpc = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('POST /api/v1/investment-transactions/assign', () => {
  it('moves every chosen holding in one database call', async () => {
    const res = await call({ goal_id: GOAL, fund_ids: [FUND], transaction_ids: [TX] })
    expect(res.status).toBe(200)
    expect(h.rpc).toEqual([{ fn: 'assign_holdings_to_goal', args: { p_goal_id: GOAL, p_fund_ids: [FUND], p_transaction_ids: [TX] } }])
  })

  it.each([
    ['no goal', { fund_ids: [FUND] }],
    ['nothing chosen', { goal_id: GOAL, fund_ids: [], transaction_ids: [] }],
    ['a malformed id', { goal_id: GOAL, transaction_ids: ['nope'] }],
    ['ids that are not a list', { goal_id: GOAL, transaction_ids: TX }],
    ['too many holdings', { goal_id: GOAL, transaction_ids: Array(101).fill(TX) }],
  ])('refuses %s', async (_name, body) => {
    expect((await call(body)).status).toBe(400)
    expect(h.rpc).toEqual([])
  })

  it('refuses a signed-out caller', async () => {
    h.user = null
    expect((await call({ goal_id: GOAL, transaction_ids: [TX] })).status).toBe(401)
  })

  it('refuses a goal that is not the caller’s, and a finished one', async () => {
    h.goal = { data: null, error: null }
    expect((await call({ goal_id: GOAL, transaction_ids: [TX] })).status).toBe(403)
    h.goal = { data: { goal_id: GOAL, completed_at: '2026-01-01' }, error: null }
    expect((await call({ goal_id: GOAL, transaction_ids: [TX] })).status).toBe(409)
    expect(h.rpc).toEqual([])
  })

  it.each([
    ['P0002', 'assign holdings: holding is not unallocated', 409],
    ['40P01', 'deadlock detected', 409],
    ['P0001', 'completed goal: reopen it first', 409],
    ['PGRST202', 'function not found', 500],
  ])('answers %s as a refusal of the whole assign', async (code, message, status) => {
    h.error = { code, message }
    expect((await call({ goal_id: GOAL, transaction_ids: [TX] })).status).toBe(status)
  })
})
