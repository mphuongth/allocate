import { must, Refusal, type Client } from '@/lib/bonusesServer'

/**
 * A year whose total was typed may already hold the bonus being written down. Only the
 * user knows, and guessing would count it twice or not at all: stop and ask.
 */
export async function needsYearAnswer(supabase: Client, userId: string, year: number) {
  const total = must(await supabase.from('bonus_year_totals').select('amount_vnd').eq('user_id', userId).eq('bonus_year', year).maybeSingle())
  if (total) throw new Refusal(409, `Say whether the total of ${year} already holds this bonus.`, 'in_year_total_required')
}
