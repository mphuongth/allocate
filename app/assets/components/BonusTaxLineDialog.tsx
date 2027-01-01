'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { TAX_LINE_KINDS, type Bonus, type BonusTaxLine } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import { Field } from './debtShared'
import { Choice, EntryDialog } from './bonusForm'

/** Record tax taken from a bonus or given back, or edit and delete such a line. Rendered only while open. */
export default function BonusTaxLineDialog({ bonus, line: given, desktop, onClose, onSaved }: {
  bonus: Bonus
  /** The line to edit; absent to record one. */
  line?: BonusTaxLine
  desktop: boolean
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const t = useTranslations('bonuses')
  const today = todayIso()
  // As it was on opening: once deleted it leaves the bonus.
  const [line] = useState(given)
  const [kind, setKind] = useState(line?.kind ?? 'deduction')
  const [amount, setAmount] = useState(line ? String(line.amount) : '')
  const [date, setDate] = useState(line?.date ?? today)
  const [note, setNote] = useState(line?.note ?? '')
  const url = `/api/v1/bonuses/${bonus.id}/tax-lines`

  return (
    <EntryDialog
      desktop={desktop} title={t(line ? 'editLine' : 'addLine')} editing={!!line} url={line ? `${url}/${line.id}` : url}
      wrong={{
        amount: Number(amount) > 0 ? null : t('amountPositive'),
        date: !/^\d{4}-\d{2}-\d{2}$/.test(date) ? t('lineDateRequired') : date > today ? t('lineDateFuture') : null,
      }}
      body={() => ({ line_date: date, kind, amount_vnd: Number(amount), note: note.trim() })}
      text={{
        save: t(line ? 'saveChanges' : 'saveLine'), saved: t(line ? 'changed' : 'lineSaved'), deleteConfirm: t('lineDeleteConfirm'), deleted: t('lineDeleted'),
        deleteAsk: line ? t('lineDeleteAsk', { kind: t(line.kind), amount: fmt(line.amount) }) : '',
      }}
      onClose={onClose} onSaved={onSaved} onDeleted={onClose}
    >
      {(f) => <>
        <Choice label={t('lineKind')} value={kind} onChange={setKind} options={TAX_LINE_KINDS.map((v) => ({ value: v, label: t(v) }))} />
        <Field id={f.id('amount')} label={t('lineAmount')}>
          <AmountInput {...f.input('amount')} value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <Field id={f.id('date')} label={t('lineDate')}>
          <DateInput {...f.input('date')} type="date" value={date} max={today} onChange={(e) => { setDate(e.target.value); f.touch('date') }} />
          {f.error('date')}
        </Field>
        <Field id={f.id('note')} label={t('note')}>
          <input id={f.id('note')} className="cn-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </Field>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('lineYear', { year: String(bonus.year) })}</p>
      </>}
    </EntryDialog>
  )
}
