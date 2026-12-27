import type { SupabaseClient } from '@supabase/supabase-js'
import { matchRecurringDeposits } from '@/lib/finance'

type Matched = ReturnType<typeof matchRecurringDeposits>['matched']

/**
 * Pin the months of a recurring saving that a logged deposit already settles, by
 * writing each as a fulfillment that names the deposit.
 *
 * Nothing links the two until now: the month counts as recorded because a deposit
 * has the same month, goal and amount. So call this BEFORE changing the saving's
 * amount or goal, or a month's override — after it the match is gone and the month
 * would be counted twice (#899). Deleting the deposit deletes the pin with it.
 *
 * Writing before the change is safe if the change then fails: the pin only states
 * what was already true. Returns false when it could not be done; the caller must
 * then leave the saving as it is.
 */
export async function pinRecordedMonths(
  supabase: SupabaseClient,
  userId: string,
  savingId: string,
  /** Only this plan's month; every month when left out. */
  planId?: string,
): Promise<boolean> {
  const matched = await matchRecordedMonths(supabase, userId, savingId, planId)
  if (!matched) return false
  const pins = matched.map((m) => ({
    user_id: userId,
    recurring_saving_id: savingId,
    ym: m.ym,
    amount_vnd: m.deposit.amount,
    source: 'deposit-match',
    deposit_tx_id: m.deposit.id,
  }))
  if (pins.length === 0) return true

  const { error } = await supabase
    .from('recurring_saving_fulfillments')
    .upsert(pins, { onConflict: 'recurring_saving_id,ym', ignoreDuplicates: true })
  return !error
}

/**
 * The deposits that settle this saving's months, or every saving's when none is named,
 * by date, goal and amount alone; null when they could not be read.
 */
export async function matchRecordedMonths(supabase: SupabaseClient, userId: string, savingId?: string, planId?: string): Promise<Matched | null> {
  let goalId: string | null | undefined // undefined: every goal
  if (savingId) {
    const { data: saving, error: savingError } = await supabase
      .from('recurring_savings')
      .select('goal_id')
      .eq('saving_id', savingId)
      .eq('user_id', userId)
      .maybeSingle()
    if (savingError) return null
    if (!saving) return [] // nothing to pin; the caller answers for a missing row
    goalId = saving.goal_id
  }

  const plansQuery = supabase.from('monthly_plans').select('id, month, year').eq('user_id', userId)
  const savingsQuery = supabase
    .from('recurring_savings')
    .select('saving_id, goal_id, name, amount_vnd, effective_from, effective_to, auto_counted_through')
    .eq('user_id', userId)
  const depositsQuery = supabase
    .from('active_investment_transactions')
    .select('transaction_id, goal_id, amount_vnd, investment_date')
    .eq('user_id', userId)
    .eq('asset_type', 'bank')
    .eq('transaction_type', 'investment')
  const [plansRes, savingsRes, depositsRes, fulfillmentsRes] = await Promise.all([
    planId ? plansQuery.eq('id', planId) : plansQuery,
    goalId === undefined ? savingsQuery : goalId ? savingsQuery.eq('goal_id', goalId) : savingsQuery.is('goal_id', null),
    goalId === undefined ? depositsQuery : goalId ? depositsQuery.eq('goal_id', goalId) : depositsQuery.is('goal_id', null),
    supabase
      .from('recurring_saving_fulfillments')
      .select('recurring_saving_id, ym, amount_vnd, deposit_tx_id')
      .eq('user_id', userId),
  ])
  if (plansRes.error || savingsRes.error || depositsRes.error || fulfillmentsRes.error) return null

  const plans = plansRes.data ?? []
  if (plans.length === 0) return []
  const overridesRes = await supabase
    .from('recurring_saving_overrides')
    .select('plan_id, recurring_saving_id, monthly_amount_override_vnd')
    .in('plan_id', plans.map((p) => p.id))
  if (overridesRes.error) return null

  const deposits = (depositsRes.data ?? []).map((d) => ({
    id: d.transaction_id as string,
    month: String(d.investment_date).slice(0, 7),
    goalId: d.goal_id as string | null,
    amount: d.amount_vnd as number,
  }))
  // Two savings of the same goal and amount with one deposit between them: nothing
  // says whose it is. The one being edited takes it — the other keeps counting at
  // its unchanged amount, so the total does not move with the edit.
  const savings = [...(savingsRes.data ?? [])]
    .sort((a, b) => Number(b.saving_id === savingId) - Number(a.saving_id === savingId))
  const { matched } = matchRecurringDeposits(
    savings, plans, overridesRes.data ?? [], deposits, fulfillmentsRes.data ?? [],
  )
  return savingId ? matched.filter((m) => m.savingId === savingId) : matched
}
