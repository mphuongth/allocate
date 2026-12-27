'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, Edit2, Plus, Trash2, Calendar, X } from 'lucide-react'
import { iconHit } from './iconHit'
import { toast } from 'sonner'
import { decimalMark, fmt } from '@/lib/formatters'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import PendingButton from '@/components/ui/PendingButton'
import { STATUS_COLOR, BAR_COLOR_DETAIL, COVERAGE_OPTIONS, insurancePaidLabel, insurancePaidState, insuranceShort, insuranceStatusLabel, formatInsuranceDueDate, insuranceDueColor, relationshipLabel } from './insuranceShared'
import type { InsuranceData } from '@/features/dashboard/contracts'
import LogInsurancePaymentModal from './LogInsurancePaymentModal'
import { PendingMonthRows, RecordedRow, type HistoryEntry } from './InsuranceHistoryRows'
import type { InsurancePendingMonth } from '@/lib/finance'
import { TxRowsSkeleton } from './Skeletons'
import LoadError from './LoadError'
import { clickAway } from '@/components/ui/clickAway'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import DateInput from '@/components/ui/DateInput'

interface Props {
  ins: InsuranceData
  locale: string
  onClose: () => void
  onChanged?: () => void
}

function initialsFor(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '·'
}

export default function DesktopInsuranceDetail({ ins, locale, onClose, onChanged }: Props) {
  const isVi = locale === 'vi'
  const progress = Math.min(ins.savingsProgressPercentage, 100)
  // A settled premium shows which period it was, and the reserve below is for the
  // next one (insurancePaidState).
  const { paid, showsPaid, paidPeriod, effectiveStatus } = insurancePaidState(ins)
  const barColor = BAR_COLOR_DETAIL[effectiveStatus] ?? 'var(--c-warn)'
  const dotColor = STATUS_COLOR[effectiveStatus] ?? 'var(--c-muted)'
  // The due date the status is judged against; the stored date for a cached
  // payload predating dueDate. Shown read-only, not only inside the edit form.
  const due = ins.dueDate ?? ins.nextPaymentDate ?? null

  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(ins.insuranceName)
  const [editCoverage, setEditCoverage] = useState(ins.coverageType ?? 'Self')
  const [editPremium, setEditPremium] = useState<number>(ins.annualPremium)
  const [editDate, setEditDate] = useState(ins.nextPaymentDate ?? '')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [showLogPayment, setShowLogPayment] = useState(false)
  // When true the payment modal settles the premium (mark-paid); otherwise it
  // logs a savings contribution.
  const [settleMode, setSettleMode] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // Per-row reversal of a logged payment.
  const [deleteEntryId, setDeleteEntryId] = useState<string | null>(null)
  const [deletingEntry, setDeletingEntry] = useState(false)
  const [undoingPaid, setUndoingPaid] = useState(false)
  const deleteRef = useRef<HTMLDivElement>(null)
  useDialogA11y(deleteRef, showDeleteConfirm, () => { if (!deleting) setShowDeleteConfirm(false) })
  const deleteEntryRef = useRef<HTMLDivElement>(null)
  useDialogA11y(deleteEntryRef, deleteEntryId !== null, () => { if (!deletingEntry) setDeleteEntryId(null) })

  const [history, setHistory] = useState<HistoryEntry[] | null>(null)
  // What funded premiums already paid, and planned months nobody has confirmed.
  const [past, setPast] = useState<HistoryEntry[]>([])
  // Days a premium was paid, newest first.
  const [payments, setPayments] = useState<{ date: string; period: string | null }[]>([])
  const [pendingMonths, setPendingMonths] = useState<InsurancePendingMonth[]>([])
  const [confirming, setConfirming] = useState<string[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState(false)

  // Sync edit form when target member changes
  useEffect(() => {
    setEditing(false)
    setEditName(ins.insuranceName)
    setEditCoverage(ins.coverageType ?? 'Self')
    setEditPremium(ins.annualPremium)
    setEditDate(ins.nextPaymentDate ?? '')
    setEditError(null)
  }, [ins.insuranceId, ins.insuranceName, ins.coverageType, ins.annualPremium, ins.nextPaymentDate])

  // A failed history fetch shows a retry state — never "No payments yet", which
  // would falsely imply a paying member never paid on a transient error.
  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    setHistoryError(false)
    try {
      const res = await fetch(`/api/v1/insurance-members/${ins.insuranceId}/savings`)
      if (res.ok) {
        const j = await res.json()
        setHistory(j.entries ?? [])
        setPast(j.past ?? [])
        setPayments(j.payments ?? [])
        setPendingMonths(j.pending ?? [])
      } else {
        setHistoryError(true)
      }
    } catch {
      setHistoryError(true)
    } finally {
      setHistoryLoading(false)
    }
  }, [ins.insuranceId])

  useEffect(() => { loadHistory() }, [loadHistory])

  // Two independent actions:
  // - "Annual premium paid" (shown until the year's premium is settled) → confirm the
  //   transfer to the insurer → "Paid for {year}" + advance the renewal.
  // - "Set aside more" (always shown) → record a contribution toward the premium
  //   (nothing counts as saved until it is recorded, #845). Never renews.
  // Paid, with the next due date still far off: paying again is a premium paid
  // early, offered quietly so it is not taken for one still owed.
  const paysEarly = showsPaid
  const nextPeriod = due ? formatInsuranceDueDate(due) : null
  const short = insuranceShort(ins.annualPremium, ins.amountSaved)
  const markPaidLabel = paysEarly && nextPeriod
    ? (isVi ? `Đóng sớm phí kỳ ${nextPeriod}` : `Pay the ${nextPeriod} premium early`)
    : (isVi ? 'Đã đóng phí năm' : 'Annual premium paid')

  function handleMarkPaid() {
    setSettleMode(true)
    setShowLogPayment(true)
  }

  function handleLogPayment() {
    setSettleMode(false)
    setShowLogPayment(true)
  }

  async function handleSaveEdit() {
    if (!editName.trim() || editPremium <= 0) return
    setSaving(true)
    setEditError(null)
    try {
      const res = await fetch(`/api/v1/insurance-members/${ins.insuranceId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          member_name: editName.trim(),
          relationship: editCoverage,
          annual_payment_vnd: editPremium,
          payment_date: editDate || null,
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j?.error || (isVi ? 'Không thể cập nhật' : 'Update failed'))
      }
      setEditing(false)
      onChanged?.()
    } catch (e) {
      setEditError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const res = await fetch(`/api/v1/insurance-members/${ins.insuranceId}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('delete failed')
      setShowDeleteConfirm(false)
      onChanged?.()
      onClose()
    } catch {
      // Keep the confirm dialog open so the user can retry; don't claim success.
      toast.error(isVi ? 'Không thể xoá thành viên' : "Couldn't remove member")
    } finally {
      setDeleting(false)
    }
  }

  async function handleDeleteSavings() {
    if (!deleteEntryId) return
    setDeletingEntry(true)
    try {
      const res = await fetch(`/api/v1/insurance-savings/${deleteEntryId}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('delete failed')
      setDeleteEntryId(null)
      await loadHistory()
      // Refresh the dashboard so the member's Saved progress drops to match.
      onChanged?.()
    } catch {
      toast.error(isVi ? 'Không thể xoá khoản đã ghi nhận' : "Couldn't delete the logged payment")
    } finally {
      setDeletingEntry(false)
    }
  }

  async function handleConfirmMonths(months: InsurancePendingMonth[]) {
    setConfirming(months.map((m) => m.month))
    let recorded = 0
    try {
      for (const m of months) {
        const res = await fetch('/api/v1/insurance-savings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ insurance_member_id: ins.insuranceId, amount_saved_vnd: m.amount, saved_date: `${m.month}-01` }),
        })
        if (!res.ok) throw new Error('confirm failed')
        recorded++
      }
    } catch {
      toast.error(isVi ? 'Chưa ghi nhận được, vui lòng thử lại' : "Couldn't record it — please try again")
    }
    // Read back before the buttons work again, also after a failure part-way: a
    // month already recorded must be gone from the list, or it is recorded twice.
    await loadHistory()
    setConfirming([])
    if (recorded > 0) onChanged?.()
  }

  async function handleUndoMarkPaid() {
    setUndoingPaid(true)
    try {
      const res = await fetch(`/api/v1/insurance-members/${ins.insuranceId}/mark-paid/undo`, { method: 'POST' })
      if (!res.ok) throw new Error('undo failed')
      // Reverts the settlement: due date rolls back and the member leaves the
      // paid state. Refresh the dashboard so the panel re-renders from fresh data,
      // and the history, which goes back to the reopened cycle's.
      onChanged?.()
      loadHistory()
    } catch {
      toast.error(isVi ? 'Không thể hoàn tác' : "Couldn't undo the payment")
    } finally {
      setUndoingPaid(false)
    }
  }

  const openPending = pendingMonths.filter((m) => !m.closed)
  const closedPending = pendingMonths.filter((m) => m.closed)

  const recordedRow = (p: HistoryEntry) => (
    <RecordedRow key={p.id} entry={p} isVi={isVi}>
      <button
        data-testid={`insurance-delete-savings-${p.id}`}
        onClick={() => setDeleteEntryId(p.id)}
        aria-label={isVi ? 'Xoá khoản này' : 'Delete this payment'}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          width: 26, height: 26, borderRadius: 6, flexShrink: 0,
          background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--c-muted)',
        }}
      >
        <Trash2 size={13} />
      </button>
    </RecordedRow>
  )

  return (
    <div data-testid="insurance-detail-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Back + Edit toggle */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button
          onClick={onClose}
          className="cn-btn ghost"
          style={{ padding: '6px 0', gap: 4, fontSize: 12, color: 'var(--c-muted)' }}
        >
          <ChevronLeft size={14} />
          {isVi ? 'Quay lại' : 'Back'}
        </button>
        {!editing && (
          <button
            data-testid="insurance-edit-btn"
            onClick={() => setEditing(true)}
            aria-label={isVi ? 'Chỉnh sửa' : 'Edit'}
            className="cn-btn ghost"
            style={{ ...iconHit }}
          >
            <Edit2 size={14} color="var(--c-muted)" />
          </button>
        )}
      </div>

      {editing ? (
        <div className="cn-card" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
          <Field label={isVi ? 'Họ tên' : 'Full name'}>
            <input aria-label={isVi ? 'Họ tên' : 'Full name'} value={editName} onChange={(e) => setEditName(e.target.value)} className="cn-input" autoFocus />
          </Field>
          <Field label={isVi ? 'Mối quan hệ' : 'Relationship'}>
            {/* Five choices do not fit one row of the 300px desktop column. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {COVERAGE_OPTIONS.map((o) => {
                const active = editCoverage === o.value
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => setEditCoverage(o.value)}
                    style={{
                      flex: '1 1 auto', whiteSpace: 'nowrap', padding: 8, borderRadius: 8, fontSize: 12, fontWeight: 600,
                      background: active ? 'var(--c-btn-primary)' : 'var(--c-card-2)',
                      color: active ? 'var(--c-btn-ink)' : 'var(--c-muted)',
                      border: `1px solid ${active ? 'var(--c-btn-primary)' : 'var(--c-line)'}`,
                      cursor: 'pointer', fontFamily: 'inherit', transition: 'all 120ms',
                    }}
                  >
                    {isVi ? o.labelVi : o.label}
                  </button>
                )
              })}
            </div>
          </Field>
          <Field label={isVi ? 'Phí bảo hiểm năm (₫)' : 'Annual premium (₫)'}>
            <input aria-label={isVi ? 'Phí bảo hiểm năm (₫)' : 'Annual premium (₫)'}
              type="text"
              inputMode="numeric"
              value={editPremium ? formatIntVN(String(editPremium)) : ''}
              onChange={(e) => setEditPremium(Number(parseIntVN(e.target.value)))}
              className="cn-input"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            />
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>
              {fmt(editPremium / 12)} / {isVi ? 'tháng' : 'month'}
            </div>
          </Field>
          <Field label={isVi ? 'Ngày đóng phí' : 'Payment date'}>
            <DateInput aria-label={isVi ? 'Ngày đóng phí' : 'Payment date'} type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="cn-input" />
          </Field>
          {editError && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{editError}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setEditing(false)} className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}>
              {isVi ? 'Hủy' : 'Cancel'}
            </button>
            <PendingButton pending={saving} pendingLabel={isVi ? 'Đang lưu…' : 'Saving…'} onClick={handleSaveEdit} disabled={!editName.trim() || editPremium <= 0} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }}>
              {isVi ? 'Lưu' : 'Save'}
            </PendingButton>
          </div>
        </div>
      ) : (
        <>
          <div className="cn-card" style={{ padding: 16 }}>
            {/* Avatar + name */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <div
                data-testid="insurance-avatar"
                style={{
                  width: 42, height: 42, borderRadius: 21,
                  background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 13, fontWeight: 700, flexShrink: 0,
                  letterSpacing: '0.02em',
                }}
              >
                {initialsFor(ins.insuranceName)}
              </div>
              <div data-testid="insurance-heading" style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {ins.insuranceName}
                </div>
                {ins.coverageType && (
                  <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 1 }}>{relationshipLabel(ins.coverageType, isVi)}</div>
                )}
                {due && (
                  <div data-testid="insurance-due-date" style={{ fontSize: 12, marginTop: 1, color: insuranceDueColor(effectiveStatus), fontVariantNumeric: 'tabular-nums' }}>
                    {isVi ? 'Hạn đóng' : 'Due'} {formatInsuranceDueDate(due)}
                  </div>
                )}
                {/* On its own line: beside the name it left the 300px column no room for either. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 3 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 999, background: dotColor }} />
                  <span style={{ fontSize: 11, fontWeight: 600, color: dotColor }}>
                    {showsPaid
                      ? insurancePaidLabel(paidPeriod, isVi)
                      : insuranceStatusLabel(ins.status, isVi)}
                  </span>
                </div>
              </div>
            </div>

            {/* "Premium settled" confirmation + saving-for-next-year framing */}
            {paid && (
              <>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12,
                  padding: '9px 12px', background: 'var(--c-pos-tint)',
                  borderRadius: 10, border: '1px solid color-mix(in srgb, var(--c-pos) 22%, transparent)',
                }}>
                  <div style={{
                    width: 20, height: 20, borderRadius: 10, background: 'var(--c-pos-fill)', color: '#fff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}>
                    <Check size={12} strokeWidth={2.6} />
                  </div>
                  <div style={{ flex: 1, fontSize: 12, color: 'var(--c-pos)', fontWeight: 500 }}>
                    <span data-testid="insurance-paid-period">{insurancePaidLabel(paidPeriod, isVi)}</span>
                    {ins.lastPaymentDate && (
                      <span style={{ display: 'block', fontSize: 11, fontWeight: 400 }}>
                        {isVi ? 'Ngày thanh toán' : 'Paid on'} {formatInsuranceDueDate(ins.lastPaymentDate)}
                      </span>
                    )}
                  </div>
                  {/* Reverse an accidental settlement — rolls the due date back and
                      restores the saved progress (issue: mark-paid was one-way). */}
                  <PendingButton
                    data-testid="insurance-undo-mark-paid"
                    pending={undoingPaid}
                    pendingLabel={isVi ? 'Đang hoàn tác…' : 'Undoing…'}
                    loaderVariant="pos"
                    loaderSize={11}
                    onClick={handleUndoMarkPaid}
                    style={{
                      flexShrink: 0, background: 'transparent', border: 'none',
                      fontSize: 11, fontWeight: 600, color: 'var(--c-pos)',
                      textDecoration: 'underline', cursor: undoingPaid ? 'default' : 'pointer',
                      fontFamily: 'inherit', padding: 0,
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                    }}
                  >
                    {isVi ? 'Hoàn tác' : 'Undo'}
                  </PendingButton>
                </div>
                {/* The next cycle, apart from the one just paid: its reserve starts over. */}
                <div data-testid="insurance-next-cycle" style={{ fontSize: 12, marginBottom: 6, fontWeight: 600, lineHeight: 1.45 }}>
                  {nextPeriod ? (isVi ? `Dự phòng cho kỳ ${nextPeriod}: ` : `Reserve for ${nextPeriod}: `) : (isVi ? 'Dự phòng cho kỳ sau: ' : 'Reserve for the next period: ')}
                  <span style={{ color: short > 0 ? 'var(--c-warn)' : 'var(--c-pos)', fontVariantNumeric: 'tabular-nums' }}>
                    {short > 0
                      ? (isVi ? `Còn thiếu ${fmt(short)}` : `${fmt(short)} to go`)
                      : (isVi ? 'Đã đủ' : 'Complete')}
                  </span>
                </div>
              </>
            )}

            {/* Progress */}
            <div style={{ width: '100%', height: 6, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${progress}%`, background: barColor, borderRadius: 999, transition: 'width 400ms ease' }} />
            </div>

            {/* KPIs — Annual / Saved / Progress / Monthly. In full: this is where
                the user reads the exact figures (the list rows stay compact). */}
            <div data-testid="insurance-kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 1, marginTop: 12, background: 'var(--c-line)', borderRadius: 8, overflow: 'hidden' }}>
              {[
                { l: isVi ? 'Phí hàng năm' : 'Annual premium', v: fmt(ins.annualPremium) },
                { l: isVi ? 'Đã tích lũy' : 'Saved', v: fmt(ins.amountSaved) },
                { l: isVi ? 'Tiến độ' : 'Progress', v: decimalMark(`${ins.savingsProgressPercentage.toFixed(1)}%`, isVi) },
                { l: isVi ? 'Hàng tháng' : 'Monthly', v: fmt(ins.annualPremium / 12) },
              ].map((k, i) => (
                <div key={i} style={{ background: 'var(--c-card)', padding: '9px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{k.l}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{k.v}</div>
                </div>
              ))}
            </div>

            {/* Ready info note */}
            {!paid && ins.status === 'ready' && (
              <div style={{
                display: 'flex', gap: 8, alignItems: 'flex-start',
                padding: '10px 12px', background: 'var(--c-navy-tint)',
                borderRadius: 10, marginTop: 12, border: '1px solid rgba(18,43,69,0.08)',
              }}>
                <Calendar size={13} color="var(--c-navy)" style={{ flexShrink: 0, marginTop: 2 }} />
                <p style={{ margin: 0, fontSize: 11, color: 'var(--c-navy)', lineHeight: 1.5 }}>
                  {isVi
                    ? 'Bạn đã tích lũy đủ số tiền. Xác nhận khi đã chuyển phí cho công ty bảo hiểm.'
                    : "You've saved the full amount. Confirm once you've sent the payment to your insurer."}
                </p>
              </div>
            )}

            {/* Actions: "Annual premium paid" (until settled) + always-available "Set aside more" */}
            <button
              data-testid={paysEarly ? 'insurance-cta-early' : 'insurance-cta-status'}
              onClick={handleMarkPaid}
              style={{
                width: '100%', justifyContent: 'center', marginTop: 12, gap: 6, fontSize: 12,
                padding: 10, borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600,
                ...(paysEarly
                  ? { background: 'transparent', color: 'var(--c-ink-2)', border: '1px solid var(--c-line)' }
                  : { background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', border: 'none' }),
                display: 'flex', alignItems: 'center', transition: 'opacity 120ms',
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.85' }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1' }}
            >
              <Check size={13} strokeWidth={2.4} />
              {markPaidLabel}
            </button>
            <button
              data-testid="insurance-cta-log"
              onClick={handleLogPayment}
              className="cn-btn"
              style={{ width: '100%', justifyContent: 'center', marginTop: 8, gap: 6, fontSize: 12 }}
            >
              <Plus size={13} strokeWidth={2.4} />
              {isVi ? 'Để dành thêm' : 'Set aside more'}
            </button>
          </div>

          {/* Payment history */}
          <div className="cn-card" data-testid="insurance-payment-history" style={{ overflow: 'hidden' }}>
            <div style={{
              padding: '12px 16px', borderBottom: '1px solid var(--c-line)',
              fontSize: 11, fontWeight: 600, letterSpacing: '0.06em',
              textTransform: 'uppercase', color: 'var(--c-muted)',
            }}>
              {isVi ? 'Lịch sử để dành hằng tháng' : 'Monthly set-aside history'}
            </div>
            {historyLoading && history === null ? (
              <TxRowsSkeleton rows={3} />
            ) : historyError ? (
              <LoadError isVI={isVi} onRetry={loadHistory} retrying={historyLoading} compact />
            ) : (
              <>
                <PendingMonthRows months={openPending} isVi={isVi} confirming={confirming} onConfirm={handleConfirmMonths} />
                {!history || history.length === 0 ? (
                  openPending.length === 0 && (
                    <div style={{ padding: '14px 16px', fontSize: 12, color: 'var(--c-muted)' }}>
                      {isVi ? 'Chưa để dành khoản nào cho kỳ này' : 'Nothing set aside for this cycle yet'}
                    </div>
                  )
                ) : (
                  <>
                    {history.map(recordedRow)}
                    {/* Total — reconciles with the "Saved" KPI above */}
                    <div data-testid="insurance-history-total" style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      padding: '11px 16px', background: 'var(--c-card-2)',
                    }}>
                      <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>
                        {isVi ? 'Tổng đã tích lũy' : 'Total saved'}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}>
                        {fmt(history.reduce((s, e) => s + e.amount, 0))}
                      </span>
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          {/* The premiums themselves, apart from the money set aside for them. */}
          {!historyError && payments.length > 0 && (
            <div className="cn-card" data-testid="insurance-premium-payments" style={{ overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--c-line)', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>
                {isVi ? 'Các lần đóng phí gần đây' : 'Recent premium payments'}
              </div>
              {payments.map((p) => (
                <div key={p.date} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px', borderBottom: '1px solid var(--c-line)', fontSize: 12 }}>
                  <Check size={13} strokeWidth={2.5} color="var(--c-pos)" style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 500 }}>{p.period ? (isVi ? `Kỳ ${formatInsuranceDueDate(p.period)}` : `Period ${formatInsuranceDueDate(p.period)}`) : (isVi ? 'Phí bảo hiểm' : 'Premium')}</span>
                  <span style={{ color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>{isVi ? 'Đóng ngày' : 'Paid'} {formatInsuranceDueDate(p.date)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Earlier cycles: the money is spent, so it stays out of the total above */}
          {!historyError && (past.length > 0 || closedPending.length > 0) && (
            <details className="cn-card" data-testid="insurance-past-cycles" style={{ overflow: 'hidden' }}>
              <summary style={{ padding: '12px 16px', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                {isVi ? 'Khoản để dành của các kỳ đã đóng' : 'Set aside for cycles already paid'}
                {ins.lastPaymentDate && (
                  <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--c-muted)', marginTop: 2 }}>
                    {isVi ? 'Lần đóng gần nhất' : 'Last paid'}: {formatInsuranceDueDate(ins.lastPaymentDate)}
                  </span>
                )}
              </summary>
              <div style={{ borderTop: '1px solid var(--c-line)' }}>
                <PendingMonthRows months={closedPending} isVi={isVi} confirming={confirming} onConfirm={handleConfirmMonths} />
                {past.map(recordedRow)}
              </div>
            </details>
          )}

          {/* Remove member */}
          <button
            data-testid="insurance-remove-btn"
            onClick={() => setShowDeleteConfirm(true)}
            style={{
              width: '100%', padding: 11, background: 'transparent',
              border: '1px solid var(--c-line)', borderRadius: 10,
              color: 'var(--c-neg)', fontSize: 12, fontWeight: 600,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 120ms',
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-neg-tint)' }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
          >
            <Trash2 size={14} color="var(--c-neg)" />
            {isVi ? 'Xóa thành viên' : 'Remove member'}
          </button>
        </>
      )}

      <LogInsurancePaymentModal
        open={showLogPayment}
        onClose={() => setShowLogPayment(false)}
        onSaved={() => { onChanged?.(); loadHistory() }}
        ins={ins}
        locale={locale}
        settle={settleMode}
        contributions={historyLoading || historyError ? null : history}
      />

      {showDeleteConfirm && (
        <div
          // A selection dragged out of the panel releases here; that is not a
          // click-away, and it used to close the sheet mid-edit.
          {...clickAway(() => !deleting && setShowDeleteConfirm(false))}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)',
            zIndex: 210, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24, backdropFilter: 'blur(2px)',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            ref={deleteRef}
            role="dialog"
            aria-modal="true"
            aria-label={isVi ? 'Xóa thành viên?' : 'Remove member?'}
            style={{
              width: '100%', maxWidth: 380, background: 'var(--c-card)',
              borderRadius: 16, padding: 20,
              boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
              display: 'flex', flexDirection: 'column', gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                {isVi ? 'Xóa thành viên?' : 'Remove member?'}
              </h3>
              <button
                onClick={() => !deleting && setShowDeleteConfirm(false)}
                aria-label={isVi ? 'Đóng' : 'Close'}
                className="cn-btn ghost"
                style={{ ...iconHit }}
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.5 }}>
              {isVi
                ? `Bạn có chắc muốn xóa ${ins.insuranceName}? Mọi lịch sử thanh toán sẽ bị mất.`
                : `Are you sure you want to remove ${ins.insuranceName}? All payment history will be lost.`}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleting}
                className="cn-btn ghost"
                style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <PendingButton
                data-testid="insurance-remove-confirm"
                pending={deleting}
                pendingLabel={isVi ? 'Đang xóa…' : 'Removing…'}
                icon={<Trash2 size={14} />}
                onClick={handleDelete}
                style={{
                  flex: 2, padding: '10px 0', fontSize: 13, fontWeight: 600,
                  background: 'var(--c-neg-fill)', color: '#fff', border: 'none',
                  borderRadius: 10, cursor: deleting ? 'default' : 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                }}
              >
                {isVi ? 'Xóa' : 'Remove'}
              </PendingButton>
            </div>
          </div>
        </div>
      )}

      {deleteEntryId && (
        <div
          // A selection dragged out of the panel releases here; that is not a
          // click-away, and it used to close the sheet mid-edit.
          {...clickAway(() => !deletingEntry && setDeleteEntryId(null))}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)',
            zIndex: 210, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24, backdropFilter: 'blur(2px)',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            ref={deleteEntryRef}
            role="dialog"
            aria-modal="true"
            aria-label={isVi ? 'Xoá khoản đã ghi nhận?' : 'Delete logged payment?'}
            style={{
              width: '100%', maxWidth: 380, background: 'var(--c-card)',
              borderRadius: 16, padding: 20,
              boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
              display: 'flex', flexDirection: 'column', gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                {isVi ? 'Xoá khoản đã ghi nhận?' : 'Delete logged payment?'}
              </h3>
              <button
                onClick={() => !deletingEntry && setDeleteEntryId(null)}
                aria-label={isVi ? 'Đóng' : 'Close'}
                className="cn-btn ghost"
                style={{ ...iconHit }}
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.5 }}>
              {isVi
                ? 'Khoản này sẽ bị xoá và tiến độ tích lũy sẽ giảm tương ứng.'
                : 'This payment will be removed and the saved progress will drop accordingly.'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                onClick={() => setDeleteEntryId(null)}
                disabled={deletingEntry}
                className="cn-btn ghost"
                style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <PendingButton
                data-testid="insurance-delete-savings-confirm"
                pending={deletingEntry}
                pendingLabel={isVi ? 'Đang xóa…' : 'Deleting…'}
                icon={<Trash2 size={14} />}
                onClick={handleDeleteSavings}
                style={{
                  flex: 2, padding: '10px 0', fontSize: 13, fontWeight: 600,
                  background: 'var(--c-neg-fill)', color: '#fff', border: 'none',
                  borderRadius: 10, cursor: deletingEntry ? 'default' : 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                }}
              >
                {isVi ? 'Xóa' : 'Delete'}
              </PendingButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6 }}>
      <label style={{
        fontSize: 11, fontWeight: 600, letterSpacing: '0.05em',
        textTransform: 'uppercase', color: 'var(--c-muted)',
      }}>
        {label}
      </label>
      {children}
    </div>
  )
}
