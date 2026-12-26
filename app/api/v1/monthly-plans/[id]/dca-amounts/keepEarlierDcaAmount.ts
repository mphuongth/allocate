import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Keep a fund's DCA at its current amount in the plans before `planId`, by making
 * it each month's own. A month with nothing bought follows the fund, so call this
 * BEFORE giving the fund an amount that should only count from that plan on — the
 * DCA counterpart of keepEarlierAmount. Returns false when it could not be done.
 */
export async function keepEarlierDcaAmount(
  supabase: SupabaseClient, userId: string, fundId: string, planId: string,
): Promise<boolean> {
  const [fundRes, plansRes] = await Promise.all([
    supabase.from('funds').select('dca_monthly_amount_vnd, dca_goal_id').eq('id', fundId).eq('user_id', userId).maybeSingle(),
    supabase.from('monthly_plans').select('id, month, year').eq('user_id', userId),
  ])
  if (fundRes.error || plansRes.error) return false
  const amount = fundRes.data?.dca_monthly_amount_vnd as number | null | undefined
  if (!amount) return true // no DCA: the caller answers for it

  const plans = (plansRes.data ?? []) as { id: string; month: number; year: number }[]
  const at = (p: { month: number; year: number }) => p.year * 12 + p.month
  const from = plans.find((p) => p.id === planId)
  if (!from) return false
  const earlier = plans.filter((p) => at(p) < at(from)).map((p) => p.id)
  if (earlier.length === 0) return true

  const { error: ownError } = await supabase
    .from('plan_dca_amounts')
    .update({ is_override: true })
    .eq('fund_id', fundId).eq('is_override', false).in('plan_id', earlier)
  if (ownError) return false
  // A plan never opened has no line yet; it would be seeded at the new amount.
  const { error } = await supabase
    .from('plan_dca_amounts')
    .upsert(
      earlier.map((plan_id) => ({ plan_id, fund_id: fundId, goal_id: fundRes.data?.dca_goal_id ?? null, amount_vnd: amount, is_override: true })),
      { onConflict: 'plan_id,fund_id', ignoreDuplicates: true },
    )
  return !error
}
