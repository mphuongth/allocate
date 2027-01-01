'use client'

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronDown, ChevronRight, Gift, Plus } from 'lucide-react'
import { compareBonusYears, groupBonusesByYear, netReceived, type Bonus } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt, fmtCompact, heroSize } from '@/lib/formatters'
import BonusDetailDialog from './BonusDetailDialog'
import BonusFormDialog from './BonusFormDialog'
import BonusTaxLineDialog from './BonusTaxLineDialog'
import LoadError from './LoadError'
import { TaxStatus } from './bonusForm'
import { fmtIsoDate } from './debtShared'
import { FigureRow, signedVnd, tone } from './saleFigures'

/** A long year shows this many until asked for the rest. */
const SHOWN = 3
const muted: CSSProperties = { fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.45 }
const rowButton: CSSProperties = {
  width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', border: 'none',
  background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, color: 'inherit', outlineOffset: -3,
}
/** A total of what was kept can fall below zero when more tax was taken than came in. */
const money = (v: number) => (v < 0 ? signedVnd(v) : fmt(v))
const dayMonth = (iso: string) => fmtIsoDate(iso).slice(0, 5)

/** This year so far, how it stands against the same days of last year, and the figures behind that. */
function Summary({ bonuses, onAdd }: { bonuses: Bonus[]; onAdd: () => void }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  const today = todayIso()
  const c = compareBonusYears(bonuses, today)
  const last = c.year - 1
  const until = dayMonth(c.lastYearUntil)
  const none = c.recorded === 0
  // The years whose figures here can still move.
  const moving = [c.lastYearUnsettled > 0 && last, c.unsettled > 0 && c.year].filter(Boolean)
  const pct = c.changePct === null ? '' : Math.abs(c.changePct).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })
  const total = money(c.soFar)

  return (
    <div data-testid="bonus-summary">
      <div style={{ padding: `14px 14px ${c.change === null && !none ? 0 : c.lastYear === null ? 14 : 4}px`, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>
        {none ? <p style={{ ...muted, margin: 0 }}>{t('noneThisYear')}</p> : <>
          <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('soFar', { year: c.year })}</div>
          <div className="tabular" style={{ fontSize: heroSize(total, 24), fontWeight: 700, letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>{total}</div>
          {moving.length > 0 && <p data-testid="bonus-provisional" style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-warn)' }}>{t('provisional', { years: moving.join(', ') })}</p>}
          <div data-testid="bonus-change">
            {c.change === null ? <>
              <p style={{ ...muted, margin: 0 }}>{t('noLastYear', { year: last })}</p>
              <button type="button" onClick={onAdd} className="cn-btn ghost" style={{ minHeight: 44, padding: '0 8px', marginLeft: -8, color: 'var(--c-navy)' }}>{t('addOlder')}</button>
            </> : c.change === 0 ? <p style={{ ...muted, margin: 0 }}>{t('equal', { year: last })}</p> : <>
              <div className="tabular" style={{ display: 'flex', flexWrap: 'wrap', columnGap: 6, fontSize: 15, fontWeight: 600, color: tone(c.change) }}>
                <span style={{ whiteSpace: 'nowrap' }}>
                  <span className="sr-only">{t(c.change > 0 ? 'up' : 'down')} </span>
                  <span aria-hidden>{c.change > 0 ? '↑' : '↓'} </span>
                  {pct && pct !== '0' ? `${pct}%` : signedVnd(c.change)}
                </span>
                {pct && pct !== '0' && <span style={{ whiteSpace: 'nowrap' }}>({signedVnd(c.change)})</span>}
              </div>
              <div style={muted}>{c.lastYearByThen === 0 ? t('nothingByThen', { day: until, year: last }) : t('versus', { year: last })}</div>
            </>}
          </div>
          {c.changePct !== null && c.soFar >= 0 && (
            <div data-testid="bonus-bars" style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: '6px 10px', marginTop: 8, fontSize: 13 }}>
              <span style={{ gridColumn: '1 / -1', fontSize: 11, color: 'var(--c-muted)' }}>{t('period', { day: until })}</span>
              {[{ year: c.year, value: c.soFar, color: 'var(--c-progress)' }, { year: last, value: c.lastYearSoFar ?? 0, color: 'var(--c-accent-other)' }].map((b) => (
                <div key={b.year} style={{ display: 'contents' }}>
                  <span className="tabular" style={{ fontWeight: b.year === c.year ? 600 : 400 }}>{b.year}</span>
                  <span aria-hidden><span data-testid="bonus-bar" style={{ display: 'block', height: 10, minWidth: 2, borderRadius: 3, width: `${(b.value / Math.max(c.soFar, c.lastYearSoFar ?? 0)) * 100}%`, background: b.color }} /></span>
                  <span className="tabular" style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: b.year === c.year ? 600 : 400 }}>{fmtCompact(b.value, locale)}</span>
                </div>
              ))}
            </div>
          )}
        </>}
      </div>
      {c.lastYear !== null && <>
        <button type="button" aria-expanded={open} aria-controls={open ? detailsId : undefined} onClick={() => setOpen(!open)} style={{ ...rowButton, justifyContent: 'space-between', color: 'var(--c-muted)' }}>
          {t('details')}
          <ChevronDown size={16} aria-hidden style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
        {open && (
          <div id={detailsId} data-testid="bonus-details" style={{ display: 'grid', gap: 6, padding: '0 14px 14px' }}>
            {!none && <FigureRow label={t('yearSoFar', { year: c.year, day: dayMonth(today) })} value={total} />}
            <FigureRow label={t('yearSoFar', { year: last, day: until })} value={money(c.lastYearSoFar ?? 0)} />
            {!none && <FigureRow label={t('difference')} value={signedVnd(c.change ?? 0)} color={tone(c.change ?? 0)} />}
            <FigureRow label={t('wholeYear', { year: last })} value={money(c.lastYear)} />
          </div>
        )}
      </>}
    </div>
  )
}

function Year({ year, total, unsettled, bonuses, current, onPick }: { year: number; total: number; unsettled: number; bonuses: Bonus[]; current: boolean; onPick: (b: Bonus) => void }) {
  const t = useTranslations('bonuses')
  const listId = useId()
  const [open, setOpen] = useState(current)
  const [all, setAll] = useState(false)
  const rest = bonuses.length - SHOWN
  return (
    <div style={{ borderTop: '1px solid var(--c-line)' }}>
      <button type="button" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)} style={rowButton}>
        <ChevronRight size={16} aria-hidden style={{ flexShrink: 0, color: 'var(--c-muted)', transform: open ? 'rotate(90deg)' : undefined }} />
        <span style={{ flex: 1, whiteSpace: 'nowrap' }}><strong>{year}</strong> · <span style={{ color: 'var(--c-muted)' }}>{t('count', { count: bonuses.length })}</span></span>
        {/* An open current year has its total right above. */}
        {!(current && open) && (
          <span style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 6 }}>
            {(unsettled > 0 || !current) && <span style={{ color: unsettled > 0 ? 'var(--c-warn)' : 'var(--c-muted)' }}>{t(unsettled > 0 ? 'provisionalTag' : 'allYear')} </span>}
            <strong className="tabular" style={{ whiteSpace: 'nowrap' }}>{money(total)}</strong>
          </span>
        )}
      </button>
      {open && (
        <div id={listId}>
          {(all ? bonuses : bonuses.slice(0, SHOWN)).map((b) => (
            <button key={b.id} type="button" onClick={() => onPick(b)} style={{ ...rowButton, gap: 12, borderTop: '1px solid var(--c-line)' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere', fontWeight: 500 }}>{b.name}</span>{' '}
                <span style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtIsoDate(b.receivedDate)}{b.note && ` · ${b.note}`}</span>
              </span>
              <span style={{ display: 'grid', justifyItems: 'end', gap: 3, flexShrink: 0 }}>
                <span className="tabular" style={{ fontWeight: 600 }}>{money(netReceived(b))}</span>{' '}
                <TaxStatus settled={b.taxSettled} />
              </span>
              <ChevronRight size={16} aria-hidden style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
            </button>
          ))}
          {rest > 0 && (
            <button type="button" onClick={() => setAll(!all)} style={{ ...rowButton, justifyContent: 'center', borderTop: '1px solid var(--c-line)', color: 'var(--c-navy)', fontWeight: 500 }}>{all ? t('less') : t('more', { count: rest })}</button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The dashboard's bonuses section: written down to see whether this year is ahead of
 * last year. It reads its own route, not the overview, so nothing here can reach net
 * worth, the plan or a goal.
 */
export default function BonusesSection({ desktop }: { desktop: boolean }) {
  const t = useTranslations('bonuses')
  const isVi = useLocale() === 'vi'
  const [bonuses, setBonuses] = useState<Bonus[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<{ kind: 'form' | 'detail' | 'line'; id?: string; lineId?: string } | null>(null)
  const asked = useRef(0)

  const load = useCallback(async () => {
    const seq = ++asked.current
    const data = await fetch('/api/v1/bonuses').then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (seq !== asked.current) return
    setFailed(!data)
    if (data) setBonuses(data.bonuses ?? [])
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once; state is set after the await
  useEffect(() => { load() }, [load])

  const thisYear = Number(todayIso().slice(0, 4))
  const add = () => setView({ kind: 'form' })
  const close = () => setView(null)
  // Read from the list, so an open dialog shows the figures as they are after a write.
  const shown = failed ? undefined : bonuses?.find((b) => b.id === view?.id)
  const detail = (id: string) => setView({ kind: 'detail', id })

  return (
    <section data-testid="bonuses-section">
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('section')}</h2>
          {!!bonuses?.length && (
            <button type="button" onClick={add} className="cn-btn ghost hit-44" style={{ fontSize: 12, padding: '4px 8px', gap: 4, flexShrink: 0 }}>
              <Plus size={12} strokeWidth={2.4} aria-hidden />
              {t('add')}
            </button>
          )}
        </div>
        <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('trackOnly')}</p>
      </div>

      {failed ? <LoadError isVI={isVi} onRetry={load} compact /> : bonuses?.length === 0 ? (
        <div data-testid="bonus-empty" style={{ padding: 16, display: 'grid', justifyItems: 'center', gap: 4, textAlign: 'center', background: 'var(--c-card)', border: '1px dashed var(--c-line)', borderRadius: 'var(--r-card)' }}>
          <Gift size={20} strokeWidth={1.8} aria-hidden style={{ color: 'var(--c-muted)' }} />
          <div style={{ fontSize: 13, fontWeight: 600 }}>{t('emptyTitle')}</div>
          <p style={{ ...muted, margin: 0, maxWidth: 360 }}>{t('empty')}</p>
          <button type="button" onClick={add} className="cn-btn" style={{ minHeight: 44, marginTop: 8 }}>
            <Plus size={14} strokeWidth={2.2} aria-hidden />
            {t('addFirst')}
          </button>
        </div>
      ) : bonuses && (
        <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 'var(--r-card)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
          <Summary bonuses={bonuses} onAdd={add} />
          {groupBonusesByYear(bonuses).map((y) => <Year key={y.year} {...y} current={y.year === thisYear} onPick={(b) => detail(b.id)} />)}
        </div>
      )}

      {view?.kind === 'form' && <BonusFormDialog bonus={shown} desktop={desktop} onClose={() => (shown ? detail(shown.id) : close())} onSaved={load} onDeleted={close} />}
      {shown && view?.kind === 'detail' && (
        <BonusDetailDialog bonus={shown} desktop={desktop} onClose={close} onSaved={load}
          onEdit={() => setView({ kind: 'form', id: shown.id })} onLine={(lineId) => setView({ kind: 'line', id: shown.id, lineId })} />
      )}
      {shown && view?.kind === 'line' && (
        <BonusTaxLineDialog bonus={shown} line={shown.taxLines.find((l) => l.id === view.lineId)} desktop={desktop} onClose={() => detail(shown.id)} onSaved={load} />
      )}
    </section>
  )
}
