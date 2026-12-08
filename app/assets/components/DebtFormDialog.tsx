'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { DebtData } from '@/features/dashboard/contracts'
import { suggestedMonthlyPayment, type InterestMethod, type DebtKind } from '@/lib/debts'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import DialogShell from '@/components/ui/DialogShell'
import AmountInput from '@/components/ui/AmountInput'
import DecimalInput from '@/components/ui/DecimalInput'
import PendingButton from '@/components/ui/PendingButton'
import { DIALOG_OVERLAY, DIALOG_PANEL, DialogHeader, Field } from './debtShared'

interface Props {
  /** The debt to edit; absent to create one. */
  debt?: DebtData
  onClose: () => void
  onSaved: () => void
}

/**
 * Create or edit a debt. The monthly payment is the contract's number — the
 * "Suggest" button fills it from the terms (lib/debts), but the user can type
 * what the lender actually charges. Rendered only while open.
 */
export default function DebtFormDialog({ debt, onClose, onSaved }: Props) {
  const t = useTranslations('debts')
  const uid = useId()
  const [name, setName] = useState(debt?.debtName ?? '')
  const [kind, setKind] = useState<DebtKind>(debt?.kind ?? 'installment')
  const [lender, setLender] = useState(debt?.lender ?? '')
  const [principal, setPrincipal] = useState(debt ? String(debt.principal) : '')
  const [method, setMethod] = useState<InterestMethod>(debt?.interestMethod ?? 'none')
  const [rate, setRate] = useState(debt && debt.annualRatePct > 0 ? String(debt.annualRatePct) : '')
  const [term, setTerm] = useState(debt ? String(debt.termMonths) : '12')
  const [monthly, setMonthly] = useState(debt ? String(debt.monthlyPayment) : '')
  const [firstDue, setFirstDue] = useState(debt?.firstDueDate ?? todayIso())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const principalNum = Number(principal)
  const rateNum = method === 'none' ? 0 : Number(rate)
  const termNum = Number(term)
  const monthlyNum = Number(monthly)
  const termOk = Number.isInteger(termNum) && termNum >= 1 && termNum <= 600
  const rateOk = method === 'none' || (rateNum > 0 && rateNum <= 100)
  const canSave = !saving && name.trim() !== '' && principalNum > 0 && termOk && rateOk && monthlyNum > 0 && /^\d{4}-\d{2}-\d{2}$/.test(firstDue)
  const canSuggest = principalNum > 0 && termOk && rateOk

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(debt ? `/api/v1/debts/${debt.debtId}` : '/api/v1/debts', {
        method: debt ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          debt_name: name.trim(), kind, lender: lender.trim(), principal_vnd: principalNum,
          interest_method: method, annual_rate_pct: rateNum, term_months: termNum,
          monthly_payment_vnd: monthlyNum, first_due_date: firstDue,
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        // Terms that the payments already recorded would overpay.
        if (typeof j?.excess_vnd === 'number') throw new Error(t('termsOverpaid', { amount: fmt(j.excess_vnd) }))
        throw new Error(j?.error || t('error'))
      }
      onSaved()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  const id = (s: string) => `${uid}-${s}`
  const title = debt ? t('editDebt') : t('addDebt')

  return (
    <DialogShell onClose={onClose} labelledBy={id('title')} dismissOnClickAway={!saving}
      overlayStyle={DIALOG_OVERLAY} panelStyle={DIALOG_PANEL}>
      <DialogHeader id={id('title')} title={title} closeLabel={t('close')} onClose={onClose} />
      <div style={{ padding: '18px 20px', overflowY: 'auto', display: 'grid', gap: 14 }}>
        <Field id={id('name')} label={t('name')}>
          <input id={id('name')} className="cn-input" value={name} placeholder={t('namePlaceholder')}
            onChange={(e) => setName(e.target.value)} maxLength={200} />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field id={id('kind')} label={t('kind')}>
            <select id={id('kind')} className="cn-input" value={kind} onChange={(e) => setKind(e.target.value as DebtKind)}>
              <option value="installment">{t('kindInstallment')}</option>
              <option value="loan">{t('kindLoan')}</option>
            </select>
          </Field>
          <Field id={id('lender')} label={t('lender')}>
            <input id={id('lender')} className="cn-input" value={lender} onChange={(e) => setLender(e.target.value)} maxLength={200} />
          </Field>
        </div>
        <Field id={id('principal')} label={t('principal')}>
          <AmountInput id={id('principal')} className="cn-input" value={principal} onChange={setPrincipal} />
        </Field>
        <Field id={id('method')} label={t('method')}
          hint={method === 'reducing' ? t('methodHintReducing') : method === 'flat' ? t('methodHintFlat') : undefined}>
          <select id={id('method')} className="cn-input" value={method} onChange={(e) => setMethod(e.target.value as InterestMethod)}>
            <option value="none">{t('methodNone')}</option>
            <option value="reducing">{t('methodReducing')}</option>
            <option value="flat">{t('methodFlat')}</option>
          </select>
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: method === 'none' ? '1fr' : '1fr 1fr', gap: 10 }}>
          {method !== 'none' && (
            <Field id={id('rate')} label={t('rate')}>
              <DecimalInput id={id('rate')} className="cn-input" value={rate} onChange={setRate} />
            </Field>
          )}
          <Field id={id('term')} label={t('term')}>
            <input id={id('term')} className="cn-input" inputMode="numeric" value={term}
              onChange={(e) => setTerm(e.target.value.replace(/\D/g, ''))} />
          </Field>
        </div>
        <Field id={id('monthly')} label={t('monthlyPayment')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
            <AmountInput id={id('monthly')} className="cn-input" value={monthly} onChange={setMonthly} />
            <button type="button" className="cn-btn ghost" disabled={!canSuggest}
              style={{ border: '1px solid var(--c-line)', fontSize: 12 }}
              onClick={() => setMonthly(String(suggestedMonthlyPayment(principalNum, method, rateNum, termNum)))}>
              {t('suggest')}
            </button>
          </div>
        </Field>
        <Field id={id('due')} label={t('firstDue')}>
          <input id={id('due')} type="date" className="cn-input" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} />
        </Field>
        {error && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button type="button" onClick={onClose} className="cn-btn ghost"
            style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}>
            {t('cancel')}
          </button>
          <PendingButton pending={saving} pendingLabel={t('saving')} onClick={save} disabled={!canSave}
            className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', opacity: canSave || saving ? 1 : 0.6 }}>
            {t('save')}
          </PendingButton>
        </div>
      </div>
    </DialogShell>
  )
}
