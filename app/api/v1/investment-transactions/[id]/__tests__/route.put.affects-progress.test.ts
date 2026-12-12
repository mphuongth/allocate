import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'

// A withdrawal recorded with "count toward goal progress" OFF keeps the money on
// the goal bar. When that cash is then re-deposited into the same goal — a
// deposit settled to be split into two — the bar counts it twice (#342). Only
// the user knows whether the money was spent on the goal or put back into it,
// so the recorded withdrawal's flag must be correctable, the same way its
// received amount is (#705). Nothing else about the claim changes.

const TX_ID = '11111111-1111-4111-8111-111111111111'

type Existing = {
  deposit_group_id: string | null
  asset_type: string | null
  transaction_type: string
  held_for_merge: boolean | null
  consumed_by_inv_id: string | null
}

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  existing: null as unknown as Existing,
  updates: null as Record<string, unknown> | null,
  updateResult: { data: { transaction_id: '11111111-1111-4111-8111-111111111111' } as unknown, error: null as unknown },
}))

vi.mock('@/lib/supabase-server', () => {
  function chainFor() {
    let op: 'select' | 'update' = 'select'
    const c: Record<string, unknown> = {
      select: () => c,
      eq: () => c,
      update: (payload: Record<string, unknown>) => { op = 'update'; h.updates = payload; return c },
      single: async () => (op === 'update' ? h.updateResult : { data: h.existing, error: null }),
    }
    return c
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: () => chainFor(),
      rpc: () => ({ single: async () => ({ data: null, error: { message: 'unexpected rpc' } }) }),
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

const plainWithdrawal: Existing = {
  deposit_group_id: null, asset_type: 'bank', transaction_type: 'withdrawal',
  held_for_merge: false, consumed_by_inv_id: null,
}

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.existing = { ...plainWithdrawal }
  h.updates = null
  h.updateResult = { data: { transaction_id: TX_ID }, error: null }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PUT /api/v1/investment-transactions/[id] — affects_progress on a withdrawal', () => {
  it('turns a withdrawal back to counting toward progress', async () => {
    const res = await put({ affects_progress: true })
    expect(res.status).toBe(200)
    expect(h.updates).toMatchObject({ affects_progress: true })
  })

  it('turns it off too — spent on the goal is a real choice', async () => {
    const res = await put({ affects_progress: false })
    expect(res.status).toBe(200)
    expect(h.updates).toMatchObject({ affects_progress: false })
  })

  it('leaves the flag alone when the body does not name it', async () => {
    await put({ notes: 'early close' })
    expect(h.updates).not.toHaveProperty('affects_progress')
  })

  it('refuses a value that is not a boolean', async () => {
    const res = await put({ affects_progress: 'yes' })
    expect(res.status).toBe(400)
    expect(h.updates).toBeNull()
  })

  it('refuses it on a holding — only a withdrawal has a progress flag to set', async () => {
    h.existing = { ...plainWithdrawal, transaction_type: 'investment' }
    const res = await put({ affects_progress: false })
    expect(res.status).toBe(400)
    expect(h.updates).toBeNull()
  })

  it('refuses it on a held-for-merge settlement, which must always count', async () => {
    h.existing = { ...plainWithdrawal, held_for_merge: true }
    const res = await put({ affects_progress: false })
    expect(res.status).toBe(400)
    expect(h.updates).toBeNull()
  })

  it('refuses it on a withdrawal a merge already consumed', async () => {
    h.existing = { ...plainWithdrawal, consumed_by_inv_id: '22222222-2222-4222-8222-222222222222' }
    const res = await put({ affects_progress: true })
    expect(res.status).toBe(400)
    expect(h.updates).toBeNull()
  })
})
