import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { todayIso, addDaysIso } from '@/lib/dates'

// Thin routes: validate (lib/bonuses, tested there), keep every read and write to the
// caller's own rows, and turn "no row matched" into 404.

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] }
const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  result: { data: null, error: null } as { data: unknown; error: unknown },
  ops: [] as Op[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: (table: string) => {
      const rec: Op = { table, op: 'select', filters: [] }
      h.ops.push(rec)
      const chain: Record<string, unknown> = {
        select: () => chain,
        order: () => chain,
        insert: (p: unknown) => { rec.op = 'insert'; rec.payload = p; return chain },
        update: (p: unknown) => { rec.op = 'update'; rec.payload = p; return chain },
        delete: () => { rec.op = 'delete'; return chain },
        eq: (c: string, v: unknown) => { rec.filters.push([c, v]); return chain },
        single: async () => h.result,
        maybeSingle: async () => h.result,
        then: (resolve: (v: unknown) => void) => resolve(h.result),
      }
      return chain
    },
  }),
}))

const list = await import('../route')
const one = await import('../[id]/route')

const ID = '11111111-1111-4111-8111-111111111111'
const row = { bonus_id: ID, name: 'Thưởng Tết', amount_vnd: 20_000_000, received_date: '2026-02-10', note: null }
const input = { name: 'Thưởng Tết', amount_vnd: 20_000_000, received_date: '2026-02-10', note: null }
const req = (method: string, body?: unknown) =>
  new Request('https://app.test/api/v1/bonuses', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as unknown as NextRequest
const at = (id: string) => ({ params: Promise.resolve({ id }) })

const calls: [string, () => Promise<Response>][] = [
  ['GET', () => list.GET()],
  ['POST', () => list.POST(req('POST', input))],
  ['PUT', () => one.PUT(req('PUT', input), at(ID))],
  ['DELETE', () => one.DELETE(req('DELETE'), at(ID))],
]

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.result = { data: null, error: null }
  h.ops = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('bonuses routes', () => {
  it.each(calls)('%s needs a signed-in user', async (_, call) => {
    h.user = null
    expect((await call()).status).toBe(401)
    expect(h.ops).toEqual([])
  })

  it.each(calls)('%s says so when the database fails', async (_, call) => {
    h.result = { data: null, error: { code: 'XX000' } }
    expect((await call()).status).toBe(500)
  })

  it('lists the caller\'s own', async () => {
    h.result = { data: [row], error: null }
    const res = await list.GET()
    expect(await res.json()).toEqual({ bonuses: [{ id: ID, name: 'Thưởng Tết', amount: 20_000_000, receivedDate: '2026-02-10', note: null }] })
    expect(h.ops[0]).toMatchObject({ table: 'bonuses', filters: [['user_id', 'user-1']] })
  })

  it('has none yet while the table is still being made', async () => {
    h.result = { data: null, error: { code: 'PGRST205' } }
    const res = await list.GET()
    expect([res.status, await res.json()]).toEqual([200, { bonuses: [] }])
  })

  it('records one for the caller, whatever owner the body names', async () => {
    h.result = { data: { bonus_id: ID }, error: null }
    expect((await list.POST(req('POST', { ...input, user_id: 'user-2' }))).status).toBe(201)
    expect(h.ops[0].payload).toEqual({ ...input, user_id: 'user-1' })
  })

  it('refuses a day to come, on a new one and on an edit', async () => {
    const late = { ...input, received_date: addDaysIso(todayIso(), 1) }
    expect((await list.POST(req('POST', late))).status).toBe(400)
    expect((await one.PUT(req('PUT', late), at(ID))).status).toBe(400)
    expect(h.ops).toEqual([])
  })

  it('changes and deletes only the caller\'s own', async () => {
    h.result = { data: { bonus_id: ID }, error: null }
    expect((await one.PUT(req('PUT', input), at(ID))).status).toBe(200)
    h.result = { data: [{ bonus_id: ID }], error: null }
    expect((await one.DELETE(req('DELETE'), at(ID))).status).toBe(200)
    expect(h.ops.map((o) => [o.op, o.filters])).toEqual(['update', 'delete'].map((op) => [op, [['bonus_id', ID], ['user_id', 'user-1']]]))
  })

  it('404 when no row is the caller\'s, 400 on an id that is none', async () => {
    expect((await one.PUT(req('PUT', input), at(ID))).status).toBe(404)
    h.result = { data: [], error: null }
    expect((await one.DELETE(req('DELETE'), at(ID))).status).toBe(404)
    expect((await one.PUT(req('PUT', input), at('x'))).status).toBe(400)
    expect((await one.DELETE(req('DELETE'), at('x'))).status).toBe(400)
  })
})
