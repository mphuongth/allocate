import { NextRequest, NextResponse } from 'next/server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { requireOwnedPlan } from '../../overrideRoutes'
import { amountInMonth, tableMissing } from '@/lib/recurringPeriods'

// Put this month's DCA back to the fund's own monthly amount.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; fundId: string }> }) {
  const { id, fundId: rawFundId } = await params
  const owned = await requireOwnedPlan(id)
  if (!owned.ok) return owned.response
  const { supabase, user, planId } = owned

  let fundId: string
  try {
    fundId = validateUUID(rawFundId, 'fund_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // Written here rather than left to the next seed: a month with a purchase in it
  // no longer follows the fund by itself.
  const { data: fund, error: fundError } = await supabase
    .from('funds')
    .select('dca_monthly_amount_vnd')
    .eq('id', fundId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (fundError) return NextResponse.json({ error: 'Failed to restore the planned amount' }, { status: 500 })
  if (!fund?.dca_monthly_amount_vnd) {
    return NextResponse.json({ error: 'This fund has no monthly DCA amount to go back to.' }, { status: 409 })
  }

  // A month before the fund's last change goes back to what the fund planned then,
  // and stays there: following the fund would give it today's amount.
  const [planRes, historyRes] = await Promise.all([
    supabase.from('monthly_plans').select('month, year').eq('id', planId).maybeSingle(),
    supabase.from('recurring_amount_history').select('until_month, amount_vnd').eq('fund_id', fundId),
  ])
  if (planRes.error || (historyRes.error && !tableMissing(historyRes.error))) return NextResponse.json({ error: 'Failed to restore the planned amount' }, { status: 500 })
  const ym = planRes.data ? `${planRes.data.year}-${String(planRes.data.month).padStart(2, '0')}` : '9999-12'
  const history = historyRes.data ?? []
  const amount = amountInMonth(history, fund.dca_monthly_amount_vnd, ym)

  const { error } = await supabase
    .from('plan_dca_amounts')
    .update({ amount_vnd: amount, is_override: history.some((h) => h.until_month.slice(0, 7) > ym), updated_at: new Date().toISOString() })
    .eq('plan_id', planId)
    .eq('fund_id', fundId)
  if (error) return NextResponse.json({ error: 'Failed to restore the planned amount' }, { status: 500 })
  return new NextResponse(null, { status: 204 })
}
