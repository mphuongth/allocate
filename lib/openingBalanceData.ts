// Reads a deposit recorded over the opening balance, for lib/openingBalances.

import type { createSupabaseServerClient } from './supabase-server'
import type { RecordedBalance } from './openingBalances'
import { tableMissing } from './recurringPeriods'

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>

interface Link { amount_vnd: number; recurring_opening_balances: { id: string; month: string; amount_vnd: number; removed_at: string | null } }
interface Row {
  transaction_id: string
  transaction_type: string
  amount_vnd: number
  investment_date: string
  interest_rate: number | null
  expiry_date: string | null
  plan_month: string | null
  recurring_saving_id: string | null
  principal_withdrawn: number | null
  moved_to_fund_tx_id: string | null
  renewed_from_transaction_id: string | null
}

/** Null when the deposit stands for no opening balance, which is true of nearly all. */
export async function loadRecordedBalance(supabase: Supabase, userId: string, id: string): Promise<RecordedBalance | null | 'failed'> {
  const links = await supabase
    .from('opening_balance_deposits')
    .select('amount_vnd, recurring_opening_balances(id, month, amount_vnd, removed_at)')
    .eq('user_id', userId)
    .eq('transaction_id', id)
  // A release is live a few minutes before its migration.
  if (links.error) return tableMissing(links.error) ? null : 'failed'
  const found = (links.data ?? []) as unknown as Link[]
  if (found.length === 0) return null

  const table = () => supabase.from('investment_transactions')
    .select('transaction_id, transaction_type, amount_vnd, investment_date, interest_rate, expiry_date, plan_month, recurring_saving_id, principal_withdrawn, moved_to_fund_tx_id, renewed_from_transaction_id')
    .eq('user_id', userId)
  const around = await table().or(`transaction_id.eq.${id},parent_transaction_id.eq.${id},renewed_from_transaction_id.eq.${id},deposit_group_id.eq.${id}`)
  if (around.error) return 'failed'
  const rows = around.data as unknown as Row[]
  const tx = rows.find((r) => r.transaction_id === id)
  if (!tx) return null
  const month = tx.recurring_saving_id && tx.plan_month
    ? await table().eq('recurring_saving_id', tx.recurring_saving_id).eq('plan_month', tx.plan_month).eq('transaction_type', 'investment') : null
  if (month?.error) return 'failed'
  const counted = (month?.data as unknown as Row[] | undefined)?.filter((r) => !r.renewed_from_transaction_id) ?? [tx]

  const dependents: RecordedBalance['dependents'] = rows.filter((r) => r !== tx).map((r) => r.transaction_type === 'withdrawal'
    ? { kind: r.moved_to_fund_tx_id ? 'move' : 'withdrawal', date: r.investment_date, amount: Number(r.principal_withdrawn ?? r.amount_vnd) }
    : { kind: r.renewed_from_transaction_id === id ? 'renewal' : 'topup', date: r.investment_date, amount: r.amount_vnd })
  const { recurring_opening_balances: balance } = found[0]
  return {
    balanceId: balance.id, month: balance.month.slice(0, 7),
    part: found.reduce((s, l) => s + l.amount_vnd, 0),
    left: balance.removed_at ? 0 : balance.amount_vnd,
    deposit: { amount: tx.amount_vnd, rate: tx.interest_rate, date: tx.investment_date, expiry: tx.expiry_date },
    countedYm: (tx.plan_month ?? tx.investment_date).slice(0, 7),
    contributed: counted.reduce((s, r) => s + r.amount_vnd, 0),
    fixed: dependents.some((d) => d.kind === 'renewal') ? 'renewed' : found.length > 1 ? 'several' : null,
    dependents: dependents.sort((a, b) => a.date.localeCompare(b.date)),
  }
}
