import { NextRequest, NextResponse } from 'next/server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { requireOwnedPlan } from '../../overrideRoutes'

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

  const { error } = await supabase
    .from('plan_dca_amounts')
    .update({ amount_vnd: fund.dca_monthly_amount_vnd, is_override: false, updated_at: new Date().toISOString() })
    .eq('plan_id', planId)
    .eq('fund_id', fundId)
  if (error) return NextResponse.json({ error: 'Failed to restore the planned amount' }, { status: 500 })
  return new NextResponse(null, { status: 204 })
}
