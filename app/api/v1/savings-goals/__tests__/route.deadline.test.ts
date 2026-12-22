import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'

// A goal could be given a deadline that had already passed, and the app then
// told the user to save the whole amount in "1 month" (#825). The server refuses
// a past deadline when it is being SET — but a goal whose deadline has since
// passed must still save its other fields, so re-sending the stored date is fine.

const h = vi.hoisted(() => ({
  stored: { target_date: '2026-01' as string | null } as { target_date: string | null } | null,
  readError: null as { message: string } | null,
  writes: [] as Record<string, unknown>[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => {
      let written: Record<string, unknown> | null = null
      const write = (row: Record<string, unknown>) => { written = row; h.writes.push(row); return chain }
      const chain = {
        insert: write,
        update: write,
        select: () => chain,
        eq: () => chain,
        single: async () => ({ data: written, error: null }),
        maybeSingle: async () => ({ data: h.stored, error: h.readError }),
      }
      return chain
    },
  }),
}))

const { POST } = await import('../route')
const { PUT, PATCH } = await import('../[id]/route')

const ID = '33333333-3333-4333-8333-333333333333'
const req = (body: unknown) =>
  new Request('https://app.test/api/v1/savings-goals', { method: 'POST', body: JSON.stringify(body) }) as unknown as NextRequest
const params = { params: Promise.resolve({ id: ID }) }

describe('goal-deadline-in-past — savings goal writes', () => {
  beforeEach(() => {
    // 00:30 on 1 June in Vietnam, still 31 May in UTC: May is already past.
    vi.useFakeTimers({ now: new Date('2026-05-31T17:30:00Z') })
    h.stored = { target_date: '2026-01' }
    h.readError = null
    h.writes = []
  })
  afterEach(() => { vi.useRealTimers() })

  it('refuses to create a goal due before the current Vietnam month', async () => {
    const res = await POST(req({ goal_name: 'House', target_date: '2026-05' }))
    expect(res.status).toBe(400)
    expect(h.writes).toEqual([])
  })

  it('creates a goal due this month', async () => {
    const res = await POST(req({ goal_name: 'House', target_date: '2026-06' }))
    expect(res.status).toBe(201)
    expect(h.writes[0].target_date).toBe('2026-06')
  })

  for (const [name, send] of [
    ['PATCH', (body: unknown) => PATCH(req(body), params)],
    ['PUT', (body: unknown) => PUT(req(body), params)],
  ] as const) {
    it(`${name} refuses moving the deadline to a past month`, async () => {
      const res = await send({ goal_name: 'House', target_date: '2026-05' })
      expect(res.status).toBe(400)
      expect(h.writes).toEqual([])
    })

    it(`${name} still renames an overdue goal that re-sends its stored deadline`, async () => {
      const res = await send({ goal_name: 'Renamed', target_date: '2026-01' })
      expect(res.status).toBe(200)
      expect(h.writes[0]).toMatchObject({ goal_name: 'Renamed', target_date: '2026-01' })
    })

    it(`${name} answers 404, not 400, when the goal does not exist`, async () => {
      h.stored = null
      const res = await send({ goal_name: 'House', target_date: '2026-05' })
      expect(res.status).toBe(404)
    })

    it(`${name} answers 500 when the stored deadline cannot be read`, async () => {
      h.stored = null
      h.readError = { message: 'boom' }
      const res = await send({ goal_name: 'House', target_date: '2026-05' })
      expect(res.status).toBe(500)
      expect(h.writes).toEqual([])
    })
  }
})
