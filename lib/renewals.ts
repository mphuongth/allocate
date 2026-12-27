// A renewal moves money that is already in a deposit into its next cycle. It is
// one event in the history, but not a new contribution: this works out how much
// of the new principal was carried over, how much is interest rolled in, and how
// much was added on top. Read by every list of transactions, so they all tell the
// renewal the same way.
import type { createSupabaseServerClient } from '@/lib/supabase-server'

export interface Renewal {
  /** The closed cycle this one continues. */
  fromTransactionId: string
  fromExpiryDate: string | null
  /** Principal of the old cycle that went on into this one. */
  carried: number
  /** Interest of the old cycle that became principal. Null when it was never recorded. */
  interestAdded: number | null
  /** Interest of the old cycle that was paid out instead. */
  interestPaidOut: number
  /** Principal of the old cycle that was taken out at the renewal. */
  takenOut: number
  /** Anything beyond both: a merged deposit, a recurring saving folded in. */
  added: number
}

export interface CycleRow {
  transaction_id: string
  renewed_from_transaction_id: string | null
  amount_vnd: number
  interest_earned_vnd: number | null
  expiry_date: string | null
  created_at: string
}

/**
 * The renewal behind each cycle that has one, by the cycle's row id: the live row
 * and every closed cycle but the first. `withdrawn` is the principal taken out of
 * a cycle while it ran. Snapshots written together are one book collapsed into a
 * single deposit, and count as one cycle.
 */
export function renewalsByCycle(
  cycles: CycleRow[],
  live: { transaction_id: string; amount_vnd: number }[],
  withdrawn: Map<string, number> = new Map(),
): Map<string, Renewal> {
  const out = new Map<string, Renewal>()
  for (const tx of live) {
    const own = cycles
      .filter((c) => c.renewed_from_transaction_id === tx.transaction_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
    const groups: CycleRow[][] = []
    for (const c of own) {
      const last = groups.at(-1)
      if (last && last[0].created_at === c.created_at) last.push(c)
      else groups.push([c])
    }
    groups.forEach((from, i) => {
      const next = groups[i + 1] ?? [tx]
      const amount = next.reduce((s, c) => s + c.amount_vnd, 0)
      const left = Math.max(0, from.reduce((s, c) => s + c.amount_vnd - (withdrawn.get(c.transaction_id) ?? 0), 0))
      const known = from.every((c) => c.interest_earned_vnd != null)
      const interest = from.reduce((s, c) => s + (c.interest_earned_vnd ?? 0), 0)
      const carried = Math.min(amount, left)
      const rolled = Math.min(interest, amount - carried)
      const renewal: Renewal = {
        fromTransactionId: from[0].transaction_id,
        fromExpiryDate: from[0].expiry_date,
        carried,
        interestAdded: known ? rolled : null,
        interestPaidOut: interest - rolled,
        takenOut: left - carried,
        added: amount - carried - rolled,
      }
      for (const c of next) out.set(c.transaction_id, renewal)
    })
  }
  return out
}

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>
interface ListedRow {
  transaction_id: string
  asset_type: string | null
  transaction_type?: string | null
  renewed_from_transaction_id?: string | null
}

// Ids travel in the URL.
const ID_BATCH = 100

/** The renewals behind the listed rows. Null when they cannot be read. */
export async function loadRenewals(supabase: Client, userId: string, rows: ListedRow[]): Promise<Map<string, Renewal> | null> {
  const liveIds = [...new Set(rows
    .filter((r) => r.asset_type === 'bank' && r.transaction_type !== 'withdrawal')
    .map((r) => r.renewed_from_transaction_id ?? r.transaction_id))]
  const read = async <T>(ids: string[], column: string, select: string): Promise<T[] | null> => {
    const parts = Array.from({ length: Math.ceil(ids.length / ID_BATCH) }, (_, i) => ids.slice(i * ID_BATCH, (i + 1) * ID_BATCH))
    const answers = await Promise.all(parts.map((part) =>
      supabase.from('investment_transactions').select(select).eq('user_id', userId).in(column, part)))
    const failed = answers.find((a) => a.error)
    if (failed) {
      console.error('renewals: read failed —', failed.error?.message)
      return null
    }
    return answers.flatMap((a) => (a.data ?? []) as unknown as T[])
  }

  const cycles = await read<CycleRow>(liveIds, 'renewed_from_transaction_id', 'transaction_id, renewed_from_transaction_id, amount_vnd, interest_earned_vnd, expiry_date, created_at')
  if (!cycles) return null
  if (cycles.length === 0) return new Map()
  const renewedIds = [...new Set(cycles.map((c) => c.renewed_from_transaction_id as string))]
  const [live, withdrawals] = await Promise.all([
    read<{ transaction_id: string; amount_vnd: number }>(renewedIds, 'transaction_id', 'transaction_id, amount_vnd'),
    read<{ parent_transaction_id: string; principal_withdrawn: number | null }>(cycles.map((c) => c.transaction_id), 'parent_transaction_id', 'parent_transaction_id, principal_withdrawn'),
  ])
  if (!live || !withdrawals) return null
  const withdrawn = new Map<string, number>()
  for (const w of withdrawals) withdrawn.set(w.parent_transaction_id, (withdrawn.get(w.parent_transaction_id) ?? 0) + (w.principal_withdrawn ?? 0))
  return renewalsByCycle(cycles, live, withdrawn)
}
