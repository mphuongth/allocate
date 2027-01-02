'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { LoanGivenData } from '@/features/dashboard/contracts'
import { suggestedTotalDue } from '@/lib/loansGiven'
import { todayIso } from '@/lib/dates'
import AmountInput from '@/components/ui/AmountInput'
import DecimalInput from '@/components/ui/DecimalInput'
import PendingButton from '@/components/ui/PendingButton'
import { DebtDialog, Field, dialogFooter } from './debtShared'
import { loanBody, loanErrorMessage } from './loanGivenShared'
import DateInput from '@/components/ui/DateInput'

interface Props {
  /** The loan to edit; absent to create one. */
  loan?: LoanGivenData
  /** Centred modal on desktop, bottom sheet on a phone. */
  desktop: boolean
  onClose: () => void
  onSaved: () => void
}

/**
 * Lending above this yearly rate is over the cap for loans between
 * individuals in Vietnam's Civil Code 2015, Art. 468. A warning, not a block:
 * the app records what was agreed, and the owner checks the law.
 */
const RATE_CAP_PCT = 20

/**
 * Create or edit a loan given. The total to get back follows principal, rate
 * and term (lib/loansGiven) until the owner types their own — then it stays
 * theirs until they press "Recalculate". Rendered only while open.
 */
export default function LoanGivenFormDialog({ loan, desktop, onClose, onSaved }: Props) {
  const t = useTranslations('loansGiven')
  const uid = useId()
  const [borrower, setBorrower] = useState(loan?.borrowerName ?? '')
  const [principal, setPrincipal] = useState(loan ? String(loan.principal) : '')
  const [rate, setRate] = useState(loan && loan.annualRatePct > 0 ? String(loan.annualRatePct) : '')
  const [term, setTerm] = useState(loan ? String(loan.termMonths) : '12')
  // An existing loan's total is what was agreed, so it starts as the owner's.
  const [typedTotal, setTypedTotal] = useState<string | null>(loan ? String(loan.totalDue) : null)
  const [lentDate, setLentDate] = useState(loan?.lentDate ?? todayIso())
  const [note, setNote] = useState(loan?.note ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const principalNum = Number(principal)
  const rateNum = rate === '' ? 0 : Number(rate)
  const termNum = Number(term)
  const termOk = Number.isInteger(termNum) && termNum >= 1 && termNum <= 600
  const rateOk = Number.isFinite(rateNum) && rateNum >= 0 && rateNum <= 100
  const suggested = principalNum > 0 && termOk && rateOk ? suggestedTotalDue(principalNum, rateNum, termNum) : 0
  const total = typedTotal ?? (suggested > 0 ? String(suggested) : '')
  const totalNum = Number(total)
  const canSave = !saving && borrower.trim() !== '' && principalNum > 0 && termOk && rateOk
    && totalNum >= principalNum && /^\d{4}-\d{2}-\d{2}$/.test(lentDate) && lentDate <= todayIso()

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(loan ? `/api/v1/loans-given/${loan.loanId}` : '/api/v1/loans-given', {
        method: loan ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loanBody({
          borrowerName: borrower.trim(), note: note.trim(), principal: principalNum, annualRatePct: rateNum,
          termMonths: termNum, totalDue: totalNum, lentDate,
        })),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(loanErrorMessage(t, j, 'termsOverReceived'))
      }
      onSaved()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  const id = (s: string) => `${uid}-${s}`

  return (
    <DebtDialog desktop={desktop} titleId={id('title')} title={loan ? t('editLoan') : t('addLoan')} closeLabel={t('close')}
      onClose={onClose} dismissOnClickAway={!saving} gap={14}>
        <Field id={id('borrower')} label={t('borrower')}>
          <input id={id('borrower')} className="cn-input" value={borrower} placeholder={t('borrowerPlaceholder')}
            onChange={(e) => setBorrower(e.target.value)} maxLength={200} />
        </Field>
        <Field id={id('principal')} label={t('principal')}>
          <AmountInput id={id('principal')} className="cn-input" value={principal} onChange={setPrincipal} />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field id={id('rate')} label={t('rate')}>
            <DecimalInput rate id={id('rate')} className="cn-input" value={rate} onChange={setRate} />
          </Field>
          <Field id={id('term')} label={t('term')}>
            <input id={id('term')} className="cn-input" inputMode="numeric" value={term}
              onChange={(e) => setTerm(e.target.value.replace(/\D/g, ''))} />
          </Field>
        </div>
        <p style={{ margin: '-6px 0 0', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('rateHint')}</p>
        {rateNum > RATE_CAP_PCT && (
          <div style={{ padding: '8px 10px', borderRadius: 10, background: 'var(--c-warn-tint)', color: 'var(--c-warn)', fontSize: 12, lineHeight: 1.4 }}>
            {t('rateAboveCap')}
          </div>
        )}
        <Field id={id('total')} label={t('totalDue')} hint={t('totalHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
            <AmountInput id={id('total')} className="cn-input" value={total} onChange={setTypedTotal} />
            <button type="button" className="cn-btn ghost" disabled={suggested === 0}
              style={{ border: '1px solid var(--c-line)', fontSize: 12 }}
              onClick={() => setTypedTotal(null)}>
              {t('recalculate')}
            </button>
          </div>
        </Field>
        <Field id={id('lent')} label={t('lentDate')}>
          <DateInput id={id('lent')} type="date" className="cn-input" value={lentDate} max={todayIso()} onChange={(e) => setLentDate(e.target.value)} />
        </Field>
        <Field id={id('note')} label={t('note')}>
          <input id={id('note')} className="cn-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </Field>
        {!loan && <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('cashNotTrackedLent')}</p>}
        {error && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, ...dialogFooter(desktop) }}>
          <button type="button" onClick={onClose} className="cn-btn ghost"
            style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}>
            {t('cancel')}
          </button>
          <PendingButton pending={saving} pendingLabel={t('saving')} onClick={save} disabled={!canSave}
            className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', opacity: canSave || saving ? 1 : 0.6 }}>
            {t('save')}
          </PendingButton>
        </div>
    </DebtDialog>
  )
}
