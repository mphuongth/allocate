import type { SupabaseClient } from '@supabase/supabase-js'
import { rowsOf, tableMissing, type AmountHistoryRow, type OffPeriodRow } from './recurringPeriods'

export interface ItemPeriods {
  history: Pick<AmountHistoryRow, 'until_month' | 'amount_vnd'>[]
  off_periods: Pick<OffPeriodRow, 'kind' | 'from_month' | 'to_month'>[]
  /** "YYYY-MM" of the last month with money in it, or null. */
  last_recorded_month: string | null
}

/** What the lists of recurring plans know about each beyond its own row. Null when it could not be read. */
export async function loadRecurringPeriods(supabase: SupabaseClient, userId: string): Promise<{ of: (id: string) => ItemPeriods } | null> {
  const [historyRes, offRes, recordedRes] = await Promise.all([
    supabase.from('recurring_amount_history').select('saving_id, fund_id, until_month, amount_vnd').eq('user_id', userId),
    supabase.from('recurring_off_periods').select('saving_id, fund_id, kind, from_month, to_month').eq('user_id', userId),
    supabase.rpc('last_recorded_months'),
  ])
  const failed = [historyRes.error, offRes.error, recordedRes.error].find((e) => e && !tableMissing(e))
  if (failed) {
    console.error('recurring periods: read failed', failed.message)
    return null
  }
  const history = (historyRes.data ?? []) as AmountHistoryRow[]
  const off = (offRes.data ?? []) as OffPeriodRow[]
  const recorded = new Map(((recordedRes.data ?? []) as { item_id: string; last_month: string }[]).map((r) => [r.item_id, r.last_month.slice(0, 7)]))
  return {
    of: (id) => ({
      history: rowsOf(history, id).map(({ until_month, amount_vnd }) => ({ until_month, amount_vnd })),
      off_periods: rowsOf(off, id).map(({ kind, from_month, to_month }) => ({ kind, from_month, to_month })),
      last_recorded_month: recorded.get(id) ?? null,
    }),
  }
}
