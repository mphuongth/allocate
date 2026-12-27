'use client'

import { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { fmtCompact } from '@/lib/formatters'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { COVERAGE_OPTIONS } from './insuranceShared'
import { todayIso } from '@/lib/dates'
import { clickAway } from '@/components/ui/clickAway'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import PendingButton from '@/components/ui/PendingButton'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import DateInput from '@/components/ui/DateInput'

interface Props {
  open: boolean
  onClose: () => void
  onCreated?: () => void
  locale: string
  /** Centered modal when true; mobile bottom sheet when false/omitted. */
  desktop?: boolean
}

export default function AddInsuranceMemberModal({ open, onClose, onCreated, locale, desktop }: Props) {
  const isVi = locale === 'vi'
  const [name, setName] = useState('')
  const [coverage, setCoverage] = useState('Self')
  const [premium, setPremium] = useState<number>(0)
  const [startDate, setStartDate] = useState('')
  const [alreadyPaid, setAlreadyPaid] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Keep the mobile sheet mounted through its slide-down exit animation.
  const [mounted, setMounted] = useState(open)

  // Reset form when reopened; keep mounted during the mobile exit animation
  useEffect(() => {
    if (open) {
      setMounted(true)
      setName('')
      setCoverage('Self')
      setPremium(0)
      setStartDate('')
      setAlreadyPaid(false)
      setSubmitting(false)
      setError(null)
    } else {
      const tmo = setTimeout(() => setMounted(false), 220)
      return () => clearTimeout(tmo)
    }
  }, [open])

  // Lock background scroll while open
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [open])

  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, open, () => { if (!submitting) onClose() })

  if (desktop ? !open : !mounted) return null

  const monthly = (premium || 0) / 12
  // The date is the premium's DUE date. Once it has arrived, ask whether that
  // cycle is already paid: an existing policy isn't then reported overdue, and a
  // missed premium isn't hidden. A future due date can't be paid yet.
  const dueHasArrived = !!startDate && startDate <= todayIso()
  const sendAlreadyPaid = dueHasArrived && alreadyPaid
  const canSubmit = name.trim().length > 0 && premium > 0 && !!startDate && !submitting

  const t = isVi
    ? { title: 'Thêm thành viên BH', name: 'Họ tên', namePh: 'VD. Linh Nguyễn',
        coverage: 'Mối quan hệ', premium: 'Phí bảo hiểm năm (₫)',
        premiumPh: 'VD. 12.000.000', start: 'Ngày đến hạn đóng phí', alreadyPaid: 'Kỳ này đã đóng', monthly: 'Cần để dành mỗi tháng',
        save: 'Thêm thành viên', saving: 'Đang lưu...', cancel: 'Hủy' }
    : { title: 'Add insurance member', name: 'Full name', namePh: 'e.g. Linh Nguyen',
        coverage: 'Relationship', premium: 'Annual premium (₫)',
        premiumPh: 'e.g. 12.000.000', start: 'Premium due date', alreadyPaid: 'This cycle is already paid', monthly: 'To set aside each month',
        save: 'Add member', saving: 'Saving...', cancel: 'Cancel' }

  async function handleSubmit() {
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/v1/insurance-members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          member_name: name.trim(),
          relationship: coverage,
          annual_payment_vnd: premium,
          payment_date: startDate,
          ...(sendAlreadyPaid ? { already_paid: true } : {}),
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j?.error || (isVi ? 'Không thể tạo thành viên' : 'Failed to create member'))
      }
      onCreated?.()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setSubmitting(false)
    }
  }

  const formBody = (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Name */}
      <FormField label={t.name}>
        <input aria-label={t.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.namePh}
          autoFocus
          className="cn-input"
        />
      </FormField>

      {/* Coverage */}
      <FormField label={t.coverage}>
        <div style={{ display: 'flex', gap: 8 }}>
          {COVERAGE_OPTIONS.map((o) => {
            const active = coverage === o.value
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => setCoverage(o.value)}
                style={{
                  flex: 1, padding: 8, borderRadius: 8, fontSize: 12, fontWeight: 600,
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
      </FormField>

      {/* Premium */}
      <FormField label={t.premium}>
        <input aria-label={t.premium}
          type="text"
          inputMode="numeric"
          value={premium ? formatIntVN(String(premium)) : ''}
          onChange={(e) => setPremium(Number(parseIntVN(e.target.value)))}
          placeholder={t.premiumPh}
          className="cn-input"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        />
      </FormField>

      {/* Monthly preview */}
      <div style={{
        background: 'var(--c-navy-tint)', borderRadius: 10, padding: '12px 16px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{
          fontSize: 11, fontWeight: 600, letterSpacing: '0.06em',
          textTransform: 'uppercase', color: 'var(--c-navy)',
        }}>
          {t.monthly}
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--c-navy)', fontVariantNumeric: 'tabular-nums' }}>
          {premium ? fmtCompact(monthly, locale) : '—'}
        </div>
      </div>

      {/* Annual premium due date */}
      <FormField label={t.start}>
        <DateInput aria-label={t.start}
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="cn-input"
        />
        {dueHasArrived && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, fontSize: 12, color: 'var(--c-ink)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={alreadyPaid}
              onChange={(e) => setAlreadyPaid(e.target.checked)}
            />
            {t.alreadyPaid}
          </label>
        )}
      </FormField>

      {error && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>
          {error}
        </div>
      )}

      {/* Footer buttons */}
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <button
          type="button"
          onClick={onClose}
          className="cn-btn ghost"
          style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}
        >
          {t.cancel}
        </button>
        {/* Full opacity while submitting so the loader stays legible against
            the filled primary — dimming reads as "disabled", not "working". */}
        <PendingButton
          pending={submitting}
          pendingLabel={t.saving}
          icon={<Plus size={14} strokeWidth={2.4} />}
          onClick={handleSubmit}
          disabled={!canSubmit}
          className="cn-btn primary"
          style={{ flex: 2, justifyContent: 'center', gap: 6, opacity: canSubmit || submitting ? 1 : 0.6 }}
        >
          {t.save}
        </PendingButton>
      </div>
    </div>
  )

  if (desktop) {
    return (
      <div
        data-testid="add-insurance-modal"
        // A selection dragged out of the panel releases here; that is not a
        // click-away, and it used to close the sheet mid-edit.
        {...clickAway(onClose)}
        style={{
          position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)',
          zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: 24, backdropFilter: 'blur(2px)',
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={t.title}
          style={{
            width: '100%', maxWidth: 440,
            maxHeight: 'calc(100vh - 48px)',
            background: 'var(--c-card)', borderRadius: 16,
            boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0,
          }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t.title}</h3>
            <button
              type="button"
              onClick={onClose}
              aria-label={isVi ? 'Đóng' : 'Close'}
              className="cn-btn ghost"
              style={{ padding: 6 }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div style={{ padding: '18px 20px', overflowY: 'auto' }}>
            {formBody}
          </div>
        </div>
      </div>
    )
  }

  // Mobile — bottom sheet
  return (
    <div
      data-testid="add-insurance-modal"
      // A selection dragged out of the panel releases here; that is not a
      // click-away, and it used to close the sheet mid-edit.
      {...clickAway(onClose)}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)',
        zIndex: 200, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        animation: open ? 'fade-in 180ms ease' : 'fade-out 180ms ease forwards',
        pointerEvents: open ? 'auto' : 'none',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t.title}
        style={{
          width: '100%', maxWidth: 480, maxHeight: '90dvh',
          background: 'var(--c-card)',
          borderTopLeftRadius: 20, borderTopRightRadius: 20,
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          animation: open ? 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'slide-down 180ms ease forwards',
          boxShadow: `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.12)`,
        }}
      >
        {/* Drag handle */}
        <div data-testid="add-insurance-sheet-handle" style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 16px', flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--c-ink)' }}>{t.title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={isVi ? 'Đóng' : 'Close'}
            className="cn-btn ghost"
            style={{ padding: 6 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable body */}
        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', touchAction: 'pan-y', padding: '0 16px 32px' }}>
          {formBody}
        </div>
      </div>
    </div>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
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
