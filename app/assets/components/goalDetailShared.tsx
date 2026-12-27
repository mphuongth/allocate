// Shared helpers for the goal-detail views (GoalDetailSheet on mobile,
// DesktopGoalDetail on desktop). Both render the same data with different
// chrome, so the icons, colours, deadline math and — most importantly — the
// investment-row valuation live here to stay in sync.

import { apiErrorText } from '@/lib/apiErrors'
import { useState, type CSSProperties } from 'react'
import { TrendingUp, Building, Coins, BarChart2, Target, RefreshCw, Plus } from 'lucide-react'
import { fmtCompact, fmtRate } from '@/lib/formatters'
import { fmtProgressPct } from '@/lib/goalProgress'
import { todayIso } from '@/lib/dates'
import { classifyAccumulatingTopUp } from '@/lib/accumulatingTopUp'
import DialogShell from '@/components/ui/DialogShell'
import PendingButton from '@/components/ui/PendingButton'
import SuccessorBookSheet, { type SuccessorTarget } from './SuccessorBookSheet'
import DecimalInput from '@/components/ui/DecimalInput'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { fmtTxDate } from '@/features/dashboard/transactionUtils'
import { fmtMaturity, type Maturity } from './goalDetailMaturity'
import type { InvRow } from '@/features/dashboard/contracts'
import DateInput from '@/components/ui/DateInput'
export type { InvRow, InvTranche } from '@/features/dashboard/contracts'

export const GD_COLORS: Record<string, string> = {
  fund: 'var(--c-accent-fund)',
  bank: 'var(--c-accent-bank)',
  gold: 'var(--c-fund-gold)',
  stock: 'var(--c-accent-stock)',
}

export interface CompositionSeg { label: string; value: number; color: string }



export function TypeIcon({ type, size = 16 }: { type: string; size?: number }) {
  if (type === 'fund') return <TrendingUp size={size} />
  if (type === 'bank') return <Building size={size} />
  if (type === 'gold') return <Coins size={size} />
  return <BarChart2 size={size} />
}

// The design's "unlink" glyph, used by the unassign-from-goal affordance.
export function UnlinkSvg({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      <path d="M2 2l20 20" />
    </svg>
  )
}

// iOS-style toggle, mirroring the redesign's Switch primitive.
function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const w = 42, h = 24, knob = h - 4
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid="affects-progress-switch"
      onClick={() => onChange(!checked)}
      style={{
        width: w, height: h, flexShrink: 0, padding: 2, border: 'none', borderRadius: 999,
        background: checked ? 'var(--c-btn-primary)' : 'var(--c-line-strong)',
        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', transition: 'background 180ms ease',
      }}
    >
      <span style={{
        width: knob, height: knob, borderRadius: 999, background: checked ? 'var(--c-btn-ink)' : '#fff',
        boxShadow: '0 1px 3px rgba(15,23,42,0.3)',
        transform: checked ? `translateX(${w - knob - 4}px)` : 'translateX(0)',
        transition: 'transform 180ms cubic-bezier(0.2,0.8,0.2,1)',
      }} />
    </button>
  )
}

// "Count toward goal progress" toggle + a live progress-impact preview, shown
// only when withdrawing from within a goal. Default ON: the withdrawal lowers
// the goal's tracked progress. OFF (affects_progress=false) is for rebalancing —
// the holding still leaves (net worth falls), but progress is held steady. It is
// NOT a within-goal transfer: proceeds route to Unallocated, so re-buying them
// into the same goal double-counts the bar (issue #342). The preview animates
// current% → resulting% so the consequence is visible before confirming.
export function AffectsProgressControl({
  checked, onChange, isVi, progressValue, targetAmount, withdrawnValue = 0,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  isVi: boolean
  /** The goal bar's numerator — currentValue with affects_progress=false
   *  withdrawals added back, i.e. what every other progress bar in the app
   *  divides by the target. Net worth would preview a percentage the goal card
   *  never shows, and a drop measured off the wrong baseline. */
  progressValue: number
  targetAmount: number | null
  withdrawnValue?: number
}) {
  const locale = isVi ? 'vi' : 'en'
  const t = isVi ? {
    label: 'Tính vào tiến độ mục tiêu',
    on: 'Khoản rút này sẽ làm giảm tiến độ của mục tiêu.',
    off: 'Tiến độ giữ nguyên — khoản tiền vẫn rời mục tiêu nhưng vẫn được tính vào tiến độ.',
    title: 'Tiến độ mục tiêu', unchanged: 'Giữ nguyên', offGoalValue: 'khỏi giá trị mục tiêu',
    redeposit: 'Sẽ gửi lại số tiền này vào mục tiêu (ví dụ tách thành sổ mới)? Hãy để BẬT — nếu tắt, tiến độ sẽ tính số tiền này 2 lần.',
  } : {
    label: 'Count toward goal progress',
    on: 'This withdrawal lowers your tracked progress for this goal.',
    off: 'Progress stays the same — the money still leaves, but it keeps counting toward this goal.',
    title: 'Goal progress', unchanged: 'Unchanged', offGoalValue: 'off goal value',
    redeposit: 'Will you re-deposit this money into the goal (for example, split into new deposits)? Keep this on — off, the progress counts the money twice.',
  }

  const hasTarget = targetAmount != null && targetAmount > 0
  const target = targetAmount ?? 0
  const curPct = hasTarget ? Math.min(100, Math.max(0, (progressValue / target) * 100)) : 0
  const afterVal = Math.max(0, progressValue - (withdrawnValue || 0))
  const afterPct = hasTarget ? Math.min(100, Math.max(0, (afterVal / target) * 100)) : 0
  const fillPct = checked ? afterPct : curPct
  const willDrop = checked && (curPct - afterPct) > 0.05
  const drop = Math.min(progressValue, withdrawnValue || 0)

  return (
    <div data-testid="affects-progress-control" style={{ border: '1px solid var(--c-line)', borderRadius: 12, overflow: 'hidden', background: 'var(--c-card)' }}>
      {/* Toggle row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px' }}>
        <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--c-navy-tint)', color: 'var(--c-navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Target size={16} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{t.label}</div>
          <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.45 }}>{checked ? t.on : t.off}</div>
        </div>
        <Switch checked={checked} onChange={onChange} />
      </div>

      {/* OFF + re-depositing into the same goal counts the money twice (#342):
          the add-back keeps the old holding on the bar, the new one adds it again. */}
      {!checked && (
        <div data-testid="affects-progress-warning" style={{ borderTop: '1px solid var(--c-line)', padding: '9px 14px', fontSize: 11, lineHeight: 1.45, color: 'var(--c-warn)', background: 'var(--c-warn-tint)' }}>
          {t.redeposit}
        </div>
      )}

      {/* Live progress-impact preview */}
      {hasTarget && (
        <div style={{ borderTop: '1px solid var(--c-line)', background: 'var(--c-card-2)', padding: '10px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>{t.title}</span>
            <span style={{ fontSize: 11, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ color: 'var(--c-ink)' }}>{fmtProgressPct(curPct, isVi)}</span>
              {willDrop && (<>
                <span style={{ color: 'var(--c-muted)' }}>→</span>
                <span style={{ color: afterPct >= 100 ? 'var(--c-pos)' : 'var(--c-neg)' }}>{fmtProgressPct(afterPct, isVi)}</span>
              </>)}
              {!checked && <span style={{ color: 'var(--c-muted)', fontWeight: 500 }}>· {t.unchanged}</span>}
            </span>
          </div>
          <div style={{ position: 'relative', height: 8, marginTop: 8, borderRadius: 999, background: 'var(--c-card)', border: '1px solid var(--c-line)', overflow: 'hidden' }}>
            {/* Faded slice being relinquished, shown only when progress drops */}
            <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${curPct}%`, background: willDrop ? 'var(--c-neg-tint)' : 'transparent' }} />
            {/* Solid resulting progress */}
            <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${fillPct}%`, background: fillPct >= 100 ? 'var(--c-pos)' : 'var(--c-progress)', borderRadius: 999, transition: 'width 320ms ease' }} />
          </div>
          {willDrop && (
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 6 }}>−{fmtCompact(drop, locale)} {t.offGoalValue}</div>
          )}
        </div>
      )}
    </div>
  )
}

// "Overdue" pill for a goal whose deadline passed before it was reached (#825).
// The caller decides when, through isGoalOverdue.
export function OverdueBadge({ isVi, style }: { isVi: boolean; style?: CSSProperties }) {
  return (
    <span data-testid="goal-overdue-badge" style={{
      display: 'inline-flex', alignItems: 'center', flexShrink: 0,
      fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 999,
      background: 'var(--c-warn-tint)', color: 'var(--c-warn)', ...style,
    }}>
      {isVi ? 'Quá hạn' : 'Overdue'}
    </span>
  )
}

// On a card that shows both the value and the bar, an affects_progress=false
// withdrawal makes the bar read fuller than the value — this caption reconciles
// them by naming the credited-but-withdrawn amount (lib/withdrawalProgress
// progressCredit). Renders nothing when they agree.
//
// Honest-copy note (mirrors AffectsProgressControl): the money was withdrawn and
// is NOT still held — it just still counts toward the goal. The wording says so
// rather than implying a transfer.

export function ProgressCreditNote({ amount, isVi, style }: { amount: number; isVi: boolean; style?: CSSProperties }) {
  const locale = isVi ? 'vi' : 'en'
  if (!(amount > 0)) return null
  const text = isVi
    ? `Gồm ${fmtCompact(amount, locale)} đã rút nhưng vẫn tính vào mục tiêu`
    : `Includes ${fmtCompact(amount, locale)} withdrawn that still counts toward this goal`
  return (
    <p data-testid="progress-credit-note" style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4, margin: 0, ...style }}>
      {text}
    </p>
  )
}

/** A goal past its target: the bar stops at 100%, this says by how much it went over. */
export function GoalExcessNote({ amount, isVi, style }: { amount: number; isVi: boolean; style?: CSSProperties }) {
  if (!(amount > 0)) return null
  const money = fmtCompact(amount, isVi ? 'vi' : 'en')
  return (
    <p data-testid="goal-excess" style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-pos)', lineHeight: 1.4, margin: 0, ...style }}>
      {isVi ? `Vượt mục tiêu ${money}` : `${money} over target`}
    </p>
  )
}

// Calculator counterpart to ProgressCreditNote. The savings calculator's "still
// needed" runs off net worth (you have to gather money you actually hold), while
// the bar runs off progressValue. So the bar can read "complete" while the
// calculator still shows a shortfall — this note explains that the shortfall
// reflects the already-withdrawn amount the progress bar still counts. Renders
// nothing when the two axes agree.
export function ProgressGatherNote({ amount, isVi, style }: { amount: number; isVi: boolean; style?: CSSProperties }) {
  const locale = isVi ? 'vi' : 'en'
  if (!(amount > 0)) return null
  const text = isVi
    ? `Tiến độ đã gồm ${fmtCompact(amount, locale)} bạn đã rút; ước tính này tính trên tiền đang giữ nên vẫn còn thiếu.`
    : `Progress counts ${fmtCompact(amount, locale)} you withdrew; this estimate is based on what you still hold, so a gap remains.`
  return (
    <p data-testid="progress-gather-note" style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4, margin: 0, ...style }}>
      {text}
    </p>
  )
}

// Minimal shape buildInvRows needs — both views' richer InvestmentTx types
// are structurally assignable to this.
export interface GoalDetailTx {
  transaction_id: string
  transaction_type: string
  asset_type: string
  fund_id: string | null
  parent_transaction_id: string | null
  investment_date: string
  amount_vnd: number
  units: number | null
  interest_rate: number | null
  expiry_date?: string | null
  notes: string | null
  principal_withdrawn: number | null
  units_withdrawn: number | null
  // Set on a renewal history snapshot (a closed past cycle) — excluded from
  // active holdings and every valuation. null/undefined for live rows.
  renewed_from_transaction_id?: string | null
  // Realized interest the user recorded for a closed cycle (snapshot rows only).
  // null = not recorded for that cycle (don't treat as 0).
  interest_earned_vnd?: number | null
  // Accumulating book grouping: set on every tranche of a book (anchor row's =
  // its own transaction_id). null/undefined for term / one-off holdings.
  deposit_group_id?: string | null
  // Structured bank reference (FK to banks.code); null until the user sets it.
  bank_code?: string | null
  // Currency (default 'VND') + collateral flag for the merge eligibility rules.
  // null/false on legacy deposits.
  currency?: string | null
  is_pledged?: boolean | null
  top_up_lock_days?: number | null
  // The book this one is planned to be folded into at maturity (#638).
  successor_deposit_tx_id?: string | null
  target_fund_id?: string | null
  // ...and, on the tranche a completed merge credited, the book its cash came
  // from. Historical fact: the source is dissolved by then.
  merged_from_book_id?: string | null
  // Set on the rows the recurring-contributions endpoint synthesizes for a
  // goal's recurring savings. They have no investment_transactions row behind
  // them — `transaction_id` is a `recurring:<savingId>:<date>` label, not an id
  // anything may be posted against (#640).
  plan_month?: string | null
  is_recurring?: boolean
  /** Its recurring_opening_balances row, which can be taken out. */
  opening_balance_id?: string | null
  // The name of the row parent_transaction_id points at — the deposit a
  // withdrawal drew from. Attached by the API for withdrawal rows (#713).
  parentNotes?: string | null
}

// Roll up a deposit's renewal history from the snapshot rows that point at it.
// Returns null when it has never been renewed. `complete` is false when any
// cycle's interest wasn't recorded (null), so callers can show a "≥" rather than
// silently understating the total.
//
// COUPLING: this matches snapshots by `renewed_from_transaction_id === activeTxId`,
// which is correct only because renewal overwrites the deposit IN PLACE (the
// active row keeps its id across cycles — see the /renew route). If renewal ever
// switches to a new-row-per-cycle model, the snapshots would point at differing
// ids and this lookup would silently miss earlier cycles — revisit it then.
export interface RenewalSummary { count: number; totalInterestVnd: number; complete: boolean }


// Bank-deposit info strip shown in the investment Options modal: interest rate,
// maturity date and time-left. Renders nothing for non-bank holdings or when
// there's no info to show (issue #263). Shared so desktop + mobile stay in sync.
export function BankInfoStrip({ inv, isVi }: { inv: InvRow; isVi: boolean }) {
  const locale = isVi ? 'vi' : 'en'
  if (inv.type !== 'bank') return null
  // An accumulating book shows the amount-weighted "Avg rate" + total accumulated
  // and its top-up history, instead of a single rate + time-left.
  const acc = inv.tranches && inv.tranches.length > 0 ? inv.tranches : null
  const m = fmtMaturity(inv.expiryDate, isVi)
  const cells: { l: string; v: string; tone?: Maturity['tone'] }[] = []
  if (inv.interestRate != null) {
    const rate = Math.round(inv.interestRate * 10) / 10
    cells.push({ l: acc ? (isVi ? 'Lãi suất TB' : 'Avg rate') : (isVi ? 'Lãi suất' : 'Interest rate'), v: fmtRate(rate, isVi) })
  }
  if (m) {
    cells.push({ l: isVi ? 'Ngày đáo hạn' : 'Maturity', v: m.formatted })
    if (!acc) cells.push({ l: isVi ? 'Còn lại' : 'Time left', v: m.relative, tone: m.tone })
  }
  if (acc) cells.push({ l: isVi ? 'Tổng tích luỹ' : 'Accumulated', v: fmtCompact(inv.principal ?? 0, locale) })
  if (!cells.length && !acc) return null

  return (
    <>
      {cells.length > 0 && (
        <div data-testid="bank-info-strip" style={{ display: 'grid', gridTemplateColumns: `repeat(${cells.length}, 1fr)`, gap: 1, background: 'var(--c-line)', borderRadius: 10, overflow: 'hidden', marginBottom: 4 }}>
          {cells.map((c, i) => {
            const color = c.tone === 'neg' ? 'var(--c-neg)' : c.tone === 'warn' ? 'var(--c-warn)' : c.tone === 'pos' ? 'var(--c-pos)' : 'var(--c-ink)'
            return (
              <div key={i} style={{ background: 'var(--c-card)', padding: '8px 10px' }}>
                <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{c.l}</div>
                <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2, color, fontVariantNumeric: 'tabular-nums' }}>{c.v}</div>
              </div>
            )
          })}
        </div>
      )}
      {acc && (
        <div data-testid="tranche-history" style={{ marginBottom: 4 }}>
          <div style={{ fontSize: 11, color: 'var(--c-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600, margin: '2px 2px 4px' }}>
            {isVi ? 'Lịch sử nạp' : 'Top-up history'}
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            {acc.map((tr) => (
              <div key={tr.id} data-testid="tranche-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, padding: '6px 10px', background: 'var(--c-card-2)', borderRadius: 8 }}>
                <span style={{ color: 'var(--c-muted)', display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                  {fmtTxDate(tr.date, isVi ? 'vi' : 'en')}
                  {/* Where an unexplained jump came from: the source book is
                      dissolved by now, so this line is the only trace of it. */}
                  {tr.mergedFrom && (
                    <span data-testid="tranche-merged-from" style={{ fontSize: 11, color: 'var(--c-navy)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isVi ? `Gộp từ ${tr.mergedFrom}` : `Merged from ${tr.mergedFrom}`}
                    </span>
                  )}
                </span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmtCompact(tr.amount, locale)}</span>
                  {tr.rate != null && <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>{fmtRate(tr.rate, isVi)}</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// Self-contained "Top up" control for an accumulating book: a button that opens
// a small modal to add a tranche (amount + this slice's rate + date). Posts a new
// investment_transactions row linked to the book via tops_up_deposit_id; the
// route inherits the book's goal + maturity. Renders nothing for non-books.
// The visible title is the dialog's accessible name, so the two cannot drift.
const TOP_UP_TITLE_ID = 'top-up-title'

export function TopUpControl({ inv, isVi, onDone }: { inv: InvRow; isVi: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [rate, setRate] = useState(inv.interestRate != null ? String(Math.round(inv.interestRate * 10) / 10) : '')
  const [date, setDate] = useState(() => todayIso())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [successor, setSuccessor] = useState<SuccessorTarget | null>(null)
  if (!inv.depositGroupId) return null

  // A book that has handed over is done taking money: its contributions go to
  // the successor now, and what is left here is folded in at maturity (#638).
  if (inv.successorDepositTxId) {
    // The database will not close a promised book — losing the plan at maturity
    // is the failure the link exists to prevent — so the promise has to be
    // withdrawable on purpose, or the deposit could never be closed at all.
    return (
      <div data-testid="successor-planned" style={{ margin: '0 0 4px', padding: '9px 10px', borderRadius: 10, background: 'var(--c-canvas)', border: '1px solid var(--c-line)', color: 'var(--c-muted)', fontSize: 12, lineHeight: 1.45 }}>
        {inv.successorName
          ? (isVi ? `Sẽ gộp vào “${inv.successorName}” khi đáo hạn.` : `Will merge into “${inv.successorName}” at maturity.`)
          : (isVi ? 'Sẽ gộp vào sổ kế nhiệm khi đáo hạn.' : 'Will merge into its successor book at maturity.')}
        <PendingButton
          data-testid="cancel-successor-btn"
          pending={saving}
          pendingLabel={isVi ? 'Đang huỷ…' : 'Cancelling…'}
          loaderVariant="muted"
          loaderSize={12}
          onClick={async () => {
            setSaving(true)
            try {
              const res = await fetch(`/api/v1/investment-transactions/${inv.id}/successor`, { method: 'DELETE' })
              if (res.ok) onDone()
            } finally { setSaving(false) }
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 6, padding: 0, border: 'none', background: 'none', color: 'var(--c-navy)', fontSize: 12, fontWeight: 600, cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>
          {isVi ? 'Huỷ bàn giao' : 'Cancel the handover'}
        </PendingButton>
      </div>
    )
  }

  // Eligibility follows the date the user is recording, not today's date: a
  // legitimate historical top-up can predate the book's lock window.
  const eligibility = classifyAccumulatingTopUp({ topUpDate: date, expiryDate: inv.expiryDate, lockDays: inv.topUpLockDays ?? null })
  const lockMessage = eligibility.status === 'locked-near-maturity'
    ? (isVi ? `Sổ không nhận nạp thêm trong ${eligibility.lockDays} ngày trước đáo hạn (còn ${eligibility.daysRemaining} ngày).` : `This deposit stops accepting top-ups ${eligibility.lockDays} days before maturity (${eligibility.daysRemaining} days remain).`)
    : eligibility.status === 'matured'
      ? (isVi ? 'Sổ đã đến ngày đáo hạn nên không thể nạp thêm.' : 'This deposit has reached maturity and cannot accept another top-up.')
      : null

  const amt = Number(amount)
  async function submit() {
    if (!(amt > 0)) { setError(isVi ? 'Cần nhập số tiền' : 'Amount is required'); return }
    setSaving(true); setError('')
    try {
      const res = await fetch('/api/v1/investment-transactions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tops_up_deposit_id: inv.id, asset_type: 'bank', investment_date: date, amount_vnd: Math.round(amt), interest_rate: rate ? Number(rate) : null }),
      })
      if (!res.ok) { const d = await res.json().catch(() => ({})); setError(apiErrorText(d.error, isVi) ?? (isVi ? 'Lỗi' : 'Error')); setSaving(false); return }
      setOpen(false); setAmount(''); onDone()
    } catch { setError(isVi ? 'Lỗi kết nối' : 'Connection error') } finally { setSaving(false) }
  }

  const field: CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: 16, fontWeight: 600, background: 'var(--c-field)', border: '1px solid var(--c-field-line)', borderRadius: 10, color: 'var(--c-ink)', outline: 'none', fontVariantNumeric: 'tabular-nums' }
  const lbl: CSSProperties = { fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6, display: 'block' }

  return (
    <>
      <button type="button" data-testid="top-up-btn" onClick={() => { setDate(todayIso()); setOpen(true) }}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--c-line)', background: 'var(--c-card)', color: 'var(--c-navy)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 4 }}>
        <Plus size={14} strokeWidth={2.4} />{isVi ? 'Nạp thêm' : 'Top up'}
      </button>
      {open && (
        <DialogShell
          onClose={() => { if (!saving) setOpen(false) }}
          dismissOnClickAway={!saving}
          labelledBy={TOP_UP_TITLE_ID}
          overlayStyle={{ zIndex: 320, padding: 24 }}
          panelStyle={{ width: 380, maxWidth: '100%', background: 'var(--c-card)', borderRadius: 14, padding: 20, display: 'grid', gap: 12, boxShadow: '0 20px 50px rgba(15,23,42,0.25)' }}
          panelProps={{ 'data-testid': 'top-up-modal' }}
        >
            <div id={TOP_UP_TITLE_ID} style={{ fontSize: 15, fontWeight: 700 }}>{isVi ? 'Nạp thêm vào sổ' : 'Top up deposit'}</div>
            <div>
              <label style={lbl}>{isVi ? 'Số tiền nạp (₫)' : 'Top-up amount (₫)'}</label>
              <input aria-label={isVi ? 'Số tiền nạp (₫)' : 'Top-up amount (₫)'} data-testid="top-up-amount" type="text" inputMode="numeric" value={formatIntVN(amount)} onChange={(e) => setAmount(parseIntVN(e.target.value))} placeholder="2.000.000" style={field} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
              <div>
                <label style={lbl}>{isVi ? 'Lãi suất lần này' : 'Rate this top-up'}</label>
                <DecimalInput aria-label={isVi ? 'Lãi suất lần này' : 'Rate this top-up'} data-testid="top-up-rate" rate value={rate} onChange={setRate} placeholder="3,5" style={field} />
              </div>
              <div>
                <label style={lbl}>{isVi ? 'Ngày nạp' : 'Date'}</label>
                <DateInput aria-label={isVi ? 'Ngày nạp' : 'Date'} type="date" value={date} onChange={(e) => setDate(e.target.value)} style={field} />
              </div>
            </div>
            {lockMessage && <p data-testid="top-up-locked" style={{ margin: 0, padding: '9px 10px', borderRadius: 10, background: 'var(--c-warn-tint)', color: 'var(--c-warn)', fontSize: 12, lineHeight: 1.45 }}>{lockMessage}</p>}
            {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{error}</p>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => setOpen(false)} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid var(--c-line)', background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>{isVi ? 'Huỷ' : 'Cancel'}</button>
              {/* A book the bank has closed to top-ups has one way forward: the
                  next book. The amount and date the user already typed carry
                  straight into it (#638). */}
              {eligibility.status !== 'allowed' ? (
                <button type="button" data-testid="open-successor-btn" disabled={!(amt > 0)}
                  onClick={() => setSuccessor({ bookId: inv.id, bookName: inv.name, amount: Math.round(amt), date, rate: inv.interestRate ?? null, lockDays: inv.topUpLockDays ?? null, sourceExpiry: inv.expiryDate ?? null })}
                  style={{ flex: 2, padding: '10px 0', borderRadius: 10, border: 'none', background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: amt > 0 ? 1 : 0.6 }}>
                  {isVi ? 'Mở sổ kế nhiệm' : 'Open successor book'}
                </button>
              ) : (
              // Not dimmed while saving: the button keeps its filled navy so the
              // loader stays legible and it reads as "processing", not disabled.
              <PendingButton
                pending={saving}
                pendingLabel={isVi ? 'Đang xử lý...' : 'Processing...'}
                data-testid="top-up-submit"
                onClick={submit}
                disabled={!(amt > 0) || eligibility.status !== 'allowed'}
                style={{ flex: 2, padding: '10px 0', borderRadius: 10, border: 'none', background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600, cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit', opacity: !(amt > 0) || eligibility.status !== 'allowed' ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              >
                {isVi ? 'Nạp thêm' : 'Top up'}
              </PendingButton>
              )}
            </div>
        </DialogShell>
      )}
      <SuccessorBookSheet target={successor} isVi={isVi} onClose={() => setSuccessor(null)} onDone={() => { setOpen(false); setAmount(''); onDone() }} />
    </>
  )
}

// "Renewed N× · total interest received X" line for a deposit that has renewal
// history. Shown in the holding Options modal (mobile + desktop). When a cycle's
// interest wasn't recorded the total is prefixed with ≥ rather than understated;
// the interest clause is dropped entirely when nothing is recorded.
export function RenewalSummaryLine({ summary, isVi }: { summary: RenewalSummary | null; isVi: boolean }) {
  const locale = isVi ? 'vi' : 'en'
  if (!summary) return null
  const count = isVi ? `Đã tái tục ${summary.count} lần` : `Renewed ${summary.count}×`
  let interest = ''
  if (summary.totalInterestVnd > 0) {
    const v = `${summary.complete ? '' : '≥ '}${fmtCompact(summary.totalInterestVnd, locale)}`
    interest = isVi ? ` · tổng lãi đã nhận ${v}` : ` · total interest ${v}`
  }
  return (
    <div data-testid="renewal-summary" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: 'var(--c-card-2)', borderRadius: 10, fontSize: 12, color: 'var(--c-muted)', marginBottom: 4 }}>
      <RefreshCw size={13} style={{ flexShrink: 0 }} />
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{count}{interest}</span>
    </div>
  )
}
