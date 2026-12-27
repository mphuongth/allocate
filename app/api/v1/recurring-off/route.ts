import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID, validateYearMonth } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { shiftYm } from '@/lib/recurringPeriods'
import { loadRecurringPeriods } from '@/lib/recurringPeriodsServer'
import { loadSavingPeriods } from '../recurring-savings/savingPeriods'

const ACTIONS = ['pause', 'end', 'resume'] as const
type Action = (typeof ACTIONS)[number]

/**
 * Pause, end or take up again a recurring plan (a saving, or a fund's DCA) from a
 * month on. Months with money in them, and every transaction, stay as they are.
 */
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body

  let savingId: string | null, fundId: string | null, from: string
  const action = body.action as Action
  try {
    if (!ACTIONS.includes(action)) throw new ValidationError('Unknown action')
    if (!body.saving_id === !body.fund_id) throw new ValidationError('Name one saving or one fund')
    savingId = body.saving_id ? validateUUID(body.saving_id, 'saving_id') : null
    fundId = body.fund_id ? validateUUID(body.fund_id, 'fund_id') : null
    from = validateYearMonth(body.from_month, 'from_month')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const failed = () => NextResponse.json({ error: 'Could not change the recurring plan' }, { status: 500 })
  const item = { p_saving_id: savingId, p_fund_id: fundId }
  const day = (ym: string) => `${ym}-01`

  const itemRes = savingId
    ? await supabase.from('recurring_savings').select('effective_from, effective_to').eq('saving_id', savingId).eq('user_id', user.id).maybeSingle()
    : await supabase.from('funds').select('id').eq('id', fundId!).eq('user_id', user.id).eq('is_dca', true).maybeSingle()
  if (itemRes.error) return failed()
  if (!itemRes.data) return NextResponse.json({ error: 'Recurring plan not found' }, { status: 404 })
  const saving = savingId ? (itemRes.data as { effective_from: string | null; effective_to: string | null }) : null

  if (action === 'resume') {
    // Taken up again after an end: the months between stay unplanned.
    if (saving?.effective_to) {
      const endedFrom = shiftYm(saving.effective_to.slice(0, 7), 1)
      if (endedFrom < from) {
        const { error } = await supabase.rpc('set_recurring_off', { ...item, p_kind: 'ended', p_from: day(endedFrom), p_to: day(from) })
        if (error) return failed()
      }
      const { error } = await supabase.from('recurring_savings').update({ effective_to: null }).eq('saving_id', savingId!).eq('user_id', user.id)
      if (error) return failed()
    }
    const { error } = await supabase.rpc('resume_recurring', { ...item, p_from: day(from) })
    return error ? failed() : new NextResponse(null, { status: 204 })
  }

  const periods = await (savingId ? loadSavingPeriods : loadRecurringPeriods)(supabase, user.id)
  if (!periods) return failed()
  const last = periods.of((savingId ?? fundId)!).last_recorded_month
  if (last && last >= from) {
    return NextResponse.json(
      { error: 'Money is already recorded for that month. Choose a later one.', code: 'month_recorded', last_recorded_month: last },
      { status: 409 },
    )
  }

  if (action === 'end' && saving) {
    // Its own last month already says this, and every reader of the plan knows it.
    const until = shiftYm(from, -1)
    if (saving.effective_from && until < saving.effective_from.slice(0, 7)) {
      return NextResponse.json({ error: 'It would end before it starts. Delete it instead.', code: 'before_start' }, { status: 400 })
    }
    const { error } = await supabase.from('recurring_savings').update({ effective_to: day(until) }).eq('saving_id', savingId!).eq('user_id', user.id)
    return error ? failed() : new NextResponse(null, { status: 204 })
  }

  const { error } = await supabase.rpc('set_recurring_off', { ...item, p_kind: action === 'end' ? 'ended' : 'paused', p_from: day(from), p_to: null })
  return error ? failed() : new NextResponse(null, { status: 204 })
}
