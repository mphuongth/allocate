'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Pencil, Trash2 } from 'lucide-react'
import type { DebtData } from '@/features/dashboard/contracts'
import { previewPayment } from '@/lib/debts'
import { fmt } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import { DEBT_STATUS_COLOR, DEBT_STATUS_KEY, DebtDialog, fmtIsoDate } from './debtShared'
import DebtPaymentForm, { OwedAfter, PreviewRow, type PaymentBody } from './DebtPaymentForm'
import { iconHit } from './iconHit'
import { BonusRefundNote } from './BonusFunding'
import { refusedCode } from './bonusForm'

interface Props {
  debt: DebtData
  /** Centred modal on desktop, bottom sheet on a phone. */
  desktop: boolean
  /** Opened from the bonus section to record one payment made with bonus money: only the form, then it closes. */
  payFromBonus?: boolean
  onClose: () => void
  onEdit: () => void
  onChanged: () => void
}

/**
 * One debt: where it stands, its payment history (each split into principal and
 * interest by lib/debts), recording the next payment, and deleting. Reads the
 * debt from props, so a refresh after a write shows the new balance in place.
 */
export default function DebtDetailDialog({ debt, desktop, payFromBonus = false, onClose, onEdit, onChanged }: Props) {
  const t = useTranslations('debts')
  const tBonus = useTranslations('bonuses')
  const uid = useId()
  // 'new', or the id of the recorded payment being corrected.
  const [paying, setPaying] = useState<string | null>(payFromBonus ? 'new' : null)
  const [confirmPayment, setConfirmPayment] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(url: string, init: RequestInit, after: () => void) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, init)
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        // An overpayment is refused with the excess, said here in the user's
        // language rather than the route's.
        if (typeof j?.excess_vnd === 'number') throw new Error(t('overpaid', { amount: fmt(j.excess_vnd) }))
        const refused = refusedCode(j?.code)
        throw new Error(refused ? tBonus(`refused_${refused}`) : j?.error || t('error'))
      }
      after()
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const editing = paying === 'new' ? undefined : debt.payments.find((p) => p.paymentId === paying)
  const openPayment = (id: string) => { setPaying(id); setConfirmPayment(null); setError(null) }
  const recordPayment = (body: PaymentBody) => send(`/api/v1/debts/${debt.debtId}/payments${editing ? `/${editing.paymentId}` : ''}`, {
    method: editing ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, () => {
    setPaying(null)
    if (!payFromBonus) return
    toast.success(tBonus('paidDebt'))
    onClose()
  })

  const deletePayment = (paymentId: string) =>
    send(`/api/v1/debts/${debt.debtId}/payments/${paymentId}`, { method: 'DELETE' }, () => setConfirmPayment(null))

  const deleteDebt = () => send(`/api/v1/debts/${debt.debtId}`, { method: 'DELETE' }, onClose)

  const color = DEBT_STATUS_COLOR[debt.status]
  const today = todayIso()
  // Three columns on desktop; on a phone a third of the sheet is too narrow
  // for "24.000.000 ₫", so each stat is a label-and-amount row instead. The
  // amount never wraps either way: a lone "₫" under the number reads as broken.
  const stat = (label: string, value: string) => (
    <div style={desktop ? undefined : { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ fontSize: desktop ? 11 : 12, color: 'var(--c-muted)' }}>{label}</div>
      <div data-testid="debt-stat-value" style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums', marginTop: desktop ? 2 : 0, whiteSpace: 'nowrap' }}>{value}</div>
    </div>
  )

  return (
    <DebtDialog desktop={desktop} titleId={`${uid}-title`} title={debt.debtName} closeLabel={t('close')} onClose={onClose}
      dismissOnClickAway={!busy} gap={16}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{t('outstanding')}</div>
          <div style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(debt.outstanding)}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, fontSize: 12 }}>
            <span style={{ color, fontWeight: 600 }}>{t(DEBT_STATUS_KEY[debt.status])}</span>
            <span style={{ color: 'var(--c-muted)' }}>
              {t('period', { paid: debt.paidCount, total: debt.termMonths })}
              {debt.nextDueDate && ` · ${t('nextDue', { date: fmtIsoDate(debt.nextDueDate) })}`}
            </span>
          </div>
          <div style={{ height: 4, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden', marginTop: 10 }}>
            <div style={{ height: '100%', width: `${Math.min(debt.progressPct, 100)}%`, background: color }} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(3, 1fr)' : '1fr', gap: desktop ? 10 : 8 }}>
          {stat(t('principalPaid'), fmt(debt.principalPaid))}
          {stat(t('interestPaid'), fmt(debt.interestPaid))}
          {stat(t('monthly'), fmt(debt.monthlyPayment))}
        </div>

        {!!debt.periodPaid && debt.status !== 'paid_off' && (
          <div data-testid="debt-part-paid" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--c-card-2)', fontSize: 12, lineHeight: 1.5 }}>
            {t('partPaid', { period: debt.currentPeriod ?? 0, paid: fmt(debt.periodPaid), short: fmt(debt.periodShort ?? 0) })}
          </div>
        )}

        {debt.unpaidInterest > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderRadius: 10, background: 'var(--c-warn-tint)', fontSize: 12 }}>
            <span style={{ color: 'var(--c-warn)', fontWeight: 600 }}>{t('unpaidInterest')}</span>
            <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(debt.unpaidInterest)}</span>
          </div>
        )}

        {debt.status !== 'paid_off' && paying === null && !payFromBonus && (
          <button type="button" className="cn-btn primary" style={{ justifyContent: 'center' }} onClick={() => openPayment('new')}>
            {t('logPayment')}
          </button>
        )}
        {paying !== null && (
          <DebtPaymentForm key={paying} debt={debt} payment={editing} fromBonus={payFromBonus} busy={busy} onCancel={() => (payFromBonus ? onClose() : setPaying(null))} onSubmit={recordPayment} />
        )}

        {error && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{error}</div>}

        {!payFromBonus && <section>
          <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>{t('history')}</h4>
          {debt.payments.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)' }}>{t('noPayments')}</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {debt.payments.map((p) => (
                <li key={p.paymentId} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--c-line)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{fmtIsoDate(p.paidDate)}</div>
                    <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                      {t('paymentSplit', { principal: fmt(p.principal), interest: fmt(p.interest) })}
                    </div>
                    {p.kind && (
                      <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                        {p.kind === 'extra_principal' ? t('pay_extra') : t('periodN', { period: p.period ?? 0 })} · {t(p.statementInterest != null ? 'byStatement' : 'estimated')}
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(p.amount)}</div>
                  <button type="button" className="cn-btn ghost" style={{ ...iconHit, padding: 6, flexShrink: 0 }} aria-label={t('editPayment')}
                    disabled={busy} onClick={() => openPayment(p.paymentId)}>
                    <Pencil size={14} />
                  </button>
                  <button type="button" className="cn-btn ghost" style={{ ...iconHit, padding: 6, flexShrink: 0 }} aria-label={t('deletePayment')}
                    disabled={busy} onClick={() => { setPaying(null); setConfirmPayment(p.paymentId) }}>
                    <Trash2 size={14} />
                  </button>
                  {confirmPayment === p.paymentId && (() => {
                    const without = previewPayment(debt, today, null, p.paymentId)
                    return (
                      <div data-testid="payment-delete" style={{ flexBasis: '100%', display: 'grid', gap: 8, padding: 12, border: '1px solid var(--c-neg)', borderRadius: 12 }}>
                        <p style={{ margin: 0, fontSize: 12 }}>{t('deletePaymentConfirm', { amount: fmt(p.amount), date: fmtIsoDate(p.paidDate) })}</p>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{t('previewDeleteTitle')}</div>
                        <OwedAfter label={t('previewAfter')} before={without.owedBefore} after={without.owedAfter} />
                        <PreviewRow label={t('previewNext')} value={without.nextDueDate ? fmtIsoDate(without.nextDueDate) : t('previewDone')} />
                        <BonusRefundNote sourceIds={[p.paymentId]} />
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }} onClick={() => setConfirmPayment(null)}>
                            {t('cancel')}
                          </button>
                          <button type="button" className="cn-btn" disabled={busy} onClick={() => deletePayment(p.paymentId)}
                            style={{ flex: 1, justifyContent: 'center', background: 'var(--c-neg-fill)', color: '#fff' }}>
                            {t('deleteYes')}
                          </button>
                        </div>
                      </div>
                    )
                  })()}
                </li>
              ))}
            </ul>
          )}
        </section>}

        {payFromBonus ? null : confirmDelete ? (
          <div style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid var(--c-neg)', borderRadius: 12 }}>
            <p style={{ margin: 0, fontSize: 12 }}>{t('deleteConfirm')}</p>
            <BonusRefundNote sourceIds={debt.payments.map((p) => p.paymentId)} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }} onClick={() => setConfirmDelete(false)}>
                {t('cancel')}
              </button>
              <button type="button" className="cn-btn" disabled={busy} onClick={deleteDebt}
                style={{ flex: 1, justifyContent: 'center', background: 'var(--c-neg-fill)', color: '#fff' }}>
                {t('deleteYes')}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }} onClick={onEdit}>
              {t('edit')}
            </button>
            <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', color: 'var(--c-neg)' }} onClick={() => setConfirmDelete(true)}>
              {t('delete')}
            </button>
          </div>
        )}
    </DebtDialog>
  )
}
