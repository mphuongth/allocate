import { describe, it, expect, vi, beforeEach } from 'vitest'

// A month with no plan answers 404 and names the last income entered before it,
// so the page can offer that figure when the user starts the month (#817).
const h = vi.hoisted(() => ({
  previous: { data: null, error: null } as { data: unknown; error: unknown },
  calls: [] as unknown[][],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => {
      let earlier = false
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'or', 'order', 'limit']) {
        chain[m] = (...args: unknown[]) => {
          if (m === 'or') earlier = true
          h.calls.push([m, ...args])
          return chain
        }
      }
      chain.maybeSingle = async () => (earlier ? h.previous : { data: null, error: null })
      return chain
    },
  }),
}))

import { GET } from '../route'

const get = (query: string) =>
  GET({ url: `http://localhost/api/v1/monthly-plans?${query}` } as unknown as Parameters<typeof GET>[0])

beforeEach(() => {
  h.previous = { data: null, error: null }
  h.calls = []
})

describe('GET /api/v1/monthly-plans — the last income before an empty month (#817)', () => {
  it('names the nearest earlier income, across a year boundary', async () => {
    h.previous = { data: { salary_vnd: 45_000_000, month: 12, year: 2026 }, error: null }
    const res = await get('month=1&year=2027&full=true')
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ previous_salary_vnd: 45_000_000, previous_salary_month: '2026-12' })
    // Only months before this one, newest first, and only this user's.
    expect(h.calls).toContainEqual(['or', 'year.lt.2027,and(year.eq.2027,month.lt.1)'])
    expect(h.calls.slice(-3)).toEqual([
      ['order', 'year', { ascending: false }],
      ['order', 'month', { ascending: false }],
      ['limit', 1],
    ])
    expect(h.calls.filter(([m, col]) => m === 'eq' && col === 'user_id')).toHaveLength(2)
  })

  it('answers null when there is no earlier plan', async () => {
    const res = await get('month=6&year=2026&full=true')
    expect(res.status).toBe(404)
    expect((await res.json()).previous_salary_vnd).toBeNull()
  })

  it('still answers 404 when the lookup fails: a missing suggestion is not a failed page', async () => {
    h.previous = { data: null, error: { message: 'connection reset' } }
    const res = await get('month=6&year=2026&full=true')
    expect(res.status).toBe(404)
    expect((await res.json()).previous_salary_vnd).toBeNull()
  })
})
