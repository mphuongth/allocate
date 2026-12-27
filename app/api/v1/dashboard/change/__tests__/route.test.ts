import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDaysIso, todayIso } from '@/lib/dates'

const h = vi.hoisted(() => ({ user: { id: 'u' } as { id: string } | null, tables: {} as Record<string, unknown>, failing: '', filters: [] as unknown[][] }))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: (table: string) => {
      const answer = () => ({ data: h.tables[table] ?? null, error: h.failing === table ? { message: 'x' } : null })
      const chain: Record<string, unknown> = { then: (r: (v: unknown) => void) => r(answer()), maybeSingle: async () => answer() }
      for (const m of ['select', 'eq', 'gt', 'lt', 'gte', 'is', 'order', 'limit']) chain[m] = (...a: unknown[]) => { h.filters.push([table, m, ...a]); return chain }
      return chain
    },
  }),
}))
import { GET } from '../route'
const get = (range = '1m') => GET(new Request(`http://x/api/v1/dashboard/change?range=${range}`))
const day = (n: number) => addDaysIso(todayIso(), n)
const stamp = (n: number) => `${day(n)}T05:00:00Z`

beforeEach(() => {
  h.user = { id: 'u' }; h.failing = ''; h.filters = []
  h.tables = {
    net_worth_snapshots: { snapshot_date: day(-20), total_assets: 100, created_at: stamp(-20) },
    investment_transactions: [{ transaction_id: 'a', asset_type: 'gold', transaction_type: 'investment', amount_vnd: 40, units: 1, investment_date: day(-5), created_at: stamp(-5) }],
    loans_given: [{ loan_id: 'l', borrower_name: 'B', principal_vnd: 30, annual_rate_pct: 0, term_months: 3, total_due_vnd: 30, lent_date: day(-10), created_at: stamp(-10),
      loan_receipts: [{ receipt_id: 'r', received_date: day(-2), amount_vnd: 10, principal_vnd: 10, created_at: stamp(-2) }] }],
    recurring_opening_balances: [
      { month: day(-3), amount_vnd: 5, savings_goals: { completed_at: null } },
      { month: day(-3), amount_vnd: 6, savings_goals: { completed_at: stamp(-1) } },
      { month: day(-40), amount_vnd: 7, savings_goals: null },
    ],
    debts: [{ debt_id: 'd', debt_name: 'D', kind: 'loan', lender: null, principal_vnd: 9, interest_method: 'none', annual_rate_pct: 0, term_months: 9, monthly_payment_vnd: 1, first_due_date: day(-4), created_at: stamp(-1),
      debt_payments: [{ payment_id: 'p', paid_date: day(-4), amount_vnd: 1, created_at: stamp(-4) }] }],
  }
})

describe('GET /api/v1/dashboard/change', () => {
  it('explains the change since the first recorded day of the range', async () => {
    expect(await (await get()).json()).toEqual({
      opening: { date: day(-20), totalAssets: 100 }, moneyIn: 40, countIn: 1, moneyOut: 0, countOut: 0, lent: 20, interest: 0, realized: 0, lateEntries: 0, pricedHoldings: true,
      debts: { owed: 9, borrowed: 0, repaid: 1 },
      countedMonths: { count: 1, amount: 5 },
    })
    expect(h.filters).toContainEqual(['net_worth_snapshots', 'lt', 'snapshot_date', todayIso()])
    expect(h.filters.some((f) => f[1] === 'gte')).toBe(true)
  })
  it('says there is no opening day instead of making one up', async () => {
    h.tables.net_worth_snapshots = null
    expect(await (await get('all')).json()).toEqual({ opening: null })
    expect(h.filters.some((f) => f[1] === 'gte')).toBe(false)
  })
  it('fails rather than explain from part of the data, and asks for a login', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (h.failing of ['loans_given', 'debts', 'recurring_opening_balances']) expect((await get()).status).toBe(500)
    h.user = null
    expect((await get()).status).toBe(401)
  })
})
