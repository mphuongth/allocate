import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Keep a recurring saving's current amount in the plans before `ym`, by writing
 * it as each month's own amount. A saving holds one amount for every month, so
 * call this BEFORE giving it a new one that should only count from `ym` (#905).
 *
 * The saving stays one row: its linked deposit and recorded months are untouched.
 * A month that already has its own amount, a skipped one included, keeps it. As
 * with pinRecordedMonths, it only states what was already true, so it is safe if
 * the change then fails. Returns false when it could not be done.
 */
export async function keepEarlierAmount(
  supabase: SupabaseClient, userId: string, savingId: string, ym: string,
): Promise<boolean> {
  const [savingRes, plansRes] = await Promise.all([
    supabase.from('recurring_savings').select('amount_vnd').eq('saving_id', savingId).eq('user_id', userId).maybeSingle(),
    supabase.from('monthly_plans').select('id, month, year').eq('user_id', userId),
  ])
  if (savingRes.error || plansRes.error) return false
  if (!savingRes.data) return true // the caller answers for a missing row

  const amount = savingRes.data.amount_vnd as number
  const kept = (plansRes.data ?? [])
    .filter((p) => `${p.year}-${String(p.month).padStart(2, '0')}` < ym)
    .map((p) => ({ plan_id: p.id, recurring_saving_id: savingId, monthly_amount_override_vnd: amount }))
  if (kept.length === 0) return true

  const { error } = await supabase
    .from('recurring_saving_overrides')
    .upsert(kept, { onConflict: 'plan_id,recurring_saving_id', ignoreDuplicates: true })
  return !error
}
