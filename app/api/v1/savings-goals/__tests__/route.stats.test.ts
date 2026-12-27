import { describe, it, expect, vi } from 'vitest'
import type { NextRequest } from 'next/server'

// The goal pickers worked their figures out on their own and read 30.9% where the
// dashboard read 29.7%. They take the dashboard's now, whatever goes into them.
const overview = vi.hoisted(() => ({ result: { ok: true, data: { goals: [] as object[] } } as { ok: boolean; data?: { goals: object[] } } }))
vi.mock('@/lib/dashboardOverview', () => ({ buildDashboardOverview: async () => overview.result }))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => {
    const chain: Record<string, unknown> = { then: (r: (v: unknown) => void) => r({ data: [{ goal_id: 'g', goal_name: 'Mua nhà', target_amount: 100 }, { goal_id: 'new', goal_name: 'Mới', target_amount: null }], error: null }) }
    for (const m of ['select', 'eq', 'is', 'not', 'order']) chain[m] = () => chain
    return { auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) }, from: () => chain }
  },
}))
const { GET } = await import('../route')
const get = () => GET(new Request('https://app.test/api/v1/savings-goals?stats=true') as unknown as NextRequest)

describe('GET /api/v1/savings-goals?stats=true', () => {
  it("gives each goal the dashboard's figures", async () => {
    overview.result = { ok: true, data: { goals: [{ goalId: 'g', currentValue: 25, progressValue: 29.7, progressPercentage: 29.7 }] } }
    const { goals } = await (await get()).json()
    expect(goals[0]).toMatchObject({ current_value: 25, progress_value: 29.7, progress_percentage: 29.7 })
    expect(goals[1]).toMatchObject({ current_value: 0, progress_percentage: null })
  })

  it('fails rather than show figures that are not the dashboard\'s', async () => {
    overview.result = { ok: false }
    expect((await get()).status).toBe(500)
  })
})
