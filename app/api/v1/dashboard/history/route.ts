import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { debtChange, type DebtRow } from '@/lib/debts'
import { rangeStartDate } from '@/lib/historyRange'

export const dynamic = 'force-dynamic'

/**
 * The recorded days of a range, oldest first: total assets, and net worth worked out
 * from the debts and their dated payments (the same way dashboard/change does). Only
 * recorded days: an account without them gets fewer points, never made-up ones.
 */
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const fromDate = rangeStartDate(new URL(request.url).searchParams.get('range') ?? 'all')
  let snapshotQuery = supabase
    .from('net_worth_snapshots')
    .select('snapshot_date, total_assets')
    .eq('user_id', user.id)
    // A zero can be left by a day whose sale was since deleted.
    .gt('total_assets', 0)
    .order('snapshot_date', { ascending: true })
  if (fromDate) snapshotQuery = snapshotQuery.gte('snapshot_date', fromDate)

  const [{ data: snapshots, error }, debtsRes] = await Promise.all([
    snapshotQuery,
    supabase
      .from('debts')
      .select('debt_id, debt_name, kind, lender, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date, created_at, debt_payments(payment_id, paid_date, amount_vnd, created_at)')
      .eq('user_id', user.id),
  ])
  if (error) return NextResponse.json({ error: 'Failed to fetch history' }, { status: 500 })
  // Without the debts there is no net worth to draw; total assets still stand.
  if (debtsRes.error) console.error('dashboard/history: debts read failed', debtsRes.error.message)
  const debts = debtsRes.error ? null : (debtsRes.data ?? []) as (DebtRow & { created_at: string })[]

  return NextResponse.json((snapshots ?? []).map((row) => ({
    date: row.snapshot_date,
    value: row.total_assets,
    ...(debts ? { netWorth: row.total_assets - debtChange(debts, row.snapshot_date).owed } : {}),
  })))
}
