import { ArrowUpDown, Check, PiggyBank, Plus, RefreshCw, X } from 'lucide-react'
import { decimalMark, fmt } from '@/lib/formatters'
import { contributionProgress, type GoalItem } from '@/lib/planning'
import { contributionLabel } from '@/features/planning/planModel'
import { EditIcon } from './planningIcons'

// What a goal's line offers, once for the desktop table and the phone's cards:
// the two draw their own buttons and menus, but must not disagree on what a line
// in a given state can do.

export interface GoalItemHandlers {
  onSkip: () => void; onRestore: () => void; onOverride: () => void; onEdit: () => void
  onRecordBuy: () => void; onRecordDeposit: () => void
  /** Record more money for a line that already has some this month. */
  onTopUp: () => void
  onDcaSkip: () => void; onDcaRestore: () => void
  // Park this month's DCA in a term deposit / undo that (delete the deposit).
  onDcaPark: () => void; onDcaUnpark: () => void
}

export interface GoalMenuEntry { key: string; icon: React.ReactNode; label: string; run: () => void; danger?: boolean }

export function goalItemMenu(item: GoalItem, h: GoalItemHandlers, isVI: boolean): GoalMenuEntry[] {
  const topUp = { key: 'topup', icon: <Plus size={13} />, label: topUpLabel(isVI), run: h.onTopUp }
  const adjust = { key: 'adjust', icon: <ArrowUpDown size={13} />, label: adjustLabel(isVI), run: h.onOverride }
  const restoreAmount = item.overridden
    ? [{ key: 'restore', icon: <RefreshCw size={13} />, label: isVI ? 'Khôi phục mặc định' : 'Restore default', run: h.onRestore }]
    : []
  const started = (item.contributed ?? 0) > 0

  if (item.isRecurring) {
    if (item.skipped) return [{ key: 'include', icon: <Check size={13} />, label: isVI ? 'Bao gồm tháng này' : 'Include this month', run: h.onRestore }]
    const edit = { key: 'edit', icon: <EditIcon size={13} />, label: isVI ? 'Sửa kế hoạch định kỳ' : 'Edit recurring plan', run: h.onEdit }
    if (started) return [topUp, adjust, edit, ...restoreAmount]
    return [
      { key: 'record', icon: <Plus size={13} />, label: isVI ? 'Ghi nhận đã gửi tháng này' : 'Record deposit this month', run: h.onRecordDeposit },
      adjust, edit, ...restoreAmount,
      { key: 'skip', icon: <X size={13} />, label: isVI ? 'Bỏ qua tháng này' : 'Skip this month', run: h.onSkip, danger: true },
    ]
  }
  if (!item.isFundDca) return []
  if (item.parkedIn) return [{ key: 'unpark', icon: <X size={13} />, label: isVI ? 'Huỷ gửi tiết kiệm (xoá sổ)' : 'Undo — delete the deposit', run: h.onDcaUnpark, danger: true }]
  if (item.skipped) return []
  if (started) return [topUp, adjust, ...restoreAmount]
  return [
    { key: 'record', icon: <Plus size={13} />, label: isVI ? 'Ghi nhận mua tháng này' : 'Record buy this month', run: h.onRecordBuy },
    adjust, ...restoreAmount,
    { key: 'park', icon: <PiggyBank size={13} />, label: isVI ? 'Gửi tiết kiệm thay' : 'Park in a deposit instead', run: h.onDcaPark },
    { key: 'skip', icon: <X size={13} />, label: isVI ? 'Bỏ qua tháng này' : 'Skip this month', run: h.onDcaSkip, danger: true },
  ]
}

/** Below its button, or as low as still fits above `inset` (the phone's tab bar). */
export function menuTop(button: DOMRect, entries: number, inset = 8): number {
  return Math.max(8, Math.min(button.bottom + 4, window.innerHeight - inset - entries * 42))
}

const topUpLabel = (isVI: boolean) => (isVI ? 'Ghi nhận khoản góp bổ sung' : 'Record another contribution')
const adjustLabel = (isVI: boolean) => (isVI ? 'Điều chỉnh kế hoạch tháng này' : "Change this month's amount")

/**
 * How far a line that has money in it has come: planned, in, and still missing
 * (or in beyond the plan). Nothing before the first contribution — the line's
 * own amount already is the plan.
 */
export function PlanLineProgress({ item, isVI, onTopUp, onOverride }: {
  item: GoalItem; isVI: boolean; onTopUp: () => void; onOverride: () => void
}) {
  const contributed = item.contributed ?? 0
  if (item.skipped || item.parkedIn || contributed <= 0) return null
  const { status, remaining, over, pct } = contributionProgress(item.amount, contributed)
  const facts = [
    { l: isVI ? 'Dự kiến' : 'Planned', v: item.amount, c: 'var(--c-ink)' },
    { l: isVI ? 'Đã góp' : 'In', v: contributed, c: 'var(--c-pos)' },
    ...(status === 'partial' ? [{ l: isVI ? 'Còn thiếu' : 'Still to go', v: remaining, c: 'var(--c-warn)' }] : []),
    ...(status === 'over' ? [{ l: isVI ? 'Vượt kế hoạch' : 'Beyond the plan', v: over, c: 'var(--c-navy)' }] : []),
  ]
  const partial = status === 'partial'
  return (
    <div data-testid="plan-line-progress" data-status={status} style={{ display: 'grid', gap: 6, margin: '6px 0 4px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px', fontSize: 11, color: 'var(--c-muted)' }}>
        <span style={{ padding: '1px 7px', borderRadius: 999, fontWeight: 600, whiteSpace: 'nowrap', color: partial ? 'var(--c-warn)' : status === 'over' ? 'var(--c-navy)' : 'var(--c-pos)', background: partial ? 'var(--c-warn-tint)' : status === 'over' ? 'var(--c-navy-tint)' : 'var(--c-pos-tint)' }}>
          {contributionLabel(status, isVI)}
        </span>
        {facts.map((f) => (
          <span key={f.l} style={{ whiteSpace: 'nowrap' }}>
            {f.l}{' '}<strong style={{ color: f.c, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(f.v)}</strong>
          </span>
        ))}
      </div>
      {partial && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div role="progressbar" aria-label={item.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
              style={{ flex: 1, maxWidth: 220, height: 5, borderRadius: 999, background: 'var(--c-line)', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: 'var(--c-btn-primary)' }} />
            </div>
            <span style={{ fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>{decimalMark(`${Math.min(99.9, Math.round(pct * 10) / 10)}%`, isVI)}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 8px' }}>
            <button onClick={onTopUp} style={{ minHeight: 36, padding: '6px 12px', fontSize: 12, fontWeight: 600, color: 'var(--c-pos)', background: 'var(--c-pos-tint)', border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit' }}>
              {topUpLabel(isVI)}
            </button>
            <button onClick={onOverride} style={{ minHeight: 36, padding: '6px 8px', fontSize: 12, fontWeight: 500, color: 'var(--c-navy)', background: 'transparent', border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit' }}>
              {adjustLabel(isVI)}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** What the menu button of a line in a goal is called. */
export function goalRowActionsLabel(item: GoalItem, isVI: boolean): string {
  if (item.isRecurring) return isVI ? 'Tùy chọn khoản tiết kiệm' : 'Saving actions'
  if (item.parkedIn) return isVI ? 'Tùy chọn khoản góp đã gửi tiết kiệm' : 'Parked DCA actions'
  return isVI ? 'Tùy chọn khoản góp quỹ' : 'DCA actions'
}
