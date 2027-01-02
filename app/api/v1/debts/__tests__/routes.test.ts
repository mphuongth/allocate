import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { todayIso, addDaysIso } from '@/lib/dates'

// The debts routes are thin: validate (lib/debts, unit-tested there), scope
// every write to the caller, and turn "no row matched" into 404. These tests pin
// that wiring — status codes, and that each write names the caller's user_id or
// is fenced to the caller's debt — over a recording Supabase mock.

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] }

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  results: {} as Record<string, { data: unknown; error: unknown } | { data: unknown; error: unknown }[]>,
  ops: [] as Op[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { message: string } | null,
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
      rpc: async (fn: string, args: Record<string, unknown>) => { h.rpc.push({ fn, args }); return { data: h.rpcError ? null : { payment_id: PAY }, error: h.rpcError } },
    }),
  }
})

const list = await import('../route')
const one = await import('../[id]/route')
const payments = await import('../[id]/payments/route')
const payment = await import('../[id]/payments/[paymentId]/route')

const DEBT = '11111111-1111-4111-8111-111111111111'
const PAY = '22222222-2222-4222-8222-222222222222'

const req = (method: string, body?: unknown) =>
  new Request('https://app.test/api/v1/debts', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as unknown as NextRequest

const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) })

const validDebt = {
  debt_name: 'iPhone', kind: 'installment', principal_vnd: 24_000_000, interest_method: 'none',
  term_months: 12, monthly_payment_vnd: 2_000_000, first_due_date: '2027-01-05',
}

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.results = {}
  h.ops = []
  h.rpc = []
  h.rpcError = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('POST /api/v1/debts', () => {
  it('401s without a session', async () => {
    h.user = null
    expect((await list.POST(req('POST', validDebt))).status).toBe(401)
  })

  it('400s on an invalid debt without touching the table', async () => {
    const res = await list.POST(req('POST', { ...validDebt, principal_vnd: 0 }))
    expect(res.status).toBe(400)
    expect(h.ops).toHaveLength(0)
  })

  it('creates the debt in the caller\'s name', async () => {
    h.results['debts:insert'] = { data: { debt_id: DEBT }, error: null }
    const res = await list.POST(req('POST', validDebt))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ debt: { debt_id: DEBT } })
    expect(h.ops[0].payload).toMatchObject({ user_id: 'user-1', debt_name: 'iPhone', annual_rate_pct: 0 })
  })

  it('500s when the insert fails', async () => {
    h.results['debts:insert'] = { data: null, error: { message: 'boom' } }
    expect((await list.POST(req('POST', validDebt))).status).toBe(500)
  })
})

describe('PUT /api/v1/debts/[id]', () => {
  it('401s without a session', async () => {
    h.user = null
    expect((await one.PUT(req('PUT', validDebt), params({ id: DEBT }))).status).toBe(401)
  })

  it('400s on a malformed id or an invalid debt', async () => {
    expect((await one.PUT(req('PUT', validDebt), params({ id: 'nope' }))).status).toBe(400)
    expect((await one.PUT(req('PUT', { ...validDebt, kind: 'x' }), params({ id: DEBT }))).status).toBe(400)
    expect(h.ops).toHaveLength(0)
  })

  it('refuses new terms the recorded payments already overpay, and writes nothing', async () => {
    // 2m already paid; a 1m principal leaves 1m paid beyond the debt.
    h.results['debts:select'] = { data: { debt_payments: [{ payment_id: 'p', paid_date: '2026-01-05', amount_vnd: 2_000_000 }] }, error: null }
    const res = await one.PUT(req('PUT', { ...validDebt, principal_vnd: 1_000_000, monthly_payment_vnd: 100_000 }), params({ id: DEBT }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ excess_vnd: 1_000_000 })
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('puts the old terms back and 409s when a payment recorded meanwhile leaves them overpaid', async () => {
    const before = { ...validDebt, debt_id: DEBT, lender: null, annual_rate_pct: 0, principal_vnd: 24_000_000, debt_payments: [] }
    const after = { debt_payments: [{ payment_id: 'p', paid_date: '2026-01-05', amount_vnd: 2_000_000 }] }
    h.results['debts:select'] = [{ data: before, error: null }, { data: after, error: null }]
    h.results['debts:update'] = { data: { debt_id: DEBT }, error: null }
    const res = await one.PUT(req('PUT', { ...validDebt, principal_vnd: 1_000_000, monthly_payment_vnd: 100_000 }), params({ id: DEBT }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ excess_vnd: 1_000_000 })
    const restore = h.ops.at(-1)!
    expect(restore.op).toBe('update')
    expect(restore.payload).toMatchObject({ principal_vnd: 24_000_000, monthly_payment_vnd: 2_000_000 })
    expect(restore.filters).toEqual([['debt_id', DEBT], ['user_id', 'user-1']])
  })

  it('puts the old terms back and 500s when the ledger cannot be re-read to verify them', async () => {
    const before = { ...validDebt, debt_id: DEBT, lender: null, annual_rate_pct: 0, principal_vnd: 24_000_000, debt_payments: [] }
    h.results['debts:select'] = [{ data: before, error: null }, { data: null, error: { message: 'timeout' } }]
    h.results['debts:update'] = { data: { debt_id: DEBT }, error: null }
    const res = await one.PUT(req('PUT', { ...validDebt, principal_vnd: 1_000_000, monthly_payment_vnd: 100_000 }), params({ id: DEBT }))
    expect(res.status).toBe(500)
    expect(h.ops.at(-1)).toMatchObject({ op: 'update', payload: { principal_vnd: 24_000_000 } })
  })

  it('404s before writing when the debt is not the caller\'s', async () => {
    h.results['debts:select'] = { data: null, error: null }
    expect((await one.PUT(req('PUT', validDebt), params({ id: DEBT }))).status).toBe(404)
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('updates only the caller\'s debt', async () => {
    h.results['debts:select'] = { data: { debt_payments: [] }, error: null }
    h.results['debts:update'] = { data: { debt_id: DEBT }, error: null }
    const res = await one.PUT(req('PUT', validDebt), params({ id: DEBT }))
    expect(res.status).toBe(200)
    expect(h.ops.map((o) => o.op)).toEqual(['select', 'update', 'select'])
    for (const op of h.ops) expect(op.filters).toEqual([['debt_id', DEBT], ['user_id', 'user-1']])
    expect(h.ops[1].payload).toMatchObject({ debt_name: 'iPhone', updated_at: expect.any(String) })
  })

  it('404s when no debt of the caller\'s matched', async () => {
    h.results['debts:select'] = { data: { debt_payments: [] }, error: null }
    h.results['debts:update'] = { data: null, error: null }
    expect((await one.PUT(req('PUT', validDebt), params({ id: DEBT }))).status).toBe(404)
  })

  it('500s when the lookup or the update fails', async () => {
    h.results['debts:select'] = { data: null, error: { message: 'boom' } }
    expect((await one.PUT(req('PUT', validDebt), params({ id: DEBT }))).status).toBe(500)
    h.results['debts:select'] = { data: { debt_payments: [] }, error: null }
    h.results['debts:update'] = { data: null, error: { message: 'boom' } }
    expect((await one.PUT(req('PUT', validDebt), params({ id: DEBT }))).status).toBe(500)
  })
})

describe('DELETE /api/v1/debts/[id]', () => {
  it('401s without a session, 400s on a malformed id', async () => {
    h.user = null
    expect((await one.DELETE(req('DELETE'), params({ id: DEBT }))).status).toBe(401)
    h.user = { id: 'user-1' }
    expect((await one.DELETE(req('DELETE'), params({ id: 'nope' }))).status).toBe(400)
  })

  it('deletes only the caller\'s debt', async () => {
    h.results['debts:delete'] = { data: [{ debt_id: DEBT }], error: null }
    const res = await one.DELETE(req('DELETE'), params({ id: DEBT }))
    expect(res.status).toBe(200)
    expect(h.ops[0].filters).toEqual([['debt_id', DEBT], ['user_id', 'user-1']])
  })

  it('404s when nothing was deleted, 500s when the delete fails', async () => {
    h.results['debts:delete'] = { data: [], error: null }
    expect((await one.DELETE(req('DELETE'), params({ id: DEBT }))).status).toBe(404)
    h.results['debts:delete'] = { data: null, error: { message: 'boom' } }
    expect((await one.DELETE(req('DELETE'), params({ id: DEBT }))).status).toBe(500)
  })
})

describe('POST /api/v1/debts/[id]/payments', () => {
  const body = { paid_date: todayIso(), amount_vnd: 2_000_000 }

  it('401s without a session', async () => {
    h.user = null
    expect((await payments.POST(req('POST', body), params({ id: DEBT }))).status).toBe(401)
  })

  it('400s on a malformed id, a bad amount or a future date', async () => {
    expect((await payments.POST(req('POST', body), params({ id: 'nope' }))).status).toBe(400)
    expect((await payments.POST(req('POST', { ...body, amount_vnd: 0 }), params({ id: DEBT }))).status).toBe(400)
    expect((await payments.POST(req('POST', { ...body, paid_date: addDaysIso(todayIso(), 1) }), params({ id: DEBT }))).status).toBe(400)
    expect(h.ops).toHaveLength(0)
  })

  it('404s for a debt that is not the caller\'s, and writes nothing', async () => {
    h.results['debts:select'] = { data: null, error: null }
    expect((await payments.POST(req('POST', body), params({ id: DEBT }))).status).toBe(404)
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
    expect(h.ops[0].filters).toEqual([['debt_id', DEBT], ['user_id', 'user-1']])
  })

  const debtRow = {
    debt_id: DEBT, debt_name: 'iPhone', kind: 'installment', lender: null, principal_vnd: 24_000_000,
    interest_method: 'none', annual_rate_pct: 0, term_months: 12, monthly_payment_vnd: 2_000_000,
    first_due_date: '2026-01-05',
    debt_payments: [{ payment_id: 'p0', paid_date: '2026-01-05', amount_vnd: 20_000_000, created_at: '2026-01-05T00:00:00Z' }],
  }

  it('400s on a payment above what is still owed, and writes nothing', async () => {
    h.results['debts:select'] = { data: debtRow, error: null }
    const res = await payments.POST(req('POST', { ...body, amount_vnd: 4_000_001 }), params({ id: DEBT }))
    expect(res.status).toBe(400)
    expect(h.ops.map((o) => o.op)).toEqual(['select'])
  })

  it('records the payment against the debt', async () => {
    h.results['debts:select'] = { data: debtRow, error: null }
    h.results['debt_payments:insert'] = { data: { payment_id: PAY }, error: null }
    const res = await payments.POST(req('POST', body), params({ id: DEBT }))
    expect(res.status).toBe(201)
    // Re-read after the insert, and nothing undone.
    expect(h.ops.map((o) => `${o.table}:${o.op}`)).toEqual(['debts:select', 'debt_payments:insert', 'debts:select'])
    expect(h.ops[1]).toMatchObject({ table: 'debt_payments', payload: { debt_id: DEBT, ...body } })
  })

  it('stores what the payment is, and what the statement says', async () => {
    h.results['debts:select'] = { data: debtRow, error: null }
    h.results['debt_payments:insert'] = { data: { payment_id: PAY }, error: null }
    const partial = { ...body, kind: 'installment', interest_vnd: 0, closes_period: false }
    expect((await payments.POST(req('POST', partial), params({ id: DEBT }))).status).toBe(201)
    expect(h.ops[1].payload).toEqual({ debt_id: DEBT, ...partial })
  })

  it('undoes its own insert and 409s when a concurrent payment left the debt overpaid', async () => {
    // Both requests passed the check on the same ledger; on re-reading, the
    // other one's 3m is there too and the two together pay past the 4m owed.
    const raced = { ...debtRow, debt_payments: [
      ...debtRow.debt_payments,
      { payment_id: 'other', paid_date: todayIso(), amount_vnd: 3_000_000, created_at: '2026-12-08T01:00:00Z' },
      { payment_id: PAY, paid_date: todayIso(), amount_vnd: 2_000_000, created_at: '2026-12-08T01:00:01Z' },
    ] }
    h.results['debts:select'] = [{ data: debtRow, error: null }, { data: raced, error: null }]
    h.results['debt_payments:insert'] = { data: { payment_id: PAY }, error: null }
    const res = await payments.POST(req('POST', body), params({ id: DEBT }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ excess_vnd: 1_000_000 })
    const undo = h.ops.at(-1)!
    expect(undo).toMatchObject({ table: 'debt_payments', op: 'delete' })
    expect(undo.filters).toEqual([['payment_id', PAY], ['debt_id', DEBT]])
  })

  it('takes its payment back out and 500s when the ledger cannot be re-read to verify it', async () => {
    h.results['debts:select'] = [{ data: debtRow, error: null }, { data: null, error: { message: 'timeout' } }]
    h.results['debt_payments:insert'] = { data: { payment_id: PAY }, error: null }
    expect((await payments.POST(req('POST', body), params({ id: DEBT }))).status).toBe(500)
    expect(h.ops.at(-1)).toMatchObject({ table: 'debt_payments', op: 'delete' })
  })

  it('500s rather than claim a rejection when its own rollback fails', async () => {
    const raced = { ...debtRow, debt_payments: [
      ...debtRow.debt_payments,
      { payment_id: 'other', paid_date: todayIso(), amount_vnd: 3_000_000, created_at: '2026-12-08T01:00:00Z' },
      { payment_id: PAY, paid_date: todayIso(), amount_vnd: 2_000_000, created_at: '2026-12-08T01:00:01Z' },
    ] }
    h.results['debts:select'] = [{ data: debtRow, error: null }, { data: raced, error: null }]
    h.results['debt_payments:insert'] = { data: { payment_id: PAY }, error: null }
    h.results['debt_payments:delete'] = { data: null, error: { message: 'boom' } }
    expect((await payments.POST(req('POST', body), params({ id: DEBT }))).status).toBe(500)
  })

  it('500s when either the lookup or the insert fails', async () => {
    h.results['debts:select'] = { data: null, error: { message: 'boom' } }
    expect((await payments.POST(req('POST', body), params({ id: DEBT }))).status).toBe(500)
    h.results['debts:select'] = { data: debtRow, error: null }
    h.results['debt_payments:insert'] = { data: null, error: { message: 'boom' } }
    expect((await payments.POST(req('POST', body), params({ id: DEBT }))).status).toBe(500)
  })
})

describe('DELETE /api/v1/debts/[id]/payments/[paymentId]', () => {
  it('401s without a session, 400s on malformed ids', async () => {
    h.user = null
    expect((await payment.DELETE(req('DELETE'), params({ id: DEBT, paymentId: PAY }))).status).toBe(401)
    h.user = { id: 'user-1' }
    expect((await payment.DELETE(req('DELETE'), params({ id: DEBT, paymentId: 'x' }))).status).toBe(400)
    expect((await payment.DELETE(req('DELETE'), params({ id: 'x', paymentId: PAY }))).status).toBe(400)
  })

  it('deletes the payment only within its debt', async () => {
    h.results['debt_payments:delete'] = { data: [{ payment_id: PAY }], error: null }
    const res = await payment.DELETE(req('DELETE'), params({ id: DEBT, paymentId: PAY }))
    expect(res.status).toBe(200)
    expect(h.ops[0].filters).toEqual([['payment_id', PAY], ['debt_id', DEBT]])
  })

  it('404s when nothing was deleted, 500s when the delete fails', async () => {
    h.results['debt_payments:delete'] = { data: [], error: null }
    expect((await payment.DELETE(req('DELETE'), params({ id: DEBT, paymentId: PAY }))).status).toBe(404)
    h.results['debt_payments:delete'] = { data: null, error: { message: 'boom' } }
    expect((await payment.DELETE(req('DELETE'), params({ id: DEBT, paymentId: PAY }))).status).toBe(500)
  })
})

describe('PATCH /api/v1/debts/[id]/payments/[paymentId]', () => {
  const row = (amount_vnd: number) => ({
    debt_id: DEBT, ...validDebt, lender: null, annual_rate_pct: 0, first_due_date: '2026-01-05',
    debt_payments: [{ payment_id: PAY, paid_date: '2026-02-05', amount_vnd, created_at: '2026-02-05T00:00:00Z' }],
  })
  const patch = (body: unknown = { paid_date: '2026-02-06', amount_vnd: 3_000_000 }, id = DEBT) => payment.PATCH(req('PATCH', body), params({ id, paymentId: PAY }))
  const written = () => h.ops.filter((o) => o.op === 'update').map((o) => o.payload)

  it('401s without a session, 400s on a malformed id, a bad amount or a future date', async () => {
    h.user = null
    expect((await patch()).status).toBe(401)
    h.user = { id: 'user-1' }
    expect((await patch(undefined, 'nope')).status).toBe(400)
    expect((await patch({ paid_date: '2026-02-06', amount_vnd: 0 })).status).toBe(400)
    expect((await patch({ paid_date: addDaysIso(todayIso(), 1), amount_vnd: 1 })).status).toBe(400)
    expect(written()).toEqual([])
  })

  it('corrects the payment only within the caller\'s debt', async () => {
    h.results['debts:select'] = { data: row(2_000_000), error: null }
    h.results['debt_payments:update'] = { data: [{ payment_id: PAY }], error: null }
    expect((await patch()).status).toBe(200)
    expect(h.ops[0].filters).toEqual([['debt_id', DEBT], ['user_id', 'user-1']])
    const op = h.ops.find((o) => o.op === 'update')!
    expect(op.payload).toEqual({ paid_date: '2026-02-06', amount_vnd: 3_000_000 })
    expect(op.filters).toEqual([['payment_id', PAY], ['debt_id', DEBT]])
  })

  it('stores what the payment is, and puts that back too when the edit cannot stand', async () => {
    const body = { paid_date: '2026-02-06', amount_vnd: 1_000_000, kind: 'installment', interest_vnd: 100_000, closes_period: true }
    h.results['debt_payments:update'] = { data: [{ payment_id: PAY }], error: null }
    h.results['debts:select'] = [{ data: row(2_000_000), error: null }, { data: row(25_000_000), error: null }]
    expect((await patch(body)).status).toBe(409)
    expect(written()).toEqual([body, { paid_date: '2026-02-05', amount_vnd: 2_000_000, kind: null, interest_vnd: null, closes_period: false }])
  })

  it('404s for a payment that is not there, and 400s above what is owed, writing nothing', async () => {
    expect((await patch()).status).toBe(404)
    h.results['debts:select'] = { data: { ...row(1), debt_payments: [] }, error: null }
    expect((await patch()).status).toBe(404)
    h.results['debts:select'] = { data: row(2_000_000), error: null }
    const res = await patch({ paid_date: '2026-02-06', amount_vnd: 25_000_000 })
    expect([res.status, (await res.json()).excess_vnd]).toEqual([400, 1_000_000])
    expect(written()).toEqual([])
    h.results['debt_payments:update'] = { data: [], error: null }
    expect((await patch()).status).toBe(404)
  })

  it('puts the old figures back when a payment recorded meanwhile overpays, or it cannot be told', async () => {
    const old = { paid_date: '2026-02-05', amount_vnd: 2_000_000 }
    h.results['debt_payments:update'] = { data: [{ payment_id: PAY }], error: null }
    h.results['debts:select'] = [{ data: row(2_000_000), error: null }, { data: row(25_000_000), error: null }]
    expect((await patch()).status).toBe(409)
    expect(written().at(-1)).toEqual(old)
    h.ops = []
    h.results['debts:select'] = [{ data: row(2_000_000), error: null }, { data: null, error: { code: 'X' } }]
    expect((await patch()).status).toBe(500)
    expect(written().at(-1)).toEqual(old)
  })

  it('500s when the lookup or the update fails', async () => {
    h.results['debts:select'] = { data: null, error: { code: 'X' } }
    expect((await patch()).status).toBe(500)
    h.results['debts:select'] = { data: row(2_000_000), error: null }
    h.results['debt_payments:update'] = { data: null, error: { code: 'X' } }
    expect((await patch()).status).toBe(500)
  })
})

describe('a payment made with a bonus', () => {
  const owed = { ...validDebt, debt_id: DEBT, lender: null, annual_rate_pct: 0, debt_payments: [] }
  const pay = { paid_date: '2026-06-05', amount_vnd: 2_000_000, kind: 'installment', interest_vnd: null, closes_period: false }
  beforeEach(() => { h.results['debts:select'] = { data: owed, error: null } })

  it('writes the payment and the bonus part in one call, and inserts nothing else', async () => {
    const res = await payments.POST(req('POST', { ...pay, bonus_vnd: 1_500_000 }), params({ id: DEBT }))
    expect(res.status).toBe(201)
    expect(h.rpc).toEqual([{ fn: 'record_from_bonus', args: { p_table: 'debt_payments', p_bonus_vnd: 1_500_000, p_row: expect.objectContaining({ debt_id: DEBT, amount_vnd: 2_000_000 }) } }])
    expect(h.ops.some((o) => o.op === 'insert')).toBe(false)
  })
  it('refuses a part above the payment, and says when the balance does not reach', async () => {
    expect((await payments.POST(req('POST', { ...pay, bonus_vnd: 2_000_001 }), params({ id: DEBT }))).status).toBe(400)
    expect(h.rpc).toEqual([])
    h.rpcError = { message: 'bonus_balance: 5 short' }
    const res = await payments.POST(req('POST', { ...pay, bonus_vnd: 2_000_000 }), params({ id: DEBT }))
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('bonus_balance')
  })
  it('says when a smaller payment no longer holds its bonus part', async () => {
    h.results['debt_payments:select'] = { data: { payment_id: PAY, ...pay }, error: null }
    h.results['debts:select'] = { data: { ...owed, debt_payments: [{ payment_id: PAY, ...pay }] }, error: null }
    h.results['debt_payments:update'] = { data: null, error: { message: 'bonus_part: more bonus than the amount paid' } }
    const res = await payment.PATCH(req('PATCH', { ...pay, amount_vnd: 1_000_000 }), params({ id: DEBT, paymentId: PAY }))
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('bonus_part')
  })
})
