import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { isPlanMonthRealized, realizedRecurringContributions, type RealizedRecurringContribution } from '@/lib/finance'
import { OPENING_BALANCE_COLUMNS, openingContributions } from '@/lib/openingBalances'
import { tableMissing } from '@/lib/recurringPeriods'

// Months of a goal's recurring savings that counted before they had to be recorded
// have no investment_transactions row. This endpoint gives them as read-only
// history rows — the same data the dashboard adds to goal progress. Rows are shaped like the investment-transactions response so the goal
// detail History tab can merge them directly.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let goalId: string
  try {
    goalId = validateUUID(id, 'goal_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const openingRes = await supabase
    .from('recurring_opening_balances')
    .select(OPENING_BALANCE_COLUMNS)
    .eq('user_id', user.id)
    .eq('goal_id', goalId)
    .is('removed_at', null)
  if (!openingRes.error) return answer(openingContributions(openingRes.data ?? []))
  if (!tableMissing(openingRes.error)) {
    return NextResponse.json({ error: 'Failed to fetch recurring contributions' }, { status: 500 })
  }

  // The table is on its way: work the months out from the plan, as before it.
  const [savingsRes, plansRes] = await Promise.all([
    supabase
      .from('recurring_savings')
      .select('saving_id, goal_id, name, amount_vnd, effective_from, effective_to, auto_counted_through')
      .eq('user_id', user.id)
      .eq('goal_id', goalId),
    supabase
      .from('monthly_plans')
      .select('id, month, year')
      .eq('user_id', user.id),
  ])

  if (savingsRes.error || plansRes.error) {
    return NextResponse.json({ error: 'Failed to fetch recurring contributions' }, { status: 500 })
  }

  const savings = savingsRes.data ?? []
  const plans = (plansRes.data ?? []) as { id: string; month: number; year: number }[]
  const planIds = plans.map((p) => p.id)

  // realizedRecurringContributions iterates *realized* plan months × savings, so
  // if either side contributes nothing the result is definitively [] and none of
  // the three reconciliation sources can change it. Return before reading them:
  // it saves three queries, and it keeps failing closed from over-reaching into a
  // 500 on a request whose correct answer is already known.
  //
  // The plan side is narrowed with the same isPlanMonthRealized the library
  // applies, so a goal whose only plans are still in the future is answered
  // without them. The saving side is deliberately checked for emptiness only:
  // narrowing it further (effective_from/effective_to vs. each realized month)
  // would mean re-implementing the library's window logic here, and any drift
  // between the two copies would silently return an empty history — the exact
  // failure this endpoint is being fixed for. Between the two wrong answers, an
  // over-strict 500 beats a confidently empty one.
  if (savings.length === 0 || !plans.some((p) => isPlanMonthRealized(p.year, p.month))) {
    return NextResponse.json({ contributions: [] })
  }

  const [overridesRes, depositsRes, fulfillmentsRes] = await Promise.all([
    supabase
      .from('recurring_saving_overrides')
      .select('plan_id, recurring_saving_id, monthly_amount_override_vnd')
      .in('plan_id', planIds),
    // Real bank deposits logged toward this goal — used to suppress the
    // synthesized recurring row when the user has recorded the actual deposit
    // (otherwise the History tab would show both). Exclude renewal snapshots
    // (renewed_from set): a closed cycle isn't a live deposit and is already kept
    // out of net worth, but it's still a bank/investment row in this goal, so it
    // would leak into the pool and could wrongly suppress a recurring whose
    // (month, goal, amount) happens to match it. The dashboard overview builds its
    // pool from the same snapshot-excluded set — keep them consistent.
    supabase
      .from('investment_transactions')
      .select('transaction_id, goal_id, amount_vnd, investment_date')
      .eq('user_id', user.id)
      .eq('goal_id', goalId)
      .eq('asset_type', 'bank')
      .eq('transaction_type', 'investment')
      .is('renewed_from_transaction_id', null),
    // Months already settled by folding the recurring into a renewed/topped-up
    // deposit. The amount lives in that deposit's principal, so the synthesized
    // row must be skipped here too — the dashboard overview already honours these,
    // and the goal detail must agree or the goal shows the contribution twice.
    supabase
      .from('recurring_saving_fulfillments')
      .select('recurring_saving_id, ym, amount_vnd, deposit_tx_id')
      .eq('user_id', user.id),
  ])

  // All three refine the synthesized rows, and two of them do so by SUPPRESSING
  // one: a logged deposit means the user already recorded the real transfer, a
  // fulfillment means the amount is already inside a renewed deposit's
  // principal. Defaulting either to [] on failure doesn't lose history — it
  // emits the duplicate they exist to cancel, so the goal shows the same
  // contribution twice. A failed overrides read just computes the wrong
  // amount. None of that may hide behind a 200 (#532).
  if (overridesRes.error || depositsRes.error || fulfillmentsRes.error) {
    console.error(
      'recurring contributions: failed to read reconciliation sources —',
      [
        overridesRes.error && `recurring_saving_overrides: ${overridesRes.error.message}`,
        depositsRes.error && `investment_transactions: ${depositsRes.error.message}`,
        fulfillmentsRes.error && `recurring_saving_fulfillments: ${fulfillmentsRes.error.message}`,
      ]
        .filter(Boolean)
        .join('; '),
    )
    return NextResponse.json({ error: 'Failed to fetch recurring contributions' }, { status: 500 })
  }

  const loggedDeposits = (depositsRes.data ?? []).map((d) => ({
    id: d.transaction_id,
    month: String(d.investment_date).slice(0, 7),
    goalId: d.goal_id,
    amount: d.amount_vnd,
  }))

  const contributions = realizedRecurringContributions(
    savings,
    plans,
    overridesRes.data ?? [],
    loggedDeposits,
    fulfillmentsRes.data ?? [],
  )

  return answer(contributions)
}

/** Shaped as read-only history rows mirroring the investment-transactions response. */
function answer(contributions: RealizedRecurringContribution[]) {
  const rows = contributions.map((c) => ({
    transaction_id: `recurring:${c.savingId}:${c.date}`,
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    fund_code: null,
    parent_transaction_id: null,
    investment_date: c.date,
    amount_vnd: c.amount,
    units: null,
    unit_price: null,
    interest_rate: null,
    expiry_date: null,
    notes: c.name,
    principal_withdrawn: null,
    units_withdrawn: null,
    is_recurring: true,
    opening_balance_id: c.balanceId ?? null,
  }))

  return NextResponse.json({ contributions: rows })
}
