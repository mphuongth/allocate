'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FIRST_BONUS_YEAR, TAX_AT_RECEIPT, yearOf, type Bonus } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import { Field } from './debtShared'
import { Choice, EntryDialog, bonusBody } from './bonusForm'

const SUGGESTIONS = ['suggestTet', 'suggest13', 'suggestPerformance', 'suggestProject'] as const

/** Record a bonus, or edit and delete one. Rendered only while open. */
export default function BonusFormDialog({ bonus: given, desktop, onClose, onSaved, onDeleted }: {
  /** The bonus to edit; absent to record one. */
  bonus?: Bonus
  desktop: boolean
  onClose: () => void
  onSaved: () => Promise<void>
  onDeleted: () => void
}) {
  const t = useTranslations('bonuses')
  const today = todayIso()
  // As it was on opening: once deleted it leaves the list this came from.
  const [bonus] = useState(given)
  const [name, setName] = useState(bonus?.name ?? '')
  const [amount, setAmount] = useState(bonus ? String(bonus.amount) : '')
  const [date, setDate] = useState(bonus?.receivedDate ?? today)
  // Follows the date until the user says otherwise.
  const [typedYear, setTypedYear] = useState<string | null>(bonus ? String(bonus.year) : null)
  const [taxAtReceipt, setTaxAtReceipt] = useState(bonus?.taxAtReceipt ?? 'unknown')
  const [settled, setSettled] = useState(bonus?.taxSettled ?? false)
  const [note, setNote] = useState(bonus?.note ?? '')
  const year = typedYear ?? date.slice(0, 4)
  const lastYear = yearOf(today) + 1

  return (
    <EntryDialog
      desktop={desktop} title={t(bonus ? 'editTitle' : 'addTitle')} editing={!!bonus}
      url={bonus ? `/api/v1/bonuses/${bonus.id}` : '/api/v1/bonuses'}
      wrong={{
        name: name.trim() === '' ? t('nameRequired') : null,
        amount: Number(amount) > 0 ? null : t('amountPositive'),
        date: !/^\d{4}-\d{2}-\d{2}$/.test(date) ? t('dateRequired') : date > today ? t('dateFuture') : null,
        year: Number(year) >= FIRST_BONUS_YEAR && Number(year) <= lastYear ? null : t('yearRange', { min: String(FIRST_BONUS_YEAR), max: String(lastYear) }),
      }}
      body={() => bonusBody({ name: name.trim(), amount: Number(amount), receivedDate: date, note: note.trim(), year: Number(year), taxAtReceipt, taxSettled: settled })}
      text={{
        save: t(bonus ? 'saveChanges' : 'save'), saved: t(bonus ? 'changed' : 'saved'), deleteConfirm: t('deleteConfirm'), deleted: t('deleted'),
        deleteAsk: bonus ? t(bonus.taxLines.length > 0 ? 'deleteAskLines' : 'deleteAsk', { name: bonus.name, amount: fmt(bonus.amount), count: bonus.taxLines.length }) : '',
      }}
      onClose={onClose} onSaved={onSaved} onDeleted={onDeleted}
    >
      {(f) => <>
        <Field id={f.id('name')} label={t('name')}>
          <input {...f.input('name')} value={name} placeholder={t('namePlaceholder')} onChange={(e) => { setName(e.target.value); f.touch('name') }} maxLength={200} />
          {f.error('name')}
          {!bonus && (
            <div role="group" aria-label={t('suggestions')} style={{ display: 'flex', flexWrap: 'wrap', columnGap: 6 }}>
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => { setName(t(s)); f.touch('name') }}
                  style={{ minHeight: 44, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)' }}>
                  <span style={{ display: 'block', padding: '5px 10px', border: '1px solid var(--c-line)', borderRadius: 999, background: 'var(--c-card-2)', fontSize: 12 }}>{t(s)}</span>
                </button>
              ))}
            </div>
          )}
        </Field>
        <Field id={f.id('amount')} label={t('amount')}>
          <AmountInput {...f.input('amount')} value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', gap: 10, alignItems: 'start' }}>
          <Field id={f.id('date')} label={t('date')}>
            <DateInput {...f.input('date')} type="date" value={date} max={today} onChange={(e) => { setDate(e.target.value); f.touch('date') }} />
            {f.error('date')}
          </Field>
          <Field id={f.id('year')} label={t('year')}>
            <input {...f.input('year')} inputMode="numeric" maxLength={4} value={year} onChange={(e) => { setTypedYear(e.target.value.replace(/\D/g, '')); f.touch('year') }} />
            {f.error('year')}
          </Field>
        </div>
        <Choice label={t('taxAtReceipt')} value={taxAtReceipt} onChange={setTaxAtReceipt} options={TAX_AT_RECEIPT.map((v) => ({ value: v, label: t(`tax_${v}`) }))} />
        <Choice label={t('status')} value={settled ? 'done' : 'open'} onChange={(v) => setSettled(v === 'done')} options={[{ value: 'open', label: t('statusOpen') }, { value: 'done', label: t('statusDone') }]} />
        {!bonus && <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('totalHint')}</p>}
        <Field id={f.id('note')} label={t('note')}>
          <input id={f.id('note')} className="cn-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </Field>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('notCounted')}</p>
      </>}
    </EntryDialog>
  )
}
