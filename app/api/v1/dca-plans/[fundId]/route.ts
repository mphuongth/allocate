import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validateUUID, validateYearMonth } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { archivedGoalError, ownershipError } from '@/lib/assertOwned'
import { shiftYm } from '@/lib/recurringPeriods'
import { loadRecurringPeriods } from '@/lib/recurringPeriodsServer'

/**
 * Start a fund's DCA or change it, from a month on: `from_month` null means every
 * month. `to_month` is the last month planned; leave it out to keep the one there is.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ fundId: string }> }) {
  const { fundId: rawId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body

  let fundId: string, amount: number, goalId: string | null, from: string | null, to: string | null
  try {
    fundId = validateUUID(rawId, 'fund_id')
    amount = validateAmount(body.amount_vnd, 'amount_vnd', { positive: true, integer: true })
    goalId = body.goal_id ? validateUUID(body.goal_id, 'goal_id') : null
    from = body.from_month ? validateYearMonth(body.from_month, 'from_month') : null
    to = body.to_month ? validateYearMonth(body.to_month, 'to_month') : null
    if (from && to && to < from) throw new ValidationError('The last month must not be before the first')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const failed = () => NextResponse.json({ error: 'Failed to save the DCA' }, { status: 500 })
  const { data: fund, error: fundError } = await supabase
    .from('funds').select('is_dca, dca_monthly_amount_vnd, dca_goal_id').eq('id', fundId).eq('user_id', user.id).maybeSingle()
  if (fundError) return failed()
  if (!fund) return NextResponse.json({ error: 'Fund not found' }, { status: 404 })
  if (goalId && goalId !== fund.dca_goal_id) {
    const denied = await ownershipError(supabase, 'savings_goals', 'goal_id', goalId, user.id, 'goal') ?? await archivedGoalError(supabase, goalId, user.id)
    if (denied) return denied
  }

  const item = { p_saving_id: null, p_fund_id: fundId }
  if (fund.is_dca && fund.dca_monthly_amount_vnd && fund.dca_monthly_amount_vnd !== amount) {
    const { error } = await supabase.rpc('keep_amount_before', { ...item, p_month: from && `${from}-01`, p_new_amount: amount })
    if (error) return failed()
  }
  const { error } = await supabase
    .from('funds').update({ is_dca: true, dca_monthly_amount_vnd: amount, dca_goal_id: goalId }).eq('id', fundId).eq('user_id', user.id)
  if (error) return failed()

  if (!fund.is_dca && from) {
    const { error: startError } = await supabase.rpc('set_recurring_off', { ...item, p_kind: 'not_started', p_from: null, p_to: `${from}-01` })
    if (startError) {
      // Running without a first month it would be owed in every earlier plan.
      await supabase.from('funds').update({ is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null }).eq('id', fundId).eq('user_id', user.id)
      return failed()
    }
  }
  if ('to_month' in body) {
    const { data: ended, error: readError } = await supabase
      .from('recurring_off_periods').select('from_month').eq('fund_id', fundId).eq('kind', 'ended').is('to_month', null).maybeSingle()
    if (readError) return failed()
    const endFrom = to && `${shiftYm(to, 1)}-01`
    if (ended && ended.from_month !== endFrom) {
      const { error: e } = await supabase.rpc('resume_recurring', { ...item, p_from: ended.from_month })
      if (e) return failed()
    }
    if (endFrom && ended?.from_month !== endFrom) {
      const { error: e } = await supabase.rpc('set_recurring_off', { ...item, p_kind: 'ended', p_from: endFrom, p_to: null })
      if (e) return failed()
    }
  }
  return new NextResponse(null, { status: 204 })
}

/** Remove a DCA set up by mistake. One that was bought in is ended instead (recurring-off). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ fundId: string }> }) {
  const { fundId: rawId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let fundId: string
  try {
    fundId = validateUUID(rawId, 'fund_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const failed = () => NextResponse.json({ error: 'Failed to delete the DCA' }, { status: 500 })
  const [fundRes, periods] = await Promise.all([
    supabase.from('funds').select('name, code, fund_type, nav, nav_auto_sync').eq('id', fundId).eq('user_id', user.id).eq('is_dca', true).maybeSingle(),
    loadRecurringPeriods(supabase, user.id),
  ])
  if (fundRes.error || !periods) return failed()
  const fund = fundRes.data
  if (!fund) return NextResponse.json({ error: 'DCA not found' }, { status: 404 })
  if (periods.of(fundId).last_recorded_month) {
    return NextResponse.json({ error: 'This DCA has recorded purchases. End it instead.', code: 'has_records' }, { status: 409 })
  }
  const { error } = await supabase.rpc('disable_fund_dca', {
    p_fund_id: fundId, p_name: fund.name, p_code: fund.code, p_fund_type: fund.fund_type, p_nav: fund.nav, p_nav_auto_sync: fund.nav_auto_sync,
  })
  return error ? failed() : new NextResponse(null, { status: 204 })
}
