import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validatePlanMonthFilter, validateText, validateUUID, validateYearMonth, type PlanMonthFilter } from '@/lib/validation'
import { linkRefusalMessage, validateLinkedDeposit } from './linkValidation'
import { archivedGoalError, ownershipError } from '@/lib/assertOwned'
import { readJsonBody } from '@/lib/apiBody'
import { INVERTED_RANGE_MESSAGE } from '@/lib/effectiveRange'
import { offKindIn, rowsOf, tableMissing, type OffPeriodRow } from '@/lib/recurringPeriods'
import { loadRecurringPeriods } from '@/lib/recurringPeriodsServer'

function toDateCol(ym: string | undefined | null): string | null {
  if (!ym) return null
  return `${ym}-01`
}

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(request.url)

  // Validate before the value can reach the `.or(...)` filter string below.
  let planMonth: PlanMonthFilter | null
  try {
    planMonth = validatePlanMonthFilter(searchParams.get('month'), searchParams.get('year'))
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  let query = supabase
    .from('recurring_savings')
    .select('saving_id, name, product, goal_id, amount_vnd, effective_from, effective_to, linked_deposit_tx_id, unlinked_at, unlinked_from_book, unlinked_reason, savings_goals(goal_name)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  if (planMonth) {
    query = query
      .or(`effective_from.is.null,effective_from.lte.${planMonth.planDate}`)
      .or(`effective_to.is.null,effective_to.gte.${planMonth.planDate}`)
  }

  const { data: savings, error } = await query
  if (error) return NextResponse.json({ error: 'Failed to fetch recurring savings' }, { status: 500 })

  // When a specific month is requested, flag the ones already settled for it via
  // a maturity-combine renewal — the maturity "combine" picker uses this to avoid
  // offering (and double-folding) a recurring that's already been folded in.
  if (planMonth && savings && savings.length > 0) {
    const { ym } = planMonth
    const [{ data: fulfilled, error: fulfilledError }, offRes] = await Promise.all([
      supabase.from('recurring_saving_fulfillments').select('recurring_saving_id').eq('user_id', user.id).eq('ym', ym),
      supabase.from('recurring_off_periods').select('saving_id, fund_id, kind, from_month, to_month').eq('user_id', user.id),
    ])
    if (offRes.error && !tableMissing(offRes.error)) return NextResponse.json({ error: 'Failed to fetch recurring savings' }, { status: 500 })
    const off = (offRes.data ?? []) as OffPeriodRow[]
    // Fail closed rather than default every saving to unfulfilled (#533). The
    // combine picker reads this flag to avoid re-folding a recurring that is
    // already folded into a renewed deposit, so the "safe-looking" fallback is
    // in fact the unsafe one: it re-offers settled savings and double-counts.
    if (fulfilledError) {
      console.error('recurring-savings: failed to read fulfillments', fulfilledError.message)
      return NextResponse.json({ error: 'Failed to fetch recurring savings' }, { status: 500 })
    }
    const fulfilledSet = new Set((fulfilled ?? []).map((f) => f.recurring_saving_id))
    const recorded = await recordedInMonth(supabase, user.id, planMonth)
    if (!recorded) return NextResponse.json({ error: 'Failed to fetch recurring savings' }, { status: 500 })
    return NextResponse.json({
      // Paused that month: nothing to put in, so nothing to offer.
      savings: savings.filter((s) => !offKindIn(rowsOf(off, s.saving_id), ym)).map((s) => {
        const remaining = Math.max(0, (recorded.planned.get(s.saving_id) ?? s.amount_vnd) - (recorded.paid.get(s.saving_id) ?? 0))
        return { ...s, remaining_vnd: remaining, fulfilled: fulfilledSet.has(s.saving_id) || remaining === 0 }
      }),
    })
  }

  // The list that manages them also says what each was, when it is off and up to when it was recorded.
  if (searchParams.get('periods') === 'true') {
    const periods = await loadRecurringPeriods(supabase, user.id)
    if (!periods) return NextResponse.json({ error: 'Failed to fetch recurring savings' }, { status: 500 })
    return NextResponse.json({ savings: (savings ?? []).map((s) => ({ ...s, ...periods.of(s.saving_id) })) })
  }

  return NextResponse.json({ savings })
}

/**
 * What the month plans for each saving when it has its own amount, and what is
 * already recorded for it: that money sits in a deposit of its own, so folding
 * the saving into another one may only take the rest. Null when unreadable.
 */
async function recordedInMonth(supabase: SupabaseClient, userId: string, { ym }: PlanMonthFilter) {
  const planned = new Map<string, number>()
  const paid = new Map<string, number>()
  const plans = await supabase.from('monthly_plans').select('id').eq('user_id', userId).eq('month', Number(ym.slice(5))).eq('year', Number(ym.slice(0, 4)))
  if (plans.error) return null
  const ids = (plans.data ?? []).map((p) => p.id)
  if (ids.length === 0) return { planned, paid }
  const [own, deposits] = await Promise.all([
    supabase.from('recurring_saving_overrides').select('recurring_saving_id, monthly_amount_override_vnd').in('plan_id', ids),
    supabase.from('active_investment_transactions').select('recurring_saving_id, amount_vnd').eq('user_id', userId).in('plan_id', ids).not('recurring_saving_id', 'is', null),
  ])
  if (own.error || deposits.error) return null
  for (const o of own.data ?? []) planned.set(o.recurring_saving_id, o.monthly_amount_override_vnd)
  for (const d of deposits.data ?? []) paid.set(d.recurring_saving_id, (paid.get(d.recurring_saving_id) ?? 0) + d.amount_vnd)
  return { planned, paid }
}

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { name, product, goal_id, amount_vnd, effective_from, effective_to, linked_deposit_tx_id } = body

  let cleanName: string
  let cleanProduct: string | null = null
  let cleanGoalId: string | null = null
  let cleanAmount: number
  let cleanFromYm: string | null = null
  let cleanToYm: string | null = null
  let cleanLinkedTxId: string | null = null

  try {
    cleanName = validateText(name, 'name')
    if (product) cleanProduct = validateText(product, 'product')
    cleanAmount = validateAmount(amount_vnd, 'amount_vnd')
    if (cleanAmount <= 0) throw new ValidationError('Amount must be greater than 0.')
    if (goal_id) cleanGoalId = validateUUID(goal_id, 'goal_id')
    if (effective_from) cleanFromYm = validateYearMonth(effective_from, 'effective_from')
    if (effective_to) cleanToYm = validateYearMonth(effective_to, 'effective_to')
    if (linked_deposit_tx_id) cleanLinkedTxId = validateUUID(linked_deposit_tx_id, 'linked_deposit_tx_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const fromDate = toDateCol(cleanFromYm)
  const toDate = toDateCol(cleanToYm)
  if (fromDate && toDate && fromDate > toDate) {
    return NextResponse.json({ error: INVERTED_RANGE_MESSAGE }, { status: 400 })
  }

  // linked_deposit_tx_id was already ownership-checked by validateLinkedDeposit;
  // goal_id was not — a valid UUID isn't proof of ownership, so a known foreign
  // goal_id could be attached here. The DB trigger (#525) is the backstop.
  if (cleanGoalId) {
    const ownErr = await ownershipError(supabase, 'savings_goals', 'goal_id', cleanGoalId, user.id, 'goal')
    if (ownErr) return ownErr
    // A finished goal takes no new money (#650) — and a recurring saving is the
    // clearest case of it: this one would feed the goal every month from now on.
    const doneErr = await archivedGoalError(supabase, cleanGoalId, user.id)
    if (doneErr) return doneErr
  }

  if (cleanLinkedTxId) {
    const linkErr = await validateLinkedDeposit(supabase, user.id, cleanLinkedTxId, cleanGoalId)
    if (linkErr) return NextResponse.json({ error: linkErr }, { status: 400 })
  }

  const { data: saving, error } = await supabase
    .from('recurring_savings')
    .insert({
      user_id: user.id,
      name: cleanName,
      product: cleanProduct,
      goal_id: cleanGoalId,
      amount_vnd: cleanAmount,
      effective_from: fromDate,
      effective_to: toDate,
      linked_deposit_tx_id: cleanLinkedTxId,
    })
    .select('saving_id, name, product, goal_id, amount_vnd, effective_from, effective_to, linked_deposit_tx_id, savings_goals(goal_name)')
    .single()

  // A link the validator waved through — because a balance read failed, or
  // because the deposit closed between the check and the write — is refused by
  // the table. Say what it said, not "something went wrong on our side".
  const refusal = linkRefusalMessage(error)
  if (refusal) return NextResponse.json({ error: refusal }, { status: 400 })
  if (error) return NextResponse.json({ error: 'Failed to create recurring saving' }, { status: 500 })
  return NextResponse.json(saving, { status: 201 })
}
