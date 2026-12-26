import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { todayIso, addDaysIso } from '@/lib/dates'

// The loans-given routes are thin: validate (lib/loansGiven, unit-tested there),
// scope every write to the caller, keep the receipts within the agreed total,
// and turn "no row matched" into 404. These tests pin that wiring over a
// recording Supabase mock.

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] }

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  results: {} as Record<string, { data: unknown; error: unknown } | { data: unknown; error: unknown }[]>,
  ops: [] as Op[],
}))

vi.mock('@/lib/supabase-server', () => {
  function chainFor(table: string) {
    const rec: Op = { table, op: 'select', filters: [] }
    h.ops.push(rec)
    // A queued array answers successive calls in order (the last answer repeats).
    const result = () => {
      const r = h.results[`${table}:${rec.op}`] as unknown
      if (Array.isArray(r)) return r.length > 1 ? r.shift() : r[0]
      return (r as { data: unknown; error: unknown }) ?? { data: null, error: null }
    }
    const chain: Record<string, unknown> = {
      select: () => chain,
      insert: (payload: unknown) => { rec.op = 'insert'; rec.payload = payload; return chain },
      update: (payload: unknown) => { rec.op = 'update'; rec.payload = payload; return chain },
      delete: () => { rec.op = 'delete'; return chain },
      eq: (col: string, val: unknown) => { rec.filters.push([col, val]); return chain },
      single: async () => result(),
      maybeSingle: async () => result(),
      then: (resolve: (v: unknown) => void) => resolve(result()),
    }
    return chain
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: (t: string) => chainFor(t),
    }),
  }
})

const list = await import('../route')
const one = await import('../[id]/route')
const receipts = await import('../[id]/receipts/route')
const receipt = await import('../[id]/receipts/[receiptId]/route')

const LOAN = '11111111-1111-4111-8111-111111111111'
const REC = '22222222-2222-4222-8222-222222222222'

const req = (method: string, body?: unknown) =>
  new Request('https://app.test/api/v1/loans-given', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as unknown as NextRequest

const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) })

const lent = addDaysIso(todayIso(), -60)
const validLoan = {
  borrower_name: 'Nam', principal_vnd: 100_000_000, annual_rate_pct: 10,
  term_months: 12, total_due_vnd: 110_000_000, lent_date: lent,
}
const loanRow = (receiptsIn: unknown[] = []) => ({ loan_id: LOAN, note: null, ...validLoan, loan_receipts: receiptsIn })
const rec = (id: string, amount: number, date = todayIso(), created_at = '2026-12-13T01:00:00Z') =>
  ({ receipt_id: id, received_date: date, amount_vnd: amount, created_at })

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.results = {}
  h.ops = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('POST /api/v1/loans-given', () => {
  it('401s without a session', async () => {
    h.user = null
    expect((await list.POST(req('POST', validLoan))).status).toBe(401)
  })

  it('400s on an invalid loan without touching the table', async () => {
    expect((await list.POST(req('POST', { ...validLoan, total_due_vnd: 1 }))).status).toBe(400)
    expect((await list.POST(req('POST', { ...validLoan, lent_date: addDaysIso(todayIso(), 1) }))).status).toBe(400)
    expect(h.ops).toHaveLength(0)
  })

  it('creates the loan in the caller\'s name', async () => {
    h.results['loans_given:insert'] = { data: { loan_id: LOAN }, error: null }
    const res = await list.POST(req('POST', validLoan))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ loan: { loan_id: LOAN } })
    expect(h.ops[0].payload).toMatchObject({ user_id: 'user-1', borrower_name: 'Nam', total_due_vnd: 110_000_000, note: null })
  })

  it('500s when the insert fails', async () => {
    h.results['loans_given:insert'] = { data: null, error: { message: 'boom' } }
    expect((await list.POST(req('POST', validLoan))).status).toBe(500)
  })
})

describe('PUT /api/v1/loans-given/[id]', () => {
  it('401s without a session', async () => {
    h.user = null
    expect((await one.PUT(req('PUT', validLoan), params({ id: LOAN }))).status).toBe(401)
  })

  it('400s on a malformed id or an invalid loan', async () => {
    expect((await one.PUT(req('PUT', validLoan), params({ id: 'nope' }))).status).toBe(400)
    expect((await one.PUT(req('PUT', { ...validLoan, term_months: 0 }), params({ id: LOAN }))).status).toBe(400)
    expect(h.ops).toHaveLength(0)
  })

  it('extends a loan: more months and a bigger total, only on the caller\'s loan', async () => {
    h.results['loans_given:select'] = { data: loanRow([rec('r', 55_000_000)]), error: null }
    h.results['loans_given:update'] = { data: { loan_id: LOAN }, error: null }
    const res = await one.PUT(req('PUT', { ...validLoan, term_months: 15, total_due_vnd: 111_250_000 }), params({ id: LOAN }))
    expect(res.status).toBe(200)
    expect(h.ops.map((o) => o.op)).toEqual(['select', 'update', 'select'])
    for (const op of h.ops) expect(op.filters).toEqual([['loan_id', LOAN], ['user_id', 'user-1']])
    expect(h.ops[1].payload).toMatchObject({ term_months: 15, total_due_vnd: 111_250_000, updated_at: expect.any(String) })
  })

  it('refuses a total below what was already received, and writes nothing', async () => {
    h.results['loans_given:select'] = { data: loanRow([rec('r', 105_000_000)]), error: null }
    const res = await one.PUT(req('PUT', { ...validLoan, total_due_vnd: 100_000_000 }), params({ id: LOAN }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ excess_vnd: 5_000_000 })
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('refuses a lent date later than money already received, and writes nothing', async () => {
    h.results['loans_given:select'] = { data: loanRow([rec('r', 1_000_000, addDaysIso(lent, 5))]), error: null }
    const res = await one.PUT(req('PUT', { ...validLoan, lent_date: addDaysIso(lent, 10) }), params({ id: LOAN }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'received_before_lent' })
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('puts the old terms back and 409s when a receipt recorded meanwhile goes past the new total', async () => {
    h.results['loans_given:select'] = [
      { data: loanRow([rec('a', 100_000_000)]), error: null },
      { data: loanRow([rec('a', 100_000_000), rec('b', 8_000_000)]), error: null },
    ]
    h.results['loans_given:update'] = { data: { loan_id: LOAN }, error: null }
    const res = await one.PUT(req('PUT', { ...validLoan, total_due_vnd: 105_000_000 }), params({ id: LOAN }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ excess_vnd: 3_000_000 })
    const restore = h.ops.at(-1)!
    expect(restore).toMatchObject({ op: 'update', payload: { total_due_vnd: 110_000_000, term_months: 12 } })
    expect(restore.filters).toEqual([['loan_id', LOAN], ['user_id', 'user-1']])
  })

  it('puts the old terms back and 500s when the receipts cannot be re-read to verify them', async () => {
    h.results['loans_given:select'] = [{ data: loanRow(), error: null }, { data: null, error: { message: 'timeout' } }]
    h.results['loans_given:update'] = { data: { loan_id: LOAN }, error: null }
    const res = await one.PUT(req('PUT', { ...validLoan, total_due_vnd: 105_000_000 }), params({ id: LOAN }))
    expect(res.status).toBe(500)
    expect(h.ops.at(-1)).toMatchObject({ op: 'update', payload: { total_due_vnd: 110_000_000 } })
  })

  it('500s when the restore itself fails', async () => {
    h.results['loans_given:select'] = [
      { data: loanRow(), error: null },
      { data: loanRow([rec('b', 108_000_000)]), error: null },
    ]
    h.results['loans_given:update'] = [{ data: { loan_id: LOAN }, error: null }, { data: null, error: { message: 'boom' } }]
    expect((await one.PUT(req('PUT', { ...validLoan, total_due_vnd: 105_000_000 }), params({ id: LOAN }))).status).toBe(500)
  })

  it('404s before writing when the loan is not the caller\'s, and when the update matched nothing', async () => {
    h.results['loans_given:select'] = { data: null, error: null }
    expect((await one.PUT(req('PUT', validLoan), params({ id: LOAN }))).status).toBe(404)
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
    h.results['loans_given:select'] = { data: loanRow(), error: null }
    h.results['loans_given:update'] = { data: null, error: null }
    expect((await one.PUT(req('PUT', validLoan), params({ id: LOAN }))).status).toBe(404)
  })

  it('500s when the lookup or the update fails', async () => {
    h.results['loans_given:select'] = { data: null, error: { message: 'boom' } }
    expect((await one.PUT(req('PUT', validLoan), params({ id: LOAN }))).status).toBe(500)
    h.results['loans_given:select'] = { data: loanRow(), error: null }
    h.results['loans_given:update'] = { data: null, error: { message: 'boom' } }
    expect((await one.PUT(req('PUT', validLoan), params({ id: LOAN }))).status).toBe(500)
  })
})

describe('DELETE /api/v1/loans-given/[id]', () => {
  it('401s without a session, 400s on a malformed id', async () => {
    h.user = null
    expect((await one.DELETE(req('DELETE'), params({ id: LOAN }))).status).toBe(401)
    h.user = { id: 'user-1' }
    expect((await one.DELETE(req('DELETE'), params({ id: 'nope' }))).status).toBe(400)
  })

  it('deletes only the caller\'s loan', async () => {
    h.results['loans_given:delete'] = { data: [{ loan_id: LOAN }], error: null }
    expect((await one.DELETE(req('DELETE'), params({ id: LOAN }))).status).toBe(200)
    expect(h.ops[0].filters).toEqual([['loan_id', LOAN], ['user_id', 'user-1']])
  })

  it('404s when nothing was deleted, 500s when the delete fails', async () => {
    h.results['loans_given:delete'] = { data: [], error: null }
    expect((await one.DELETE(req('DELETE'), params({ id: LOAN }))).status).toBe(404)
    h.results['loans_given:delete'] = { data: null, error: { message: 'boom' } }
    expect((await one.DELETE(req('DELETE'), params({ id: LOAN }))).status).toBe(500)
  })
})

describe('POST /api/v1/loans-given/[id]/receipts', () => {
  const body = { received_date: todayIso(), amount_vnd: 11_000_000 }

  it('401s without a session', async () => {
    h.user = null
    expect((await receipts.POST(req('POST', body), params({ id: LOAN }))).status).toBe(401)
  })

  it('400s on a malformed id, a bad amount or a future date, without touching the tables', async () => {
    expect((await receipts.POST(req('POST', body), params({ id: 'nope' }))).status).toBe(400)
    expect((await receipts.POST(req('POST', { ...body, amount_vnd: 0 }), params({ id: LOAN }))).status).toBe(400)
    expect((await receipts.POST(req('POST', { ...body, received_date: addDaysIso(todayIso(), 1) }), params({ id: LOAN }))).status).toBe(400)
    expect(h.ops).toHaveLength(0)
  })

  it('404s for a loan that is not the caller\'s, and writes nothing', async () => {
    h.results['loans_given:select'] = { data: null, error: null }
    expect((await receipts.POST(req('POST', body), params({ id: LOAN }))).status).toBe(404)
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
    expect(h.ops[0].filters).toEqual([['loan_id', LOAN], ['user_id', 'user-1']])
  })

  it('400s on money dated before it was lent, and writes nothing', async () => {
    h.results['loans_given:select'] = { data: loanRow(), error: null }
    const res = await receipts.POST(req('POST', { ...body, received_date: addDaysIso(lent, -1) }), params({ id: LOAN }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'received_before_lent' })
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('400s on a receipt past the agreed total, and writes nothing', async () => {
    h.results['loans_given:select'] = { data: loanRow([rec('a', 100_000_000)]), error: null }
    const res = await receipts.POST(req('POST', { ...body, amount_vnd: 10_000_001 }), params({ id: LOAN }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ excess_vnd: 1 })
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('records the receipt against the loan', async () => {
    h.results['loans_given:select'] = { data: loanRow(), error: null }
    h.results['loan_receipts:insert'] = { data: { receipt_id: REC }, error: null }
    const res = await receipts.POST(req('POST', body), params({ id: LOAN }))
    expect(res.status).toBe(201)
    expect(h.ops.map((o) => `${o.table}:${o.op}`)).toEqual(['loans_given:select', 'loan_receipts:insert', 'loans_given:select'])
    expect(h.ops[1].payload).toEqual({ loan_id: LOAN, ...body, principal_vnd: Math.round(body.amount_vnd * 100 / 110) })
  })

  it('undoes its own insert and 409s when a concurrent receipt went past the total', async () => {
    h.results['loans_given:select'] = [
      { data: loanRow([rec('a', 95_000_000)]), error: null },
      { data: loanRow([rec('a', 95_000_000), rec('other', 5_000_000), rec(REC, 11_000_000)]), error: null },
    ]
    h.results['loan_receipts:insert'] = { data: { receipt_id: REC }, error: null }
    const res = await receipts.POST(req('POST', body), params({ id: LOAN }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ excess_vnd: 1_000_000 })
    const undo = h.ops.at(-1)!
    expect(undo).toMatchObject({ table: 'loan_receipts', op: 'delete' })
    expect(undo.filters).toEqual([['receipt_id', REC], ['loan_id', LOAN]])
  })

  it('takes its receipt back out and 500s when the loan cannot be re-read to verify it', async () => {
    h.results['loans_given:select'] = [{ data: loanRow(), error: null }, { data: null, error: { message: 'timeout' } }]
    h.results['loan_receipts:insert'] = { data: { receipt_id: REC }, error: null }
    expect((await receipts.POST(req('POST', body), params({ id: LOAN }))).status).toBe(500)
    expect(h.ops.at(-1)).toMatchObject({ table: 'loan_receipts', op: 'delete' })
  })

  it('500s rather than claim a rejection when its own rollback fails', async () => {
    h.results['loans_given:select'] = [
      { data: loanRow([rec('a', 95_000_000)]), error: null },
      { data: loanRow([rec('a', 95_000_000), rec('other', 5_000_000), rec(REC, 11_000_000)]), error: null },
    ]
    h.results['loan_receipts:insert'] = { data: { receipt_id: REC }, error: null }
    h.results['loan_receipts:delete'] = { data: null, error: { message: 'boom' } }
    expect((await receipts.POST(req('POST', body), params({ id: LOAN }))).status).toBe(500)
  })

  it('500s when either the lookup or the insert fails', async () => {
    h.results['loans_given:select'] = { data: null, error: { message: 'boom' } }
    expect((await receipts.POST(req('POST', body), params({ id: LOAN }))).status).toBe(500)
    h.results['loans_given:select'] = { data: loanRow(), error: null }
    h.results['loan_receipts:insert'] = { data: null, error: { message: 'boom' } }
    expect((await receipts.POST(req('POST', body), params({ id: LOAN }))).status).toBe(500)
  })
})

describe('DELETE /api/v1/loans-given/[id]/receipts/[receiptId]', () => {
  it('401s without a session, 400s on malformed ids', async () => {
    h.user = null
    expect((await receipt.DELETE(req('DELETE'), params({ id: LOAN, receiptId: REC }))).status).toBe(401)
    h.user = { id: 'user-1' }
    expect((await receipt.DELETE(req('DELETE'), params({ id: LOAN, receiptId: 'x' }))).status).toBe(400)
    expect((await receipt.DELETE(req('DELETE'), params({ id: 'x', receiptId: REC }))).status).toBe(400)
  })

  it('deletes the receipt only within its loan', async () => {
    h.results['loan_receipts:delete'] = { data: [{ receipt_id: REC }], error: null }
    expect((await receipt.DELETE(req('DELETE'), params({ id: LOAN, receiptId: REC }))).status).toBe(200)
    expect(h.ops[0].filters).toEqual([['receipt_id', REC], ['loan_id', LOAN]])
  })

  it('404s when nothing was deleted, 500s when the delete fails', async () => {
    h.results['loan_receipts:delete'] = { data: [], error: null }
    expect((await receipt.DELETE(req('DELETE'), params({ id: LOAN, receiptId: REC }))).status).toBe(404)
    h.results['loan_receipts:delete'] = { data: null, error: { message: 'boom' } }
    expect((await receipt.DELETE(req('DELETE'), params({ id: LOAN, receiptId: REC }))).status).toBe(500)
  })
})
