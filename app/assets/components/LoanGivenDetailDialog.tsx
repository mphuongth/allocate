'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import type { LoanGivenData } from '@/features/dashboard/contracts'
import { extensionInterest, loanDueDate, splitOf } from '@/lib/loansGiven'
import { fmt } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import AmountInput from '@/components/ui/AmountInput'
import PendingButton from '@/components/ui/PendingButton'
import { DEBT_STATUS_COLOR, DEBT_STATUS_KEY, DebtDialog, Field, fmtIsoDate } from './debtShared'
import { loanBody, loanErrorMessage } from './loanGivenShared'
import { iconHit } from './iconHit'
import DateInput from '@/components/ui/DateInput'

interface Props {
  loan: LoanGivenData
  /** Centred modal on desktop, bottom sheet on a phone. */
  desktop: boolean
  onClose: () => void
  onEdit: () => void
  onChanged: () => void
}

/**
 * One loan given: what is still to come back, the money received (each split
 * into principal and interest by lib/loansGiven), recording a receipt,
 * extending a loan, and deleting. Reads the loan from props, so a refresh after
 * a write shows the new figures in place.
 */
export default function LoanGivenDetailDialog({ loan, desktop, onClose, onEdit, onChanged }: Props) {
  const t = useTranslations('loansGiven')
  const uid = useId()
  // One action panel at a time, so there is only ever one "Confirm".
  const [mode, setMode] = useState<'receipt' | 'extend' | null>(null)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(() => todayIso())
  const [months, setMonths] = useState('1')
  const [typedTotal, setTypedTotal] = useState<string | null>(null)
  const [confirmReceipt, setConfirmReceipt] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(url: string, init: RequestInit, excessKey: 'overReceived' | 'termsOverReceived', after: () => void) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, init)
      if (!res.ok) throw new Error(loanErrorMessage(t, await res.json().catch(() => ({})), excessKey))
      after()
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // Extending: the same rate on the principal still out, for the months added
  // (lib/loansGiven). The new total is a suggestion the owner can overwrite.
  const monthsNum = Number(months)
  const monthsOk = Number.isInteger(monthsNum) && monthsNum >= 1 && loan.termMonths + monthsNum <= 600
  const extra = monthsOk ? extensionInterest(loan.principalOutstanding, loan.annualRatePct, monthsNum) : 0
  const newTotal = typedTotal ?? String(loan.totalDue + extra)
  const newTotalNum = Number(newTotal)

  const recordReceipt = () => send(`/api/v1/loans-given/${loan.loanId}/receipts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ received_date: date, amount_vnd: Number(amount) }),
  }, 'overReceived', () => { setMode(null); setAmount('') })

  const extend = () => send(`/api/v1/loans-given/${loan.loanId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(loanBody({ ...loan, termMonths: loan.termMonths + monthsNum, totalDue: newTotalNum })),
  }, 'termsOverReceived', () => { setMode(null); setTypedTotal(null) })

  const deleteReceipt = (receiptId: string) =>
    send(`/api/v1/loans-given/${loan.loanId}/receipts/${receiptId}`, { method: 'DELETE' }, 'overReceived', () => setConfirmReceipt(null))

  const deleteLoan = () => send(`/api/v1/loans-given/${loan.loanId}`, { method: 'DELETE' }, 'overReceived', onClose)

  const color = DEBT_STATUS_COLOR[loan.status]
  const open = loan.status !== 'paid_off'
  const amountNum = Number(amount)
  const canReceive = amountNum > 0 && !busy
  // What the server will store with this receipt (lib/loansGiven splitReceipt).
  const preview = amountNum > 0 && amountNum <= loan.remaining ? splitOf(loan.principalOutstanding, loan.remaining, amountNum) : null
  const canExtend = monthsOk && newTotalNum >= loan.totalDue && !busy
  // Three columns on desktop; on a phone each stat is a label-and-amount row.
  const stat = (label: string, value: string) => (
    <div style={desktop ? undefined : { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ fontSize: desktop ? 11 : 12, color: 'var(--c-muted)' }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums', marginTop: desktop ? 2 : 0, whiteSpace: 'nowrap' }}>{value}</div>
    </div>
  )
  const cancelButton = (
    <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}
      onClick={() => { setMode(null); setError(null) }}>
      {t('cancel')}
    </button>
  )

  return (
    <DebtDialog desktop={desktop} titleId={`${uid}-title`} title={loan.borrowerName} closeLabel={t('close')} onClose={onClose}
      dismissOnClickAway={!busy} gap={16}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{t('remaining')}</div>
          <div style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(loan.remaining)}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, fontSize: 12 }}>
            <span style={{ color, fontWeight: 600 }}>{t(DEBT_STATUS_KEY[loan.status])}</span>
            {open && (
              <span style={{ color: 'var(--c-muted)' }}>
                {loan.status === 'overdue' && loan.daysUntilDue !== null
                  ? t('overdueBy', { days: -loan.daysUntilDue })
                  : t('dueOn', { date: fmtIsoDate(loan.dueDate) })}
              </span>
            )}
          </div>
          <div style={{ height: 4, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden', marginTop: 10 }}>
            <div style={{ height: '100%', width: `${Math.min(loan.progressPct, 100)}%`, background: color }} />
          </div>
          <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 8 }}>
            {t('terms', { principal: fmt(loan.principal), rate: loan.annualRatePct, term: loan.termMonths, total: fmt(loan.totalDue) })}
          </div>
          {loan.note && <div style={{ fontSize: 12, marginTop: 4 }}>{loan.note}</div>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(3, 1fr)' : '1fr', gap: desktop ? 10 : 8 }}>
          {stat(t('received'), fmt(loan.received))}
          {stat(t('principalRecovered'), fmt(loan.principalRecovered))}
          {stat(t('interestReceived'), fmt(loan.interestReceived))}
        </div>

        {open && mode === null && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }} onClick={() => setMode('receipt')}>
              {t('logReceipt')}
            </button>
            <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}
              onClick={() => { setMode('extend'); setMonths('1'); setTypedTotal(null) }}>
              {t('extend')}
            </button>
          </div>
        )}

        {mode === 'receipt' && (
          <div style={{ display: 'grid', gap: 10, padding: 14, background: 'var(--c-card-2)', borderRadius: 12 }}>
            <Field id={`${uid}-amount`} label={t('receiptAmount')}>
              <AmountInput id={`${uid}-amount`} className="cn-input" value={amount} onChange={setAmount} />
            </Field>
            <Field id={`${uid}-date`} label={t('receiptDate')}>
              <DateInput id={`${uid}-date`} type="date" className="cn-input" value={date} min={loan.lentDate} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
            </Field>
            {preview && (
              <div data-testid="receipt-split-preview" style={{ display: 'grid', gap: 2, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ fontWeight: 600 }}>{t('splitPreview', { principal: fmt(preview.principal), interest: fmt(preview.interest) })}</span>
                <span style={{ color: 'var(--c-muted)' }}>{t('splitPreviewAfter', { remaining: fmt(loan.remaining - amountNum) })}</span>
                <span style={{ color: 'var(--c-muted)' }}>{t('splitFixed')}</span>
              </div>
            )}
            <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('cashNotTrackedReceived')}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              {cancelButton}
              <PendingButton pending={busy} pendingLabel={t('saving')} onClick={recordReceipt} disabled={!canReceive}
                className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }}>
                {t('confirm')}
              </PendingButton>
            </div>
          </div>
        )}

        {mode === 'extend' && (
          <div style={{ display: 'grid', gap: 10, padding: 14, background: 'var(--c-card-2)', borderRadius: 12 }}>
            <Field id={`${uid}-months`} label={t('extendMonths')}>
              <input id={`${uid}-months`} className="cn-input" inputMode="numeric" value={months}
                onChange={(e) => { setMonths(e.target.value.replace(/\D/g, '')); setTypedTotal(null) }} />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
              <span style={{ color: 'var(--c-muted)' }}>{t('extendInterest', { principal: fmt(loan.principalOutstanding) })}</span>
              <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>+{fmt(extra)}</span>
            </div>
            {loan.received > 0 && <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('extendKeepsPast')}</p>}
            <Field id={`${uid}-total`} label={t('extendNewTotal')}>
              <AmountInput id={`${uid}-total`} className="cn-input" value={newTotal} onChange={setTypedTotal} />
            </Field>
            {monthsOk && (
              <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                {t('extendNewDue', { date: fmtIsoDate(loanDueDate(loan.lentDate, loan.termMonths + monthsNum)) })}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              {cancelButton}
              <PendingButton pending={busy} pendingLabel={t('saving')} onClick={extend} disabled={!canExtend}
                className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }}>
                {t('confirm')}
              </PendingButton>
            </div>
          </div>
        )}

        {error && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{error}</div>}

        <section>
          <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>{t('history')}</h4>
          {loan.receipts.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)' }}>{t('noReceipts')}</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {loan.receipts.map((r) => (
                <li key={r.receiptId} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--c-line)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{fmtIsoDate(r.receivedDate)}</div>
                    <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                      {t('receiptSplit', { principal: fmt(r.principal), interest: fmt(r.interest) })}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(r.amount)}</div>
                  <button type="button" className="cn-btn ghost" style={{ ...iconHit, padding: 6, flexShrink: 0 }} aria-label={t('deleteReceipt')}
                    disabled={busy} onClick={() => setConfirmReceipt(r.receiptId)}>
                    <Trash2 size={14} />
                  </button>
                  {confirmReceipt === r.receiptId && (
                    <div style={{ flexBasis: '100%', display: 'grid', gap: 8, padding: 12, border: '1px solid var(--c-neg)', borderRadius: 12 }}>
                      <p style={{ margin: 0, fontSize: 12 }}>{t('deleteReceiptConfirm', { amount: fmt(r.amount), date: fmtIsoDate(r.receivedDate) })}</p>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }} onClick={() => setConfirmReceipt(null)}>
                          {t('cancel')}
                        </button>
                        <button type="button" className="cn-btn" disabled={busy} onClick={() => deleteReceipt(r.receiptId)}
                          style={{ flex: 1, justifyContent: 'center', background: 'var(--c-neg-fill)', color: '#fff' }}>
                          {t('deleteYes')}
                        </button>
                      </div>
                    </div>
                  )}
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
              <button type="button" className="cn-btn" disabled={busy} onClick={deleteLoan}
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
