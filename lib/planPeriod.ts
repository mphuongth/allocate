import type { SupabaseClient } from '@supabase/supabase-js'

// The month a contribution counts for (investment_transactions.plan_month):
// the month of its own day, unless the user names another.

/** 'YYYY-MM' of a plain date; '' for anything that is not one. */
export const ymOf = (iso: string | null | undefined): string => /^\d{4}-\d{2}/.exec(iso ?? '')?.[0] ?? ''

/** 'YYYY-MM' as the first day the column stores. */
export const monthStart = (ym: string): string => `${ym}-01`

/** 'YYYY-MM' the way it is read out: 11/2026. */
export const displayYm = (ym: string): string => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`

/** The month a row counts for when that is not the month of its day; '' otherwise. */
export function otherPlanYm(row: { plan_month?: string | null; investment_date: string }): string {
  const ym = ymOf(row.plan_month)
  return ym && ym !== ymOf(row.investment_date) ? ym : ''
}

/** The month a new contribution counts for: the one named, else its day's. */
export function creditedYm(date: string, named?: string | null): string {
  return named || ymOf(date)
}

/**
 * The month a recorded contribution moves to when it is edited, or null when it
 * stays. A row that is no plan contribution has no month to move. One counted in
 * the month of its day follows the day; one the user filed elsewhere stays there
 * until they say otherwise. A planned purchase still waiting is not money yet.
 */
export function movedYm(
  row: { plan_month?: string | null; investment_date: string; is_dca_seeded?: boolean | null; units?: number | null },
  edit: { date?: string; named?: string | null; units?: number | null },
): string | null {
  const now = ymOf(row.plan_month)
  if (!now) return null
  if (row.is_dca_seeded && row.units == null && edit.units == null) return null
  // The waiting row carries its month's first day, so it always follows.
  const next = edit.named || (edit.date && ymOf(row.investment_date) === now ? ymOf(edit.date) : now)
  return next === now ? null : next
}

/** The user's plan of that month, if they have made one. */
export async function planIdOfMonth(supabase: SupabaseClient, userId: string, ym: string): Promise<string | null> {
  const { data } = await supabase
    .from('monthly_plans')
    .select('id')
    .eq('user_id', userId)
    .eq('year', Number(ym.slice(0, 4)))
    .eq('month', Number(ym.slice(5, 7)))
    .maybeSingle()
  return data?.id ?? null
}
