import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { todayIso, addDaysIso } from '@/lib/dates'

// Thin routes: validate (lib/bonuses, tested there), keep every read and write to the
// caller's own rows, and turn "no row matched" into 404.

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] }
const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  result: { data: null, error: null } as { data: unknown; error: unknown },
  // Answers for the first calls, in order; `result` answers the rest.
  queue: [] as { data: unknown; error: unknown }[],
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
        single: async () => h.queue.shift() ?? h.result,
        maybeSingle: async () => h.queue.shift() ?? h.result,
        then: (resolve: (v: unknown) => void) => resolve(h.queue.shift() ?? h.result),
      }
      return chain
    },
  }),
}))

const list = await import('../route')
const one = await import('../[id]/route')
const lines = await import('../[id]/tax-lines/route')
const oneLine = await import('../[id]/tax-lines/[lineId]/route')

const ID = '11111111-1111-4111-8111-111111111111'
const LINE = '22222222-2222-4222-8222-222222222222'
const old = { name: 'Thưởng Tết', amount_vnd: 20_000_000, received_date: '2026-02-10', note: null }
const input = { ...old, bonus_year: 2025, tax_at_receipt: 'not_withheld', tax_settled: true }
const lineInput = { line_date: '2026-03-05', kind: 'deduction', amount_vnd: 3_000_000, note: null }
const req = (method: string, body?: unknown) =>
  new Request('https://app.test/api/v1/bonuses', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as unknown as NextRequest
const at = (id: string) => ({ params: Promise.resolve({ id }) })
const atLine = (id: string, lineId: string) => ({ params: Promise.resolve({ id, lineId }) })

const calls: [string, () => Promise<Response>][] = [
  ['GET', () => list.GET()],
  ['POST', () => list.POST(req('POST', input))],
  ['PUT', () => one.PUT(req('PUT', input), at(ID))],
  ['DELETE', () => one.DELETE(req('DELETE'), at(ID))],
  ['POST a tax line', () => lines.POST(req('POST', lineInput), at(ID))],
  ['PUT a tax line', () => oneLine.PUT(req('PUT', lineInput), atLine(ID, LINE))],
  ['DELETE a tax line', () => oneLine.DELETE(req('DELETE'), atLine(ID, LINE))],
]

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.result = { data: null, error: null }
  h.ops = []
  h.queue = []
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

  it('lists the caller\'s own, with their tax lines', async () => {
    h.result = { data: [{ bonus_id: ID, ...input, bonus_tax_lines: [{ line_id: LINE, ...lineInput }] }], error: null }
    const res = await list.GET()
    expect(await res.json()).toEqual({ bonuses: [{
      id: ID, name: 'Thưởng Tết', amount: 20_000_000, receivedDate: '2026-02-10', note: null, year: 2025, taxAtReceipt: 'not_withheld', taxSettled: true,
      taxLines: [{ id: LINE, date: '2026-03-05', kind: 'deduction', amount: 3_000_000, note: null }],
    }] })
    expect(h.ops[0]).toMatchObject({ table: 'bonuses', filters: [['user_id', 'user-1']] })
  })

  it.each(['42703', 'PGRST200'])('still lists the bonuses while the tax columns are being made (%s)', async (code) => {
    h.queue = [{ data: null, error: { code } }, { data: [{ bonus_id: ID, ...old }], error: null }]
    const res = await list.GET()
    expect(res.status).toBe(200)
    expect((await res.json()).bonuses).toEqual([{
      id: ID, name: 'Thưởng Tết', amount: 20_000_000, receivedDate: '2026-02-10', note: null, year: 2026, taxAtReceipt: 'unknown', taxSettled: false, taxLines: [],
    }])
    expect(h.ops[1].filters).toEqual([['user_id', 'user-1']])
  })

  it('records one for the caller, whatever owner the body names', async () => {
    h.result = { data: { bonus_id: ID }, error: null }
    expect((await list.POST(req('POST', { ...input, user_id: 'user-2' }))).status).toBe(201)
    expect(h.ops[0].payload).toEqual({ ...input, user_id: 'user-1' })
  })

  it('takes the year from the day received when none is sent', async () => {
    h.result = { data: { bonus_id: ID }, error: null }
    await list.POST(req('POST', old))
    expect(h.ops[0].payload).toEqual({ ...old, bonus_year: 2026, user_id: 'user-1' })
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
  it('writes a tax line only on the caller\'s own bonus', async () => {
    expect((await lines.POST(req('POST', lineInput), at(ID))).status).toBe(404)
    expect((await oneLine.PUT(req('PUT', lineInput), atLine(ID, LINE))).status).toBe(404)
    expect((await oneLine.DELETE(req('DELETE'), atLine(ID, LINE))).status).toBe(404)
    expect(h.ops.map((o) => [o.table, o.op, o.filters])).toEqual(Array(3).fill(['bonuses', 'select', [['bonus_id', ID], ['user_id', 'user-1']]]))
  })

  it('adds, changes and deletes a tax line of that bonus', async () => {
    h.result = { data: { bonus_id: ID, line_id: LINE }, error: null }
    expect((await lines.POST(req('POST', lineInput), at(ID))).status).toBe(201)
    expect((await oneLine.PUT(req('PUT', { ...lineInput, kind: 'refund' }), atLine(ID, LINE))).status).toBe(200)
    expect((await oneLine.DELETE(req('DELETE'), atLine(ID, LINE))).status).toBe(200)
    const own = [['line_id', LINE], ['bonus_id', ID]]
    expect(h.ops.filter((o) => o.table === 'bonus_tax_lines').map((o) => [o.op, o.payload, o.filters])).toEqual([
      ['insert', { ...lineInput, bonus_id: ID }, []], ['update', { ...lineInput, kind: 'refund', updated_at: expect.any(String) }, own], ['delete', undefined, own],
    ])
  })

  it('404 when the bonus has no such line', async () => {
    for (const call of [() => oneLine.PUT(req('PUT', lineInput), atLine(ID, LINE)), () => oneLine.DELETE(req('DELETE'), atLine(ID, LINE))]) {
      h.queue = [{ data: { bonus_id: ID }, error: null }]
      expect((await call()).status).toBe(404)
    }
  })

  it.each([0, -1, '', null])('refuses a tax amount of %j and writes nothing', async (amount_vnd) => {
    expect((await lines.POST(req('POST', { ...lineInput, amount_vnd }), at(ID))).status).toBe(400)
    expect((await oneLine.PUT(req('PUT', { ...lineInput, amount_vnd }), atLine(ID, LINE))).status).toBe(400)
    expect(h.ops).toEqual([])
  })

  it('400 on a line id that is none', async () => {
    expect((await oneLine.PUT(req('PUT', lineInput), atLine(ID, 'x'))).status).toBe(400)
    expect((await oneLine.DELETE(req('DELETE'), atLine(ID, 'x'))).status).toBe(400)
    expect((await lines.POST(req('POST', lineInput), at('x'))).status).toBe(400)
  })
})
