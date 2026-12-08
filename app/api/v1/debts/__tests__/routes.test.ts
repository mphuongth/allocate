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
  results: {} as Record<string, { data: unknown; error: unknown }>,
  ops: [] as Op[],
}))

vi.mock('@/lib/supabase-server', () => {
  function chainFor(table: string) {
    const rec: Op = { table, op: 'select', filters: [] }
    h.ops.push(rec)
    const result = () => h.results[`${table}:${rec.op}`] ?? { data: null, error: null }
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

  it('updates only the caller\'s debt', async () => {
    h.results['debts:update'] = { data: { debt_id: DEBT }, error: null }
    const res = await one.PUT(req('PUT', validDebt), params({ id: DEBT }))
    expect(res.status).toBe(200)
    expect(h.ops[0].filters).toEqual([['debt_id', DEBT], ['user_id', 'user-1']])
    expect(h.ops[0].payload).toMatchObject({ debt_name: 'iPhone', updated_at: expect.any(String) })
  })

  it('404s when no debt of the caller\'s matched', async () => {
    h.results['debts:update'] = { data: null, error: null }
    expect((await one.PUT(req('PUT', validDebt), params({ id: DEBT }))).status).toBe(404)
  })

  it('500s when the update fails', async () => {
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
    expect(h.ops[1]).toMatchObject({ table: 'debt_payments', payload: { debt_id: DEBT, ...body } })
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
