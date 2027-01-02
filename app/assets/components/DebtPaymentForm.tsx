'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { DebtData } from '@/features/dashboard/contracts'
import { previewPayment, type PaymentKind } from '@/lib/debts'
import { fmt } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import PendingButton from '@/components/ui/PendingButton'
import { useBonusFunding } from './BonusFunding'
import { Field, fmtIsoDate } from './debtShared'
import { MissingLine } from './tradeUi'

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`

export function PreviewRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px', fontSize: 12, fontWeight: strong ? 600 : undefined }}>
      <span style={{ color: strong ? undefined : 'var(--c-muted)' }}>{label}</span>
      <span style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  )
}

/** What a payment changes, in the two rows a delete shows too. */
export function OwedAfter({ before, after, label }: { before: number; after: number; label: string }) {
  const t = useTranslations('debts')
  return (
    <>
      <PreviewRow label={label} value={fmt(after)} strong />
      <PreviewRow label={t('previewNetWorth')} value={signed(before - after)} />
    </>
  )
}

type Mode = 'full' | 'part' | 'extra'
const MODES: readonly Mode[] = ['full', 'part', 'extra']
const kindOf = (mode: Mode): PaymentKind => (mode === 'extra' ? 'extra_principal' : 'installment')

export interface PaymentBody {
  paid_date: string
  amount_vnd: number
  kind: PaymentKind
  interest_vnd: number | null
  closes_period: boolean
  /** The part a bonus pays. */
  bonus_vnd?: number
}

/**
 * Recording a payment, or correcting one: what it is (a whole period, part of one,
 * or extra principal), how much, and what it will leave. The split is Cairn's
 * estimate until the user copies the interest off the lender's statement.
 */
export default function DebtPaymentForm({ debt, payment, fromBonus, busy, onCancel, onSubmit }: {
  debt: DebtData
  /** The recorded payment being corrected. */
  payment?: DebtData['payments'][number]
  /** Paid with bonus money. */
  fromBonus?: boolean
  busy: boolean
  onCancel: () => void
  onSubmit: (body: PaymentBody) => void
}) {
  const t = useTranslations('debts')
  const uid = useId()
  const wholePeriod = debt.periodShort ?? Math.min(debt.monthlyPayment, debt.outstanding)
  // Recorded before there were kinds, a payment settled one period whatever its
  // size: said here, so that saving it unchanged changes nothing.
  const legacy = !!payment && !payment.kind
  const [mode, setMode] = useState<Mode>(() => (payment?.kind === 'extra_principal' ? 'extra' : payment && payment.amount < debt.monthlyPayment ? 'part' : 'full'))
  const [amount, setAmount] = useState(String(payment?.amount ?? wholePeriod))
  const [date, setDate] = useState(() => payment?.paidDate ?? todayIso())
  const [interest, setInterest] = useState(payment?.statementInterest != null ? String(payment.statementInterest) : '')
  const [closes, setCloses] = useState(payment ? payment.closesPeriod === true || (legacy && payment.amount < debt.monthlyPayment) : false)

  const today = todayIso()
  const amountNum = Number(amount)
  const kind = kindOf(mode)
  const statementInterest = interest === '' ? null : Number(interest)
  const interestTooBig = statementInterest !== null && statementInterest > amountNum
  const valid = amountNum > 0 && !!date && date <= today && !interestTooBig
  const run = (closesPeriod: boolean) => previewPayment(debt, today, { paidDate: date, amount: amountNum, kind, statementInterest, closesPeriod }, payment?.paymentId)
  // Whether the money alone settles the period decides if there is anything to confirm.
  const byMoney = valid ? run(false) : null
  const mayClose = kind === 'installment' && byMoney !== null && !byMoney.periodDone
  const closesPeriod = mayClose && closes
  const preview = closesPeriod ? run(true) : byMoney
  const ok = preview !== null && preview.excess === 0
  const due = payment ? null : debt.nextDueDate

  const pick = (next: Mode) => {
    setMode(next)
    if (payment) return
    // A part or an extra amount is the user's own figure; a whole period is known.
    setAmount(next === 'full' ? String(wholePeriod) : '')
    setCloses(false)
  }

  const funding = useBonusFunding({ fromBonus, sourceId: payment?.paymentId, amount: amountNum, date })

  const notes = ok ? [
    ...(preview.owedAfter === 0 ? [t('previewSettles')]
      : kind === 'extra_principal' ? [t('previewExtra')]
      : closesPeriod ? [t('previewClosed', { period: preview.period })]
      : !preview.periodDone ? [t('previewPartial', { period: preview.period, amount: fmt(preview.shortAfter) })]
      : !payment && amountNum > wholePeriod ? [t('previewOver', { amount: fmt(amountNum - wholePeriod) })] : []),
    ...(due && kind === 'installment' && statementInterest === null && date < due ? [t('previewEarly', { date: fmtIsoDate(due) })] : due && date > due ? [t('previewLate', { date: fmtIsoDate(due) })] : []),
    ...(debt.payments.some((p) => p.paymentId !== payment?.paymentId && p.paidDate > date) ? [t('previewLater')] : []),
    t(statementInterest === null ? 'previewEstimate' : 'previewStatement'),
  ] : []

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, padding: 14, background: 'var(--c-card-2)', borderRadius: 12 }}>
      {payment && <div style={{ fontSize: 13, fontWeight: 600 }}>{t('editPaymentTitle')}</div>}
      <div role="radiogroup" aria-label={t('payKind')} style={{ display: 'grid', gap: 6 }}>
        {MODES.map((m) => (
          <label key={m} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '8px 12px', borderRadius: 10, cursor: 'pointer', background: 'var(--c-card)', border: `1px solid ${mode === m ? 'var(--c-navy)' : 'var(--c-line)'}` }}>
            <input type="radio" name={`${uid}-mode`} checked={mode === m} onChange={() => pick(m)} style={{ accentColor: 'var(--c-navy)', flexShrink: 0 }} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>{t(`pay_${m}`)}</span>
              <span style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>
                {m === 'full' && !payment ? t('pay_full_amount', { period: debt.currentPeriod ?? debt.paidCount + 1, amount: fmt(wholePeriod) }) : t(`pay_${m}_hint`)}
              </span>
            </span>
          </label>
        ))}
      </div>
      <Field id={`${uid}-amount`} label={t('paymentAmount')}>
        <AmountInput id={`${uid}-amount`} className="cn-input" value={amount} onChange={setAmount} />
      </Field>
      <Field id={`${uid}-date`} label={t('paymentDate')}>
        <DateInput id={`${uid}-date`} type="date" className="cn-input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <details open={interest !== '' || undefined} style={{ fontSize: 12 }}>
        <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 600, color: 'var(--c-navy)' }}>{t('statement')}</summary>
        <div style={{ display: 'grid', gap: 6 }}>
          <Field id={`${uid}-interest`} label={t('statementInterest')}>
            <AmountInput id={`${uid}-interest`} className="cn-input" value={interest} onChange={setInterest} />
          </Field>
          <p style={{ margin: 0, color: interestTooBig ? 'var(--c-neg)' : 'var(--c-muted)', lineHeight: 1.4 }}>
            {interestTooBig ? t('statementTooBig') : statementInterest !== null && amountNum > 0 ? t('statementPrincipal', { amount: fmt(amountNum - statementInterest) }) : t('statementHint')}
          </p>
        </div>
      </details>
      {mayClose && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 12, lineHeight: 1.4, cursor: 'pointer' }}>
          <input type="checkbox" checked={closes} onChange={(e) => setCloses(e.target.checked)} style={{ accentColor: 'var(--c-navy)', flexShrink: 0 }} />
          {t('closesPeriod')}
        </label>
      )}
      {preview && preview.excess > 0 && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{t('previewExcess', { amount: fmt(preview.excess) })}</div>
      )}
      {ok && (
        <div data-testid="payment-preview" style={{ display: 'grid', gap: 5, padding: 12, borderRadius: 10, background: 'var(--c-card)', border: '1px solid var(--c-line)' }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{t('previewTitle')}</div>
          <PreviewRow label={t('previewTotal')} value={fmt(amountNum)} />
          <PreviewRow label={t('previewPrincipal')} value={fmt(preview.principal)} />
          <PreviewRow label={t('previewInterest')} value={fmt(preview.interest)} />
          <PreviewRow label={t(payment ? 'previewBeforeEdit' : 'previewBefore')} value={fmt(preview.owedBefore)} />
          <OwedAfter label={t(payment ? 'previewAfterEdit' : 'previewAfter')} before={preview.owedBefore} after={preview.owedAfter} />
          <PreviewRow strong label={t('previewPeriod', { period: preview.period })} value={preview.periodDone ? t('periodMet') : t('periodShort', { amount: fmt(preview.shortAfter) })} />
          <PreviewRow label={t('previewNext')} value={preview.nextDueDate ? fmtIsoDate(preview.nextDueDate) : t('previewDone')} />
          <ul style={{ margin: '4px 0 0', paddingLeft: 16, listStyle: 'disc', display: 'grid', gap: 3, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>
            {notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </div>
      )}
      {funding.view}
      {!fromBonus && <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('cashNotTracked')}</p>}
      {/* In view while the fields above scroll, so what it records and the button are seen together. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, minHeight: 60, position: 'sticky', bottom: 0, padding: '8px 0', background: 'var(--c-card-2)' }}>
        {ok && funding.problem && <MissingLine onClick={funding.reveal}>{funding.problem}</MissingLine>}
        <button type="button" className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }} onClick={onCancel}>
          {t('cancel')}
        </button>
        <PendingButton pending={busy} pendingLabel={t('saving')} disabled={!ok || busy || funding.problem === ''} aria-disabled={funding.problem ? true : undefined} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', opacity: funding.problem ? 0.55 : undefined }}
          onClick={() => funding.problem ? funding.reveal() : onSubmit({ paid_date: date, amount_vnd: amountNum, kind, interest_vnd: statementInterest, closes_period: closesPeriod, ...(funding.part !== undefined && { bonus_vnd: funding.part }) })}>
          {t('confirm')}
        </PendingButton>
      </div>
    </div>
  )
}
