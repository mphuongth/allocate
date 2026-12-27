import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { rangeStartDate } from '@/lib/historyRange'
import { todayIso } from '@/lib/dates'
import { assetChange, type ChangeRow } from '@/lib/assetChange'
import { debtChange, type DebtRow } from '@/lib/debts'
import { tableMissing } from '@/lib/recurringPeriods'
import { buildLoansGivenOverview, type LoanGivenRow } from '@/lib/loansGiven'

export const dynamic = 'force-dynamic'

/**
 * Why net worth moved since the first recorded day of a range (lib/assetChange).
 * `opening: null` when no day before today was recorded: there is nothing to
 * compare with, and the screen says so.
 */
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const fromDate = rangeStartDate(new URL(request.url).searchParams.get('range') ?? 'all')
  const today = todayIso()

  let openingQuery = supabase
    .from('net_worth_snapshots')
    .select('snapshot_date, total_assets, created_at')
    .eq('user_id', user.id)
    .gt('total_assets', 0)
    .lt('snapshot_date', today)
  if (fromDate) openingQuery = openingQuery.gte('snapshot_date', fromDate)

  const [openingRes, rowsRes, loansRes, debtsRes, balancesRes] = await Promise.all([
    openingQuery.order('snapshot_date', { ascending: true }).limit(1).maybeSingle(),
    // The closed cycles too: they are how a renewal is told from new money.
    supabase
      .from('investment_transactions')
      .select('transaction_id, asset_type, transaction_type, amount_vnd, units, interest_rate, investment_date, expiry_date, created_at, updated_at, parent_transaction_id, principal_withdrawn, renewed_from_transaction_id, interest_earned_vnd, held_for_merge, consumed_by_inv_id, moved_to_fund_tx_id')
      .eq('user_id', user.id),
    supabase
      .from('loans_given')
      .select('loan_id, borrower_name, note, principal_vnd, annual_rate_pct, term_months, total_due_vnd, lent_date, created_at, loan_receipts(receipt_id, received_date, amount_vnd, principal_vnd, created_at)')
      .eq('user_id', user.id),
    supabase
      .from('debts')
      .select('debt_id, debt_name, kind, lender, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date, created_at, debt_payments(payment_id, paid_date, amount_vnd, created_at)')
      .eq('user_id', user.id),
    supabase
      .from('recurring_opening_balances')
      .select('month, amount_vnd, savings_goals(completed_at)')
      .eq('user_id', user.id)
      .is('removed_at', null),
  ])
  const failed = openingRes.error ?? rowsRes.error ?? loansRes.error ?? debtsRes.error ?? (tableMissing(balancesRes.error) ? null : balancesRes.error)
  if (failed) {
    console.error('dashboard/change: a read failed', failed.message)
    return NextResponse.json({ error: 'Failed to fetch the change' }, { status: 500 })
  }
  const opening = openingRes.data
  if (!opening) return NextResponse.json({ opening: null })

  // Months of a recurring saving counted without a deposit: they raised the total,
  // and left in the remainder they would read as an investment gain. A finished goal's are not in it.
  const balances = ((balancesRes.data ?? []) as unknown as { month: string; amount_vnd: number; savings_goals: { completed_at: string | null } | null }[])
    .filter((b) => b.month > opening.snapshot_date && !b.savings_goals?.completed_at)
  const rows = (rowsRes.data ?? []) as ChangeRow[]
  const loanRows = (loansRes.data ?? []) as (LoanGivenRow & { created_at: string })[]
  const createdAt = new Map(loanRows.flatMap((l) => [[l.loan_id, l.created_at], ...(l.loan_receipts ?? []).map((r) => [r.receipt_id, r.created_at])] as [string, string][]))
  const loans = buildLoansGivenOverview(loanRows, today).map((l) => ({
    principal: l.principal, lentDate: l.lentDate, createdAt: createdAt.get(l.loanId)!,
    receipts: l.receipts.map((r) => ({ principal: r.principal, receivedDate: r.receivedDate, createdAt: createdAt.get(r.receiptId)! })),
  }))

  return NextResponse.json({
    opening: { date: opening.snapshot_date, totalAssets: opening.total_assets },
    ...assetChange(rows, loans, { date: opening.snapshot_date, createdAt: opening.created_at }, today),
    debts: debtChange((debtsRes.data ?? []) as (DebtRow & { created_at: string })[], opening.snapshot_date),
    countedMonths: { count: balances.length, amount: balances.reduce((sum, b) => sum + b.amount_vnd, 0) },
    // Without anything priced by a market, what is left over is not a price change.
    pricedHoldings: rows.some((r) => r.asset_type !== 'bank' && r.units != null),
  })
}
