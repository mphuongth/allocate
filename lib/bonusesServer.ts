import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from './supabase-server'
import { ValidationError, validateAmount } from './validation'
import { bonusRefusal, yearOf, type Bonus, type BonusData, type BonusUse, type UseCategory } from './bonuses'
import { todayIso } from './dates'
import { tableMissing } from './recurringPeriods'
import { SETTLEMENT_COLUMNS, settlementOf, withNet, type SettlementRow, type TaxSettlement } from './taxSettlements'

export type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>
type DbError = { code?: string; message?: string }

/** A database error to answer: a rule it refused by is a 409 with its code, anything else a 500. */
class DbFailure extends Error {
  constructor(readonly cause: DbError) { super(cause.message) }
}
/** An answer that ends the request early. */
export class Refusal extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message) }
}

/** Throw on an error, or give the data. */
export function must<T>({ data, error }: { data: T; error: DbError | null }): T {
  if (error) throw new DbFailure(error)
  return data
}

/** A route on the signed-in user's own rows: what `run` returns is the answer, what it throws is mapped. */
export async function ownRoute(step: string, run: (ctx: { supabase: Client; userId: string; today: string }) => Promise<NextResponse>): Promise<NextResponse> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return await run({ supabase, userId: user.id, today: todayIso() })
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    if (e instanceof Refusal) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    if (!(e instanceof DbFailure)) throw e
    // The bonus picked on an open page was deleted on another.
    if (e.cause.code === '23503' && e.cause.message?.includes('tax_settlements_bonus_fkey')) return NextResponse.json({ error: 'That bonus is no longer there.', code: 'bonus_gone' }, { status: 409 })
    const refused = bonusRefusal(e.cause)
    if (refused) return NextResponse.json(refused, { status: 409 })
    console.error(`[${step}] failed`, { code: e.cause.code })
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
  }
}

interface BonusRow {
  bonus_id: string; name: string; amount_vnd: number; received_date: string; note: string | null
  bonus_year?: number; tax_done?: boolean; in_year_total?: boolean
}
interface UseRow {
  use_id: string; used_date: string; amount_vnd: number; category: UseCategory; label: string | null; note: string | null
  transaction_id: string | null; payment_id: string | null
  investment_transactions: { amount_vnd: number; notes: string | null; funds: { code: string } | null } | null
  debt_payments: { amount_vnd: number; debt_id: string; debts: { debt_name: string } | null } | null
}

const COLUMNS = 'bonus_id, name, amount_vnd, received_date, note'
const USE_COLUMNS = 'use_id, used_date, amount_vnd, category, label, note, transaction_id, payment_id, investment_transactions(amount_vnd, notes, funds!fund_id(code)), debt_payments(amount_vnd, debt_id, debts(debt_name))'

const bonusOf = (r: BonusRow): Omit<Bonus, 'net'> => ({
  id: r.bonus_id, name: r.name, amount: Number(r.amount_vnd), receivedDate: r.received_date, note: r.note,
  year: r.bonus_year ?? yearOf(r.received_date), taxDone: r.tax_done ?? false, inYearTotal: r.in_year_total ?? false,
})
const useOf = (r: UseRow): BonusUse => {
  const tx = r.investment_transactions, pay = r.debt_payments
  return {
    id: r.use_id, date: r.used_date, amount: Number(r.amount_vnd), category: r.category, label: r.label, note: r.note,
    source: tx ? { kind: 'transaction', id: r.transaction_id!, debtId: null, name: tx.funds?.code ?? tx.notes, amount: Number(tx.amount_vnd) }
      : pay ? { kind: 'payment', id: r.payment_id!, debtId: pay.debt_id, name: pay.debts?.debt_name ?? null, amount: Number(pay.amount_vnd) } : null,
  }
}

/**
 * Everything the bonus screens show. A deploy goes live a few minutes before its
 * migration: until the new columns and tables exist, the bonuses already written down
 * must not look lost, and the rest is simply not there yet.
 */
export async function loadBonuses(supabase: Client, userId: string): Promise<BonusData & { settlements: TaxSettlement[] }> {
  const readBonuses = (columns: string) => supabase.from('bonuses').select(columns).eq('user_id', userId).order('received_date', { ascending: false })
  const [first, totals, tracking, uses, settlements] = await Promise.all([
    readBonuses(`${COLUMNS}, bonus_year, tax_done, in_year_total`),
    supabase.from('bonus_year_totals').select('bonus_year, amount_vnd, note').eq('user_id', userId),
    supabase.from('bonus_tracking').select('start_year, opening_balance_vnd').eq('user_id', userId).maybeSingle(),
    supabase.from('bonus_uses').select(USE_COLUMNS).eq('user_id', userId).order('used_date', { ascending: false }),
    supabase.from('tax_settlements').select(SETTLEMENT_COLUMNS).eq('user_id', userId),
  ])
  const bonuses = first.error?.code === '42703' ? await readBonuses(COLUMNS) : first
  const rows = <T,>({ data, error }: { data: unknown; error: DbError | null }) => (tableMissing(error) ? [] : (must({ data, error }) ?? []) as T[])
  const start = tableMissing(tracking.error) ? null : must(tracking)
  const tax = rows<SettlementRow>(settlements).map(settlementOf)
  return {
    bonuses: withNet(rows<BonusRow>(bonuses).map(bonusOf), tax, todayIso()),
    yearTotals: rows<{ bonus_year: number; amount_vnd: number; note: string | null }>(totals).map((t) => ({ year: t.bonus_year, amount: Number(t.amount_vnd), note: t.note })),
    tracking: start ? { startYear: start.start_year, opening: Number(start.opening_balance_vnd) } : null,
    uses: rows<UseRow>(uses).map(useOf),
    settlements: tax,
  }
}

/** The settlements that come through one month's pay. */
export async function monthSettlements(supabase: Client, userId: string, year: number, month: number): Promise<TaxSettlement[]> {
  const { data, error } = await supabase.from('tax_settlements').select(SETTLEMENT_COLUMNS).eq('user_id', userId).eq('pay_year', year).eq('pay_month', month)
  if (tableMissing(error)) return []
  return ((must({ data, error }) ?? []) as SettlementRow[]).map(settlementOf)
}

/** A purchase or payment as `table` takes it, with the part a bonus pays: both are stored, or neither. */
export const recordFromBonus = (supabase: Client, table: 'investment_transactions' | 'debt_payments', row: Record<string, unknown>, part: number) =>
  supabase.rpc('record_from_bonus', { p_table: table, p_row: row, p_bonus_vnd: part })

/**
 * Edit a purchase or payment whose bonus part no longer fits it. The part is lowered
 * first, since the edit alone would be refused, and put back if the edit then fails.
 */
export async function editWithBonusPart(supabase: Client, userId: string, column: 'transaction_id' | 'payment_id', id: string, part: unknown, edit: () => Promise<NextResponse>): Promise<NextResponse> {
  const set = (useId: string, amount: number) => supabase.from('bonus_uses').update({ amount_vnd: amount, updated_at: new Date().toISOString() }).eq('use_id', useId).eq('user_id', userId)
  let uses: { use_id: string; amount_vnd: number }[], next: number
  try {
    next = validateAmount(part, 'bonus_vnd', { positive: true, integer: true })
    uses = must(await supabase.from('bonus_uses').select('use_id, amount_vnd').eq('user_id', userId).eq(column, id)) ?? []
    if (uses.length !== 1 || next > Number(uses[0].amount_vnd)) return NextResponse.json(bonusRefusal({ message: 'bonus_part: ' }), { status: 409 })
    must(await set(uses[0].use_id, next))
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    if (!(e instanceof DbFailure)) throw e
    console.error('[bonus part] failed', { code: e.cause.code })
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
  }
  const res = await edit()
  if (!res.ok) {
    const { error } = await set(uses[0].use_id, Number(uses[0].amount_vnd))
    if (error) console.error('[bonus part] not put back', { code: error.code })
  }
  return res
}
