import { NextRequest, NextResponse } from 'next/server'
import { ValidationError, validateAmount, validateUUID } from '@/lib/validation'
import { ownershipError } from '@/lib/assertOwned'
import { readJsonBody } from '@/lib/apiBody'
import { requireOwnedPlan } from '../overrideRoutes'
import { keepEarlierDcaAmount } from './keepEarlierDcaAmount'

// Give one fund's DCA its own planned amount for this month, or — with
// `from_this_month` — change the fund's monthly amount from this month on. Earlier
// months keep what they were planned at, and nothing already bought is written.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const owned = await requireOwnedPlan(id)
  if (!owned.ok) return owned.response
  const { supabase, user, planId } = owned

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let fundId: string
  let amount: number
  try {
    if (!parsed.body.fund_id) throw new ValidationError('fund_id is required')
    fundId = validateUUID(parsed.body.fund_id, 'fund_id')
    amount = Math.round(validateAmount(parsed.body.amount_vnd, 'amount_vnd'))
    // Not buying this month at all is a skip (dca-skips), not a plan of 0.
    if (amount <= 0) throw new ValidationError('Monthly amount must be positive')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const ownErr = await ownershipError(supabase, 'funds', 'id', fundId, user.id, 'fund')
  if (ownErr) return ownErr

  const everyMonth = parsed.body.from_this_month === true
  if (everyMonth) {
    if (!await keepEarlierDcaAmount(supabase, user.id, fundId, planId)) {
      return NextResponse.json({ error: 'Failed to save the planned amount' }, { status: 500 })
    }
    const { error: fundError } = await supabase
      .from('funds')
      .update({ dca_monthly_amount_vnd: amount })
      .eq('id', fundId).eq('user_id', user.id).eq('is_dca', true)
    if (fundError) return NextResponse.json({ error: 'Failed to save the planned amount' }, { status: 500 })
  }

  // The line exists already: opening the plan seeds it (seed_and_sync_plan_dca).
  const { data, error } = await supabase
    .from('plan_dca_amounts')
    .update({ amount_vnd: amount, is_override: !everyMonth, updated_at: new Date().toISOString() })
    .eq('plan_id', planId)
    .eq('fund_id', fundId)
    .select()
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'Failed to save the planned amount' }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'This fund has no DCA in this plan.' }, { status: 404 })
  return NextResponse.json(data)
}
