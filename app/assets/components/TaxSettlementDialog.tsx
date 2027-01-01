'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { yearOf } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import { monthIncome, settlementEffect, SETTLEMENT_KINDS, type IncomeStatus, type TaxSettlement } from '@/lib/taxSettlements'
import AmountInput from '@/components/ui/AmountInput'
import { Choice, EntryDialog, hintText, noteBox, yearOptions } from './bonusForm'
import { Field, fmtIsoDate } from './debtShared'
import { FigureRow, signedVnd } from './saleFigures'

/** The month's income without the settlement in hand; null when the month has no plan. */
type Income = number | null

async function readIncome(ym: string, except?: string): Promise<{ income: Income } | null> {
  const r = await fetch(`/api/v1/monthly-plans?month=${Number(ym.slice(5))}&year=${ym.slice(0, 4)}`, { cache: 'no-store' }).catch(() => null)
  if (r?.status === 404) return { income: null }
  const plan = r?.ok ? await r.json().catch(() => null) : null
  return plan ? { income: monthIncome(Number(plan.salary_vnd), (plan.tax_settlements ?? []).filter((s: TaxSettlement) => s.id !== except)).available } : null
}

/** From next December back three years, newest first. */
function payMonths(today: string, ...more: (string | null)[]): string[] {
  const last = (yearOf(today) + 1) * 12 + 11
  const list = Array.from({ length: 48 }, (_, i) => last - i).map((n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`)
  return [...new Set([...list, ...more.filter((m): m is string => !!m)])].sort().reverse()
}

/**
 * A yearly tax settlement that came through a salary: first what it was, then how the
 * month's income takes it in. That second answer is always the user's.
 */
export default function TaxSettlementDialog({ settlement: given, defaultYear, desktop, onClose, onSaved }: {
  settlement?: TaxSettlement; defaultYear?: number; desktop: boolean; onClose: () => void; onSaved: () => Promise<void>
}) {
  const t = useTranslations('bonuses')
  const [old] = useState(given)
  const today = todayIso()
  const thisMonth = today.slice(0, 7)
  const [taxYear, setTaxYear] = useState(old?.taxYear ?? defaultYear ?? yearOf(today) - 1)
  const [kind, setKind] = useState(old?.kind ?? 'deduction')
  const [amount, setAmount] = useState(old ? String(old.amount) : '')
  const [payYm, setPayYm] = useState(old ? old.payYm ?? '' : thisMonth)
  const [note, setNote] = useState(old?.note ?? '')
  const [step, setStep] = useState<{ income: Income } | null>(null)
  const [status, setStatus] = useState<IncomeStatus | null>(null)
  // What the stored one did to its month, which a move or a delete undoes.
  const undoes = old?.incomeStatus === 'adjusted' && old.payYm ? old.payYm : null
  const [oldIncome, setOldIncome] = useState<Income>(null)
  const loadOld = useCallback(async () => { if (undoes) setOldIncome((await readIncome(undoes, old!.id))?.income ?? null) }, [undoes, old])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the await
  useEffect(() => { loadOld() }, [loadOld])

  const value = Number(amount)
  const effect = settlementEffect({ kind, amount: value })
  const month = payYm && fmtIsoDate(payYm)
  const moved = !!old && old.payYm !== payYm
  const undo = undoes && oldIncome !== null ? `${fmt(oldIncome + settlementEffect(old!))} → ${fmt(oldIncome)}` : null

  async function next() {
    const read = await readIncome(payYm, old?.id)
    if (!read) return false
    setStep(read)
    // Known already for the same month and direction; for anything else it is asked.
    const same = old && !moved && old.kind === kind ? old.incomeStatus : null
    setStatus(read.income === null ? (payYm >= thisMonth ? 'pending' : same === 'history' || same === 'pending' ? same : null) : same === 'adjusted' || same === 'included' ? same : null)
    return true
  }

  const common = {
    desktop, title: t(old ? 'taxEdit' : 'taxTitle'), editing: !!old, url: `/api/v1/tax-settlements${old ? `/${old.id}` : ''}`, onClose, onSaved,
    body: () => ({ tax_year: taxYear, kind, amount_vnd: value, pay_ym: payYm || null, income_status: payYm ? status : 'history', note: note.trim() || null }),
  }
  const text = {
    save: t(step || !payYm ? (old ? 'saveChanges' : 'taxSave') : 'next'), saved: t('taxSaved', { year: taxYear }),
    deleteAsk: old && <>
      <span>{t('taxDeleteAsk', { year: old.taxYear, amount: fmt(old.amount) })}</span>
      {undoes ? undo && <FigureRow strong label={t('incomeOf', { month: fmtIsoDate(undoes) })} value={undo} /> : <span style={hintText}>{t('taxDeleteNoChange')}</span>}
    </>,
    deleteConfirm: t('taxDelete'), deleted: t('taxDeleted'),
  }
  const figures = (rows: [string, string][]): ReactNode => (
    <span style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>{rows.map(([label, v], i) => <FigureRow key={label} label={label} value={v} strong={i === rows.length - 1} />)}</span>
  )
  const income = step?.income ?? null
  const ask = income !== null || (!!step && payYm < thisMonth)

  return (
    <EntryDialog {...common} text={text} next={step || !payYm ? undefined : next} onBack={step ? () => setStep(null) : undefined}
      wrong={{
        amount: value > 0 ? null : t('amountPositive'),
        status: step && ask && !status ? t('taxAnswer') : status === 'adjusted' && income !== null && income + effect < 0 ? t('refused_tax_income_negative') : null,
      }}>
      {(f) => !step ? <>
        <Field id={f.id('year')} label={t('taxYear')}>
          <select id={f.id('year')} className="cn-input" value={taxYear} onChange={(e) => setTaxYear(Number(e.target.value))}>
            {yearOptions(yearOf(today), taxYear).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
        <Choice label={t('taxKind')} value={kind} onChange={setKind} options={SETTLEMENT_KINDS.map((v) => ({ value: v, label: t(`taxKind_${v}`) }))} />
        <Field id={f.id('amount')} label={t('amountShort')}>
          <AmountInput {...f.input('amount')} autoFocus={!old} placeholder="0" value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <Field id={f.id('month')} label={t('payMonth')} hint={payYm ? undefined : t('payMonthHint')}>
          <select id={f.id('month')} className="cn-input" value={payYm} onChange={(e) => setPayYm(e.target.value)}>
            {payMonths(today, old?.payYm ?? null).map((m) => <option key={m} value={m}>{t('monthN', { month: fmtIsoDate(m) })}</option>)}
            <option value="">{t('payMonthNone')}</option>
          </select>
        </Field>
        <Field id={f.id('note')} label={t('note')}>
          <textarea id={f.id('note')} className="cn-input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
        </Field>
        <p style={hintText}>{t('taxHint')}</p>
      </> : <>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--c-muted)' }}>{t('taxSummary', { year: taxYear })} · {t('monthN', { month })} · <strong className="tabular" style={{ color: 'var(--c-ink)' }}>{signedVnd(effect)}</strong></div>
        {moved && undo && (
          <div data-testid="tax-undo" style={{ ...noteBox, display: 'grid', gap: 4 }}>
            <span>{t('taxUndo', { month: fmtIsoDate(undoes!) })}</span>
            <FigureRow strong label={t('incomeOf', { month: fmtIsoDate(undoes!) })} value={undo} />
          </div>
        )}
        {income !== null ? (
          <Choice stacked firstId={f.id('status')} label={t(kind === 'deduction' ? 'taxAskDeduction' : 'taxAskRefund', { month })} value={status} onChange={setStatus}
            options={[
              { value: 'adjusted' as IncomeStatus, label: t('taxApply'), disabled: income + effect < 0, details: income + effect < 0 ? <span style={hintText}>{t('refused_tax_income_negative')}</span> : figures([[t('incomeNow'), fmt(income)], [t(`taxRow_${kind}`), signedVnd(effect)], [t('incomeAfter'), fmt(income + effect)]]) },
              { value: 'included' as IncomeStatus, label: t('taxIncluded'), details: <>{figures([[t('incomeNow'), fmt(income)], [t('incomeChange'), fmt(0)], [t('incomeSaved'), fmt(income)]])}<span style={hintText}>{t('taxIncludedHint')}</span></> },
            ]} />
        ) : ask ? (
          <Choice stacked firstId={f.id('status')} label={t('taxNoPlanPast', { month })} value={status} onChange={setStatus}
            options={[{ value: 'history' as IncomeStatus, label: t('taxKeepHistory') }, { value: 'pending' as IncomeStatus, label: t('taxKeepPending') }]} />
        ) : (
          <div style={{ ...noteBox, display: 'grid', gap: 4 }}><strong>{t('taxPending', { month })}</strong><span>{t('taxPendingHint')}</span></div>
        )}
        {f.error('status')}
        <p style={hintText}>{t('taxNoBalance')}</p>
      </>}
    </EntryDialog>
  )
}
