'use client'

import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronLeft, Plus, Receipt, X } from 'lucide-react'
import { bonusYears, compareBonusYears, flowYear, flowYears, yearOf, yearStat, type BonusData, type FlowEntry } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt, fmtCompact } from '@/lib/formatters'
import { settledYear, settlementEffect, waitingSettlements, type TaxSettlement } from '@/lib/taxSettlements'
import DialogShell from '@/components/ui/DialogShell'
import { hintText, noteBox, TaxOpenTag, yearOptions } from './bonusForm'
import { ENTRY_ICON, PickRow, rowsCard } from './BonusUseDialog'
import { fmtIsoDate } from './debtShared'
import { iconHit } from './iconHit'
import { FigureRow, signedVnd, tone } from './saleFigures'

type Loaded = BonusData & { settlements: TaxSettlement[] }
export type BonusTab = 'overview' | 'flow' | 'tax'
/** Where the tax tab starts: at a year, or with only what still waits. */
export interface TaxView { year?: number; waiting?: boolean; /** The settlement just stored. */ saved?: string }
/** One dialog over the section or its detail, never two. */
export type BonusSheet =
  | { kind: 'bonus' | 'use' | 'settlement'; id?: string }
  | { kind: 'total'; year?: number }
  | { kind: 'tracking' }
  | { kind: 'useDetail'; id: string }

const TABS: BonusTab[] = ['overview', 'flow', 'tax']
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }
const heading: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600 }

/** The same words for the change on the card and in the detail. */
export function YearChange({ data, year }: { data: BonusData; year: number }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const c = compareBonusYears(data, year, todayIso())
  const typed = yearStat(data, year - 1).typed || yearStat(data, year).typed
  const line = (text: string) => <p style={hintText}>{text}</p>
  if (c.change === null) return line(c.wholeBefore === null ? t('noLastYear', { year: year - 1 }) : typed ? t('onlyWhole', { year: year - 1, amount: fmt(c.wholeBefore) }) : '')
  if (c.change === 0) return line(t(c.running ? 'equalSoFar' : 'equalYear', { year: year - 1 }))
  const pct = c.changePct === null ? null : Math.abs(c.changePct).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })
  return (
    <p style={{ ...hintText, fontSize: 13 }}>
      <span style={{ fontWeight: 600, color: tone(c.change) }}>
        <span className="sr-only">{t(c.change > 0 ? 'up' : 'down')} </span><span aria-hidden>{c.change > 0 ? '↑' : '↓'} </span>
        {pct && pct !== '0' ? `${pct}%` : signedVnd(c.change)}
      </span>{' '}
      {pct ? t(c.running ? 'vsSoFar' : 'vsYear', { year: year - 1 }) : t('nothingByThen', { day: fmtIsoDate(c.until).slice(0, 5), year: year - 1 })}
    </p>
  )
}

function YearSelect({ label, year, years, onChange }: { label: string; year: number; years: number[]; onChange: (y: number) => void }) {
  const id = useId()
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <label htmlFor={id} style={heading}>{label}</label>
      <select id={id} className="cn-input" value={year} onChange={(e) => onChange(Number(e.target.value))} style={{ width: 'auto', minWidth: 96, minHeight: 44 }}>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  )
}

const action = (label: string, onClick: () => void, primary?: boolean) => (
  <button type="button" className={`cn-btn ${primary ? 'primary' : 'ghost'}`} onClick={onClick} style={{ minHeight: 44, height: 'auto', justifyContent: 'center', gap: 6, whiteSpace: 'normal', ...(!primary && { border: '1px solid var(--c-line)' }) }}>
    {primary && <Plus size={14} strokeWidth={2.2} aria-hidden />}{label}
  </button>
)
const empty = (text: string, button?: ReactNode) => <div style={{ ...noteBox, display: 'grid', gap: 10, justifyItems: 'start' }}><span>{text}</span>{button}</div>

/** Up to five years side by side. Whole years are told apart from the one still running. */
function YearBars({ data }: { data: BonusData }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const thisYear = yearOf(todayIso())
  const rows = bonusYears(data).slice(0, 5).map((y) => yearStat(data, y))
  if (rows.length < 2) return null
  const most = Math.max(...rows.map((r) => r.total))
  const group = (title: string, own: typeof rows) => own.length > 0 && (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: '8px 10px', fontSize: 13 }}>
      <span style={{ gridColumn: '1 / -1', fontSize: 11, color: 'var(--c-muted)' }}>{title}</span>
      {own.map((r) => (
        <div key={r.year} style={{ display: 'contents' }}>
          <span className="tabular">{r.year}</span>
          <span aria-hidden><span data-testid="bonus-bar" style={{ display: 'block', height: 10, minWidth: 2, borderRadius: 3, width: `${(r.total / most) * 100}%`, background: r.year >= thisYear ? 'var(--c-progress)' : 'var(--c-accent-other)' }} /></span>
          <span className="tabular" style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600 }}>{fmtCompact(r.total, locale)}</span>
        </div>
      ))}
    </div>
  )
  return (
    <section data-testid="bonus-bars" style={{ ...grid, gap: 12 }}>
      <h3 style={heading}>{t('compareYears')}</h3>
      {group(t('soFarGroup'), rows.filter((r) => r.year >= thisYear))}
      {group(t('wholeGroup'), rows.filter((r) => r.year < thisYear))}
    </section>
  )
}

function Overview({ data, onOpen }: { data: BonusData; onOpen: (s: BonusSheet) => void }) {
  const t = useTranslations('bonuses')
  const thisYear = yearOf(todayIso())
  const years = bonusYears(data)
  const [picked, setPicked] = useState<number | null>(null)
  const year = picked ?? (years.includes(thisYear) ? thisYear : years[0] ?? thisYear)
  const stat = yearStat(data, year)
  return (
    <div style={grid}>
      <YearSelect label={t('bonusYear')} year={year} years={[...new Set([thisYear, year, ...years])].sort((a, b) => b - a)} onChange={setPicked} />
      <div style={{ display: 'grid', gap: 4 }}>
        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('yearTotal', { year })}{stat.taxOpen && <>{' '}<TaxOpenTag /></>}</span>
        {years.includes(year) ? <>
          <span data-testid="bonus-year-total" className="tabular" style={{ fontSize: 22, fontWeight: 700, overflowWrap: 'anywhere' }}>{fmt(stat.total)}</span>
          <YearChange data={data} year={year} />
        </> : <p style={hintText}>{t('noneInYear', { year })}</p>}
      </div>
      <YearBars data={data} />
      <section style={{ ...grid, gap: 10 }}>
        <h3 style={heading}>{t('listTitle', { year })}</h3>
        {(stat.typed || stat.bonuses.length > 0) && (
          <div style={rowsCard}>
            {stat.typed && <PickRow first title={t('typedTotal')} sub={stat.included > 0 ? t('typedCovers', { amount: fmt(stat.included) }) : stat.typed.note ?? t('typedSub')} value={fmt(stat.typed.amount)} onClick={() => onOpen({ kind: 'total', year })} />}
            {stat.bonuses.map((b, i) => (
              <PickRow key={b.id} first={i === 0 && !stat.typed} title={<>{b.name}{!b.taxDone && <>{' '}<TaxOpenTag /></>}</>} value={fmt(b.net)} onClick={() => onOpen({ kind: 'bonus', id: b.id })}
                sub={[t('receivedOn', { date: fmtIsoDate(b.receivedDate) }), b.net !== b.amount && t('receivedGross', { amount: fmt(b.amount) }), b.inYearTotal && t('inTotalTag'), b.note].filter(Boolean).join(' · ')} />
            ))}
          </div>
        )}
        {action(t('addTitle'), () => onOpen({ kind: 'bonus' }), true)}
        {action(t('addHistory'), () => onOpen({ kind: 'total' }))}
      </section>
    </div>
  )
}

function Flow({ data, onOpen }: { data: BonusData; onOpen: (s: BonusSheet) => void }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const thisYear = yearOf(todayIso())
  const [picked, setPicked] = useState<number | null>(null)
  if (!data.tracking) return empty(t('historyOnlyState'), action(t('trackingStart'), () => onOpen({ kind: 'tracking' })))
  const years = flowYears(data, thisYear)
  const year = picked !== null && years.includes(picked) ? picked : thisYear
  const f = flowYear(data, year)
  const title = (e: FlowEntry) => (e.bonus ? e.bonus.name : e.use!.label ?? t(`use_${e.use!.category}`))
  return (
    <div style={grid}>
      <YearSelect label={t('flowTitle')} year={year} years={years} onChange={setPicked} />
      <div data-testid="bonus-flow" style={{ display: 'grid', gap: 8 }}>
        <FigureRow label={t('carried')} value={fmt(f.carried)} />
        <FigureRow label={t('receivedInYear')} value={signedVnd(f.received)} />
        <FigureRow label={t('used')} value={signedVnd(-f.used)} />
        <div style={{ borderTop: '1px solid var(--c-line)', paddingTop: 8 }}><FigureRow strong label={t(year < thisYear ? 'leftEnd' : 'leftNow')} value={fmt(f.left)} /></div>
      </div>
      {data.tracking.startYear === year && data.tracking.opening > 0 && <p style={{ ...hintText, marginTop: -6 }}>{t('carriedOpening', { amount: fmt(data.tracking.opening) })}</p>}
      {f.left > 0 && action(t('useAction'), () => onOpen({ kind: 'use' }), true)}
      {f.byCategory.length > 0 && (
        <section data-testid="bonus-by-category" style={{ ...grid, gap: 8 }}>
          <h3 style={heading}>{t('byCategory')}</h3>
          {f.byCategory.map((c) => <FigureRow key={c.category} label={t(`use_${c.category}`)} value={fmtCompact(c.amount, locale)} />)}
        </section>
      )}
      <section style={{ ...grid, gap: 10 }}>
        <h3 style={heading}>{t('flowHistory')}</h3>
        {f.entries.length === 0 ? <p style={hintText}>{t('noFlow', { year })}</p> : (
          <div style={rowsCard}>
            {f.entries.map((e, i) => (
              <PickRow key={e.id} first={i === 0} Icon={ENTRY_ICON[e.use?.category ?? 'received']} title={title(e)} value={signedVnd(e.amount)}
                sub={[fmtIsoDate(e.date), e.bonus ? (e.bonus.year !== year ? t('forYear', { year: e.bonus.year }) : t('receivedTag')) : e.use!.source?.name ?? (e.use!.label && t(`use_${e.use!.category}`))].filter(Boolean).join(' · ')}
                onClick={() => onOpen(e.bonus ? { kind: 'bonus', id: e.id } : { kind: 'useDetail', id: e.id })} />
            ))}
          </div>
        )}
      </section>
      <button type="button" className="cn-btn ghost" onClick={() => onOpen({ kind: 'tracking' })} style={{ justifySelf: 'start', minHeight: 44, color: 'var(--c-navy)', whiteSpace: 'normal', textAlign: 'left' }}>{t('trackingSince', { year: data.tracking.startYear })}</button>
    </div>
  )
}

function Tax({ data: { settlements, bonuses }, view, onView, onOpen }: { data: Loaded; view: TaxView; onView: (v: TaxView) => void; onOpen: (s: BonusSheet, taxYear: number) => void }) {
  const t = useTranslations('bonuses')
  const thisYear = yearOf(todayIso())
  const known = [...new Set(settlements.map((s) => s.taxYear))].sort((a, b) => b - a)
  const waiting = waitingSettlements(settlements)
  const year = view.year ?? known[0] ?? thisYear - 1
  const y = settledYear(settlements, year)
  const add = action(t('taxAdd'), () => onOpen({ kind: 'settlement' }, year), true)
  const month = (s: TaxSettlement) => fmtIsoDate(s.payYm ?? '')
  const rows = (list: TaxSettlement[]) => (
    <div style={rowsCard}>
      {list.map((s, i) => (
        <PickRow key={s.id} first={i === 0} saved={s.id === view.saved} Icon={Receipt} title={s.payYm ? t('monthN', { month: month(s) }) : t('payMonthNone')} value={signedVnd(settlementEffect(s))}
          sub={<><span style={{ display: 'block' }}>{[t('taxSummary', { year: s.taxYear }), bonuses.find((b) => b.id === s.bonusId)?.name].filter(Boolean).join(' · ')}</span><span style={{ display: 'block', color: s.incomeStatus === 'pending' ? 'var(--c-warn)' : undefined }}>{t(`taxStatus_${s.incomeStatus}`, { month: month(s) })}</span></>}
          onClick={() => onOpen({ kind: 'settlement', id: s.id }, s.taxYear)} />
      ))}
    </div>
  )
  if (settlements.length === 0) return <div style={{ ...noteBox, display: 'grid', gap: 10, justifyItems: 'start' }}><strong>{t('taxEmpty')}</strong><span>{t('taxEmptyText')}</span>{add}</div>
  // Once the last one is dealt with there is nothing left to filter by.
  if (view.waiting && waiting.length > 0) return (
    <section data-testid="tax-waiting" style={{ ...grid, gap: 10 }}>
      <h3 style={heading}>{t('waitingMany', { count: waiting.length })}</h3>
      {rows(waiting)}
      {action(t('waitingAll'), () => onView({}))}
    </section>
  )
  return (
    <div style={grid}>
      <YearSelect label={t('taxHeading')} year={year} years={yearOptions(thisYear, ...known)} onChange={(y) => onView({ year: y })} />
      {y.settlements.length === 0 ? empty(t('taxNone'), add) : <>
        <div data-testid="tax-figures" style={{ display: 'grid', gap: 8 }}>
          <FigureRow label={t('taxDeducted')} value={fmt(y.deducted)} />
          <FigureRow label={t('taxRefunded')} value={fmt(y.refunded)} />
          <div style={{ borderTop: '1px solid var(--c-line)', paddingTop: 8 }}><FigureRow strong label={t('taxNet')} value={signedVnd(y.net)} /></div>
          {y.waiting !== 0 && <FigureRow label={t('waiting')} value={signedVnd(y.waiting)} color="var(--c-warn)" />}
        </div>
        <p style={hintText}>{t('taxNoBalance')}</p>
        {add}
        <section style={{ ...grid, gap: 10 }}>
          <h3 style={heading}>{t('taxHistory')}</h3>
          {rows(y.settlements)}
        </section>
      </>}
    </div>
  )
}

/** Everything about the bonuses: a wide modal on desktop, a page of its own on a phone. */
export default function BonusDetail({ data, freshness, desktop, tab, taxView, onTaxView, onTab, onOpen, onClose }: {
  data: Loaded
  /** Said when the figures are older than the last save. */
  freshness: ReactNode
  desktop: boolean
  tab: BonusTab
  taxView: TaxView
  onTaxView: (v: TaxView) => void
  onTab: (t: BonusTab) => void
  onOpen: (s: BonusSheet, taxYear?: number) => void
  onClose: () => void
}) {
  const t = useTranslations('bonuses')
  const uid = useId()
  return (
    <DialogShell onClose={onClose} labelledBy={`${uid}-title`}
      overlayStyle={{ zIndex: 90, ...(desktop ? { padding: 24, backdropFilter: 'blur(2px)' } : { alignItems: 'stretch', background: 'var(--c-canvas)' }) }}
      panelProps={{ 'data-testid': 'bonus-detail' }}
      panelStyle={{
        width: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--c-card)',
        ...(desktop ? { maxWidth: 680, height: 'calc(100vh - 48px)', maxHeight: 820, borderRadius: 16, boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)' } : { paddingTop: 'env(safe-area-inset-top, 0px)' }),
      }}>
      <div style={{ flexShrink: 0, display: 'grid', gap: 10, padding: desktop ? '14px 20px 12px' : '8px 16px 12px', borderBottom: '1px solid var(--c-line)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {!desktop && <button type="button" onClick={onClose} aria-label={t('back')} className="cn-btn ghost" style={{ ...iconHit, padding: 0, marginLeft: -12 }}><ChevronLeft size={20} /></button>}
          <h2 id={`${uid}-title`} style={{ flex: 1, margin: 0, fontSize: desktop ? 16 : 18, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('section')}</h2>
          {desktop && <button type="button" onClick={onClose} aria-label={t('close')} className="cn-btn ghost" style={{ ...iconHit, padding: 6 }}><X size={18} /></button>}
        </div>
        {freshness}
        <div role="tablist" aria-label={t('section')} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 3, padding: 3, borderRadius: 10, background: 'var(--c-card-2)', border: '1px solid var(--c-line)' }}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? 2 : 0
            if (!step) return
            const next = TABS[(TABS.indexOf(tab) + step) % 3]
            onTab(next)
            document.getElementById(`${uid}-tab-${next}`)?.focus()
          }}>
          {TABS.map((k) => (
            <button key={k} id={`${uid}-tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`${uid}-panel`} tabIndex={tab === k ? 0 : -1} onClick={() => onTab(k)}
              style={{ minHeight: 44, border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, background: tab === k ? 'var(--c-card)' : 'transparent', color: tab === k ? 'var(--c-ink)' : 'var(--c-muted)', boxShadow: tab === k ? '0 1px 2px rgba(15,23,42,0.12)' : 'none' }}>
              {t(`tab_${k}`)}
            </button>
          ))}
        </div>
      </div>
      <div key={tab} id={`${uid}-panel`} role="tabpanel" aria-labelledby={`${uid}-tab-${tab}`} style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', padding: desktop ? '18px 20px 24px' : '16px 16px calc(32px + env(safe-area-inset-bottom, 0px))' }}>
        {tab === 'overview' ? <Overview data={data} onOpen={onOpen} /> : tab === 'flow' ? <Flow data={data} onOpen={onOpen} /> : <Tax data={data} view={taxView} onView={onTaxView} onOpen={onOpen} />}
      </div>
    </DialogShell>
  )
}
