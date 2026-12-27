// The dashboard overview computation — every figure the app derives from a
// user's holdings (net worth, per-goal totals, allocation by type, insurance).
//
// It lives here rather than inside GET /api/v1/dashboard/overview because a
// second server-side consumer needs the same numbers: the PDF report route used
// to render whatever DashboardData the *client* posted, so an authenticated user
// could forge the figures in their own report and submit arbitrarily large or
// deep payloads for the server to render (#594). Both routes now call this
// builder with the caller's own Supabase client, so the report can only ever
// contain that user's real data.
import { isFundSoldOut } from '@/lib/fundWithdrawal'
import type { createSupabaseServerClient } from '@/lib/supabase-server'
import type { DashboardData } from '@/features/dashboard/contracts'
import { OPENING_BALANCE_COLUMNS, openingContributions } from '@/lib/openingBalances'
import { isNavStale, insuranceStatus, insuranceNextDueDate, insurancePaidPeriod, currentCycleSavings, realizedRecurringContributions } from '@/lib/finance'
import { buildWithdrawalMaps } from '@/lib/withdrawalProgress'
import { heldForMergeContributions } from '@/lib/heldForMerge'
import { rolledInterestByDeposit, valueNonFundHolding } from '@/lib/depositValuation'
import { persistSnapshot, shouldWriteSnapshot } from '@/lib/snapshots'
import { createServerTiming, type ServerTiming } from '@/lib/serverTiming'
import { todayIso } from '@/lib/dates'
import { buildDebtsOverview, type DebtRow } from '@/lib/debts'
import { buildLoansGivenOverview, type LoanGivenRow } from '@/lib/loansGiven'
import { plannedLinesByGoal } from '@/lib/goalForecast'
import { isUnitEstimateDue } from '@/lib/depositMove'
import { tableMissing } from '@/lib/recurringPeriods'
import { moneyFlows, profitOf } from '@/lib/profit'

type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>

/**
 * `ok: false` means at least one required read failed. Callers must NOT fall
 * back to a partial figure — see the required-error gate below: an understated
 * total would also be persisted into net_worth_snapshots (#513).
 */
export type OverviewResult =
  | { ok: true; data: DashboardData }
  | { ok: false }

// A non-fund holding (bank / gold / stock) as the dashboard exposes it, for both
// goal-assigned and unallocated buckets. Built only via `buildNonFund` so the two
// buckets can never drift — omitting a field in one branch (e.g. expiryDate,
// which the maturity card needs) is exactly the bug this factory prevents.
type NonFundEntry = {
  transactionId: string
  type: string
  amount: number
  currentValue: number
  interestRate: number | null
  expiryDate: string | null
  investmentDate: string
  units: number | null
  // The part of `amount` that is interest earlier cycles earned (#855).
  rolledInterest: number
  notes: string | null
  // Accumulating-book grouping: set on every tranche (anchor's = its own id).
  // The client groups holdings by it and excludes books from the maturity card.
  depositGroupId: string | null
  // Structured bank (FK) + currency + pledged flag — null/false on legacy
  // deposits. Carried for the merge provenance/destination picker and the
  // eligibility "same currency" / "not pledged" rules.
  bankCode: string | null
  currency: string | null
  isPledged: boolean
  // The book this one was promised to at maturity (#638). Only a book anchor may
  // carry it — `investment_transactions_successor_shape` says so — and the
  // maturity sheet gates its whole merge panel on it, so a book that reaches the
  // dashboard's needs-attention card without it is offered a renewal fork the
  // database refuses every option of (#659).
  successorDepositTxId: string | null
  // A single term deposit's fund for when it is not renewed at maturity
  // (20261001000001). The maturity sheet offers the move to it.
  targetFundId: string | null
  goldKind: string | null
  /** Made by the part already sold or withdrawn (lib/profit). */
  realized: number
}

function buildNonFund(
  tx: { transaction_id: string; asset_type: string; interest_rate: number | null; expiry_date: string | null; investment_date: string; notes: string | null; deposit_group_id?: string | null; bank_code?: string | null; currency?: string | null; is_pledged?: boolean | null; successor_deposit_tx_id?: string | null; target_fund_id?: string | null; gold_kind?: string | null },
  amount: number,
  currentValue: number,
  units: number | null,
  rolledInterest: number,
  realized: number,
): NonFundEntry {
  return {
    transactionId: tx.transaction_id,
    type: tx.asset_type,
    amount,
    currentValue,
    interestRate: tx.interest_rate ?? null,
    expiryDate: tx.expiry_date ?? null,
    investmentDate: tx.investment_date,
    units,
    rolledInterest,
    notes: tx.notes ?? null,
    depositGroupId: tx.deposit_group_id ?? null,
    bankCode: tx.bank_code ?? null,
    currency: tx.currency ?? null,
    isPledged: tx.is_pledged ?? false,
    successorDepositTxId: tx.successor_deposit_tx_id ?? null,
    targetFundId: tx.target_fund_id ?? null,
    goldKind: tx.gold_kind ?? null,
    realized,
  }
}

/**
 * Compute the dashboard overview for one user. The caller owns authentication —
 * pass the *authenticated* user's id and their own request-scoped client, so RLS
 * applies exactly as it does for the dashboard endpoint.
 *
 * Side effect: upserts today's net-worth snapshot when the rounded total changed
 * (see the end of the function). That is a property of "the total was computed
 * today", not of which endpoint asked, so it stays here.
 */
export async function buildDashboardOverview(
  supabase: SupabaseServerClient,
  userId: string,
  // Each awaited step is recorded here so the route can report where a slow
  // load spent its time. Callers that don't report it (the PDF route) omit it.
  timing: ServerTiming = createServerTiming(),
): Promise<OverviewResult> {
  // The business day (Asia/Ho_Chi_Minh, see lib/dates) — used both to read the
  // existing snapshot below and to upsert it at the end. Derived in that zone,
  // not from the server's UTC clock, or a snapshot taken between 00:00 and 06:59
  // Vietnam time would be filed under the previous day (#591).
  const today = todayIso()
  // Pin interest accrual to UTC midnight so the displayed networth is stable
  // across multiple API calls within the same day. Using Date.now() makes
  // calcProjectedInterest return a slightly different value every millisecond —
  // visible as a number jump when the 2-min localStorage cache expires and a
  // fresh fetch returns a different value (issue #402).
  const valuationAsOf = new Date(today).getTime()

  const [plansRes, goalsRes, txRes, insuranceRes, insuranceSavingsRes, recSavingsRes, goldPriceRes, snapshotRes, debtsRes, loansGivenRes, closedCyclesRes, dcaFundsRes, historyRes, offRes, openingRes] = await timing.measure('reads', () => Promise.all([
    supabase.from('monthly_plans').select('id, month, year').eq('user_id', userId),
    supabase
      .from('savings_goals')
      .select('goal_id, goal_name, target_amount, target_date, inflation_rate_pct, completed_at, completion_value, completion_percentage')
      .eq('user_id', userId),
    supabase
      // Snapshot-free view — renewal history rows can't reach the net-worth /
      // goal / allocation totals (defence on top of the app-side filter below).
      .from('active_investment_transactions')
      // funds(*): a release is live a few minutes before its migration, and naming
      // nav_updated_at then would fail the whole dashboard (#829).
      .select('transaction_id, goal_id, amount_vnd, interest_rate, investment_date, asset_type, transaction_type, units, unit_price, units_withdrawn, principal_withdrawn, fund_id, parent_transaction_id, renewed_from_transaction_id, deposit_group_id, expiry_date, notes, affects_progress, bank_code, currency, is_pledged, held_for_merge, merge_target_goal_id, consumed_by_inv_id, moved_to_fund_tx_id, successor_deposit_tx_id, target_fund_id, units_estimated, is_dca_seeded, gold_kind, funds!fund_id(*)')
      .eq('user_id', userId),
    supabase
      .from('insurance_members')
      // '*': a release is live a few minutes before its migration, and naming
      // last_payment_marked_at then would fail the whole dashboard (#907).
      .select('*')
      .eq('user_id', userId),
    supabase
      .from('insurance_savings')
      .select('insurance_member_id, amount_saved_vnd, saved_date, created_at')
      .eq('user_id', userId),
    supabase
      .from('recurring_savings')
      .select('saving_id, goal_id, name, amount_vnd, effective_from, effective_to, auto_counted_through')
      .eq('user_id', userId),
    supabase
      .from('gold_price_settings')
      .select('price_per_chi, updated_at')
      .eq('user_id', userId)
      .single(),
    supabase
      .from('net_worth_snapshots')
      .select('total_assets')
      .eq('user_id', userId)
      .eq('snapshot_date', today)
      .maybeSingle(),
    // Loans and installment purchases — the liabilities side of net worth.
    // Payments as '*': a release is live a few minutes before its migration (#829).
    supabase
      .from('debts')
      .select('debt_id, debt_name, kind, lender, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date, debt_payments(*)')
      .eq('user_id', userId),
    // Money lent out — an asset until it comes back.
    supabase
      .from('loans_given')
      .select('loan_id, borrower_name, note, principal_vnd, annual_rate_pct, term_months, total_due_vnd, lent_date, loan_receipts(receipt_id, received_date, amount_vnd, principal_vnd, created_at)')
      .eq('user_id', userId),
    // The closed cycles of renewed deposits — never holdings, only read to tell
    // the interest rolled into a deposit from the money put into it.
    supabase
      .from('investment_transactions')
      .select('transaction_id, renewed_from_transaction_id, goal_id, amount_vnd, interest_earned_vnd, created_at')
      .eq('user_id', userId)
      .not('renewed_from_transaction_id', 'is', null),
    // Which goals the funds' DCA pays into — for the goals' outlook only.
    supabase
      .from('funds')
      .select('id, name, code, is_dca, dca_monthly_amount_vnd, dca_goal_id')
      .eq('user_id', userId)
      .eq('is_dca', true),
    supabase.from('recurring_amount_history').select('saving_id, fund_id, until_month, amount_vnd').eq('user_id', userId),
    supabase.from('recurring_off_periods').select('saving_id, fund_id, kind, from_month, to_month').eq('user_id', userId),
    supabase.from('recurring_opening_balances').select(OPENING_BALANCE_COLUMNS).eq('user_id', userId).is('removed_at', null),
  ]))

  const plans = (plansRes.data ?? []) as { id: string; month: number; year: number }[]
  const planIds = plans.map((p) => p.id)

  const [recOverridesRes, recFulfillmentsRes] = await timing.measure('plan-reads', () => Promise.all([
    planIds.length > 0
      ? supabase.from('recurring_saving_overrides').select('plan_id, recurring_saving_id, monthly_amount_override_vnd').in('plan_id', planIds)
      : Promise.resolve({ data: [], error: null }),
    // Months a recurring saving was settled by a maturity-combine renewal — used
    // to suppress its synthesized contribution (the amount lives in the deposit).
    supabase.from('recurring_saving_fulfillments').select('recurring_saving_id, ym, amount_vnd, deposit_tx_id').eq('user_id', userId),
  ]))

  // Every source below feeds the net-worth / contribution totals. A silent
  // failure here doesn't just understate the dashboard — because the computed
  // total is upserted into net_worth_snapshots at the end, a transient read
  // error would overwrite today's snapshot with an incomplete value, turning a
  // recoverable read failure into persisted financial-history corruption (#513).
  // So any required-source error fails the whole request with a 500 (which also
  // short-circuits before the snapshot write below).
  const requiredErrors = [
    plansRes.error,
    goalsRes.error,
    txRes.error,
    insuranceRes.error,
    insuranceSavingsRes.error,
    recSavingsRes.error,
    snapshotRes.error,
    // Not part of the snapshot (that stays on assets), but a missing debts read
    // would show net worth without its liabilities — an overstated headline.
    debtsRes.error,
    // Lent money is in total assets and the snapshot: a missing read would
    // record a dip of everything lent out.
    loansGivenRes.error,
    // Without it, renewed interest would read as money put in.
    closedCyclesRes.error,
    recOverridesRes.error,
    recFulfillmentsRes.error,
    tableMissing(openingRes.error) ? null : openingRes.error,
  ]
  // gold_price_settings uses .single(): a missing row surfaces as PGRST116 and
  // is legitimate (the user simply hasn't set a gold price → null, valued as 0).
  // Any other error is a real failure that would understate a gold holder's
  // total, so it IS required.
  if (goldPriceRes.error && goldPriceRes.error.code !== 'PGRST116') {
    requiredErrors.push(goldPriceRes.error)
  }
  if (requiredErrors.some(Boolean)) {
    return { ok: false }
  }

  const goals = goalsRes.data ?? []
  const allTxsRaw = txRes.data ?? []

  // Separate investment vs withdrawal rows
  const investments = allTxsRaw.filter((tx) =>
    tx.transaction_type !== 'withdrawal' &&
    !tx.renewed_from_transaction_id && // exclude renewal snapshots (defence; the active_* view already does)
    !(tx.asset_type === 'fund' && tx.units == null) // exclude pending DCA-seeded fund rows
  )
  const withdrawals = allTxsRaw.filter((tx) => tx.transaction_type === 'withdrawal')

  // Two axes (see lib/withdrawalProgress): the …All maps drive VALUATION /
  // net worth (every withdrawal counts — the money left the holding); the
  // progress-filtered maps drive the goal bar (affects_progress=false held
  // steady). currentValue and progressValue below are computed independently
  // so a "doesn't count toward progress" withdrawal lowers net worth without
  // moving the bar — and the dashboard agrees with the goal-detail tab.
  //
  // The raw rows are passed as the parent index (not `investments`): a withdrawal
  // that names a FUND PURCHASE as its parent draws on that purchase's (goal, fund)
  // bucket, and resolving that needs the purchase itself — including a pending
  // DCA seed, which `investments` drops but which a withdrawal can still name
  // (#606). buildWithdrawalMaps ignores every non-fund-purchase row it is given.
  const { parentWdMap, fundWdMap, parentWdMapAll, fundWdMapAll } = buildWithdrawalMaps(withdrawals, allTxsRaw)

  const rolledInterest = rolledInterestByDeposit(closedCyclesRes.data ?? [], investments, parentWdMapAll)

  const insuranceMembers = insuranceRes.data ?? []
  const goldPricePerChi: number | null = goldPriceRes.data?.price_per_chi ?? null

  // Keep raw savings rows per member so each can be filtered to the member's
  // current premium cycle (savings made after its last settlement).
  const insuranceSavingsByMember = new Map<string, { amount_saved_vnd: number; saved_date: string | null; created_at: string | null }[]>()
  for (const s of (insuranceSavingsRes.data ?? [])) {
    const rows = insuranceSavingsByMember.get(s.insurance_member_id) ?? []
    rows.push(s)
    insuranceSavingsByMember.set(s.insurance_member_id, rows)
  }

  // The money behind every holding: what profit is worked out from. Goals already
  // finished keep their snapshot, so their counted months are left out here as below.
  const completedGoalIds = new Set(goals.filter((g) => g.completed_at).map((g) => g.goal_id))
  // The real bank deposits are read only while the table is still on its way, when
  // the months are worked out from the plan and one that a deposit matches is not
  // to be counted twice.
  const loggedRecurringDeposits = investments
    .filter((tx) => tx.asset_type === 'bank')
    .map((tx) => ({
      id: tx.transaction_id,
      month: String(tx.investment_date).slice(0, 7),
      goalId: tx.goal_id,
      amount: tx.amount_vnd,
    }))
  const recContributions = openingRes.data ? openingContributions(openingRes.data, completedGoalIds) : realizedRecurringContributions(
    recSavingsRes.data ?? [],
    plans,
    recOverridesRes.data ?? [],
    loggedRecurringDeposits,
    recFulfillmentsRes.data ?? [],
    // A finished goal is no longer fed: its completion snapshot already froze
    // these months into what it achieved (#722).
    completedGoalIds,
  )
  const flows = moneyFlows(
    allTxsRaw, closedCyclesRes.data ?? [], (id) => parentWdMapAll.get(id)?.principal ?? 0,
    recContributions.map((c) => ({ goalId: c.goalId, amount: c.amount })),
  )
  // What this holding has paid out beyond the cost of what left it.
  const realizedOf = (key: string, costHeld: number) => {
    const flow = flows.holdings.get(key)
    return flow ? Math.round(costHeld + flow.paidOut - flow.putIn) : 0
  }

  let navStale = false
  let latestNavUpdatedAt: string | null = null

  const goalMap = new Map<string, {
    goalId: string
    goalName: string
    targetAmount: number | null
    targetDate: string | null
    // The goal's own inflation assumption, overriding the user's. NULL — where
    // every goal starts — means "use the user's rate"; it is not 0.
    inflationRatePct: number | null
    // The completion snapshot (#650) — carried through untouched, so a finished
    // goal keeps reading 100% however its live holdings are valued afterwards.
    completedAt: string | null
    completionValue: number | null
    completionPercentage: number | null
    currentValue: number
    // Progress numerator — equals currentValue except that affects_progress=false
    // withdrawals are added back, so the bar holds steady while net worth falls.
    progressValue: number
    totalInvested: number
    transactionCount: number
    funds: Array<{
      fundId: string
      fundName: string
      fundType: string
      quantity: number
      currentNAV: number
      navUpdatedAt: string
      currentValue: number
      purchasePrice: number
      // Remaining cost basis of this bucket (Σ amount_vnd, net of prior sells) — the
      // figure a sale must take out of it, surfaced so the sheets stop
      // reconstructing it from purchasePrice (#587, lib/fundWithdrawal).
      costBasis: number
      profitLoss: number
      profitLossPercentage: number
      realized: number
      goalId: string
    }>
    nonFunds: NonFundEntry[]
    // "Ví chờ gộp": settle-with-hold settlements still in the pool, surfaced so the
    // goal card can show a "đang chờ gộp" chip (with unhold) and the anchor's merge
    // sheet can preselect them. transactionId is the held WITHDRAWAL row.
    heldForMerge: Array<{ transactionId: string; amount: number; anchorInvId: string | null; name: string | null }>
  }>()

  for (const goal of goals) {
    goalMap.set(goal.goal_id, {
      goalId: goal.goal_id,
      goalName: goal.goal_name,
      targetAmount: goal.target_amount ?? null,
      targetDate: goal.target_date ?? null,
      inflationRatePct: goal.inflation_rate_pct ?? null,
      completedAt: goal.completed_at ?? null,
      completionValue: goal.completion_value ?? null,
      completionPercentage: goal.completion_percentage ?? null,
      currentValue: 0,
      progressValue: 0,
      totalInvested: 0,
      transactionCount: 0,
      funds: [],
      nonFunds: [],
      heldForMerge: [],
    })
  }

  // A goal's count is the rows of its history (GET investment-transactions?goal_id):
  // purchases, sales and closed deposit cycles, held or not. Only a planned
  // purchase still waiting to be made is no transaction yet. The recurring months
  // its history adds are counted with their contributions below.
  for (const tx of [...allTxsRaw.filter((t) => !(t.is_dca_seeded && t.units == null)), ...(closedCyclesRes.data ?? [])]) {
    const goal = tx.goal_id && goalMap.get(tx.goal_id)
    if (goal) goal.transactionCount += 1
  }

  // Aggregate fund transactions by goal+fund for P&L grouping
  type FundAccum = {
    fundId: string
    fundName: string
    fundCode: string | null
    fundType: string
    totalUnits: number
    totalInvested: number
    totalNavCost: number   // Σ(units × unit_price) — excludes fees, used for Avg Entry Price
    currentNAV: number
    navUpdatedAt: string
    goalId: string | null
  }
  const fundAccumMap = new Map<string, FundAccum>()

  // Track unallocated non-fund totals
  let unallocatedNonFundValue = 0
  let totalAssets = 0
  let totalInvestedGlobal = 0
  const nonFundByType: Record<string, number> = { bank: 0, gold: 0, stock: 0 }
  let goldUnits = 0  // total gold holdings in chỉ (after withdrawals)

  const unallocatedNonFunds: NonFundEntry[] = []
  // Purchases priced at an estimated NAV (a deposit moved to its fund) that the
  // "needs attention" card asks the user to correct, for the week the order
  // takes to fill.
  const estimatedPurchases: NonNullable<DashboardData['estimatedPurchases']> = []

  for (const tx of investments) {
    if (tx.asset_type === 'fund' && tx.units) {
      const fund = Array.isArray(tx.funds)
        ? tx.funds[0] as { id: string; name: string; code?: string | null; nav: number; updated_at: string; nav_updated_at?: string; fund_type: string } | undefined
        : tx.funds as { id: string; name: string; code?: string | null; nav: number; updated_at: string; nav_updated_at?: string; fund_type: string } | null
      if (!fund) continue

      if (tx.units_estimated && isUnitEstimateDue(tx.investment_date)) {
        estimatedPurchases.push({
          transactionId: tx.transaction_id, fundId: fund.id, fundName: fund.name, fundCode: fund.code ?? null,
          goalId: tx.goal_id ?? null, amount: tx.amount_vnd, units: tx.units, unitPrice: tx.unit_price ?? null,
          investmentDate: tx.investment_date,
        })
      }

      const pricedAt = fund.nav_updated_at ?? fund.updated_at
      if (isNavStale(pricedAt)) navStale = true
      if (!latestNavUpdatedAt || pricedAt > latestNavUpdatedAt) latestNavUpdatedAt = pricedAt

      const key = `${tx.goal_id ?? 'unallocated'}::${fund.id}`
      const existing = fundAccumMap.get(key)
      if (existing) {
        existing.totalUnits += tx.units
        existing.totalInvested += tx.amount_vnd
        existing.totalNavCost += tx.units * (tx.unit_price ?? 0)
      } else {
        fundAccumMap.set(key, {
          fundId: fund.id,
          fundName: fund.name,
          fundCode: fund.code ?? null,
          fundType: fund.fund_type,
          totalUnits: tx.units,
          totalInvested: tx.amount_vnd,
          totalNavCost: tx.units * (tx.unit_price ?? 0),
          currentNAV: fund.nav,
          navUpdatedAt: pricedAt,
          goalId: tx.goal_id ?? null,
        })
      }
    } else {
      // bank / stock / gold — apply any partial withdrawals. Shared, unit-tested
      // valuation so renewal re-parenting can't double-count a withdrawal here.
      // Value twice: parentWdMapAll (every withdrawal → net worth) and parentWdMap
      // (progress-affecting only → goal bar). They differ only when the holding
      // has an affects_progress=false withdrawal, which net worth must subtract
      // but the bar must not.
      const valued = valueNonFundHolding(tx, parentWdMapAll, goldPricePerChi, valuationAsOf)
      const progValued = valueNonFundHolding(tx, parentWdMap, goldPricePerChi, valuationAsOf)
      // The bar holds the value any affects_progress=false withdrawal removed,
      // even after the holding is fully gone from net worth.
      const progressContribution = progValued?.currentValue ?? 0
      if (tx.goal_id && goalMap.has(tx.goal_id)) {
        goalMap.get(tx.goal_id)!.progressValue += progressContribution
      }

      if (!valued) continue // fully withdrawn / sold (net worth)
      const { effectiveAmount, currentValue, effectiveUnits } = valued

      // A withdrawal takes the interest inside the principal out in proportion.
      const rolled = Math.round((rolledInterest.get(tx.transaction_id) ?? 0) * (effectiveAmount / tx.amount_vnd))
      const invested = effectiveAmount - rolled

      totalAssets += currentValue
      totalInvestedGlobal += invested
      if (tx.asset_type in nonFundByType) nonFundByType[tx.asset_type] += currentValue
      if (tx.asset_type === 'gold' && effectiveUnits != null && effectiveUnits > 0) {
        goldUnits += effectiveUnits
      }

      if (tx.goal_id && goalMap.has(tx.goal_id)) {
        const goalEntry = goalMap.get(tx.goal_id)!
        goalEntry.totalInvested += invested
        goalEntry.currentValue += currentValue
        goalEntry.nonFunds.push(buildNonFund(tx, effectiveAmount, currentValue, effectiveUnits, rolled, realizedOf(tx.transaction_id, invested)))
      } else {
        unallocatedNonFundValue += currentValue
        unallocatedNonFunds.push(buildNonFund(tx, effectiveAmount, currentValue, effectiveUnits, rolled, realizedOf(tx.transaction_id, invested)))
      }
    }
  }

  // Fund progress contribution (goal bar): value the units left after only the
  // progress-affecting sells. Computed from the gross accumulators BEFORE the
  // net-worth subtraction below, and added even when the fund is fully sold for
  // net worth — an affects_progress=false sell holds the bar steady.
  for (const [key, acc] of fundAccumMap) {
    if (!acc.goalId || !goalMap.has(acc.goalId)) continue
    const progUnits = acc.totalUnits - (fundWdMap.get(key)?.units ?? 0)
    if (progUnits > 0) goalMap.get(acc.goalId)!.progressValue += acc.currentNAV * progUnits
  }

  // Subtract ALL fund sell withdrawals from fund accumulators for valuation /
  // net worth — the units are gone regardless of affects_progress.
  for (const [key, wd] of fundWdMapAll) {
    const acc = fundAccumMap.get(key)
    if (!acc || wd.units <= 0) continue
    const totalUnitsBefore = acc.totalUnits
    acc.totalNavCost -= totalUnitsBefore > 0 ? (wd.units / totalUnitsBefore) * acc.totalNavCost : 0
    acc.totalUnits -= wd.units
    acc.totalInvested -= wd.cost
  }

  // Convert fund accumulators to breakdown items
  const unallocatedFunds: Array<{
    fundId: string; fundName: string; fundCode: string | null; fundType: string; quantity: number; currentNAV: number; navUpdatedAt: string
    currentValue: number; purchasePrice: number; costBasis: number; profitLoss: number; profitLossPercentage: number; realized: number; goalId: null
  }> = []
  let unallocatedFundValue = 0

  for (const [key, acc] of fundAccumMap) {
    if (isFundSoldOut(acc.totalUnits)) continue
    const currentValue = acc.currentNAV * acc.totalUnits
    const profitLoss = currentValue - acc.totalInvested
    const profitLossPercentage = acc.totalInvested > 0 ? (profitLoss / acc.totalInvested) * 100 : 0
    const purchasePrice = acc.totalUnits > 0 ? acc.totalNavCost / acc.totalUnits : 0

    totalAssets += currentValue
    totalInvestedGlobal += acc.totalInvested

    const fundItem = {
      fundId: acc.fundId,
      fundName: acc.fundName,
      fundCode: acc.fundCode,
      fundType: acc.fundType,
      quantity: acc.totalUnits,
      currentNAV: acc.currentNAV,
      navUpdatedAt: acc.navUpdatedAt,
      currentValue,
      purchasePrice,
      costBasis: Math.round(acc.totalInvested),
      profitLoss,
      profitLossPercentage,
      realized: realizedOf(key, acc.totalInvested),
      goalId: acc.goalId,
    }

    if (acc.goalId && goalMap.has(acc.goalId)) {
      const goalEntry = goalMap.get(acc.goalId)!
      goalEntry.currentValue += currentValue
      goalEntry.totalInvested += acc.totalInvested
      goalEntry.funds.push({ ...fundItem, goalId: acc.goalId })
    } else {
      unallocatedFunds.push({ ...fundItem, goalId: null })
      unallocatedFundValue += currentValue
    }
  }

  // Recurring savings count once recorded, and a recorded one is a real deposit
  // already in the holdings above. What is added here is only the months counted
  // before that rule existed, frozen as opening balances: whatever is recorded or
  // planned since adds to them and never replaces them. There is no
  // investment_transactions row for these, so add them straight to the running totals. Equal amounts go to value
  // and invested (no growth modeled), keeping P&L neutral. They count toward net
  // worth (totalAssets, the bank asset-type bucket, and global invested) and,
  // when allocated, toward their goal. They are intentionally NOT added to the
  // Unallocated "available to assign" card — these are plan-driven balances, not
  // loose holdings that can be assigned or sold from there.
  for (const c of recContributions) {
    totalAssets += c.amount
    totalInvestedGlobal += c.amount
    nonFundByType.bank += c.amount
    if (c.goalId && goalMap.has(c.goalId)) {
      const g = goalMap.get(c.goalId)!
      g.currentValue += c.amount
      g.progressValue += c.amount // no withdrawals involved — counts toward the bar too
      g.totalInvested += c.amount
      g.transactionCount += 1
    }
  }

  // "Ví chờ gộp" (merge holding pool): a settle-with-hold closed an earlier-
  // maturing deposit (its withdrawal already removed the principal from net worth
  // AND the bar above), but the cash is parked for a future merge. Add each
  // still-pooled holding back to its target goal so the value never dips — exactly
  // like recurring contributions, and for the same reason there is no deposit row
  // to count it. A consumed holding (merge done) is skipped: its cash now lives in
  // the renewed deposit's principal, already counted in the holdings pass.
  const heldContributions = heldForMergeContributions(withdrawals)
  // The held WITHDRAWAL has no name of its own — its label is the source deposit
  // it closed (parent_transaction_id). Map every active row's id → notes so the
  // chip can read "Sổ VCB 3 th." rather than a bare amount.
  const nameById = new Map<string, string | null>()
  for (const tx of allTxsRaw) nameById.set(tx.transaction_id, tx.notes ?? null)
  const wById = new Map(withdrawals.map((w) => [w.transaction_id, w]))
  for (const h of heldContributions) {
    totalAssets += h.amount
    totalInvestedGlobal += h.amount
    nonFundByType.bank += h.amount
    if (goalMap.has(h.goalId)) {
      const g = goalMap.get(h.goalId)!
      g.currentValue += h.amount
      g.progressValue += h.amount
      g.totalInvested += h.amount
      const parentId = wById.get(h.transactionId)?.parent_transaction_id ?? null
      g.heldForMerge.push({
        transactionId: h.transactionId,
        amount: h.amount,
        anchorInvId: h.anchorInvId,
        name: parentId ? nameById.get(parentId) ?? null : null,
      })
    }
  }

  // Commentary on the goals, not a figure of theirs: a failed read leaves it out.
  const plannedByGoal = [dcaFundsRes.error, historyRes.error, offRes.error].some((e) => e && !tableMissing(e))
    ? null
    : plannedLinesByGoal(dcaFundsRes.data ?? [], recSavingsRes.data ?? [], today.slice(0, 7), { history: historyRes.data ?? [], off: offRes.data ?? [] })

  const goalsOutput = Array.from(goalMap.values()).map((g) => {
    const profit = profitOf(flows, { cost: g.totalInvested, value: g.currentValue }, g.goalId)
    // Progress runs off progressValue, not currentValue: affects_progress=false
    // withdrawals lower net worth (currentValue) but are added back here so the
    // bar holds steady (see the withdrawal-map split above).
    const progressPercentage = g.targetAmount && g.targetAmount > 0
      ? Math.min((g.progressValue / g.targetAmount) * 100, 100)
      : null

    return {
      goalId: g.goalId,
      goalName: g.goalName,
      targetAmount: g.targetAmount,
      targetDate: g.targetDate,
      inflationRatePct: g.inflationRatePct,
      completedAt: g.completedAt,
      completionValue: g.completionValue,
      completionPercentage: g.completionPercentage,
      currentValue: g.currentValue,
      // Surfaced so the goal card/hero can reconcile the bar (progress) against
      // net worth (currentValue) when an affects_progress=false withdrawal makes
      // them diverge — see ProgressCreditNote.
      progressValue: g.progressValue,
      totalInvested: g.totalInvested,
      profitLoss: profit.total,
      profitLossPercentage: profit.percentage,
      profit,
      progressPercentage,
      transactionCount: g.transactionCount,
      funds: g.funds,
      nonFunds: g.nonFunds,
      heldForMerge: g.heldForMerge,
      ...(plannedByGoal ? { plannedLines: plannedByGoal.get(g.goalId) ?? [] } : {}),
    }
  })

  const insuranceOutput = insuranceMembers.map((m) => {
    const annualPremium = m.annual_payment_vnd
    // What the user recorded toward the CURRENT cycle, so progress resets once a
    // premium is marked paid. The monthly plan is an intention, never saved money
    // (#845).
    const amountSaved = currentCycleSavings(insuranceSavingsByMember.get(m.member_id) ?? [], m)
      .reduce((sum, s) => sum + (s.amount_saved_vnd ?? 0), 0)
    const savingsProgressPercentage = annualPremium > 0 ? (amountSaved / annualPremium) * 100 : 0
    const status = insuranceStatus(m.payment_date, m.last_payment_date, m.prev_payment_date)

    return {
      insuranceId: m.member_id,
      insuranceName: m.member_name,
      // Read relationship — the column both the add & edit forms actually write
      // (coverage_type was added for display but never populated).
      coverageType: m.relationship ?? null,
      annualPremium,
      amountSaved,
      savingsProgressPercentage,
      status,
      nextPaymentDate: m.payment_date ?? null,
      // The due date the status is judged against — what the card shows.
      dueDate: insuranceNextDueDate(m.payment_date, m.last_payment_date, m.prev_payment_date),
      lastPaymentDate: m.last_payment_date ?? null,
      paidPeriod: insurancePaidPeriod(m),
    }
  })

  // Money lent out (cho vay): the withdrawal that funded it already took the
  // cash out of the holdings above, but it is not gone — it is owed back. Only
  // the principal not yet received counts (interest not received isn't money
  // the user has), added to value and invested alike so lending moves neither
  // profit/loss nor any goal. It is in total assets, so the snapshot keeps it.
  const loansGiven = buildLoansGivenOverview((loansGivenRes.data ?? []) as LoanGivenRow[], today)
  const totalLent = loansGiven.reduce((sum, l) => sum + l.principalOutstanding, 0)
  // Profit is on what was invested. Lending is not investing, and made none of it.
  const profit = profitOf(flows, { cost: totalInvestedGlobal, value: totalAssets })
  totalAssets += totalLent
  totalInvestedGlobal += totalLent

  // What the user still owes: the principal outstanding across their debts,
  // plus any interest that fell due and went unpaid, derived from the recorded
  // payments. Future interest isn't owed yet, so it isn't a liability.
  const debts = buildDebtsOverview((debtsRes.data ?? []) as DebtRow[], today)
  const totalLiabilities = debts.reduce((sum, d) => sum + d.outstanding, 0)
  const netWorth = totalAssets - totalLiabilities

  // Whatever no goal holds, the months counted without a deposit included.
  const inNoGoal = recContributions.filter((c) => !(c.goalId && goalMap.has(c.goalId))).reduce((sum, c) => sum + c.amount, 0)
  const unallocatedValue = unallocatedFundValue + unallocatedNonFundValue
  const unallocatedCost = unallocatedFunds.reduce((sum, f) => sum + f.costBasis, 0) + unallocatedNonFunds.reduce((sum, n) => sum + n.amount - n.rolledInterest, 0)
  // A fund sold to the last unit is in no list of holdings; what it made is still here.
  const realizedByFund: Record<string, number> = {}
  for (const [key, acc] of fundAccumMap) {
    const made = realizedOf(key, isFundSoldOut(acc.totalUnits) ? 0 : acc.totalInvested)
    if (made !== 0) realizedByFund[acc.fundId] = (realizedByFund[acc.fundId] ?? 0) + made
  }

  const hasGold = allTxsRaw.some((tx) => tx.asset_type === 'gold')

  // Upsert today's snapshot for the history chart, but only when the rounded
  // value actually changed. The dashboard is loaded many times a day; re-writing
  // an identical row just burns disk I/O (WAL + dirtied page + autovacuum) for no
  // benefit. See lib/snapshots.ts.
  //
  // The write is awaited (with a timeout) so a serverless instance can't freeze
  // before the row lands — but it never fails the response: history is secondary
  // to the numbers on screen, so a broken write is logged, not surfaced (#592).
  if (shouldWriteSnapshot(snapshotRes.data, totalAssets)) {
    const written = await timing.measure('snapshot', () => persistSnapshot(() =>
      supabase.from('net_worth_snapshots').upsert(
        { user_id: userId, snapshot_date: today, total_assets: Math.round(totalAssets) },
        { onConflict: 'user_id,snapshot_date' }
      )
    ))
    if (!written.ok) {
      // Context only — never the balance itself.
      console.error('[dashboardOverview] net-worth snapshot write failed', {
        user_id: userId,
        snapshot_date: today,
        reason: written.reason,
      })
    }
  }

  return { ok: true, data: {
    netWorth: {
      totalAssets,
      totalLiabilities,
      totalLent,
      netWorth,
      totalInvested: totalInvestedGlobal,
      currentValue: totalAssets,
      overallProfitLoss: profit.total,
      overallProfitLossPercentage: profit.percentage,
      profit,
      unknownInterestCycles: flows.unknownInterest,
      navStale,
      hasGold,
      navUpdatedAt: latestNavUpdatedAt,
    },
    goals: goalsOutput,
    unallocated: {
      totalValue: unallocatedValue,
      profit: profitOf(flows, { cost: unallocatedCost + inNoGoal, value: unallocatedValue + inNoGoal }, null),
      funds: unallocatedFunds,
      nonFunds: unallocatedNonFunds,
    },
    // Spelled out rather than passed through: the accumulator is indexed by the
    // raw `asset_type` string, so only the three buckets the dashboard defines
    // can reach the payload (nothing else is ever added — see the `in` guard).
    byType: { bank: nonFundByType.bank, gold: nonFundByType.gold, stock: nonFundByType.stock },
    realizedByFund,
    goldUnits,
    goldPriceUpdatedAt: goldPricePerChi ? goldPriceRes.data?.updated_at ?? null : null,
    insurance: insuranceOutput,
    debts,
    loansGiven,
    estimatedPurchases,
  } }
}
