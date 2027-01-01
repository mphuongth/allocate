import type { createSupabaseServerClient } from './supabase-server'
import { yearOf, type Bonus, type BonusTaxLine, type TaxAtReceipt } from './bonuses'
import { tableMissing } from './recurringPeriods'

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>
type DbError = { code?: string }

interface BonusRow {
  bonus_id: string; name: string; amount_vnd: number; received_date: string; note: string | null
  bonus_year?: number; tax_at_receipt?: TaxAtReceipt; tax_settled?: boolean
  bonus_tax_lines?: { line_id: string; line_date: string; kind: BonusTaxLine['kind']; amount_vnd: number; note: string | null }[]
}

const COLUMNS = 'bonus_id, name, amount_vnd, received_date, note'
const TAX_COLUMNS = `${COLUMNS}, bonus_year, tax_at_receipt, tax_settled, bonus_tax_lines(line_id, line_date, kind, amount_vnd, note)`

const bonusOf = (r: BonusRow): Bonus => ({
  id: r.bonus_id, name: r.name, amount: Number(r.amount_vnd), receivedDate: r.received_date, note: r.note,
  year: r.bonus_year ?? yearOf(r.received_date), taxAtReceipt: r.tax_at_receipt ?? 'unknown', taxSettled: r.tax_settled ?? false,
  taxLines: (r.bonus_tax_lines ?? []).map((l) => ({ id: l.line_id, date: l.line_date, kind: l.kind, amount: Number(l.amount_vnd), note: l.note })),
})

/** The user's bonuses with their tax lines. */
export async function listBonuses(supabase: Client, userId: string): Promise<{ bonuses: Bonus[]; error: DbError | null }> {
  const read = (columns: string) => supabase.from('bonuses').select(columns).eq('user_id', userId).order('received_date', { ascending: false })
  let { data, error } = await read(TAX_COLUMNS)
  // A deploy goes live a few minutes before its migration: until the tax columns and
  // their table exist, the bonuses already written down must not look lost.
  if (error && ['42703', 'PGRST200'].includes(error.code)) ({ data, error } = await read(COLUMNS))
  if (error && !tableMissing(error)) return { bonuses: [], error }
  return { bonuses: ((data ?? []) as unknown as BonusRow[]).map(bonusOf), error: null }
}

/** Whether this bonus is the user's. Row-level security refuses a line on someone else's too, but not as a clean 404. */
export async function ownsBonus(supabase: Client, userId: string, bonusId: string): Promise<{ owns: boolean; error: DbError | null }> {
  const { data, error } = await supabase.from('bonuses').select('bonus_id').eq('bonus_id', bonusId).eq('user_id', userId).maybeSingle()
  return { owns: !!data, error }
}
