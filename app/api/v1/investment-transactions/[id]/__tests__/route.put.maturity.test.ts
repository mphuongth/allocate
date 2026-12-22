import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

// Editing could leave a deposit maturing on or before the day it was opened
// (#927). Creating one has refused that since #815.

const TX_ID = '11111111-1111-4111-8111-111111111111'
const GOAL_ID = '22222222-2222-4222-8222-222222222222'
const FUND_ID = '33333333-3333-4333-8333-333333333333'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  existing: {} as Record<string, unknown>,
  updates: null as Record<string, unknown> | null,
  updateResult: { data: { transaction_id: '11111111-1111-4111-8111-111111111111' } as unknown, error: null as unknown },
  rpcResult: { data: { transaction_id: '11111111-1111-4111-8111-111111111111' } as unknown, error: null as unknown },
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
}))

vi.mock('@/lib/supabase-server', () => {
  function chainFor(table: string) {
    let op: 'select' | 'update' = 'select'
    const c: Record<string, unknown> = {
      select: () => c,
      eq: () => c,
      update: (payload: Record<string, unknown>) => { op = 'update'; h.updates = payload; return c },
      single: async () => {
        if (op === 'update') return h.updateResult
        if (table === 'savings_goals') return { data: { goal_id: GOAL_ID }, error: null }
        if (table === 'funds') return { data: { id: FUND_ID }, error: null }
        return { data: h.existing, error: null }
      },
    }
    return c
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: (table: string) => chainFor(table),
      rpc: (name: string, args: Record<string, unknown>) => {
        h.rpcCalls.push({ name, args })
        return { single: async () => h.rpcResult }
      },
    }),
  }
})

const { PUT } = await import('../route')

const put = (body: Record<string, unknown>) =>
  PUT(
    new Request(`https://app.test/api/v1/investment-transactions/${TX_ID}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id: TX_ID }) },
  )

const DEPOSIT = {
  deposit_group_id: null, asset_type: 'bank', transaction_type: 'investment',
  investment_date: '2026-03-01', expiry_date: '2026-09-01',
}

beforeEach(() => {
  h.existing = DEPOSIT
  h.updates = null
  h.rpcCalls = []
})

describe('PUT /api/v1/investment-transactions/[id] — maturity after the deposit date (#927)', () => {
  it.each([
    ['both dates', DEPOSIT, { investment_date: '2026-03-01', expiry_date: '2026-03-01' }],
    ['only the maturity', DEPOSIT, { expiry_date: '2026-02-28' }],
    ['only the deposit date', DEPOSIT, { investment_date: '2026-09-02' }],
    ['a stock turned into a deposit', { ...DEPOSIT, asset_type: 'stock', expiry_date: null }, { asset_type: 'bank', expiry_date: '2026-01-01' }],
    ['a tranche of a book', { ...DEPOSIT, deposit_group_id: TX_ID }, { expiry_date: '2026-02-28' }],
  ])('put-rejects-bad-maturity: %s', async (_what, existing, body) => {
    h.existing = existing
    const res = await put(body)
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('maturity_not_after_deposit')
    expect(h.updates).toBeNull()
    expect(h.rpcCalls).toEqual([])
  })

  it.each([
    ['notes and amount of a valid deposit', DEPOSIT, { notes: 'x', amount_vnd: 5_000_000, investment_date: '2026-03-01', expiry_date: '2026-09-01' }],
    ['a deposit losing its maturity', DEPOSIT, { expiry_date: null }],
    ['a deposit turned into gold', DEPOSIT, { asset_type: 'gold', investment_date: '2026-10-01' }],
    // Money taken out after the deposit matured.
    ['a withdrawal', { ...DEPOSIT, transaction_type: 'withdrawal' }, { investment_date: '2026-10-01' }],
    // Stored wrong before this check: other edits must not be locked out.
    ['the notes of an old bad row', { ...DEPOSIT, expiry_date: '2026-01-01' }, { notes: 'x', investment_date: '2026-03-01', expiry_date: '2026-01-01' }],
  ])('still saves %s', async (_what, existing, body) => {
    h.existing = existing
    expect((await put(body)).status).toBe(200)
  })
})
