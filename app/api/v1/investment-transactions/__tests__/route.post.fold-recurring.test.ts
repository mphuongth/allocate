import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// A new deposit that already holds this month's recurring saving on top of other
// money ("Thuế và thầu": a split-out deposit plus this month's 3.5M). Its amount
// is not the planned amount, so the month + goal + amount match cannot see it and
// the 3.5M was counted twice. `folds_recurring_saving_id` asks the route to write
// the deposit together with the month's fulfillment, through
// create_deposit_folding_recurring. The amount comes from the plan, never from
// the client (lib/recurringFold).

const GOAL = '11111111-1111-4111-8111-111111111111'
const SAVING = '22222222-2222-4222-8222-222222222222'
const PLAN = '33333333-3333-4333-8333-333333333333'

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  inserts: [] as Record<string, unknown>[],
  saving: null as unknown,
  plan: null as unknown,
  override: null as unknown,
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  rpcResult: { data: { transaction_id: 'new-dep' } as unknown, error: null as unknown },
  eqs: [] as { table: string; col: string; val: unknown }[],
}))

vi.mock('@/lib/supabase-server', () => {
  const chain = (table: string) => {
    let op = 'select'
    const c: Record<string, unknown> = {
      select: () => c,
      insert: (payload: Record<string, unknown>) => { op = 'insert'; h.inserts.push(payload); return c },
      eq: (col: string, val: unknown) => { h.eqs.push({ table, col, val }); return c },
      single: async () => {
        if (op === 'insert') return { data: { transaction_id: 'plain' }, error: null }
        if (table === 'savings_goals') return { data: { goal_id: GOAL }, error: null }
        if (table === 'recurring_savings') return { data: h.saving, error: null }
        if (table === 'monthly_plans') return { data: { id: PLAN }, error: null }
        return { data: null, error: null }
      },
      maybeSingle: async () => {
        if (table === 'monthly_plans') return { data: h.plan, error: null }
        if (table === 'recurring_saving_overrides') return { data: h.override, error: null }
        if (table === 'recurring_savings') return { data: h.saving, error: null }
        return { data: null, error: null }
      },
    }
    return c
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: (table: string) => chain(table),
      rpc: (name: string, args: Record<string, unknown>) => {
        h.rpcCalls.push({ name, args })
        return { single: async () => h.rpcResult }
      },
    }),
  }
})

const { POST } = await import('../route')

const call = (body: Record<string, unknown>) =>
  POST(new NextRequest('https://app.test/api/v1/investment-transactions', {
    method: 'POST',
    body: JSON.stringify(body),
  }))

const FOLD = {
  asset_type: 'bank',
  transaction_type: 'investment',
  investment_date: '2026-12-10',
  amount_vnd: 103_500_000,
  interest_rate: 5.2,
  expiry_date: '2027-06-10',
  goal_id: GOAL,
  notes: 'Sổ 2',
  folds_recurring_saving_id: SAVING,
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-12T03:00:00Z'))
  h.user = { id: 'user-1' }
  h.inserts = []
  h.saving = { goal_id: GOAL, amount_vnd: 3_500_000, effective_from: null, effective_to: null }
  h.plan = { id: PLAN }
  h.override = null
  h.rpcCalls = []
  h.rpcResult = { data: { transaction_id: 'new-dep' }, error: null }
  h.eqs = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('POST /api/v1/investment-transactions — folding a recurring saving into a new deposit', () => {
  it('writes the deposit and the month through one RPC, with the planned amount', async () => {
    const res = await call(FOLD)
    expect(res.status).toBe(201)
    expect(h.inserts).toHaveLength(0)
    expect(h.rpcCalls).toHaveLength(1)
    expect(h.rpcCalls[0]).toEqual({
      name: 'create_deposit_folding_recurring',
      args: {
        p_saving_id: SAVING, p_ym: '2026-12', p_fold_amount: 3_500_000,
        p_goal_id: GOAL, p_investment_date: '2026-12-10', p_amount_vnd: 103_500_000,
        p_interest_rate: 5.2, p_expiry_date: '2027-06-10', p_notes: 'Sổ 2', p_bank_code: null,
        p_target_fund_id: null, p_accumulating: false, p_top_up_lock_days: null,
      },
    })
  })

  it('looks the saving up as the caller\'s own', async () => {
    await call(FOLD)
    expect(h.eqs).toContainEqual({ table: 'recurring_savings', col: 'user_id', val: 'user-1' })
  })

  it('folds this month\'s override, not the base amount', async () => {
    h.override = { monthly_amount_override_vnd: 4_000_000 }
    await call(FOLD)
    expect(h.rpcCalls[0].args.p_fold_amount).toBe(4_000_000)
  })

  it('refuses a month the plan skipped', async () => {
    h.override = { monthly_amount_override_vnd: 0 }
    const res = await call(FOLD)
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('fold_skipped')
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('refuses a deposit too small to hold the month', async () => {
    const res = await call({ ...FOLD, amount_vnd: 3_000_000 })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('fold_exceeds_deposit')
  })

  it('refuses a saving of another goal', async () => {
    h.saving = { goal_id: '44444444-4444-4444-8444-444444444444', amount_vnd: 3_500_000, effective_from: null, effective_to: null }
    const res = await call(FOLD)
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('fold_other_goal')
  })

  it('answers 404 for a saving that is not the caller\'s', async () => {
    h.saving = null
    const res = await call(FOLD)
    expect(res.status).toBe(404)
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('never ties the deposit to the plan — its whole amount is not this month\'s saving', async () => {
    await call({ ...FOLD, plan_id: PLAN })
    expect(h.rpcCalls[0].args).not.toHaveProperty('p_plan_id')
  })

  it('refuses a fold on anything but a bank deposit in a goal', async () => {
    expect((await call({ ...FOLD, asset_type: 'gold' })).status).toBe(400)
    expect((await call({ ...FOLD, goal_id: null })).status).toBe(400)
    expect((await call({ ...FOLD, tops_up_deposit_id: '55555555-5555-4555-8555-555555555555' })).status).toBe(400)
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('passes an accumulating book through with its lock window', async () => {
    await call({ ...FOLD, accumulating: true, top_up_lock_days: 30 })
    expect(h.rpcCalls[0].args).toMatchObject({ p_accumulating: true, p_top_up_lock_days: 30 })
  })

  it('answers 409 when the month is already recorded', async () => {
    h.rpcResult = { data: null, error: { message: 'fold recurring: 2026-12 is already recorded for this saving' } }
    const res = await call(FOLD)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('fold_already_recorded')
  })

  it('answers 400 for any other refusal the RPC names', async () => {
    h.rpcResult = { data: null, error: { message: 'fold recurring: the deposit must be in the saving\'s own goal' } }
    expect((await call(FOLD)).status).toBe(400)
  })

  it('answers 500 for a failure it cannot name', async () => {
    h.rpcResult = { data: null, error: { message: 'connection reset' } }
    expect((await call(FOLD)).status).toBe(500)
  })

  it('leaves a deposit without the field on the plain insert path', async () => {
    const { folds_recurring_saving_id: _s, ...plain } = FOLD
    const res = await call(plain)
    expect(res.status).toBe(201)
    expect(h.rpcCalls).toHaveLength(0)
    expect(h.inserts).toHaveLength(1)
  })
})

describe('recording a deposit for a recurring saving, at any amount', () => {
  const OTHER = '44444444-4444-4444-8444-444444444444'
  const DEP = { ...FOLD, amount_vnd: 2_000_000, folds_recurring_saving_id: undefined, recurring_saving_id: SAVING, plan_id: PLAN }

  beforeEach(() => { h.inserts = []; h.saving = { goal_id: GOAL } })

  it('links the deposit to the saving, in the plan', async () => {
    expect((await call(DEP)).status).toBe(201)
    expect(h.inserts[0]).toMatchObject({ recurring_saving_id: SAVING, plan_id: PLAN, amount_vnd: 2_000_000 })
  })

  it('leaves it out when the deposit is for another goal', async () => {
    h.saving = { goal_id: OTHER }
    expect((await call(DEP)).status).toBe(201)
    expect(h.inserts[0]).not.toHaveProperty('recurring_saving_id')
  })

  it('refuses it without a plan month, and for a saving that is not the caller\'s', async () => {
    expect((await call({ ...DEP, plan_id: undefined })).status).toBe(400)
    h.saving = null
    expect((await call(DEP)).status).toBe(404)
    expect(h.inserts).toEqual([])
  })
})
