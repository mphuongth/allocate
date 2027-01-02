import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { todayIso, addDaysIso } from '@/lib/dates'

// Thin routes: validate (lib/bonuses and lib/taxSettlements, tested there), keep every
// read and write to the caller's own rows, and say why when the database refuses. What
// it refuses is tested against the database (supabase/tests).

type Answer = { data: unknown; error: unknown }
type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] }
const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  result: { data: null, error: null } as Answer,
  // Answers by table or function, in order; `result` answers the rest.
  answers: {} as Record<string, Answer[]>,
  ops: [] as Op[],
}))

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => {
    const start = (table: string, op: string, payload?: unknown) => {
      const rec: Op = { table, op, payload, filters: [] }
      h.ops.push(rec)
      const answer = async () => h.answers[table]?.shift() ?? h.result
      const chain: Record<string, unknown> = {
        select: () => chain,
        order: () => chain,
        insert: (p: unknown) => { rec.op = 'insert'; rec.payload = p; return chain },
        upsert: (p: unknown) => { rec.op = 'upsert'; rec.payload = p; return chain },
        update: (p: unknown) => { rec.op = 'update'; rec.payload = p; return chain },
        delete: () => { rec.op = 'delete'; return chain },
        eq: (c: string, v: unknown) => { rec.filters.push([c, v]); return chain },
        single: answer,
        maybeSingle: answer,
        then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => answer().then(resolve, reject),
      }
      return chain
    }
    return {
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: (table: string) => start(table, 'select'),
      rpc: (name: string, args?: unknown) => start(name, 'rpc', args),
    }
  },
}))

const list = await import('../route')
const one = await import('../[id]/route')
const total = await import('../year-totals/[year]/route')
const tracking = await import('../tracking/route')
const uses = await import('../uses/route')
const oneUse = await import('../uses/[useId]/route')
const tax = await import('../../tax-settlements/route')
const oneTax = await import('../../tax-settlements/[id]/route')

const ID = '11111111-1111-4111-8111-111111111111'
const TX = '22222222-2222-4222-8222-222222222222'
const old = { name: 'Thưởng Tết', amount_vnd: 20_000_000, received_date: '2026-02-10', note: null }
const input = { ...old, bonus_year: 2025, tax_done: true }
const useInput = { label: 'Du lịch', category: 'spending', amount_vnd: 5_000_000, used_date: '2026-03-01', note: null }
const taxInput = { tax_year: 2025, kind: 'deduction', amount_vnd: 8_000_000, pay_ym: '2026-03', income_status: 'adjusted', note: null }
const taxRow = { tax_year: 2025, kind: 'deduction', amount_vnd: 8_000_000, pay_year: 2026, pay_month: 3, income_status: 'adjusted', note: null }
const req = (method: string, body?: unknown) =>
  new Request('https://app.test/api/v1/bonuses', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as unknown as NextRequest
const at = <K extends string>(key: K, value: string) => ({ params: Promise.resolve({ [key]: value } as Record<K, string>) })
const ok = (data: unknown): Answer => ({ data, error: null })
const refusedBy = (message: string): Answer => ({ data: null, error: { code: '23514', message } })

const calls: [string, () => Promise<Response>][] = [
  ['GET bonuses', () => list.GET()],
  ['POST a bonus', () => list.POST(req('POST', input))],
  ['PUT a bonus', () => one.PUT(req('PUT', input), at('id', ID))],
  ['DELETE a bonus', () => one.DELETE(req('DELETE'), at('id', ID))],
  ['PUT a year total', () => total.PUT(req('PUT', { amount_vnd: 5 }), at('year', '2025'))],
  ['DELETE a year total', () => total.DELETE(req('DELETE'), at('year', '2025'))],
  ['PUT the start', () => tracking.PUT(req('PUT', { start_year: 2026 }))],
  ['GET what can be linked', () => uses.GET()],
  ['POST a use', () => uses.POST(req('POST', useInput))],
  ['PUT a use', () => oneUse.PUT(req('PUT', useInput), at('useId', ID))],
  ['DELETE a use', () => oneUse.DELETE(req('DELETE'), at('useId', ID))],
  ['POST a settlement', () => tax.POST(req('POST', taxInput))],
  ['PUT a settlement', () => oneTax.PUT(req('PUT', taxInput), at('id', ID))],
  ['DELETE a settlement', () => oneTax.DELETE(req('DELETE'), at('id', ID))],
]

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.result = ok(null)
  h.ops = []
  h.answers = {}
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('every route', () => {
  it.each(calls)('%s needs a signed-in user', async (_, call) => {
    h.user = null
    expect((await call()).status).toBe(401)
    expect(h.ops).toEqual([])
  })

  it.each(calls)('%s says so when the database fails', async (_, call) => {
    h.result = { data: null, error: { code: 'XX000' } }
    expect((await call()).status).toBe(500)
  })

  it.each(calls.filter(([name]) => !name.startsWith('GET')))('%s keeps to the caller\'s own rows', async (_, call) => {
    h.result = ok(null)
    await call()
    for (const op of h.ops.filter((o) => o.op !== 'rpc')) {
      const payload = op.payload as { user_id?: string } | undefined
      expect(op.op === 'insert' || op.op === 'upsert' ? payload?.user_id : Object.fromEntries(op.filters).user_id).toBe('user-1')
    }
  })

  it.each(calls.filter(([name]) => /^(PUT|DELETE)/.test(name) && !/start|PUT a year/.test(name)))('%s: 404 when no row is the caller\'s', async (_, call) => {
    expect((await call()).status).toBe(404)
  })

  it('400 on an id that is none, before anything is read', async () => {
    for (const res of [one.PUT(req('PUT', input), at('id', 'x')), one.DELETE(req('DELETE'), at('id', 'x')), oneUse.PUT(req('PUT', useInput), at('useId', 'x')), oneTax.DELETE(req('DELETE'), at('id', 'x')), total.DELETE(req('DELETE'), at('year', 'x'))]) expect((await res).status).toBe(400)
    expect(h.ops).toEqual([])
  })
})

describe('GET bonuses', () => {
  const row = { bonus_id: ID, ...input, in_year_total: true }

  it('gives everything the screens show', async () => {
    h.answers = {
      bonuses: [ok([row])], bonus_year_totals: [ok([{ bonus_year: 2025, amount_vnd: 50, note: null }])], bonus_tracking: [ok({ start_year: 2026, opening_balance_vnd: 7 })],
      bonus_uses: [ok([
        { use_id: 'a', used_date: '2026-03-01', amount_vnd: 5, category: 'fund', label: null, note: null, transaction_id: TX, payment_id: null, investment_transactions: { amount_vnd: 9, notes: null, funds: { code: 'DCDS' } }, debt_payments: null },
        { use_id: 'b', used_date: '2026-03-02', amount_vnd: 6, category: 'debt', label: null, note: null, transaction_id: null, payment_id: 'p', investment_transactions: null, debt_payments: { amount_vnd: 6, debt_id: 'd', debts: { debt_name: 'Vay' } } },
        { use_id: 'c', used_date: '2026-03-03', amount_vnd: 7, category: 'gift', label: 'Bố mẹ', note: null, transaction_id: null, payment_id: null, investment_transactions: null, debt_payments: null },
      ])],
      tax_settlements: [ok([{ settlement_id: ID, ...taxRow, bonus_id: ID }])],
    }
    const body = await (await list.GET()).json()
    expect(body.bonuses).toEqual([{ id: ID, name: 'Thưởng Tết', amount: 20_000_000, receivedDate: '2026-02-10', note: null, year: 2025, taxDone: true, inYearTotal: true, net: 12_000_000 }])
    expect(body).toMatchObject({ yearTotals: [{ year: 2025, amount: 50 }], tracking: { startYear: 2026, opening: 7 }, settlements: [{ id: ID, payYm: '2026-03', amount: 8_000_000 }] })
    expect(body.uses.map((u: { source: unknown }) => u.source)).toEqual([
      { kind: 'transaction', id: TX, debtId: null, name: 'DCDS', amount: 9 }, { kind: 'payment', id: 'p', debtId: 'd', name: 'Vay', amount: 6 }, null,
    ])
    expect(h.ops.every((o) => o.filters[0].join() === 'user_id,user-1')).toBe(true)
  })

  it('still lists the bonuses while the new columns and tables are being made', async () => {
    const none = { data: null, error: { code: 'PGRST205' } }
    h.answers = { bonuses: [{ data: null, error: { code: '42703' } }, ok([{ bonus_id: ID, ...old }])], bonus_year_totals: [none], bonus_tracking: [none], bonus_uses: [none], tax_settlements: [none] }
    expect(await (await list.GET()).json()).toEqual({
      bonuses: [{ id: ID, name: 'Thưởng Tết', amount: 20_000_000, receivedDate: '2026-02-10', note: null, year: 2026, taxDone: false, inYearTotal: false, net: 20_000_000 }],
      yearTotals: [], tracking: null, uses: [], settlements: [],
    })
  })
})

describe('a bonus', () => {
  it('goes in for the caller, whatever owner the body names, in the year received unless told', async () => {
    h.answers = { bonuses: [ok({ bonus_id: ID }), ok({ bonus_id: ID })] }
    expect((await list.POST(req('POST', { ...input, user_id: 'user-2' }))).status).toBe(201)
    await list.POST(req('POST', old))
    expect(h.ops.filter((o) => o.op === 'insert').map((o) => o.payload)).toEqual([{ ...input, user_id: 'user-1' }, { ...old, bonus_year: 2026, user_id: 'user-1' }])
  })

  it('asks, and stores nothing, when its year has a total that may already hold it', async () => {
    h.answers = { bonus_year_totals: [ok({ amount_vnd: 200 }), ok({ amount_vnd: 200 })], bonuses: [ok({ bonus_year: 2026 })] }
    for (const res of [await list.POST(req('POST', input)), await one.PUT(req('PUT', input), at('id', ID))]) {
      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe('in_year_total_required')
    }
    expect(h.ops.some((o) => o.op === 'insert' || o.op === 'update')).toBe(false)
  })

  it('takes the answer, and asks nothing when the year stays the same', async () => {
    h.result = ok({ bonus_id: ID, bonus_year: 2025 })
    expect((await list.POST(req('POST', { ...input, in_year_total: true }))).status).toBe(201)
    expect(h.ops[0].payload).toMatchObject({ in_year_total: true })
    expect((await one.PUT(req('PUT', input), at('id', ID))).status).toBe(200)
    expect(h.ops.some((o) => o.table === 'bonus_year_totals')).toBe(false)
  })

  it('refuses a day to come', async () => {
    const late = { ...input, received_date: addDaysIso(todayIso(), 1) }
    expect((await list.POST(req('POST', late))).status).toBe(400)
    expect((await one.PUT(req('PUT', late), at('id', ID))).status).toBe(400)
  })

  it('cannot be deleted while a use rests on it, and says so', async () => {
    h.result = refusedBy('bonus_balance: 5 short')
    const res = await one.DELETE(req('DELETE'), at('id', ID))
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('bonus_balance')
  })
})

describe('a year total and the start', () => {
  it('pass the answer about the bonuses already there', async () => {
    expect((await total.PUT(req('PUT', { amount_vnd: 200, covers: true }), at('year', '2025'))).status).toBe(200)
    expect(h.ops[0]).toMatchObject({ table: 'set_bonus_year_total', payload: { p_year: 2025, p_amount_vnd: 200, p_note: null, p_covers: true } })
  })

  it('keep one start for each user', async () => {
    expect((await tracking.PUT(req('PUT', { start_year: 2026, opening_balance_vnd: 5 }))).status).toBe(200)
    expect(h.ops[0]).toMatchObject({ table: 'bonus_tracking', op: 'upsert', payload: { user_id: 'user-1', start_year: 2026, opening_balance_vnd: 5 } })
  })
})

describe('a use', () => {
  const source = { source_kind: 'transaction', source_id: TX, source_date: '2026-03-01', amount_vnd: 20, linked_vnd: 5, category: 'savings', name: 'VCB' }

  it('offers only what is not linked whole, since the start and not in the future', async () => {
    h.answers = {
      bonus_tracking: [ok({ start_year: 2026 }), ok(null)],
      bonus_linkable: [ok([source, { ...source, source_id: 'whole', linked_vnd: 20 }, { ...source, source_id: 'before', source_date: '2025-12-31' }, { ...source, source_id: 'ahead', source_date: addDaysIso(todayIso(), 1) }]), ok([source])],
    }
    expect(await (await uses.GET()).json()).toEqual({ sources: [{ id: TX, kind: 'transaction', date: '2026-03-01', amount: 20, free: 15, category: 'savings', name: 'VCB' }] })
    expect(await (await uses.GET()).json()).toEqual({ sources: [] })
  })

  it('links a purchase by its own day and kind, and writes nothing to it', async () => {
    h.answers = { bonus_linkable: [ok([source])], bonus_uses: [ok({ use_id: ID })] }
    expect((await uses.POST(req('POST', { source_id: TX, amount_vnd: 15 }))).status).toBe(201)
    expect(h.ops.map((o) => [o.table, o.op, o.payload])).toEqual([
      ['bonus_linkable', 'rpc', undefined], ['bonus_uses', 'insert', { used_date: '2026-03-01', amount_vnd: 15, category: 'savings', transaction_id: TX, user_id: 'user-1' }],
    ])
  })

  it('links no more than what is left of it, and nothing it was not offered', async () => {
    h.answers = { bonus_linkable: [ok([source]), ok([])] }
    for (const code of ['bonus_part', 'bonus_source']) {
      const res = await uses.POST(req('POST', { source_id: TX, amount_vnd: 16 }))
      expect([res.status, (await res.json()).code]).toEqual([409, code])
    }
    expect(h.ops.some((o) => o.op === 'insert')).toBe(false)
  })

  it('changes only the part of a linked one', async () => {
    h.answers = { bonus_uses: [ok({ transaction_id: TX, payment_id: null }), ok({ use_id: ID }), ok({ transaction_id: null, payment_id: null }), ok({ use_id: ID })] }
    await oneUse.PUT(req('PUT', { ...useInput, amount_vnd: 9 }), at('useId', ID))
    await oneUse.PUT(req('PUT', useInput), at('useId', ID))
    expect(h.ops.filter((o) => o.op === 'update').map((o) => o.payload)).toEqual([{ amount_vnd: 9, updated_at: expect.any(String) }, { ...useInput, updated_at: expect.any(String) }])
  })
})

it('stores a settlement with its pay period, and names a month without a plan', async () => {
  h.answers = { tax_settlements: [ok({ settlement_id: ID }), refusedBy('tax_income: the month has no plan')] }
  expect((await tax.POST(req('POST', taxInput))).status).toBe(201)
  expect(h.ops[0].payload).toEqual({ ...taxRow, user_id: 'user-1' })
  const res = await oneTax.PUT(req('PUT', taxInput), at('id', ID))
  expect([res.status, (await res.json()).code]).toEqual([409, 'tax_income'])
})

it('files a settlement under a bonus, and refuses what that bonus cannot bear or is not there', async () => {
  const body = { ...taxInput, bonus_id: ID }
  h.answers = { tax_settlements: [ok({ settlement_id: ID }), refusedBy('bonus_net: 5 below zero'), { data: null, error: { code: '23503', message: 'violates foreign key constraint "tax_settlements_bonus_fkey"' } }] }
  expect((await tax.POST(req('POST', body))).status).toBe(201)
  expect(h.ops[0].payload).toMatchObject({ bonus_id: ID, user_id: 'user-1' })
  for (const code of ['bonus_net', 'bonus_gone']) {
    const res = await oneTax.PUT(req('PUT', body), at('id', ID))
    expect([res.status, (await res.json()).code]).toEqual([409, code])
  }
})

it('saves a settlement the income already holds together with that income', async () => {
  h.answers = { edit_settlement_with_income: [ok(ID), ok(ID)] }
  const body = { ...taxInput, income_status: 'included', plan_income_vnd: 50_000_000 }
  expect((await oneTax.PUT(req('PUT', body), at('id', ID))).status).toBe(200)
  expect(h.ops.map((o) => o.payload)).toEqual([{ p_id: ID, p_row: { ...taxRow, income_status: 'included' }, p_income_vnd: 50_000_000 }])
  // Back to being taken off: the same save, which also says what the month comes to.
  expect((await oneTax.PUT(req('PUT', { ...body, income_status: 'adjusted' }), at('id', ID))).status).toBe(200)
  expect(h.ops[1].payload).toMatchObject({ p_row: { income_status: 'adjusted' }, p_income_vnd: 50_000_000 })
  expect((await oneTax.PUT(req('PUT', { ...body, income_status: 'pending' }), at('id', ID))).status).toBe(400)
  h.answers = { edit_settlement_with_income: [ok(null)] }
  expect((await oneTax.PUT(req('PUT', body), at('id', ID))).status).toBe(404)
})

describe('editWithBonusPart', async () => {
  const { editWithBonusPart } = await import('@/lib/bonusesServer')
  const { createSupabaseServerClient } = await import('@/lib/supabase-server')
  const run = async (part: unknown, status: number) => {
    const edit = vi.fn(async () => new Response(null, { status }) as never)
    const res = await editWithBonusPart(await createSupabaseServerClient(), 'user-1', 'transaction_id', TX, part, edit)
    return { res, edit, set: h.ops.filter((o) => o.op === 'update').map((o) => (o.payload as { amount_vnd: number }).amount_vnd) }
  }
  const one = ok([{ use_id: ID, amount_vnd: 15 }])

  it('lowers the part before the edit, and puts it back when the edit fails', async () => {
    h.answers = { bonus_uses: [one] }
    expect((await run(8, 200)).set).toEqual([8])
    h.ops = []
    h.answers = { bonus_uses: [one] }
    expect((await run(8, 400)).set).toEqual([8, 15])
  })

  it.each([['more than the part', 16, one], ['no use', 5, ok([])], ['two uses', 5, ok([one, one])], ['zero', 0, one]])('edits nothing with %s', async (_, part, answer) => {
    h.answers = { bonus_uses: [answer as Answer] }
    const { res, edit, set } = await run(part, 200)
    expect(res.ok).toBe(false)
    expect(edit).not.toHaveBeenCalled()
    expect(set).toEqual([])
  })

  it('edits nothing when the part cannot be read', async () => {
    h.result = { data: null, error: { code: 'XX000' } }
    const { res, edit } = await run(5, 200)
    expect(res.status).toBe(500)
    expect(edit).not.toHaveBeenCalled()
  })
})
