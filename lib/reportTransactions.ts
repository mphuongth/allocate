import type { createSupabaseServerClient } from '@/lib/supabase-server'
import { txKind, txPrimaryName, type LedgerTransaction, type TxKind } from '@/app/assets/components/transactionUtils'

/** How many transactions the PDF prints. The report says so when there are more. */
export const REPORT_TRANSACTION_LIMIT = 500

/** Ids per request when reading source names: they travel in the URL. */
const PARENT_BATCH = 100

export interface ReportTransactions {
  /** Newest first, at most REPORT_TRANSACTION_LIMIT. */
  rows: {
    id: string
    date: string
    kind: TxKind
    assetType: string | null
    /** The fund, the note, or the deposit a withdrawal came from. Null when it has none. */
    name: string | null
    amount: number
  }[]
  /** How many there are in all. */
  total: number
}

/**
 * The user's transactions as the app's transaction list shows them: the same rows
 * (no renewal snapshots) under the same names. Null when they cannot be read.
 */
export async function loadReportTransactions(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  userId: string,
): Promise<ReportTransactions | null> {
  const { data, error, count } = await supabase
    .from('investment_transactions')
    .select('transaction_id, asset_type, transaction_type, parent_transaction_id, investment_date, amount_vnd, notes, held_for_merge, consumed_by_inv_id, funds!fund_id(name)', { count: 'exact' })
    .eq('user_id', userId)
    .is('renewed_from_transaction_id', null)
    .order('investment_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(REPORT_TRANSACTION_LIMIT)
  if (error) {
    console.error('[report] transactions read failed:', error.message)
    return null
  }

  const transactions = (data ?? []) as unknown as (LedgerTransaction & { parent_transaction_id: string | null })[]
  const parentIds = [...new Set(transactions.flatMap((tx) =>
    tx.transaction_type === 'withdrawal' && tx.parent_transaction_id ? [tx.parent_transaction_id] : []))]
  const batches = Array.from({ length: Math.ceil(parentIds.length / PARENT_BATCH) }, (_, i) =>
    parentIds.slice(i * PARENT_BATCH, (i + 1) * PARENT_BATCH))
  const parentNotes = new Map<string, string | null>()
  for (const { data: parents, error: parentError } of await Promise.all(batches.map((ids) =>
    supabase.from('investment_transactions').select('transaction_id, notes').eq('user_id', userId).in('transaction_id', ids)))) {
    // Only a name is missing: the row falls back to its asset type, as in the app.
    if (parentError) console.error('[report] source names read failed:', parentError.message)
    for (const p of parents ?? []) parentNotes.set(p.transaction_id, p.notes)
  }

  return {
    rows: transactions.map((tx) => ({
      id: tx.transaction_id,
      date: tx.investment_date,
      kind: txKind(tx),
      assetType: tx.asset_type,
      name: txPrimaryName({ ...tx, parentNotes: parentNotes.get(tx.parent_transaction_id ?? '') }, '') || null,
      amount: tx.amount_vnd,
    })),
    total: count ?? transactions.length,
  }
}
