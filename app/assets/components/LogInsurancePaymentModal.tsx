'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Shield, X } from 'lucide-react'
import { fmt, fmtCompact } from '@/lib/formatters'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { addMonths, todayIso } from '@/lib/dates'
import { splitAtPayment } from '@/lib/finance'
import type { InsuranceData } from '@/features/dashboard/contracts'
import { clickAway } from '@/components/ui/clickAway'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import PendingButton from '@/components/ui/PendingButton'
import { formatInsuranceDueDate, insuranceShort, relationshipLabel } from './insuranceShared'
import DateInput from '@/components/ui/DateInput'

interface Props {
  open: boolean
  onClose: () => void
  onSaved?: () => void
  ins: InsuranceData | null
  locale: string
  // When true the modal confirms a premium payment (calls mark-paid → "Paid for
  // {year}") instead of logging a savings contribution.
  settle?: boolean
  // What has been recorded toward the cycle being paid, so the confirmation can
  // say what it uses and what carries over. Null while unknown.
  contributions?: { amount: number; date: string }[] | null
}

export default function LogInsurancePaymentModal({ open, onClose, onSaved, ins, locale, settle = false, contributions = null }: Props) {
  const isVi = locale === 'vi'
  // In settle mode you're paying the whole annual premium; otherwise suggest a
  // single monthly contribution.
  const suggested = ins ? (settle ? ins.annualPremium : Math.round(ins.annualPremium / 12)) : 0
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(() => todayIso())
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setAmount('')
      setDate(todayIso())
      setSubmitting(false)
      setDone(false)
      setError(null)
    }
  }, [open])

  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, open && !!ins, () => { if (!submitting) onClose() })

  if (!open || !ins) return null

  const amountNum = Number(amount)
  // Settle confirms the premium transfer (no amount to enter); logging requires
  // a positive contribution amount.
  const canSubmit = settle ? !submitting : amountNum > 0 && !submitting
  // The period being paid is the one now due, whatever day it is paid on.
  const paidPeriod = ins.dueDate ?? ins.nextPaymentDate ?? null
  const periods: [string, string][] = paidPeriod ? [
    [isVi ? 'Kỳ được thanh toán' : 'Period being paid', formatInsuranceDueDate(paidPeriod)],
    [isVi ? 'Ngày thanh toán' : 'Payment date', formatInsuranceDueDate(date || todayIso())],
    [isVi ? 'Kỳ tiếp theo' : 'Next period', formatInsuranceDueDate(addMonths(paidPeriod, 12))],
  ] : []

  const t = isVi
    ? { title: settle ? 'Đã đóng phí năm' : 'Để dành thêm', amount: 'Số tiền (₫)', date: 'Ngày thanh toán',
        suggest: 'Gợi ý', cancel: 'Hủy', save: 'Xác nhận', saving: 'Đang xử lý...', doneMsg: settle ? 'Đã đánh dấu thanh toán!' : 'Đã ghi nhận!' }
    : { title: settle ? 'Annual premium paid' : 'Set aside more', amount: 'Amount (₫)', date: 'Payment date',
        suggest: 'Suggested', cancel: 'Cancel', save: 'Confirm', saving: 'Processing...', doneMsg: settle ? 'Marked as paid!' : 'Payment logged!' }

  // An emptied date field settles on the business day, like the route.
  const split = contributions ? splitAtPayment(contributions, date || todayIso()) : null
  // What the premium needs beyond the reserve. It says nothing about the payment
  // itself: the money may have come from anywhere.
  const notReserved = split ? insuranceShort(ins.annualPremium, split.settled) : null
  const carryover: [string, number | null][] = [
    [isVi ? 'Phí cần đóng kỳ này' : 'Premium due this cycle', ins.annualPremium],
    [isVi ? 'Dự phòng hiện có' : 'Reserve available', split ? split.settled + split.carried : ins.amountSaved],
    [isVi ? 'Dự phòng tính cho kỳ này' : 'Reserve counted for this cycle', split?.settled ?? null],
    [isVi ? 'Chưa dự phòng' : 'Not reserved', notReserved],
    [isVi ? 'Chuyển sang kỳ sau' : 'Carried to the next cycle', split?.carried ?? null],
  ]

  async function handleSave() {
    if (!canSubmit || !ins) return
    setSubmitting(true)
    setError(null)
    try {
      const res = settle
        ? await fetch(`/api/v1/insurance-members/${ins.insuranceId}/mark-paid`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paid_date: date }),
          })
        : await fetch('/api/v1/insurance-savings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              insurance_member_id: ins.insuranceId,
              amount_saved_vnd: amountNum,
              saved_date: date,
            }),
          })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j?.error || (isVi ? (settle ? 'Không thể đánh dấu' : 'Không thể ghi nhận') : (settle ? 'Failed to mark as paid' : 'Failed to log payment')))
      }
      setDone(true)
      onSaved?.()
      setTimeout(() => onClose(), 1400)
    } catch (e) {
      setError((e as Error).message)
      setSubmitting(false)
    }
  }

  return (
    <div
      data-testid="log-payment-modal"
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
          width: '100%', maxWidth: 400,
          maxHeight: 'calc(100vh - 48px)',
          background: 'var(--c-card)', borderRadius: 16,
          boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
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

        <div style={{ padding: '18px 20px', overflowY: 'auto' }}>
          {done ? (
            <div style={{ padding: '28px 0', textAlign: 'center' }}>
              <div style={{
                width: 52, height: 52, borderRadius: 26,
                background: 'var(--c-pos-tint)', color: 'var(--c-pos)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                margin: '0 auto 12px',
              }}>
                <Check size={26} strokeWidth={2.5} />
              </div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{t.doneMsg}</div>
              <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 4 }}>{ins.insuranceName}</div>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              {/* Member chip */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '10px 14px', background: 'var(--c-card-2)', borderRadius: 10,
              }}>
                <div style={{
                  width: 34, height: 34, borderRadius: 9,
                  background: 'var(--c-card)', color: 'var(--c-accent-insurance)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0, border: '1px solid var(--c-line)',
                }}>
                  <Shield size={15} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ins.insuranceName}</div>
                  {ins.coverageType && (
                    <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1 }}>{relationshipLabel(ins.coverageType, isVi)}</div>
                  )}
                </div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
                  {fmtCompact(ins.annualPremium, locale)}{isVi ? '/năm' : '/yr'}
                </div>
              </div>

              {settle && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.5 }}>
                  {isVi
                    ? 'Xác nhận đã chuyển phí cho công ty bảo hiểm.'
                    : "Confirm you've transferred the premium to the insurer."}
                </p>
              )}

              {settle && (
                <div style={{ padding: '10px 14px', border: '1px solid var(--c-line)', borderRadius: 10, display: 'grid', gap: 6 }}>
                  <dl data-testid="insurance-carryover" style={{ margin: 0, display: 'grid', gap: 6, fontSize: 12 }}>
                    {periods.map(([label, value], i) => (
                      <div key={label} data-testid={['settle-period', 'settle-date', 'settle-next'][i]} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                        <dt style={{ color: 'var(--c-muted)' }}>{label}</dt>
                        <dd style={{ margin: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</dd>
                      </div>
                    ))}
                    {carryover.map(([label, value]) => (
                      <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                        <dt style={{ color: 'var(--c-muted)' }}>{label}</dt>
                        <dd style={{ margin: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value === null ? '—' : fmt(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  {split && notReserved! > 0 && (
                    <p data-testid="insurance-not-reserved" style={{ margin: 0, padding: '8px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.5, color: 'var(--c-warn)', background: 'var(--c-warn-tint)' }}>
                      {isVi
                        ? `${split.settled > 0 ? `Bạn mới ghi nhận dự phòng ${fmt(split.settled)} cho kỳ này.` : 'Bạn chưa ghi nhận dự phòng cho kỳ này.'} Nếu đã thanh toán đủ bằng nguồn tiền khác, bạn vẫn có thể xác nhận đã đóng phí.`
                        : `${split.settled > 0 ? `You have recorded ${fmt(split.settled)} toward this cycle.` : 'You have recorded nothing toward this cycle.'} If you paid the rest from other money, you can still confirm the premium as paid.`}
                    </p>
                  )}
                  <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>
                    {isVi
                      ? 'Chỉ khoản để dành sau ngày thanh toán mới chuyển sang kỳ sau.'
                      : 'Only money set aside after the payment date carries over.'}
                  </p>
                </div>
              )}

              {!settle && (
              <FormField label={t.amount}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
                  <div data-field style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '10px 12px', background: 'var(--c-field)',
                    border: '1px solid var(--c-field-line)', borderRadius: 10,
                  }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatIntVN(amount)}
                      onChange={(e) => setAmount(parseIntVN(e.target.value))}
                      placeholder={suggested ? formatIntVN(String(suggested)) : ''}
                      autoFocus
                      style={{
                        flex: 1, minWidth: 0, border: 'none', outline: 'none',
                        fontSize: 16, fontWeight: 600, fontFamily: 'inherit',
                        background: 'transparent', color: 'var(--c-ink)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    />
                    <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAmount(String(suggested))}
                    style={{
                      padding: '8px 12px', background: 'var(--c-navy-tint)',
                      color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)',
                      borderRadius: 10, fontSize: 11, fontWeight: 600,
                      cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
                    }}
                  >
                    {t.suggest}
                  </button>
                </div>
              </FormField>
              )}

              <FormField label={t.date}>
                <DateInput aria-label={t.date}
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="cn-input"
                  style={{ fontFamily: 'inherit' }}
                />
              </FormField>

              {error && (
                <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>
                  {error}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={onClose}
                  className="cn-btn ghost"
                  style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}
                >
                  {t.cancel}
                </button>
                {/* Full opacity while submitting so the loader stays legible
                    against the filled primary — dimming reads as "disabled". */}
                <PendingButton
                  pending={submitting}
                  pendingLabel={t.saving}
                  icon={<Check size={14} strokeWidth={2.4} />}
                  onClick={handleSave}
                  disabled={!canSubmit}
                  className="cn-btn primary"
                  style={{ flex: 2, justifyContent: 'center', gap: 6, opacity: canSubmit || submitting ? 1 : 0.6 }}
                >
                  {t.save}
                </PendingButton>
              </div>
            </div>
          )}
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
