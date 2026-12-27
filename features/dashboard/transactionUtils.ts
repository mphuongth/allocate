import type { Renewal } from '@/lib/renewals'
import { fmt } from '@/lib/formatters'

// Shared types + pure helpers for the dashboard Recent activity card and the
// "View all" transaction ledger. Both render rows from the same
// /api/v1/investment-transactions shape, so the display logic lives here.

export interface LedgerTransaction {
  transaction_id: string
  goal_id: string | null
  asset_type: string | null
  transaction_type?: string
  investment_date: string
  /** The plan month a contribution counts for; null for a row that is none. */
  plan_month?: string | null
  amount_vnd: number
  unit_price: number | null
  units: number | null
  interest_rate: number | null
  expiry_date: string | null
  fund_id: string | null
  bank_code?: string | null
  // A term deposit's fund for when it is not renewed at maturity (20261001000001).
  target_fund_id?: string | null
  // An accumulating book: every tranche (and its anchor) carries the group id.
  deposit_group_id?: string | null
  top_up_lock_days?: number | null
  notes: string | null
  /** Off the confirmation: inside a purchase's amount, already taken off a sale's. */
  fee_vnd?: number | null
  tax_vnd?: number | null
  gold_kind?: string | null
  /** Worked out from a reference NAV; the matched one is still to come. */
  units_estimated?: boolean | null
  /** On a withdrawal: the purchase of another tracked asset its money paid for. */
  moved_to_fund_tx_id?: string | null
  principal_withdrawn?: number | null
  units_withdrawn?: number | null
  // A withdrawal's "count toward goal progress" flag; null/absent reads as on.
  affects_progress?: boolean | null
  // "Ví chờ gộp": a withdrawal that PARKED its cash for a future merge rather than
  // spending it. consumed_by_inv_id is set once the merge folds it in.
  held_for_merge?: boolean | null
  consumed_by_inv_id?: string | null
  merge_anchor_inv_id?: string | null
  savings_goals?: { goal_name: string } | null
  funds?: { id: string; name: string; nav: number } | { id: string; name: string; nav: number }[] | null
  // The `notes` of the row `parent_transaction_id` points at — the deposit this
  // withdrawal drew from. A withdrawal itself carries no notes (SellWithdrawSheet
  // posts only parent_transaction_id, amount and principal), so without this it
  // named nothing more specific than its asset type ("Ngân hàng"). The API
  // attaches it with one batched lookup; a renewal re-parents a closed cycle's
  // withdrawal rows onto that cycle's history SNAPSHOT (20260815000001,
  // 20260904000001), so this is the name the source had at withdrawal time, not
  // necessarily the live deposit's name today.
  parentNotes?: string | null
  /** What that deposit held when it was opened: taking all of it out closes it. */
  parentAmount?: number | null
  /** Set on a closed deposit cycle: the deposit that carried on from it. */
  renewed_from_transaction_id?: string | null
  /** What a closed cycle earned. */
  interest_earned_vnd?: number | null
  /** The renewal that opened this cycle: its money was already in the deposit. */
  renewal?: Renewal | null
}

export const ASSET_TYPES = ['fund', 'bank', 'stock', 'gold'] as const
export type AssetType = (typeof ASSET_TYPES)[number]

// The funds relation can come back as an object or a single-element array
// depending on the Supabase join shape — normalize to the fund name. Exported
// for describeHistoryRow: the goal-detail History tab renders the same API rows.
type FundsEmbed = { name: string } | { name: string }[] | null | undefined
export function fundNameOf(tx: { funds?: FundsEmbed }): string | null {
  const f = tx.funds
  if (!f) return null
  const fund = Array.isArray(f) ? f[0] : f
  return fund?.name ?? null
}

export function isWithdrawal(tx: LedgerTransaction): boolean {
  return tx.transaction_type === 'withdrawal'
}

// Could a recurring saving be pointing at this row (#655)? Only a bank
// investment can: `validateLinkedDeposit` refuses every other asset type and
// refuses withdrawals outright. Deleting a fund, gold, stock or withdrawal
// therefore cannot unlink anything, and asking about it buys a
// guaranteed-empty answer that the delete now waits on.
//
// Deliberately looser than that validator, which also requires a rate and a
// maturity: an edit can clear either after the link was made, and a link that
// outlived the check is exactly the case the warning exists for. This screens
// out only what no edit could turn back into a linkable deposit.
export function mayCarryRecurringLink(tx: LedgerTransaction): boolean {
  return tx.asset_type === 'bank' && !isWithdrawal(tx)
}

// The display semantics of a row, beyond plain investment/withdrawal. A held-for-
// merge settlement is a withdrawal whose cash was PARKED for a future merge, not
// spent — so it must read NEUTRALLY (no red "−" loss) everywhere it appears
// (History tab, Recent activity, ledger). Once the merge consumes it
// (consumed_by_inv_id set), it reads as "merged". Centralizing this here is the
// whole fix: all three surfaces branch on transaction_type alone today.
export type TxKind = 'investment' | 'withdrawal' | 'held' | 'consumed'

// The minimal row shape txKind needs — both LedgerTransaction (card/ledger) and
// the goal-detail history rows satisfy it structurally.
export interface TxKindFields {
  transaction_type?: string
  renewal?: Renewal | null
  held_for_merge?: boolean | null
  consumed_by_inv_id?: string | null
}

export function txKind(tx: TxKindFields): TxKind {
  if (tx.transaction_type !== 'withdrawal') return 'investment'
  // Where the cash went decides the tone, not which path parked it. A book
  // folded into its successor (#638) closes every tranche with a withdrawal that
  // carries consumed_by_inv_id and no held_for_merge — the money went straight
  // into the new book, but the row read as red spending, so a merged book looked
  // like the account had been emptied.
  if (tx.consumed_by_inv_id != null) return 'consumed'
  if (tx.held_for_merge === true) return 'held'
  return 'withdrawal'
}

export interface TxDir {
  kind: TxKind
  // Semantic tone the row renders in: gains positive, spends negative, held/merged
  // neutral. Each surface maps this to its own color tokens.
  tone: 'pos' | 'neg' | 'muted'
  // Amount prefix. Held/merged carry NO sign — the cash isn't a loss, it's parked.
  sign: '+' | '−' | ''
}

export function txDir(tx: TxKindFields): TxDir {
  const kind = txKind(tx)
  if (tx.renewal) return { kind, tone: 'muted', sign: '' } // the same money, one cycle on
  if (kind === 'investment') return { kind, tone: 'pos', sign: '+' }
  if (kind === 'withdrawal') return { kind, tone: 'neg', sign: '−' }
  return { kind, tone: 'muted', sign: '' } // held / consumed — neutral, parked cash
}


type LabelPair = { vi: string; en: string }
const MONEY_IN: Record<AssetType, LabelPair> = {
  fund: { vi: 'Mua quỹ', en: 'Fund purchase' },
  bank: { vi: 'Gửi tiết kiệm', en: 'Savings deposit' },
  stock: { vi: 'Mua cổ phiếu', en: 'Stock purchase' },
  gold: { vi: 'Mua vàng', en: 'Gold purchase' },
}
const MONEY_OUT: Record<AssetType, LabelPair> = {
  fund: { vi: 'Bán quỹ', en: 'Fund sale' },
  bank: { vi: 'Rút tiết kiệm', en: 'Savings withdrawal' },
  stock: { vi: 'Bán cổ phiếu', en: 'Stock sale' },
  gold: { vi: 'Bán vàng', en: 'Gold sale' },
}

/** What a row is called on every surface: recent activity, the ledger, a goal's
 *  history and the PDF report. Presentation only — the stored type stays
 *  'investment' / 'withdrawal'. */
export function txActionLabel(
  tx: TxKindFields & {
    asset_type?: string | null
    principal_withdrawn?: number | null
    parentAmount?: number | null
  },
  isVi: boolean,
): string {
  const pick = (l: LabelPair) => (isVi ? l.vi : l.en)
  const kind = txKind(tx)
  if (kind === 'held') return pick({ vi: 'Chờ gộp', en: 'For merge' })
  if (kind === 'consumed') return pick({ vi: 'Đã gộp', en: 'Merged' })
  if (tx.renewal) return pick({ vi: 'Tái tục tiết kiệm', en: 'Savings renewal' })
  const asset = ASSET_TYPES.find((a) => a === tx.asset_type)
  if (kind === 'investment') return pick(asset ? MONEY_IN[asset] : { vi: 'Đầu tư', en: 'Investment' })
  if (asset === 'bank' && tx.parentAmount && (tx.principal_withdrawn ?? 0) >= tx.parentAmount) {
    return pick({ vi: 'Tất toán', en: 'Deposit closed' })
  }
  return pick(asset ? MONEY_OUT[asset] : { vi: 'Rút tiền', en: 'Withdrawal' })
}

/** How a renewal's new principal came about, line by line. */
export function renewalLines(renewal: Renewal, amount: number, isVi: boolean): [string, string][] {
  const { carried, interestAdded, interestPaidOut, takenOut, added } = renewal
  const lines: [string, string, number | null][] = [
    ['Gốc chuyển tiếp', 'Principal carried over', carried],
    ['Lãi nhập gốc', 'Interest added to principal', interestAdded || null],
    ['Lãi nhận về', 'Interest paid out', interestPaidOut || null],
    ['Gốc rút ra', 'Principal taken out', takenOut || null],
    // Interest that was never recorded cannot be told from money added on top.
    ...(interestAdded == null
      ? [['Lãi và tiền thêm vào', 'Interest and money added', added || null] as [string, string, number | null]]
      : [['Tiền thêm vào', 'Money added', added || null] as [string, string, number | null]]),
    ['Gốc kỳ mới', 'New principal', amount],
  ]
  return lines.flatMap(([vi, en, value]): [string, string][] => (value == null ? [] : [[isVi ? vi : en, fmt(value)]]))
}

/** A deposit cycle that was renewed into the next one. */
export const isClosedCycle = (tx: { renewed_from_transaction_id?: string | null; transaction_type?: string }) =>
  !!tx.renewed_from_transaction_id && tx.transaction_type !== 'withdrawal'

export const closedCycleLabel = (isVi: boolean) => (isVi ? 'Đã tái tục' : 'Renewed')

// A withdrawal's name once any asset-specific name (a fund) is ruled out: the
// source it drew from outranks its own free-text note. SellWithdrawSheet never
// posts `notes` for ANY withdrawal at creation — fund, bank, or gold — so a
// note on a withdrawal only ever arrives via a later manual edit describing
// the ACTION being taken ("Rút để gộp gửi", "Bán vàng trả nợ"), never the
// source. The source's name is what every other row in the ledger identifies
// itself by, so it wins whenever there is one; a withdrawal with no named
// source (or none at all) falls back to its own note.
//
// Deliberately NOT gated on the withdrawal's own asset_type: an earlier
// version of this rule was `assetType === 'bank' && parent`, and it silently
// never fired on a real production row whose asset_type was null (a legacy
// gap on an old withdrawal) even though its parent — the actual deposit the
// money came from — was a perfectly good bank name. Whether a parent name
// EXISTS is the reliable signal; the withdrawal's own asset_type is not.
//
// Shared by txPrimaryName (Recent activity / the ledger) and describeHistoryRow
// (the goal-detail History tab) so a withdrawal reads the same name on every
// surface — the two used to diverge because only txPrimaryName knew this rule
// (#712/#713's own history: the goal-detail tab kept reading "Rút để gộp gửi"
// after the ledger had already been fixed, because it never called this).
export function withdrawalSourceName(
  notes: string | null | undefined,
  parentNotes: string | null | undefined,
): string {
  const parent = parentNotes?.trim() || ''
  return parent || (notes?.trim() || '')
}

// Primary label shown in a row: the fund name for funds, otherwise — for a
// withdrawal — withdrawalSourceName's precedence, otherwise the notes,
// falling back to the asset-type label provided by the caller (i18n lives in
// the component).
export function txPrimaryName(tx: LedgerTransaction, assetLabel: string): string {
  const fund = fundNameOf(tx)
  if (fund) return fund
  if (isWithdrawal(tx)) return withdrawalSourceName(tx.notes, tx.parentNotes) || assetLabel
  return (tx.notes?.trim() || '') || assetLabel
}

export function fmtTxDate(d: string, locale: string): string {
  if (!d) return '—'
  if (locale === 'vi') return d.slice(0, 10).split('-').reverse().join('/')
  return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}
