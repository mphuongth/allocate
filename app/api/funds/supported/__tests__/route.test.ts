import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  owned: [] as { code: string }[],
  feed: null as { code: string; nav: number }[] | null,
}))

vi.mock('@/lib/fmarket-nav', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/fmarket-nav')>()),
  fetchSupportedFunds: async () => { if (!h.feed) throw new Error('down'); return h.feed },
}))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: () => ({ select: () => ({ eq: async () => ({ data: h.owned, error: null }) }) }),
  }),
}))

const { GET } = await import('../route')

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.owned = []
  h.feed = [{ code: 'DCDS', nav: 90_000 }, { code: 'VCBF-BCF', nav: 40_000 }]
})

describe('GET /api/funds/supported (#843)', () => {
  it('leaves out the funds the user already has, however they wrote the code', async () => {
    h.owned = [{ code: 'vcbfbcf' }]
    expect(await (await GET()).json()).toEqual({ funds: [{ code: 'DCDS', nav: 90_000 }] })
  })

  it('says the list is unavailable, rather than empty, when the source is down', async () => {
    h.feed = null
    expect((await GET()).status).toBe(502)
  })

  it('needs a signed-in user', async () => {
    h.user = null
    expect((await GET()).status).toBe(401)
  })
})
