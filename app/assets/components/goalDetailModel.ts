// Pure goal-detail model logic (#467): the deadline/goal-calculator projection and
// the transaction-history row descriptor. Split out of goalDetailShared so that
// shared UI file stays presentational and this pure logic can be tested/reused on
// its own.
import { RefreshCw, PiggyBank, GitMerge, ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react'
import { txActionLabel, txKind, withdrawalSourceName, fundNameOf, type TxKind, type TxKindFields } from '@/features/dashboard/transactionUtils'
import { perMonthVnd } from '@/lib/goalForecast'
import { isPastYm, monthsUntilYm, businessYearMonth } from '@/lib/dates'

export interface HistoryRowDescriptor {
  kind: TxKind
  ink: string
  fill: string
  Icon: LucideIcon
  sign: string
  name: string
  /** "Mua quỹ", "Tất toán"… — the same words the ledger uses. */
  label: string
}

// Mirrors messages' assetFund/assetBank/assetStock/assetGold, which the ledger
// uses for the same fallback; this file speaks isVi rather than next-intl.
export const ASSET_LABELS: Record<string, { vi: string; en: string }> = {
  fund: { vi: 'Quỹ đầu tư', en: 'Fund' },
  bank: { vi: 'Ngân hàng', en: 'Bank' },
  stock: { vi: 'Cổ phiếu', en: 'Stock' },
  gold: { vi: 'Vàng', en: 'Gold' },
}

// How a transaction-history row presents (#467): its kind → colour tokens, icon,
// amount sign and display name. A held/merged settlement or a renewed row reads
// NEUTRALLY (muted, no red "−") because the cash was parked/rolled forward, not
// spent. Byte-identical inline in both goal-detail surfaces before this; each now
// calls it and only maps the icon size + chrome in its own JSX.
export function describeHistoryRow(
  tx: TxKindFields & {
    // The `funds(id, name, nav)` embed /api/v1/investment-transactions sends —
    // an object or a one-element array. The tab used to read `fund_name`, a
    // field the API never sends, so every fund row read "Khoản đầu tư".
    funds?: { name: string } | { name: string }[] | null
    asset_type?: string | null
    notes?: string | null
    // The name of the row `parent_transaction_id` points at — the deposit a
    // withdrawal drew from. See withdrawalSourceName's doc.
    parentNotes?: string | null
    parentAmount?: number | null
    principal_withdrawn?: number | null
    is_recurring?: boolean
  },
  isRenewed: boolean,
  isVi: boolean,
): HistoryRowDescriptor {
  const kind = txKind(tx)
  const isWithdraw = kind === 'withdrawal'
  const neutral = isRenewed || !!tx.renewal || kind === 'held' || kind === 'consumed'
  const ink = neutral ? 'var(--c-muted)' : 'var(--c-flow)'
  const fill = neutral ? 'var(--c-card-2)' : 'var(--c-flow-tint)'
  const Icon = isRenewed || tx.renewal ? RefreshCw : kind === 'held' ? PiggyBank : kind === 'consumed' ? GitMerge : isWithdraw ? ArrowDownRight : ArrowUpRight
  const sign = isWithdraw ? '-' : kind === 'investment' && !tx.renewal ? '+' : ''
  // An unnamed row still says what it is — the same asset-type label the
  // ledger falls back to — rather than the bare "Khoản đầu tư".
  const name = fundNameOf(tx)
    || (isWithdraw ? withdrawalSourceName(tx.notes, tx.parentNotes) : tx.notes?.trim())
    || (tx.asset_type ? ASSET_LABELS[tx.asset_type]?.[isVi ? 'vi' : 'en'] : null)
    || (isVi ? 'Khoản đầu tư' : 'Investment')
  return { kind, ink, fill, Icon, sign, name, label: tx.is_recurring ? (isVi ? 'Số dư đầu kỳ' : 'Opening balance') : txActionLabel(tx, isVi) }
}

/**
 * "Gộp từ <sổ A>" for a row another book paid for (#638 Phase 4, #656), or null.
 *
 * The same sentence the live book's top-up strip shows, said on a History row.
 * That strip is where this started, and it does not survive the successor's own
 * renewal: the credited tranche is deleted and the anchor's deposit_group_id is
 * cleared, so the book stops rendering as a book at all. The marker rides onto
 * the renewal snapshot instead (20260817000002), and this is where it is read.
 *
 * The name is looked up in TWO places, the same pair buildInvRows uses and for
 * the same reason. `names` is useGoalDetailData's backfill, which fetches a
 * source that fell OFF the page — and deliberately skips any id already among
 * the loaded rows. So a recent merge, whose source is still on the page, is
 * precisely the case that map does not cover; its name lives on the row itself.
 * Reading only the map made the commonest merges read as anonymous.
 *
 * A miss in both must still read as provenance: "Merged from undefined" would
 * look like a defect in the ledger rather than a name this page happens not to
 * have.
 */
export function mergedFromLabel(
  tx: { merged_from_book_id?: string | null },
  names: Record<string, string>,
  isVi: boolean,
  rows: { transaction_id: string; notes?: string | null }[] = [],
): string | null {
  const id = tx.merged_from_book_id
  if (!id) return null
  const name = names[id]?.trim()
    || rows.find((r) => r.transaction_id === id)?.notes?.trim()
  if (!name) return isVi ? 'Gộp từ một sổ khác' : 'Merged from another book'
  return isVi ? `Gộp từ ${name}` : `Merged from ${name}`
}

/** What the calculator assumes for a goal with no deadline. Shown as an
 *  assumption the user can change on the spot; it is never saved to the goal. */
export const ASSUMED_MONTHS = 12

export function calcDeadlineMonths(targetDate: string | null, assumedMonths = ASSUMED_MONTHS): number {
  if (!targetDate) return assumedMonths
  return monthsUntilYm(targetDate)
}

// Whether a goal's deadline has gone by without the goal being reached or
// finished (#825) — what the "Overdue" badge and the calculator both read.
export function isGoalOverdue(
  goal: { targetDate?: string | null; progressPercentage: number | null; completedAt?: string | null },
): boolean {
  return !!goal.targetDate && isPastYm(goal.targetDate) && !goal.completedAt && (goal.progressPercentage ?? 0) < 100
}

// The delete-goal warning, one sentence for both surfaces. delete_savings_goal only
// unlinks the holdings; saying the "linked investments" were deleted read as
// losing the money (#828).
export function deleteGoalWarning(goalName: string, isVi: boolean): string {
  return isVi
    ? `Mục tiêu "${goalName}" sẽ bị xoá vĩnh viễn. Tài sản trong mục tiêu được giữ lại và chuyển về “Chưa phân bổ”.`
    : `"${goalName}" will be permanently deleted. Its assets are kept and move to “Unallocated”.`
}

export interface GoalCalculator {
  remaining: number
  monthsLeft: number
  neededPerMonth: number
  minPerMonth: number
  monthsToGoal: number | null
  projectedDate: Date | null
  isOnTrack: boolean
  gap: number
}

// The "what will it take" projection shown under both goal-detail surfaces (#467).
// The two views parse their own input differently (mobile from a comma-formatted
// string, desktop from a plain number), so `monthlyInput` arrives already parsed;
// everything downstream — how much is left, the minimum per month to hit the
// deadline, when this pace reaches the goal, and whether it's on track — is shared.
// `monthsToGoal` is null when there's nothing to project (no input or goal met);
// the mobile view maps that to its 0-based `projectedMonths` at the call site.
export function computeGoalCalculator(
  goal: { targetAmount?: number | null; targetDate?: string | null; currentValue: number },
  monthlyInput: number,
  assumedMonths = ASSUMED_MONTHS,
): GoalCalculator {
  const remaining = Math.max(0, (goal.targetAmount ?? 0) - goal.currentValue)
  const monthsLeft = calcDeadlineMonths(goal.targetDate ?? null, assumedMonths)
  const neededPerMonth = remaining > 0 ? remaining / monthsLeft : 0
  // The amount offered as "minimum", rounded UP to 1,000₫. Rounding to the nearest
  // đồng could land just short of the target after the last month, so paying
  // exactly the suggested minimum was reported a month late (#816).
  const minPerMonth = perMonthVnd(neededPerMonth)
  const input = Math.max(0, monthlyInput || 0)
  const monthsToGoal = input > 0 && remaining > 0 ? Math.ceil(remaining / input) : null
  // Anchored to the FIRST of the month, because this date is only ever rendered as
  // a month and year. Adding months to today overflows whenever today's day doesn't
  // exist in the target month — 31 February rolls into March — and the user is then
  // told a month later than their pace actually reaches the goal. Only bites on the
  // 29th-31st, which is why it survived this long.
  // Counted forward from the *business* month, not the browser's local one (#591).
  const projectedDate = monthsToGoal != null
    ? (() => { const { year, month } = businessYearMonth(); return new Date(year, month - 1 + monthsToGoal, 1) })()
    : null
  const isOnTrack = input > 0 && input >= neededPerMonth
  const gap = Math.abs(neededPerMonth - input)
  return { remaining, monthsLeft, neededPerMonth, minPerMonth, monthsToGoal, projectedDate, isOnTrack, gap }
}
