import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

// The income of a month and what it holds of its tax settlements are one save.
const h = vi.hoisted(() => ({
  updates: [] as unknown[],
  rpc: [] as unknown[][],
  result: { data: { id: 'p' } as unknown, error: null as { message: string } | null },
}))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    rpc: (...args: unknown[]) => { h.rpc.push(args); return { single: async () => h.result } },
    from: () => {
      const c: Record<string, unknown> = {}
      c.select = c.eq = () => c
      c.update = (row: unknown) => { h.updates.push(row); return c }
      c.single = async () => h.result
      return c
    },
  }),
}))
const { PUT } = await import('../route')
const PLAN = '11111111-1111-4111-8111-111111111111', TAX = '22222222-2222-4222-8222-222222222222'
const put = (body: object) => PUT(new Request('https://app.test', { method: 'PUT', body: JSON.stringify(body) }) as unknown as NextRequest, { params: Promise.resolve({ id: PLAN }) })
beforeEach(() => { h.updates = []; h.rpc = []; h.result = { data: { id: 'p' }, error: null } })

describe('PUT /api/v1/monthly-plans/[id]', () => {
  it('saves the answers with the income', async () => {
    expect((await put({ salary_vnd: 50_000_000, tax_statuses: { [TAX]: 'adjusted' } })).status).toBe(200)
    expect(h.rpc).toEqual([['set_plan_income', { p_plan_id: PLAN, p_salary_vnd: 50_000_000, p_statuses: { [TAX]: 'adjusted' } }]])
    expect(h.updates).toEqual([])
  })
  it('only sets the income when there is nothing to answer', async () => {
    await put({ salary_vnd: 50_000_000 })
    expect(h.rpc).toEqual([])
    expect(h.updates).toEqual([expect.objectContaining({ salary_vnd: 50_000_000 })])
  })
  it('refuses an unknown answer, and an income the tax is larger than', async () => {
    expect((await put({ salary_vnd: 50_000_000, tax_statuses: { [TAX]: 'pending' } })).status).toBe(400)
    h.result = { data: null, error: { message: 'tax_income_negative: more tax than income' } }
    const res = await put({ salary_vnd: 5_000_000 })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('tax_income_negative')
  })
})
