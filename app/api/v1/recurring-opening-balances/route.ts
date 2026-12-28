import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateYearMonth } from '@/lib/validation'
import { OPENING_BALANCE_COLUMNS } from '@/lib/openingBalances'
import { tableMissing } from '@/lib/recurringPeriods'

/** What a month already counts for without a deposit, for the form that records one in it. */
export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let month: string
  try {
    month = validateYearMonth(new URL(request.url).searchParams.get('month'), 'month')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  const { data, error } = await supabase
    .from('recurring_opening_balances')
    .select(OPENING_BALANCE_COLUMNS)
    .eq('user_id', user.id)
    .eq('month', `${month}-01`)
    .is('removed_at', null)
    .gt('amount_vnd', 0)
  if (error && !tableMissing(error)) return NextResponse.json({ error: 'Failed to fetch opening balances' }, { status: 500 })
  return NextResponse.json({ balances: data ?? [] })
}
