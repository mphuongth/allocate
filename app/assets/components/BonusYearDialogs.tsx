'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { bonusBalance, bonusShortfall, yearOf, yearStat, type BonusData } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import { Field, fmtIsoDate } from './debtShared'
import { Choice, EntryDialog, hintText, noteBox, yearOptions } from './bonusForm'
import { FigureRow, figureCard } from './saleFigures'

interface Props { data: BonusData; desktop: boolean; onClose: () => void; onSaved: () => Promise<void> }

/** A year remembered only as a sum: written, corrected, or given up for its single bonuses. */
export function BonusYearTotalDialog({ year: given, data: opened, desktop, onClose, onSaved }: Props & { year?: number }) {
  const t = useTranslations('bonuses')
  const [data] = useState(opened)
  const thisYear = yearOf(todayIso())
  const typed = data.yearTotals.find((y) => y.year === given)
  const free = yearOptions(thisYear).filter((y) => !data.yearTotals.some((total) => total.year === y))
  const [year, setYear] = useState(() => given ?? free.find((y) => y < thisYear) ?? thisYear - 11)
  const [amount, setAmount] = useState(typed ? String(typed.amount) : '')
  const [note, setNote] = useState(typed?.note ?? '')
  const [answer, setAnswer] = useState<{ year: number; covers: boolean } | null>(null)
  const stat = yearStat(data, year)
  const asks = !typed && stat.bonuses.length > 0
  const covers = asks ? (answer?.year === year ? answer.covers : null) : null
  const value = Number(amount)
  const least = typed ? stat.included : covers ? stat.itemized : 0
  const detailed = !!typed && stat.bonuses.length > 0
  return (
    <EntryDialog
      desktop={desktop} title={t(typed ? 'totalEditTitle' : 'totalTitle')} editing url={`/api/v1/bonuses/year-totals/${year}`}
      wrong={{
        amount: !(value > 0) ? t('amountPositive') : value < least && value !== typed?.amount ? t('totalTooSmall', { amount: fmt(least) }) : null,
        covers: asks && covers === null ? t('inTotalRequired') : null,
      }}
      body={() => ({ amount_vnd: value, note: note.trim() || null, ...(asks && { covers }) })}
      text={{
        save: t(typed ? 'saveChanges' : 'totalSave'), saved: t('totalSaved', { year }),
        ...(typed && {
          delete: t(detailed ? 'toItems' : 'delete'),
          deleteAsk: detailed ? <>
            <span>{t('toItemsAsk', { year })}</span>
            <FigureRow label={t('totalNow')} value={fmt(stat.total)} />
            <FigureRow strong label={t('fromItems', { count: stat.bonuses.length })} value={fmt(stat.itemized)} />
          </> : t('totalDeleteAsk', { year, amount: fmt(typed.amount) }),
          deleteConfirm: t(detailed ? 'toItemsYes' : 'totalDelete'), deleted: t(detailed ? 'toItemsDone' : 'totalDeleted', { year }),
        }),
      }}
      onClose={onClose} onSaved={onSaved}
    >
      {(f) => <>
        <p style={hintText}>{t('totalHint')}</p>
        {!typed && (
          <Field id={f.id('year')} label={t('year')}>
            <select id={f.id('year')} className="cn-input" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {(free.includes(year) ? free : [...free, year]).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
        )}
        <Field id={f.id('amount')} label={t('totalAmount', { year })}>
          <AmountInput {...f.input('amount')} autoFocus={!typed} placeholder="0" value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        {asks && (
          <div style={{ display: 'grid', gap: 6 }}>
            <Choice stacked firstId={f.id('covers')} label={t('coversAsk', { year, count: stat.bonuses.length, amount: fmt(stat.itemized) })} value={covers === null ? null : covers ? 'yes' : 'no'}
              onChange={(v) => setAnswer({ year, covers: v === 'yes' })}
              options={[{ value: 'yes', label: t('coversYes', { amount: fmt(value) }) }, { value: 'no', label: t('coversNo', { amount: fmt(value + stat.itemized) }) }]} />
            {f.error('covers')}
          </div>
        )}
        <Field id={f.id('note')} label={t('note')}>
          <textarea id={f.id('note')} className="cn-input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
        </Field>
        {typed && !detailed && <p style={hintText}>{t('toItemsHow')}</p>}
      </>}
    </EntryDialog>
  )
}

/** From which year the money is followed, and what was left by then. */
export function BonusTrackingDialog({ data: opened, desktop, onClose, onSaved }: Props) {
  const t = useTranslations('bonuses')
  const [data] = useState(opened)
  const now = data.tracking
  const thisYear = yearOf(todayIso())
  // By the day received, which is what the balance counts by; a bonus can be for another year.
  const receivedLast = data.bonuses.map((b) => b.receivedDate).sort().at(-1)
  const [startYear, setStartYear] = useState(now?.startYear ?? (receivedLast ? yearOf(receivedLast) : thisYear))
  const [opening, setOpening] = useState(now?.opening ? String(now.opening) : '')
  const next = { ...data, tracking: { startYear, opening: Number(opening) || 0 } }
  const short = bonusShortfall(next)
  const before = bonusBalance(data), after = bonusBalance(next)
  const counted = (from?: number) => (from ? data.bonuses.filter((b) => yearOf(b.receivedDate) >= from).length : 0)
  const leftOut = data.bonuses.filter((b) => yearOf(b.receivedDate) < startYear).sort((a, b) => b.receivedDate.localeCompare(a.receivedDate))
  const row = (label: string, was: string, is: string, strong?: boolean) => <FigureRow strong={strong} label={label} value={now && was !== is ? `${was} → ${is}` : is} />
  return (
    <EntryDialog
      desktop={desktop} title={t(now ? 'trackingEdit' : 'trackingTitle')} editing url="/api/v1/bonuses/tracking"
      wrong={{ start: short ? t('trackingShort', { amount: fmt(short.short), date: fmtIsoDate(short.date) }) : null }}
      body={() => ({ start_year: startYear, opening_balance_vnd: next.tracking.opening })}
      text={{ save: t(now ? 'trackingConfirm' : 'trackingStart'), saved: t('trackingSaved', { year: startYear }) }}
      onClose={onClose} onSaved={onSaved}
    >
      {(f) => <>
        <Field id={f.id('start')} label={t('trackingFrom')} hint={t('trackingHint', { year: startYear })}>
          <select {...f.input('start')} value={startYear} onChange={(e) => { setStartYear(Number(e.target.value)); f.touch('start') }}>
            {yearOptions(thisYear, startYear, ...data.bonuses.map((b) => yearOf(b.receivedDate))).filter((y) => y <= thisYear).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          {f.error('start')}
        </Field>
        {leftOut.length > 0 && (
          <div role="status" data-testid="tracking-left-out" style={{ ...noteBox, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6 }}>
            <strong>{t('trackingLeftOut')}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4, maxHeight: 132, overflowY: 'auto' }}>
              {leftOut.map((b) => <FigureRow key={b.id} label={`${b.name} · ${fmtIsoDate(b.receivedDate)}`} value={fmt(b.amount)} />)}
            </div>
            <span>{t('trackingCountAll', { year: String(yearOf(leftOut.at(-1)!.receivedDate)), count: leftOut.length })}</span>
          </div>
        )}
        <Field id={f.id('opening')} label={t('opening')} hint={t('openingHint')}>
          <AmountInput id={f.id('opening')} className="cn-input" placeholder="0" value={opening} onChange={(v) => { setOpening(v); f.touch('start') }} />
        </Field>
        <div data-testid="tracking-effect" style={{ ...figureCard, gap: 6 }}>
          <strong style={{ fontSize: 13 }}>{t('afterSaving')}</strong>
          {row(t('trackingCounted'), String(counted(now?.startYear)), String(counted(startYear)))}
          {row(t('trackingHistory'), String(data.bonuses.length - counted(now?.startYear)), String(data.bonuses.length - counted(startYear)))}
          {row(t('left'), fmt(before.left), fmt(Math.max(0, after.left)), true)}
          <span style={hintText}>{t('trackingKeeps')}</span>
        </div>
      </>}
    </EntryDialog>
  )
}
