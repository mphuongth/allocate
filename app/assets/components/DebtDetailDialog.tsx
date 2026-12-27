'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import type { DebtData } from '@/features/dashboard/contracts'
import { fmt } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import AmountInput from '@/components/ui/AmountInput'
import PendingButton from '@/components/ui/PendingButton'
import { DEBT_STATUS_COLOR, DEBT_STATUS_KEY, DebtDialog, Field, fmtIsoDate } from './debtShared'
import { iconHit } from './iconHit'
import DateInput from '@/components/ui/DateInput'

interface Props {
  debt: DebtData
  /** Centred modal on desktop, bottom sheet on a phone. */
  desktop: boolean
  onClose: () => void
  onEdit: () => void
  onChanged: () => void
}

/**
 * One debt: where it stands, its payment history (each split into principal and
 * interest by lib/debts), recording the next payment, and deleting. Reads the
 * debt from props, so a refresh after a write shows the new balance in place.
 */
export default function DebtDetailDialog({ debt, desktop, onClose, onEdit, onChanged }: Props) {
  const t = useTranslations('debts')
  const uid = useId()
  const [paying, setPaying] = useState(false)
  const [amount, setAmount] = useState(String(debt.monthlyPayment))
  const [date, setDate] = useState(() => todayIso())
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
        throw new Error(j?.error || t('error'))
      }
      after()
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const recordPayment = () => send(`/api/v1/debts/${debt.debtId}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paid_date: date, amount_vnd: Number(amount) }),
  }, () => setPaying(false))

  const deletePayment = (paymentId: string) =>
    send(`/api/v1/debts/${debt.debtId}/payments/${paymentId}`, { method: 'DELETE' }, () => {})

  const deleteDebt = () => send(`/api/v1/debts/${debt.debtId}`, { method: 'DELETE' }, onClose)

  const color = DEBT_STATUS_COLOR[debt.status]
  const canPay = Number(amount) > 0 && !busy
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

        {debt.unpaidInterest > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderRadius: 10, background: 'var(--c-warn-tint)', fontSize: 12 }}>
            <span style={{ color: 'var(--c-warn)', fontWeight: 600 }}>{t('unpaidInterest')}</span>
            <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(debt.unpaidInterest)}</span>
          </div>
        )}

        {debt.status !== 'paid_off' && !paying && (
          <button type="button" className="cn-btn primary" style={{ justifyContent: 'center' }} onClick={() => setPaying(true)}>
            {t('logPayment')}
          </button>
        )}
        {paying && (
          <div style={{ display: 'grid', gap: 10, padding: 14, background: 'var(--c-card-2)', borderRadius: 12 }}>
            <Field id={`${uid}-amount`} label={t('paymentAmount')}>
              <AmountInput id={`${uid}-amount`} className="cn-input" value={amount} onChange={setAmount} />
            </Field>
            <Field id={`${uid}-date`} label={t('paymentDate')}>
              <DateInput id={`${uid}-date`} type="date" className="cn-input" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('cashNotTracked')}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }} onClick={() => setPaying(false)}>
                {t('cancel')}
              </button>
              <PendingButton pending={busy} pendingLabel={t('saving')} onClick={recordPayment} disabled={!canPay}
                className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }}>
                {t('confirm')}
              </PendingButton>
            </div>
          </div>
        )}

        {error && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{error}</div>}

        <section>
          <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>{t('history')}</h4>
          {debt.payments.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)' }}>{t('noPayments')}</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {debt.payments.map((p) => (
                <li key={p.paymentId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--c-line)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{fmtIsoDate(p.paidDate)}</div>
                    <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                      {t('paymentSplit', { principal: fmt(p.principal), interest: fmt(p.interest) })}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(p.amount)}</div>
                  <button type="button" className="cn-btn ghost" style={{ ...iconHit, padding: 6, flexShrink: 0 }} aria-label={t('deletePayment')}
                    disabled={busy} onClick={() => deletePayment(p.paymentId)}>
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {confirmDelete ? (
          <div style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid var(--c-neg)', borderRadius: 12 }}>
            <p style={{ margin: 0, fontSize: 12 }}>{t('deleteConfirm')}</p>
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
