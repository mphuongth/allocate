import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SNAPSHOT_WRITE_TIMEOUT_MS } from '@/lib/snapshots'
import { todayIso, addDaysIso } from '@/lib/dates'
import { goalHoldingsSummary } from '@/lib/goalHoldingsSummary'
import { unallocatedSummary } from '@/lib/unallocatedSummary'
import type { DashboardData } from '@/features/dashboard/contracts'

// A partial dashboard read must never (a) return an understated 200 nor
// (b) overwrite today's net-worth snapshot with the incomplete value (#513).
// We drive the real GET handler over a mocked Supabase whose per-table result
// is configurable, and assert the error gate + snapshot-write guard.
//
// The handler issues, roughly:
//   from(table).select(...).eq(...)                    -> awaited (thenable)
//   from('gold_price_settings').select().eq().single() -> .single()
//   from('net_worth_snapshots').select().eq().eq().maybeSingle()
//   from('plan_*').select().in(...)                    -> awaited (only if planIds)
//   from('net_worth_snapshots').upsert(row).then(...)  -> the snapshot write
const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  tables: {} as Record<string, { data: unknown; error: unknown }>,
  selects: {} as Record<string, string>,
  upsertCalls: [] as unknown[],
  // How the snapshot upsert behaves, and whether it had actually settled by the
  // time GET() resolved — the fire-and-forget bug (#592) is precisely a response
  // that finishes while this is still false.
  upsertOutcome: 'ok' as 'ok' | 'error' | 'reject' | 'hang',
  upsertSettled: false,
}))

vi.mock('@/lib/supabase-server', () => {
  /**
   * The snapshot write resolves on a macrotask, so a handler that does not await
   * it returns first — which is what the `upsertSettled` assertions detect.
   */
  function snapshotWrite() {
    if (h.upsertOutcome === 'hang') return new Promise(() => { /* never settles */ })
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        h.upsertSettled = true
        if (h.upsertOutcome === 'reject') reject(new Error('connection reset'))
        else if (h.upsertOutcome === 'error') resolve({ error: { message: 'permission denied' } })
        else resolve({ error: null })
      }, 0)
    })
  }

  function chainFor(name: string) {
    const result = () => h.tables[name] ?? { data: [], error: null }
    const chain: Record<string, unknown> = {
      // The column list is recorded, not just accepted. This mock returns
      // whatever row the test hands it regardless of what was selected, so a
      // column MISSING from the real query is invisible to any assertion about
      // the payload — the shape of #659, where the successor promise was mapped
      // correctly but never fetched.
      select: (cols?: string) => { if (cols) h.selects[name] = cols; return chain },
      eq: () => chain,
      in: () => chain,
      is: () => chain,
      not: () => chain,
      single: async () => result(),
      maybeSingle: async () => result(),
      then: (resolve: (v: unknown) => void) => resolve(result()),
      upsert: (row: unknown) => {
        if (name !== 'net_worth_snapshots') return { then: (r: (v: unknown) => void) => r({ error: null }) }
        h.upsertCalls.push(row)
        return snapshotWrite()
      },
    }
    return chain
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: (name: string) => chainFor(name),
    }),
  }
})

import { GET } from '../route'

const ERR = { code: 'XX000', message: 'connection reset' }

/** Reset every table to a valid, empty-but-successful result. */
function baseHappy() {
  h.tables = {
    monthly_plans: { data: [], error: null },
    savings_goals: { data: [], error: null },
    active_investment_transactions: { data: [], error: null },
    investment_transactions: { data: [], error: null },
    insurance_members: { data: [], error: null },
    insurance_savings: { data: [], error: null },
    recurring_savings: { data: [], error: null },
    gold_price_settings: { data: null, error: null },
    net_worth_snapshots: { data: null, error: null },
    recurring_saving_overrides: { data: [], error: null },
    recurring_saving_fulfillments: { data: [], error: null },
    debts: { data: [], error: null },
    loans_given: { data: [], error: null },
  }
}

/** A single monthly plan so the plan-scoped override queries actually run. */
function withOnePlan() {
  const now = new Date()
  h.tables.monthly_plans = {
    data: [{ id: 'p1', month: now.getMonth() + 1, year: now.getFullYear() }],
    error: null,
  }
}

beforeEach(() => {
  h.user = { id: 'user-1' }
  h.upsertCalls = []
  h.upsertOutcome = 'ok'
  h.upsertSettled = false
  h.selects = {}
  baseHappy()
})

describe('GET /api/v1/dashboard/overview — partial reads never corrupt snapshots (#513)', () => {
  it('returns 200 and writes a snapshot when every source loads', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(h.upsertCalls).toHaveLength(1)
  })

  // Each required source, when it fails, must 500 AND leave the snapshot alone.
  const requiredAlwaysRun = [
    'monthly_plans',
    'savings_goals',
    'active_investment_transactions',
    'insurance_members',
    'insurance_savings',
    'recurring_savings',
    'recurring_saving_fulfillments',
    // Without it net worth drops by every month saved before months had to be recorded.
    'recurring_opening_balances',
    'net_worth_snapshots',
    // A failed debts read would show net worth without its liabilities — an
    // overstated headline, so it fails the request like any other source.
    'debts',
    // Same for money lent: without it net worth drops by everything lent out.
    'loans_given',
    // Closed deposit cycles: without them, interest renewed into a deposit would
    // read as money the user put in (#855).
    'investment_transactions',
  ] as const

  for (const table of requiredAlwaysRun) {
    it(`returns 500 and writes no snapshot when ${table} fails`, async () => {
      h.tables[table] = { data: null, error: ERR }
      const res = await GET()
      expect(res.status).toBe(500)
      expect(h.upsertCalls).toHaveLength(0)
    })
  }

  // The plan-scoped queries only run when at least one plan exists.
  const requiredPlanScoped = [
    'recurring_saving_overrides',
  ] as const

  for (const table of requiredPlanScoped) {
    it(`returns 500 and writes no snapshot when ${table} fails`, async () => {
      withOnePlan()
      h.tables[table] = { data: null, error: ERR }
      const res = await GET()
      expect(res.status).toBe(500)
      expect(h.upsertCalls).toHaveLength(0)
    })
  }
})

// #659 — the dashboard's needs-attention card is where a matured deposit asks to
// be dealt with, and the sheet it opens gates its whole merge panel on the book's
// successor promise. The overview never fetched the column, so the card's sheet
// decided "no handover" for every book and offered the renewal fork instead —
// every option of which the database refuses while the promise stands.
describe('GET /api/v1/dashboard/overview — a book carries its successor promise (#659)', () => {
  it('asks for the successor column', async () => {
    // Asserted on the QUERY, because the payload assertion below cannot see this:
    // the mock returns the row it is handed whatever was selected, while the real
    // client returns a row with the field simply absent.
    await GET()
    expect(h.selects.active_investment_transactions).toContain('successor_deposit_tx_id')
  })

  it('carries the promise into the goal bucket the book sits in', async () => {
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Goal', target_amount: 10_000_000, target_date: null }], error: null }
    h.tables.active_investment_transactions = {
      data: [
        {
          transaction_id: 'book-1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
          amount_vnd: 20_000_000, investment_date: '2025-01-01', expiry_date: '2026-01-01',
          deposit_group_id: 'book-1', successor_deposit_tx_id: 'book-2', affects_progress: true,
        },
        {
          transaction_id: 'tr-2', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
          amount_vnd: 15_000_000, investment_date: '2025-06-01', expiry_date: '2026-01-01',
          deposit_group_id: 'book-1', affects_progress: true,
        },
      ],
      error: null,
    }
    const res = await GET()
    expect(res.status).toBe(200)
    const d = await res.json() as { goals: { nonFunds: { transactionId: string; successorDepositTxId?: string | null }[] }[] }
    const byId = new Map(d.goals[0].nonFunds.map((n) => [n.transactionId, n]))
    expect(byId.get('book-1')?.successorDepositTxId).toBe('book-2')
    // A tranche is not the promise — only the anchor may carry one.
    expect(byId.get('tr-2')?.successorDepositTxId ?? null).toBeNull()
  })
})

// A matured term deposit moves into its target fund (move_deposit_to_fund,
// 20261001000001): a withdrawal closes the deposit and a purchase of the fund
// is made with the same money, in the same goal. The goal's value must not
// jump — the deposit was already counted at principal + interest, and the fund
// is worth what the bank paid out. Asserted through the real overview handler,
// on both the value (net worth) and the bar (progress).
describe('GET /api/v1/dashboard/overview — moving a deposit to its fund keeps the goal whole', () => {
  const NAV = 25_000
  const FUND = { id: 'f-e1', name: 'VFMVN30 ETF', nav: NAV, updated_at: new Date().toISOString(), fund_type: 'etf' }
  // 100M at 6%, 1 Oct 2025 → 1 Apr 2026 (182 days, matured): the bank pays
  // 100M × 6% × 182/365 = 2,991,781 of interest.
  const DEPOSIT = {
    transaction_id: 'dep-1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
    amount_vnd: 100_000_000, interest_rate: 6, investment_date: '2025-10-01', expiry_date: '2026-04-01',
    target_fund_id: 'f-e1', affects_progress: true,
  }
  const RECEIVED = 102_991_781
  const UNITS = 4119.67 // lib/depositMove fundUnitsFor(RECEIVED, NAV)

  function goal() {
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Wealth Max', target_amount: 500_000_000, target_date: null }], error: null }
  }
  async function overview() {
    const res = await GET()
    expect(res.status).toBe(200)
    return await res.json() as {
      netWorth: { netWorth: number }
      goals: { currentValue: number; progressValue: number; nonFunds: { transactionId: string; targetFundId?: string | null }[]; funds: unknown[] }[]
    }
  }

  it('asks for the target fund, and carries it on the deposit', async () => {
    goal()
    h.tables.active_investment_transactions = { data: [DEPOSIT], error: null }
    const d = await overview()
    expect(h.selects.active_investment_transactions).toContain('target_fund_id')
    expect(d.goals[0].nonFunds[0].targetFundId).toBe('f-e1')
  })

  it('values the goal the same before and after the move', async () => {
    goal()
    h.tables.active_investment_transactions = { data: [DEPOSIT], error: null }
    const before = await overview()
    expect(Math.round(before.goals[0].currentValue)).toBe(RECEIVED)

    h.tables.active_investment_transactions = {
      data: [
        DEPOSIT,
        {
          transaction_id: 'wd-1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'withdrawal',
          parent_transaction_id: 'dep-1', amount_vnd: RECEIVED, principal_withdrawn: 100_000_000,
          investment_date: '2026-04-01', affects_progress: true, moved_to_fund_tx_id: 'buy-1',
        },
        {
          transaction_id: 'buy-1', goal_id: 'g1', asset_type: 'fund', transaction_type: 'investment',
          fund_id: 'f-e1', funds: FUND, amount_vnd: RECEIVED, units: UNITS, unit_price: NAV,
          investment_date: '2026-04-01', units_estimated: true, affects_progress: true,
        },
      ],
      error: null,
    }
    const after = await overview()

    // The deposit is gone from the goal; the fund holds the money.
    expect(after.goals[0].nonFunds).toHaveLength(0)
    expect(after.goals[0].funds).toHaveLength(1)
    // Same value, to within the rounding of units to a hundredth (≤ NAV/200).
    const drift = NAV * 0.005
    expect(Math.abs(after.goals[0].currentValue - before.goals[0].currentValue)).toBeLessThanOrEqual(drift)
    expect(Math.abs(after.goals[0].progressValue - before.goals[0].progressValue)).toBeLessThanOrEqual(drift)
    expect(Math.abs(after.netWorth.netWorth - before.netWorth.netWorth)).toBeLessThanOrEqual(drift)
  })
})

// Renewing with the interest rolled in turns interest into principal, not into
// money the user put in: the profit already earned must stay a profit (#855).
describe('GET /api/v1/dashboard/overview — a renewed deposit keeps its earned interest', () => {
  const START = addDaysIso(todayIso(), -365)
  const DEPOSIT = {
    transaction_id: 'dep-1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
    amount_vnd: 10_000_000, interest_rate: 5, investment_date: START, expiry_date: todayIso(), notes: 'VCB', affects_progress: true,
  }
  const SNAPSHOT = {
    transaction_id: 'snap-1', renewed_from_transaction_id: 'dep-1', amount_vnd: 10_000_000,
    interest_earned_vnd: 500_000, created_at: '2026-01-01T00:00:00Z',
  }
  const RENEWED = { ...DEPOSIT, amount_vnd: 10_500_000, investment_date: todayIso(), expiry_date: addDaysIso(todayIso(), 365) }

  async function overview(txs: unknown[], cycles: unknown[]) {
    h.tables.active_investment_transactions = { data: txs, error: null }
    h.tables.investment_transactions = { data: cycles, error: null }
    const res = await GET()
    expect(res.status).toBe(200)
    return await res.json() as DashboardData
  }

  it('renewal-keeps-earned-interest: in a goal and outside one', async () => {
    for (const goal_id of ['g1', null]) {
      h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'House', target_amount: null, target_date: null }], error: null }
      const before = await overview([{ ...DEPOSIT, goal_id }], [])
      expect(before.netWorth).toMatchObject({ totalInvested: 10_000_000, overallProfitLoss: 500_000 })
      const after = await overview([{ ...RENEWED, goal_id }], [SNAPSHOT])
      expect(after.netWorth).toMatchObject({ currentValue: 10_500_000, totalInvested: 10_000_000, overallProfitLoss: 500_000 })

      // The same split on the goal, and on the holding lines the report prints.
      const lines = goal_id ? goalHoldingsSummary(after.goals[0], true).items : unallocatedSummary(after.unallocated, true).items
      expect(lines).toEqual([expect.objectContaining({ totalInvested: 10_000_000, currentValue: 10_500_000, profitLoss: 500_000 })])
      if (goal_id) expect(after.goals[0]).toMatchObject({ totalInvested: 10_000_000, profitLoss: 500_000 })
      // The deposit's own principal is still what the bank holds.
      expect((goal_id ? after.goals[0].nonFunds! : after.unallocated.nonFunds)[0].amount).toBe(10_500_000)
    }
  })

  it('takes the matching share of the rolled-in interest out with a later partial withdrawal', async () => {
    const half = {
      transaction_id: 'wd-1', goal_id: null, asset_type: 'bank', transaction_type: 'withdrawal', parent_transaction_id: 'dep-1',
      amount_vnd: 5_250_000, principal_withdrawn: 5_250_000, investment_date: todayIso(), affects_progress: true,
    }
    const d = await overview([{ ...RENEWED, goal_id: null }, half], [SNAPSHOT])
    expect(d.netWorth).toMatchObject({ currentValue: 5_250_000, totalInvested: 5_000_000, overallProfitLoss: 500_000 })
    const settled = await overview([{ ...RENEWED, goal_id: null }, { ...half, amount_vnd: 10_500_000, principal_withdrawn: 10_500_000 }], [SNAPSHOT])
    expect(settled.netWorth).toMatchObject({ currentValue: 0, totalInvested: 0, overallProfitLoss: 500_000 })
  })
})

// A sale used to take its profit with it: overall and goal profit were worked out on
// what was still held, and the money put into the next asset read as new capital.
describe('GET /api/v1/dashboard/overview — profit already made', () => {
  const GOLD = { transaction_id: 'gold', goal_id: 'g1', asset_type: 'gold', transaction_type: 'investment', amount_vnd: 42_000_000, units: 5, unit_price: 8_400_000, investment_date: '2026-02-01', affects_progress: true }
  const SALE = { transaction_id: 'sale', goal_id: 'g1', asset_type: 'gold', transaction_type: 'withdrawal', parent_transaction_id: 'gold', amount_vnd: 9_850_000, principal_withdrawn: 8_400_000, units_withdrawn: 1, investment_date: todayIso(), affects_progress: true, moved_to_fund_tx_id: 'bank' }
  const BANK = { transaction_id: 'bank', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment', amount_vnd: 9_850_000, units: null, interest_rate: null, investment_date: todayIso() }
  async function overview(rows: unknown[]): Promise<DashboardData> {
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Dự phòng', target_amount: 100_000_000 }, { goal_id: 'g2', goal_name: 'Nhà', target_amount: null }], error: null }
    h.tables.gold_price_settings = { data: { price_per_chi: 9_850_000, updated_at: '2026-12-01' }, error: null }
    h.tables.active_investment_transactions = { data: rows, error: null }
    return (await GET()).json()
  }

  it('stays when the money moves to another asset: same worth, same profit, no new capital', async () => {
    const before = await overview([GOLD])
    const after = await overview([GOLD, SALE, BANK])
    for (const d of [before, after]) {
      expect(d.netWorth).toMatchObject({ netWorth: 49_250_000, overallProfitLoss: 7_250_000 })
      expect(d.netWorth.profit).toMatchObject({ contributed: 42_000_000, withdrawn: 0, total: 7_250_000 })
      expect(d.goals[0]).toMatchObject({ currentValue: 49_250_000, progressValue: 49_250_000, profitLoss: 7_250_000 })
    }
    expect(before.netWorth.profit).toMatchObject({ costHeld: 42_000_000, realized: 0, unrealized: 7_250_000 })
    expect(after.goals[0].profit).toMatchObject({ costHeld: 43_450_000, realized: 1_450_000, unrealized: 5_800_000 })
    expect(after.goals[0].nonFunds!.map((n) => [n.transactionId, n.realized])).toEqual([['gold', 1_450_000], ['bank', 0]])
    expect(h.selects.active_investment_transactions).toContain('moved_to_fund_tx_id')
  })

  it('goes back to what it was when the linked pair is undone', async () => {
    const before = await overview([GOLD])
    await overview([GOLD, SALE, BANK])
    expect((await overview([GOLD])).netWorth).toEqual(before.netWorth)
  })

  it('stays when the money leaves, and follows it to another goal', async () => {
    const gone = await overview([GOLD, { ...SALE, moved_to_fund_tx_id: null }])
    expect(gone.netWorth).toMatchObject({ netWorth: 39_400_000, overallProfitLoss: 7_250_000 })
    expect(gone.netWorth.profit).toMatchObject({ withdrawn: 9_850_000, realized: 1_450_000 })
    const moved = await overview([GOLD, SALE, { ...BANK, goal_id: 'g2' }])
    expect(moved.netWorth.profit).toMatchObject({ contributed: 42_000_000, withdrawn: 0, realized: 1_450_000 })
    expect(moved.goals.map((g) => [g.profitLoss, g.profit!.contributed])).toEqual([[7_250_000, 42_000_000], [0, 9_850_000]])
  })

  it('keeps what a fund made after its last unit is sold', async () => {
    const fund = { fund_id: 'f1', asset_type: 'fund', goal_id: null, investment_date: '2026-02-01', funds: { id: 'f1', name: 'F', code: 'F', nav: 12_000, fund_type: 'equity', updated_at: '2026-12-01' } }
    const d = await overview([
      { ...fund, transaction_id: 'b', transaction_type: 'investment', units: 100, unit_price: 10_000, amount_vnd: 1_005_000 },
      { ...fund, transaction_id: 's', transaction_type: 'withdrawal', units_withdrawn: 100, principal_withdrawn: 1_005_000, amount_vnd: 1_198_800 },
    ])
    expect(d.unallocated.funds).toEqual([])
    expect(d.realizedByFund).toEqual({ f1: 193_800 })
    expect(d.unallocated.profit).toMatchObject({ realized: 193_800, total: 193_800 })
    expect(d.netWorth.overallProfitLoss).toBe(193_800)
  })
})

// The price's age comes from when the price was set: a DCA or name edit moves the
// fund's updated_at without touching its price (#829).
describe('GET /api/v1/dashboard/overview — fund price age', () => {
  const PRICED = '2026-01-05T03:00:00.000Z'
  const EDITED = new Date().toISOString()
  async function netWorth(fund: Record<string, unknown>) {
    h.tables.active_investment_transactions = {
      data: [{
        transaction_id: 'buy-1', goal_id: null, asset_type: 'fund', transaction_type: 'investment',
        fund_id: 'f1', funds: { id: 'f1', name: 'Fund One', code: 'F1', nav: 25_000, fund_type: 'equity', ...fund },
        amount_vnd: 1_000_000, units: 40, unit_price: 25_000, investment_date: '2026-01-05',
      }],
      error: null,
    }
    const res = await GET()
    expect(res.status).toBe(200)
    return (await res.json()).netWorth as { navUpdatedAt: string; navStale: boolean }
  }

  it('overview-nav-age-ignores-dca-edits', async () => {
    const d = await netWorth({ updated_at: EDITED, nav_updated_at: PRICED })
    expect(d.navUpdatedAt).toBe(PRICED)
    expect(d.navStale).toBe(true)
  })

  it('uses updated_at while the release is live ahead of its migration', async () => {
    const d = await netWorth({ updated_at: EDITED })
    expect(d.navUpdatedAt).toBe(EDITED)
    // Naming the missing column would fail the whole dashboard.
    expect(h.selects.active_investment_transactions).not.toContain('nav_updated_at')
  })
})

// A purchase made by moving a deposit is priced at the NAV the app knew, flagged
// units_estimated until the user corrects it. For the week the order takes to
// fill, the dashboard's "needs attention" card asks for that correction — so
// the overview lists those purchases, with what the edit form needs.
describe('GET /api/v1/dashboard/overview — purchases whose units are an estimate', () => {
  const FUND = { id: 'f-e1', name: 'VFMVN30 ETF', code: 'E1VFVN30', nav: 25_000, updated_at: new Date().toISOString(), fund_type: 'etf' }
  const buy = (id: string, investment_date: string, units_estimated: boolean) => ({
    transaction_id: id, goal_id: 'g1', asset_type: 'fund', transaction_type: 'investment',
    fund_id: 'f-e1', funds: FUND, amount_vnd: 102_991_781, units: 4119.67, unit_price: 25_000,
    investment_date, units_estimated, affects_progress: true,
  })

  it('lists estimated purchases made in the last week, and nothing else', async () => {
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Wealth Max', target_amount: 500_000_000, target_date: null }], error: null }
    h.tables.active_investment_transactions = {
      data: [
        buy('recent', addDaysIso(todayIso(), -3), true),
        buy('stale', addDaysIso(todayIso(), -9), true),
        buy('corrected', addDaysIso(todayIso(), -1), false),
      ],
      error: null,
    }
    const res = await GET()
    expect(res.status).toBe(200)
    expect(h.selects.active_investment_transactions).toContain('units_estimated')
    expect(h.selects.active_investment_transactions).toMatch(/funds!fund_id\((\*|[^)]*code)/)
    const d = await res.json() as { estimatedPurchases?: unknown[] }
    expect(d.estimatedPurchases).toEqual([{
      transactionId: 'recent', fundId: 'f-e1', fundName: 'VFMVN30 ETF', fundCode: 'E1VFVN30', goalId: 'g1',
      amount: 102_991_781, units: 4119.67, unitPrice: 25_000, investmentDate: addDaysIso(todayIso(), -3),
    }])
  })
})

// A premium whose due date passed with nothing paid used to read as "Not due":
// the past date was taken as a start date and pushed a year out. The overview
// must report it overdue AND carry the due date the card shows.
describe('GET /api/v1/dashboard/overview — insurance due date', () => {
  const member = (payment_date: string, last_payment_date: string | null) => ({
    member_id: 'm1', member_name: 'Minh', relationship: 'Self', annual_payment_vnd: 12_000_000,
    payment_date, last_payment_date,
  })

  it('reports a passed, unpaid due date as overdue with that due date', async () => {
    const due = addDaysIso(todayIso(), -19)
    h.tables.insurance_members = { data: [member(due, null)], error: null }
    const res = await GET()
    expect(res.status).toBe(200)
    const d = await res.json() as { insurance: { status: string; dueDate?: string | null }[] }
    expect(d.insurance[0].status).toBe('overdue')
    expect(d.insurance[0].dueDate).toBe(due)
  })

  it('reports the next due date once the premium is paid', async () => {
    const due = addDaysIso(todayIso(), 200)
    h.tables.insurance_members = { data: [member(due, addDaysIso(todayIso(), -165))], error: null }
    const res = await GET()
    const d = await res.json() as { insurance: { status: string; dueDate?: string | null }[] }
    expect(d.insurance[0].status).toBe('on_track')
    expect(d.insurance[0].dueDate).toBe(due)
  })
})

// #606 — a withdrawal parented to a FUND PURCHASE (not itself fund-keyed: no
// fund_id, asset_type omitted). It used to be filed under a key the dashboard
// never reads, so the cash left while the fund kept every unit: net worth
// overstated by the withdrawn amount, silently. Asserted end-to-end through the
// handler, not just on the map, because the map is only half the loop — the
// bucket the reader consults is the other half.
describe('GET /api/v1/dashboard/overview — a fund-parented withdrawal is counted (#606)', () => {
  const FUND = { id: 'f1', name: 'Fund One', nav: 25_000, updated_at: new Date().toISOString(), fund_type: 'equity' }

  /** One 50-unit / 2m đồng purchase, plus `wd` withdrawal rows. */
  function ledger(wd: Record<string, unknown>[]) {
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Goal', target_amount: 10_000_000, target_date: null }], error: null }
    h.tables.active_investment_transactions = {
      data: [
        {
          transaction_id: 'buy-1', goal_id: 'g1', asset_type: 'fund', transaction_type: 'investment',
          amount_vnd: 2_000_000, units: 50, unit_price: 40_000, investment_date: '2026-01-01',
          fund_id: 'f1', funds: FUND, affects_progress: true,
        },
        ...wd.map((w, i) => ({
          transaction_id: `wd-${i}`, goal_id: 'g1', asset_type: null, transaction_type: 'withdrawal',
          amount_vnd: 0, units: null, investment_date: '2026-02-01', parent_transaction_id: 'buy-1',
          affects_progress: true, ...w,
        })),
      ],
      error: null,
    }
  }

  async function overview() {
    const res = await GET()
    expect(res.status).toBe(200)
    return await res.json() as {
      netWorth: { netWorth: number }
      goals: { currentValue: number; progressValue: number; funds: { quantity: number; currentValue: number; costBasis: number }[] }[]
    }
  }

  it('leaves the full holding when nothing was withdrawn', async () => {
    ledger([])
    const d = await overview()
    expect(d.netWorth.netWorth).toBe(1_250_000) // 50 units × 25,000
    expect(d.goals[0].funds[0].quantity).toBe(50)
  })

  it('drops the sold units from net worth and from the fund row', async () => {
    ledger([{ principal_withdrawn: 400_000, units_withdrawn: 10 }])
    const d = await overview()
    expect(d.goals[0].funds[0].quantity).toBe(40)
    expect(d.goals[0].funds[0].costBasis).toBe(1_600_000)
    expect(d.netWorth.netWorth).toBe(1_000_000) // 40 × 25,000 — not the un-withdrawn 1,250,000
    // The goal card and the headline are computed from the same bucket.
    expect(d.goals[0].currentValue).toBe(1_000_000)
    expect(d.goals[0].progressValue).toBe(1_000_000)
  })

  it('derives the units when the row records only principal', async () => {
    ledger([{ principal_withdrawn: 500_000, units_withdrawn: null }])
    const d = await overview()
    expect(d.goals[0].funds[0].quantity).toBe(37.5) // 50 − 50 × 500k/2m
    expect(d.netWorth.netWorth).toBe(937_500)
  })

  it('holds the bar steady for an affects_progress=false sale while net worth falls', async () => {
    ledger([{ principal_withdrawn: 400_000, units_withdrawn: 10, affects_progress: false }])
    const d = await overview()
    expect(d.netWorth.netWorth).toBe(1_000_000)          // valuation: the units are gone
    expect(d.goals[0].progressValue).toBe(1_250_000) // progress: held steady
  })

  it('drops the holding entirely when the whole purchase is withdrawn', async () => {
    ledger([{ principal_withdrawn: 2_000_000, units_withdrawn: 50 }])
    const d = await overview()
    expect(d.netWorth.netWorth).toBe(0)
    expect(d.goals[0].funds).toHaveLength(0)
  })

  // Sales post units at 4 decimals while purchases keep theirs in full, so
  // selling everything can leave a sliver — which showed as a "0.00 units · 1 ₫" row.
  it('treats the sliver a rounded "sell all" leaves behind as sold', async () => {
    ledger([{ principal_withdrawn: 2_000_000, units_withdrawn: 49.99997 }])
    const d = await overview()
    expect(d.netWorth.netWorth).toBe(0)
    expect(d.goals[0].funds).toHaveLength(0)
  })

  it('drops that sliver from the unallocated list too', async () => {
    ledger([{ goal_id: null, principal_withdrawn: 2_000_000, units_withdrawn: 49.99997 }])
    const rows = h.tables.active_investment_transactions.data as Record<string, unknown>[]
    rows[0].goal_id = null
    const d = await overview() as unknown as { unallocated: { funds: unknown[] } }
    expect(d.unallocated.funds).toHaveLength(0)
  })

  it('keeps a small but real remainder', async () => {
    ledger([{ principal_withdrawn: 1_999_960, units_withdrawn: 49.999 }])
    const d = await overview()
    expect(d.goals[0].funds).toHaveLength(1)
  })
})

describe('GET /api/v1/dashboard/overview — optional gold price (#513)', () => {
  it('still returns 200 when gold_price_settings has no row (PGRST116)', async () => {
    h.tables.gold_price_settings = { data: null, error: { code: 'PGRST116' } }
    const res = await GET()
    expect(res.status).toBe(200)
    expect(h.upsertCalls).toHaveLength(1)
  })

  it('says when the gold price was read, and nothing when there is none', async () => {
    h.tables.gold_price_settings = { data: { price_per_chi: 9_000_000, updated_at: '2026-06-01T02:00:00Z' }, error: null }
    expect((await (await GET()).json()).goldPriceUpdatedAt).toBe('2026-06-01T02:00:00Z')

    h.tables.gold_price_settings = { data: null, error: { code: 'PGRST116' } }
    expect((await (await GET()).json()).goldPriceUpdatedAt).toBeNull()
  })

  it('returns 500 for a real gold_price_settings error (not a missing row)', async () => {
    h.tables.gold_price_settings = { data: null, error: ERR }
    const res = await GET()
    expect(res.status).toBe(500)
    expect(h.upsertCalls).toHaveLength(0)
  })
})

// #592 — the snapshot write used to be fire-and-forget, so on a serverless
// runtime the response could finish (and the instance freeze) before the row
// landed, silently dropping history points.
describe('GET /api/v1/dashboard/overview — snapshot persistence is awaited (#592)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    errorSpy.mockRestore()
    vi.useRealTimers()
  })

  it('does not resolve the response until the snapshot write has settled', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(h.upsertSettled).toBe(true)
  })

  it('still returns 200 when the snapshot write fails', async () => {
    h.upsertOutcome = 'error'
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toHaveProperty('netWorth')
  })

  it('logs the failure with user/date context but no financial payload', async () => {
    h.upsertOutcome = 'error'
    await GET()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const [message, context] = errorSpy.mock.calls[0] as [string, Record<string, unknown>]
    expect(message).toContain('snapshot')
    expect(context).toMatchObject({ user_id: 'user-1', reason: 'permission denied' })
    expect(context.snapshot_date).toEqual(expect.any(String))
    expect(JSON.stringify(context)).not.toContain('total_assets')
  })

  it('still returns 200 when the snapshot write rejects', async () => {
    h.upsertOutcome = 'reject'
    const res = await GET()
    expect(res.status).toBe(200)
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('gives up on a hung write instead of hanging the response', async () => {
    vi.useFakeTimers()
    h.upsertOutcome = 'hang'
    const pending = GET()
    await vi.advanceTimersByTimeAsync(SNAPSHOT_WRITE_TIMEOUT_MS + 1)
    const res = await pending
    expect(res.status).toBe(200)
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect((errorSpy.mock.calls[0] as [string, Record<string, unknown>])[1]).toMatchObject({ reason: 'timeout' })
  })

  it('logs nothing when the write succeeds', async () => {
    await GET()
    expect(errorSpy).not.toHaveBeenCalled()
  })
})

describe('GET /api/v1/dashboard/overview — reports where the time went', () => {
  // After the app sat idle, this route took over 30 s with nothing to say which
  // step was slow. Each awaited step is named in Server-Timing so the next slow
  // load can be read off the response instead of guessed at.
  const phases = (res: Response) =>
    (res.headers.get('Server-Timing') ?? '').split(', ').map((entry) => entry.split(';')[0])

  it('names the auth check, both read rounds and the snapshot write', async () => {
    withOnePlan()
    const res = await GET()

    expect(res.status).toBe(200)
    expect(phases(res)).toEqual(['auth', 'reads', 'plan-reads', 'snapshot', 'total'])
  })

  it('leaves the snapshot phase out when nothing was written', async () => {
    // The stored total already matches, so no upsert runs — a phase that did
    // not happen must not show up as a 0 ms one.
    h.tables.net_worth_snapshots = { data: { total_assets: 0 }, error: null }
    const res = await GET()

    expect(h.upsertCalls).toHaveLength(0)
    expect(phases(res)).toEqual(['auth', 'reads', 'plan-reads', 'total'])
  })

  it('still reports the timings on a failed load', async () => {
    // A read that fails slowly is the case this exists for.
    h.tables.savings_goals = { data: null, error: ERR }
    const res = await GET()

    expect(res.status).toBe(500)
    expect(phases(res)).toEqual(['auth', 'reads', 'plan-reads', 'total'])
  })

  it('carries a duration on every phase', async () => {
    const res = await GET()
    for (const entry of (res.headers.get('Server-Timing') ?? '').split(', ')) {
      expect(entry).toMatch(/^[a-z-]+;dur=\d+\.\d$/)
    }
  })
})

// Liabilities used to be a hard-coded 0. They are now the principal still owed
// across the user's debts, derived from the recorded payments (lib/debts).
describe('GET /api/v1/dashboard/overview — debts are the liabilities', () => {
  function withAssetsAndDebt() {
    h.tables.gold_price_settings = { data: { price_per_chi: 10_000_000 }, error: null }
    h.tables.active_investment_transactions = {
      data: [{
        transaction_id: 'gold-1', goal_id: null, asset_type: 'gold', transaction_type: 'investment',
        amount_vnd: 40_000_000, units: 5, investment_date: '2025-01-01', affects_progress: true,
      }],
      error: null,
    }
    h.tables.debts = {
      data: [
        {
          debt_id: 'd-paid', debt_name: 'Old TV', kind: 'installment', lender: null,
          principal_vnd: 6_000_000, interest_method: 'none', annual_rate_pct: 0, term_months: 3,
          monthly_payment_vnd: 2_000_000, first_due_date: '2025-01-01',
          debt_payments: [{ payment_id: 'x', paid_date: '2025-01-01', amount_vnd: 6_000_000 }],
        },
        {
          debt_id: 'd-1', debt_name: 'iPhone', kind: 'installment', lender: 'FE Credit',
          principal_vnd: 24_000_000, interest_method: 'none', annual_rate_pct: '0.000', term_months: 12,
          monthly_payment_vnd: 2_000_000, first_due_date: addDaysIso(todayIso(), -27),
          debt_payments: [{ payment_id: 'p-1', paid_date: addDaysIso(todayIso(), -27), amount_vnd: 2_000_000 }],
        },
      ],
      error: null,
    }
  }

  type DebtOut = {
    debtId: string; outstanding: number; paidCount: number; status: string
    annualRatePct: number; nextDueDate: string | null; payments: { paymentId: string; principal: number }[]
  }

  it('asks for the payments with each debt', async () => {
    await GET()
    expect(h.selects.debts).toContain('debt_payments(')
    // Same-day payments are ordered by when they were recorded (lib/debts).
    expect(h.selects.debts).toMatch(/debt_payments\([^)]*created_at/)
  })

  it('reports no liabilities and no debts for a user who owes nothing', async () => {
    const res = await GET()
    const d = await res.json() as { netWorth: { totalLiabilities: number; netWorth: number; totalAssets: number }; debts: unknown[] }
    expect(d.netWorth.totalLiabilities).toBe(0)
    expect(d.netWorth.netWorth).toBe(d.netWorth.totalAssets)
    expect(d.debts).toEqual([])
  })

  it('takes the principal still owed off net worth', async () => {
    withAssetsAndDebt()
    const res = await GET()
    expect(res.status).toBe(200)
    const d = await res.json() as { netWorth: { totalAssets: number; totalLiabilities: number; netWorth: number }; debts: DebtOut[] }
    expect(d.netWorth.totalAssets).toBe(50_000_000)
    expect(d.netWorth.totalLiabilities).toBe(22_000_000)
    expect(d.netWorth.netWorth).toBe(28_000_000)
  })

  it('lists open debts first, each with its balance, status and split payments', async () => {
    withAssetsAndDebt()
    const d = await (await GET()).json() as { debts: DebtOut[] }
    expect(d.debts.map((x) => x.debtId)).toEqual(['d-1', 'd-paid'])
    expect(d.debts[0]).toMatchObject({
      outstanding: 22_000_000, paidCount: 1, status: 'due_soon', annualRatePct: 0,
      payments: [{ paymentId: 'p-1', principal: 2_000_000 }],
    })
    expect(d.debts[1]).toMatchObject({ outstanding: 0, status: 'paid_off', nextDueDate: null })
  })

  it('keeps the history snapshot on assets, not net of debt', async () => {
    withAssetsAndDebt()
    await GET()
    expect(h.upsertCalls[0]).toMatchObject({ total_assets: 50_000_000 })
  })
})

describe('GET /api/v1/dashboard/overview — money lent out (cho vay)', () => {
  type Out = {
    netWorth: { totalAssets: number; totalInvested: number; totalLent?: number; netWorth: number; overallProfitLoss: number }
    loansGiven: { loanId: string; principalOutstanding: number; status: string; receipts: { receiptId: string }[] }[]
  }

  function withSavingsAndLoan() {
    h.tables.active_investment_transactions = {
      data: [{
        transaction_id: 'gold-1', goal_id: null, asset_type: 'gold', transaction_type: 'investment',
        amount_vnd: 40_000_000, units: 5, investment_date: '2025-01-01', affects_progress: true,
      }],
      error: null,
    }
    h.tables.loans_given = {
      data: [
        {
          loan_id: 'l-done', borrower_name: 'An', note: null, principal_vnd: 5_000_000, annual_rate_pct: 0,
          term_months: 3, total_due_vnd: 5_000_000, lent_date: '2025-01-01',
          loan_receipts: [{ receipt_id: 'x', received_date: '2025-02-01', amount_vnd: 5_000_000 }],
        },
        {
          // 100m at 10 % for 12 months; 11m came back → 10m principal, 90m still out.
          loan_id: 'l-1', borrower_name: 'Nam', note: null, principal_vnd: 100_000_000, annual_rate_pct: '10.000',
          term_months: 12, total_due_vnd: 110_000_000, lent_date: addDaysIso(todayIso(), -40),
          loan_receipts: [{ receipt_id: 'r-1', received_date: addDaysIso(todayIso(), -10), amount_vnd: 11_000_000 }],
        },
      ],
      error: null,
    }
  }

  it('asks for the receipts with each loan, with when each was recorded', async () => {
    await GET()
    expect(h.selects.loans_given).toMatch(/loan_receipts\([^)]*created_at/)
  })

  it('reports nothing lent for a user who lent nothing', async () => {
    const d = await (await GET()).json() as Out
    expect(d.netWorth.totalLent).toBe(0)
    expect(d.loansGiven).toEqual([])
  })

  it('counts the principal not yet back as an asset, without touching profit/loss', async () => {
    withSavingsAndLoan()
    const lent = h.tables.loans_given
    h.tables.loans_given = { data: [], error: null }
    const without = await (await GET()).json() as Out
    h.tables.loans_given = lent
    const d = await (await GET()).json() as Out
    expect(d.netWorth.totalLent).toBe(90_000_000)
    expect(d.netWorth.totalAssets).toBe(without.netWorth.totalAssets + 90_000_000)
    expect(d.netWorth.netWorth).toBe(without.netWorth.netWorth + 90_000_000)
    expect(d.netWorth.totalInvested).toBe(without.netWorth.totalInvested + 90_000_000)
    expect(d.netWorth.overallProfitLoss).toBe(without.netWorth.overallProfitLoss)
  })

  it('lists open loans first, each with what is still out and its receipts', async () => {
    withSavingsAndLoan()
    const d = await (await GET()).json() as Out
    expect(d.loansGiven.map((l) => l.loanId)).toEqual(['l-1', 'l-done'])
    expect(d.loansGiven[0]).toMatchObject({ principalOutstanding: 90_000_000, status: 'on_track', receipts: [{ receiptId: 'r-1' }] })
    expect(d.loansGiven[1]).toMatchObject({ principalOutstanding: 0, status: 'paid_off' })
  })

  it('keeps money lent in the history snapshot, so lending does not dip the chart', async () => {
    withSavingsAndLoan()
    await GET()
    expect(h.upsertCalls[0]).toMatchObject({ total_assets: 40_000_000 + 90_000_000 })
  })
})

// Selling 1 chỉ of gold took the app's total from 63 to 64 transactions while its
// goal stayed at 7: the card counted holdings, the history below it counts rows.
describe('GET /api/v1/dashboard/overview — a goal counts the rows of its history', () => {
  const gold = { transaction_id: 'g1', goal_id: 'goal-1', asset_type: 'gold', transaction_type: 'investment', amount_vnd: 16_000_000, units: 2, unit_price: 8_000_000, investment_date: '2026-01-05' }
  const sale = (units: number) => ({ transaction_id: `s${units}`, goal_id: 'goal-1', asset_type: 'gold', transaction_type: 'withdrawal', parent_transaction_id: 'g1', amount_vnd: units * 8_500_000, principal_withdrawn: units * 8_000_000, units_withdrawn: units, investment_date: '2026-02-05' })
  const count = async (rows: unknown[]) => {
    h.tables.savings_goals = { data: [{ goal_id: 'goal-1', goal_name: 'Quỹ dự phòng', target_amount: null }], error: null }
    h.tables.gold_price_settings = { data: { price_per_chi: 8_500_000 }, error: null }
    h.tables.active_investment_transactions = { data: rows, error: null }
    return ((await (await GET()).json()) as DashboardData).goals[0].transactionCount
  }

  it('counts a sale, whether or not anything is left of the holding', async () => {
    expect(await count([gold])).toBe(1)
    expect(await count([gold, sale(1)])).toBe(2)
    expect(await count([gold, sale(2)])).toBe(2)
  })

  it('counts a closed deposit cycle, and not a planned purchase still to be made', async () => {
    h.tables.investment_transactions = { data: [{ transaction_id: 'old', renewed_from_transaction_id: 'd1', goal_id: 'goal-1', amount_vnd: 1, interest_earned_vnd: 0 }], error: null }
    const planned = { transaction_id: 'p1', goal_id: 'goal-1', asset_type: 'fund', transaction_type: 'investment', amount_vnd: 1_000_000, units: null, is_dca_seeded: true, investment_date: '2026-02-05' }
    expect(await count([gold, planned])).toBe(2)
    expect(h.selects.active_investment_transactions).toContain('is_dca_seeded')
    expect(h.selects.investment_transactions).toContain('goal_id')
  })
})

// Months of a recurring saving counted before they had to be recorded are balances
// of their own. Recording 1M of a 5M month used to take the whole 5M away.
describe('GET /api/v1/dashboard/overview — opening balances of recurring savings', () => {
  const balance = (month: string, amount_vnd = 5_000_000) => ({ id: `b-${month}`, saving_id: 's1', goal_id: 'g1', name: 'TCB', month: `${month}-01`, amount_vnd })
  const deposit = (amount_vnd: number) => ({
    transaction_id: 'd1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment', amount_vnd, interest_rate: 0,
    investment_date: '2026-11-27', affects_progress: true, plan_id: 'p11', recurring_saving_id: 's1',
  })
  const figures = async () => {
    const d = await (await GET()).json() as { netWorth: { netWorth: number }; byType: { bank: number }; goals: { currentValue: number; progressValue: number; transactionCount: number }[] }
    return { net: d.netWorth.netWorth, bank: d.byType.bank, goal: d.goals[0].currentValue, bar: d.goals[0].progressValue, count: d.goals[0].transactionCount }
  }

  beforeEach(() => {
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Mua nhà', target_amount: 100_000_000, target_date: null }], error: null }
    h.tables.monthly_plans = { data: [{ id: 'p10', month: 10, year: 2026 }, { id: 'p11', month: 11, year: 2026 }], error: null }
    h.tables.recurring_savings = { data: [{ saving_id: 's1', goal_id: 'g1', name: 'TCB', amount_vnd: 5_000_000, effective_from: null, effective_to: null, auto_counted_through: '2026-11-01' }], error: null }
    h.tables.recurring_opening_balances = { data: [balance('2026-10'), balance('2026-11')], error: null }
  })

  it.each([[1_000_000], [5_000_000], [7_000_000]])('a recorded %i adds itself, and takes nothing away', async (amount) => {
    expect(await figures()).toEqual({ net: 10_000_000, bank: 10_000_000, goal: 10_000_000, bar: 10_000_000, count: 2 })
    h.tables.active_investment_transactions = { data: [deposit(amount)], error: null }
    h.tables.recurring_saving_fulfillments = { data: [{ recurring_saving_id: 's1', ym: '2026-11', amount_vnd: 5_000_000, deposit_tx_id: 'd1' }], error: null }
    const total = 10_000_000 + amount
    expect(await figures()).toEqual({ net: total, bank: total, goal: total, bar: total, count: 3 })
  })

  it('does not move with the plan: another amount, a skipped month, a deleted saving', async () => {
    h.tables.recurring_savings.data = [{ ...(h.tables.recurring_savings.data as object[])[0], amount_vnd: 9_000_000 }]
    h.tables.recurring_saving_overrides = { data: [{ plan_id: 'p11', recurring_saving_id: 's1', monthly_amount_override_vnd: 0 }], error: null }
    expect((await figures()).net).toBe(10_000_000)
    h.tables.recurring_savings = { data: [], error: null }
    expect((await figures()).net).toBe(10_000_000)
  })

  it('a plan of 5M with nothing recorded and no opening balance is no asset', async () => {
    h.tables.recurring_opening_balances = { data: [], error: null }
    expect((await figures()).net).toBe(0)
  })

  it('leaves out a finished goal, and works from the plan while the table is on its way', async () => {
    h.tables.recurring_opening_balances = { data: null, error: { code: 'PGRST205' } }
    expect((await figures()).net).toBe(10_000_000)
    h.tables.recurring_opening_balances = { data: [balance('2026-10')], error: null }
    h.tables.savings_goals = { data: [{ goal_id: 'g1', goal_name: 'Mua nhà', target_amount: 1, target_date: null, completed_at: '2026-12-01' }], error: null }
    expect((await figures()).net).toBe(0)
  })
})
