import type { createSupabaseServerClient } from '@/lib/supabase-server'
import { loadRenewals } from '@/lib/renewals'
import { txActionLabel, txDir, txKind, txPrimaryName, type LedgerTransaction, type TxKind } from '@/features/dashboard/transactionUtils'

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
    /** Nothing for money that only moved: a renewal, a parked settlement. */
    sign: '+' | '−' | ''
    assetType: string | null
    /** What the app calls it: "Mua quỹ", "Tất toán"… */
    label: { vi: string; en: string }
    /** The fund, the note, or the deposit a withdrawal came from. Null when it has none. */
    name: string | null
    amount: number
  }[]
  /** How many there are in all. */
  total: number
}

/**
 * The user's transactions as the app's transaction list shows them: the same rows,
 * closed deposit cycles included, under the same names. Null when they cannot be read.
 */
export async function loadReportTransactions(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  userId: string,
): Promise<ReportTransactions | null> {
  const { data, error, count } = await supabase
    .from('investment_transactions')
    .select('transaction_id, asset_type, transaction_type, parent_transaction_id, renewed_from_transaction_id, investment_date, amount_vnd, notes, held_for_merge, consumed_by_inv_id, principal_withdrawn, funds!fund_id(name)', { count: 'exact' })
    .eq('user_id', userId)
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
  const parentsById = new Map<string, { notes: string | null; amount_vnd: number }>()
  for (const { data: parents, error: parentError } of await Promise.all(batches.map((ids) =>
    supabase.from('investment_transactions').select('transaction_id, notes, amount_vnd').eq('user_id', userId).in('transaction_id', ids)))) {
    // Only a name is missing: the row falls back to its asset type, as in the app.
    if (parentError) console.error('[report] source names read failed:', parentError.message)
    for (const p of parents ?? []) parentsById.set(p.transaction_id, p)
  }

  const renewals = await loadRenewals(supabase, userId, transactions)

  return {
    rows: transactions.map((tx) => {
      const parent = parentsById.get(tx.parent_transaction_id ?? '')
      const renewal = renewals?.get(tx.transaction_id) ?? null
      const labelled = { ...tx, renewal, parentNotes: parent?.notes, parentAmount: parent?.amount_vnd }
      return {
      id: tx.transaction_id,
      date: tx.investment_date,
      kind: txKind(tx),
      sign: txDir(labelled).sign,
      assetType: tx.asset_type,
      label: { vi: txActionLabel(labelled, true), en: txActionLabel(labelled, false) },
      name: txPrimaryName(labelled, '') || null,
      amount: tx.amount_vnd,
      }
    }),
    total: count ?? transactions.length,
  }
}
