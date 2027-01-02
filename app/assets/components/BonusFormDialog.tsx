'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { bonusBalance, bonusShortfall, yearOf, yearStat, type Bonus, type BonusData } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import { bonusNet, isAhead, settlementEffect, settlementsOf, type TaxSettlement } from '@/lib/taxSettlements'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import { Field, fmtIsoDate } from './debtShared'
import { Choice, EntryDialog, hintText, noteBox, TaxOpenTag, yearOptions } from './bonusForm'
import { FigureRow, figureCard, signedVnd } from './saleFigures'

const SUGGESTIONS = ['suggestTet', 'suggest13', 'suggestPerformance', 'suggestProject'] as const

/** Writing a bonus down, or correcting one. `bonus` is the one being edited. */
export default function BonusFormDialog({ bonus: given, data, desktop, onClose, onSaved, onShowFlow }: {
  bonus?: Bonus; data: BonusData & { settlements: TaxSettlement[] }; desktop: boolean; onClose: () => void
  /** With the day it was received. */
  onSaved: (received: string) => Promise<void>
  onShowFlow: () => void
}) {
  const t = useTranslations('bonuses')
  // As it was on opening: once deleted it leaves the list while the form still closes.
  const [bonus] = useState(given)
  const [name, setName] = useState(bonus?.name ?? '')
  const [amount, setAmount] = useState(bonus ? String(bonus.amount) : '')
  const [date, setDate] = useState(() => bonus?.receivedDate ?? todayIso())
  // Follows the day until the user says which year it is for.
  const [pickedYear, setPickedYear] = useState(bonus?.year ?? null)
  const [taxDone, setTaxDone] = useState(bonus?.taxDone ?? false)
  const [tax] = useState(() => (bonus ? settlementsOf(data.settlements, bonus.id) : []))
  const [note, setNote] = useState(bonus?.note ?? '')
  const [answer, setAnswer] = useState<{ year: number; included: boolean } | null>(bonus ? { year: bonus.year, included: bonus.inYearTotal } : null)
  const today = todayIso()
  const year = pickedYear ?? (date ? yearOf(date) : yearOf(today))

  // The year's typed total may hold this money already. Only the user knows.
  const others = { ...data, bonuses: data.bonuses.filter((b) => b.id !== bonus?.id) }
  const stat = yearStat(others, year)
  const included = stat.typed ? (answer?.year === year ? answer.included : null) : false

  const { net, lowest } = bonusNet(Number(amount), tax, today)
  const entered: Bonus = { id: bonus?.id ?? 'new', name, amount: Number(amount), net, receivedDate: date, note, year, taxDone, inYearTotal: !!included }
  const next = { ...others, bonuses: date ? [...others.bonuses, entered] : others.bonuses }
  const short = bonus ? bonusShortfall(next) : null
  const shortText = short && t('editShort', { amount: fmt(short.short), date: fmtIsoDate(short.date) })
  const sameAmount = entered.amount === bonus?.amount
  // A total saved before its bonuses' tax came in is not asked about again.
  const sameInYear = sameAmount && !!bonus && bonus.year === year && bonus.inYearTotal === included
  const wrong = {
    name: name.trim() ? null : t('nameRequired'),
    amount: !(entered.amount > 0) ? t('amountPositive') : sameAmount ? null : lowest < 0 ? t('refused_bonus_net') : shortText,
    date: !date ? t('dateRequired') : date > today ? t('dateFuture') : sameAmount ? shortText : null,
    inTotal: included === null ? t('inTotalRequired') : included && !sameInYear && stat.typed && stat.included + net > stat.typed.amount ? t('inTotalTooBig') : null,
  }
  const now = bonusBalance(data).left, after = bonusBalance(next).left, without = bonusBalance(others).left
  const blocked = bonus ? bonusShortfall(others) : null
  const start = data.tracking?.startYear
  const later = bonus ? data.uses.filter((u) => u.date >= bonus.receivedDate) : []

  return (
    <EntryDialog
      desktop={desktop} title={t(bonus ? 'editTitle' : 'addTitle')} editing={!!bonus} wrong={wrong}
      url={bonus ? `/api/v1/bonuses/${bonus.id}` : '/api/v1/bonuses'}
      body={() => ({ name: name.trim(), amount_vnd: entered.amount, received_date: date, note: note.trim() || null, bonus_year: year, tax_done: taxDone, in_year_total: !!included })}
      text={{
        save: t(bonus ? 'saveChanges' : 'save'),
        saved: year !== yearOf(date) ? t('savedOtherYear', { year, date: fmtIsoDate(date) }) : t(bonus ? 'changed' : 'saved'),
        deleteAsk: bonus && <>
          <span>{t('deleteAsk', { name: bonus.name, amount: fmt(bonus.amount) })}</span>
          {tax.length > 0 && <span>{t('deleteKeepsTax', { count: tax.length })}</span>}
          {without !== now && <FigureRow label={t('left')} value={`${fmt(now)} → ${fmt(without)}`} />}
        </>,
        deleteConfirm: t('deleteConfirm'), deleted: t('deleted'),
      }}
      deleteBlocked={blocked && <>
        <strong>{t('deleteBlocked', { amount: fmt(blocked.short) })}</strong>
        <div style={{ display: 'grid', gap: 4, maxHeight: 132, overflowY: 'auto' }}>
          {later.map((u) => <FigureRow key={u.id} label={`${fmtIsoDate(u.date)} · ${u.label ?? u.source?.name ?? t(`use_${u.category}`)}`} value={fmt(u.amount)} />)}
        </div>
        <span style={hintText}>{t('deleteBlockedHow')}</span>
        <button type="button" className="cn-btn ghost" onClick={onShowFlow} style={{ justifySelf: 'start', minHeight: 44, color: 'var(--c-navy)' }}>{t('showUses')}</button>
      </>}
      onClose={onClose} onSaved={() => onSaved(date)}
    >
      {(f) => <>
        <Field id={f.id('name')} label={t('name')}>
          <input {...f.input('name')} value={name} maxLength={200} autoFocus={!bonus} placeholder={t('namePlaceholder')} onChange={(e) => { setName(e.target.value); f.touch('name') }} />
          <div role="group" aria-label={t('suggestions')} style={{ display: 'flex', flexWrap: 'wrap', gap: '0 6px' }}>
            {SUGGESTIONS.map((key) => {
              const on = name.trim() === t(key)
              return (
                <button key={key} type="button" aria-pressed={on} onClick={() => setName(t(key))} style={{ minHeight: 44, minWidth: 44, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
                  <span style={{ display: 'block', padding: '5px 10px', borderRadius: 999, fontSize: 12, border: `1px solid ${on ? 'var(--c-navy)' : 'var(--c-line)'}`, background: on ? 'var(--c-navy-tint)' : 'var(--c-field)', color: on ? 'var(--c-navy)' : 'var(--c-ink)' }}>{t(key)}</span>
                </button>
              )
            })}
          </div>
          {f.error('name')}
        </Field>
        <Field id={f.id('amount')} label={t('amount')} hint={t('amountHint')}>
          <AmountInput {...f.input('amount')} placeholder="0" value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, alignItems: 'start' }}>
          <Field id={f.id('date')} label={t('date')}>
            <DateInput type="date" {...f.input('date')} value={date} max={today} onChange={(e) => { setDate(e.target.value); f.touch('date') }} />
            {f.error('date')}
          </Field>
          <Field id={f.id('year')} label={t('year')}>
            <select id={f.id('year')} className="cn-input" value={year} onChange={(e) => setPickedYear(Number(e.target.value))}>
              {yearOptions(yearOf(today) + 1, year).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <p style={{ ...hintText, gridColumn: '1 / -1', marginTop: -4, fontSize: 11 }}>{t('yearHint')}</p>
        </div>
        {stat.typed && (
          <div style={{ display: 'grid', gap: 6 }}>
            <Choice stacked firstId={f.id('inTotal')} label={t('inTotalAsk', { year, amount: fmt(stat.typed.amount) })} value={included === null ? null : included ? 'yes' : 'no'}
              onChange={(v) => setAnswer({ year, included: v === 'yes' })}
              options={[{ value: 'yes', label: t('inTotalYes') }, { value: 'no', label: t('inTotalNo', { amount: fmt(stat.total + net) }) }]} />
            {f.error('inTotal')}
          </div>
        )}
        {bonus && (
          <div data-testid="bonus-net" style={{ ...figureCard, gap: 6 }}>
            {!taxDone && <span><TaxOpenTag /></span>}
            <FigureRow label={t('amount')} value={fmt(entered.amount)} />
            {tax.map((s) => {
              const ahead = isAhead(s, today)
              const label = `${t(s.kind === 'deduction' ? 'netTaken' : 'netBack')} · ${s.payYm ? t('monthN', { month: fmtIsoDate(s.payYm) }) : t('payMonthNone')}`
              return <FigureRow key={s.id} label={ahead ? `${label} (${t('netAhead')})` : label} value={signedVnd(settlementEffect(s))} color={ahead ? 'var(--c-muted)' : undefined} />
            })}
            <FigureRow strong label={t('net')} value={fmt(net)} />
            <span style={hintText}>{t(tax.length > 0 ? 'netHint' : 'netNone')}</span>
          </div>
        )}
        <Choice label={t('taxState')} value={taxDone ? 'done' : 'open'} onChange={(v) => setTaxDone(v === 'done')} options={[{ value: 'open', label: t('taxOpen') }, { value: 'done', label: t('taxDone') }]} />
        <Field id={f.id('note')} label={t('note')}>
          <textarea id={f.id('note')} className="cn-input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
        </Field>
        {bonus && after !== now && !short && (
          <div data-testid="bonus-effect" style={{ ...figureCard, gap: 4 }}>
            {!sameAmount && <FigureRow label={t('amountShort')} value={`${fmt(bonus.amount)} → ${fmt(entered.amount)}`} />}
            <FigureRow strong label={t('left')} value={`${fmt(now)} → ${fmt(after)}`} />
          </div>
        )}
        {start && date && yearOf(date) < start && <p style={noteBox}>{t('historyOnly', { year: start })}</p>}
        <p style={hintText}>{t('notCounted')}</p>
      </>}
    </EntryDialog>
  )
}
