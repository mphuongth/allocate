import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  row: null as unknown,
  recorded: [] as { item_id: string; last_month: string }[],
  rpcError: null as string | null,
  calls: [] as unknown[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      if (name === 'last_recorded_months') return { data: h.recorded, error: null }
      h.calls.push([name, args])
      return { data: null, error: h.rpcError === name ? { message: 'down' } : null }
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain, eq: () => chain,
        update: (payload: unknown) => { h.calls.push([table, payload]); return chain },
        maybeSingle: async () => ({ data: h.row, error: null }),
        then: (r: (v: unknown) => void) => r({ data: [], error: null }),
      }
      return chain
    },
  }),
}))

const { POST } = await import('../route')
const ID = '22222222-2222-4222-8222-222222222222'
const post = (body: unknown) => POST(new Request('https://app.test/x', { method: 'POST', body: JSON.stringify(body) }) as unknown as NextRequest)

beforeEach(() => {
  Object.assign(h, { user: { id: 'user-1' }, row: { effective_from: null, effective_to: null }, recorded: [], rpcError: null, calls: [] })
})

describe('POST /api/v1/recurring-off', () => {
  it('pauses a saving or a DCA from a month on', async () => {
    expect((await post({ action: 'pause', saving_id: ID, from_month: '2027-01' })).status).toBe(204)
    expect(h.calls).toEqual([['set_recurring_off', { p_saving_id: ID, p_fund_id: null, p_kind: 'paused', p_from: '2027-01-01', p_to: null }]])
    h.calls = []
    expect((await post({ action: 'end', fund_id: ID, from_month: '2027-01' })).status).toBe(204)
    expect(h.calls).toEqual([['set_recurring_off', { p_saving_id: null, p_fund_id: ID, p_kind: 'ended', p_from: '2027-01-01', p_to: null }]])
  })

  it('ends a saving with its last month, over the year too', async () => {
    expect((await post({ action: 'end', saving_id: ID, from_month: '2027-01' })).status).toBe(204)
    expect(h.calls).toEqual([['recurring_savings', { effective_to: '2026-12-01' }]])
  })

  it.each(['pause', 'end'])('will not %s from a month with money in it, and says which is the last', async (action) => {
    h.recorded = [{ item_id: ID, last_month: '2027-01-01' }]
    const res = await post({ action, saving_id: ID, from_month: '2027-01' })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'month_recorded', last_recorded_month: '2027-01' })
    expect(h.calls).toEqual([])
    expect((await post({ action, saving_id: ID, from_month: '2027-02' })).status).toBe(204)
  })

  it('will not end a saving before it starts', async () => {
    h.row = { effective_from: '2027-01-01', effective_to: null }
    expect((await post({ action: 'end', saving_id: ID, from_month: '2027-01' })).status).toBe(400)
    expect(h.calls).toEqual([])
  })

  it('takes an ended saving up again without planning the months between', async () => {
    h.row = { effective_from: null, effective_to: '2026-12-01' }
    expect((await post({ action: 'resume', saving_id: ID, from_month: '2027-03' })).status).toBe(204)
    expect(h.calls).toEqual([
      ['set_recurring_off', { p_saving_id: ID, p_fund_id: null, p_kind: 'ended', p_from: '2027-01-01', p_to: '2027-03-01' }],
      ['recurring_savings', { effective_to: null }],
      ['resume_recurring', { p_saving_id: ID, p_fund_id: null, p_from: '2027-03-01' }],
    ])
  })

  it('refuses what it cannot do', async () => {
    expect((await post({ action: 'stop', saving_id: ID, from_month: '2027-01' })).status).toBe(400)
    expect((await post({ action: 'pause', from_month: '2027-01' })).status).toBe(400)
    expect((await post({ action: 'pause', saving_id: ID, fund_id: ID, from_month: '2027-01' })).status).toBe(400)
    expect((await post({ action: 'pause', saving_id: ID, from_month: '2027-13' })).status).toBe(400)
    h.rpcError = 'set_recurring_off'
    expect((await post({ action: 'pause', saving_id: ID, from_month: '2027-01' })).status).toBe(500)
    h.row = null
    expect((await post({ action: 'pause', saving_id: ID, from_month: '2027-01' })).status).toBe(404)
    h.user = null
    expect((await post({ action: 'pause', saving_id: ID, from_month: '2027-01' })).status).toBe(401)
  })
})
