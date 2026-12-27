import type { SupabaseClient } from '@supabase/supabase-js'
import { loadRecurringPeriods, type ItemPeriods } from '@/lib/recurringPeriodsServer'
import { matchRecordedMonths } from './pinRecordedMonths'

/**
 * loadRecurringPeriods for savings. Its last recorded month knows only deposits that
 * name their saving; one that settles a month by goal and amount alone counts here
 * too, as it does on the Planning page. Null when it could not be read.
 */
export async function loadSavingPeriods(supabase: SupabaseClient, userId: string): Promise<{ of: (id: string) => ItemPeriods } | null> {
  const [periods, matched] = await Promise.all([loadRecurringPeriods(supabase, userId), matchRecordedMonths(supabase, userId)])
  if (!periods || !matched) return null
  return {
    of: (id) => {
      const known = periods.of(id)
      const months = matched.filter((m) => m.savingId === id).map((m) => m.ym)
      return { ...known, last_recorded_month: [...months, known.last_recorded_month ?? ''].sort().at(-1) || null }
    },
  }
}
