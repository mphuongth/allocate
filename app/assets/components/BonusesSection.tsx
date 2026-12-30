'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronRight, Plus } from 'lucide-react'
import { compareBonusYears, groupBonusesByYear, type Bonus } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt, fmtPct } from '@/lib/formatters'
import BonusFormDialog from './BonusFormDialog'
import LoadError from './LoadError'
import { fmtIsoDate } from './debtShared'
import { FigureRow } from './saleFigures'

/**
 * The dashboard's "Thưởng" section: bonuses written down to see whether this year is
 * ahead of last year. It reads its own route, not the overview, so nothing here can
 * reach net worth, the plan or a goal.
 */
export default function BonusesSection({ desktop }: { desktop: boolean }) {
  const t = useTranslations('bonuses')
  const isVi = useLocale() === 'vi'
  const [bonuses, setBonuses] = useState<Bonus[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState<{ bonus?: Bonus } | null>(null)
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

  const today = todayIso()
  const years = groupBonusesByYear(bonuses ?? [])
  const c = compareBonusYears(bonuses ?? [], today)
  const last = c.year - 1

  return (
    <section data-testid="bonuses-section">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('section')}</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>{t('trackOnly')}</p>
        </div>
        <button type="button" onClick={() => setForm({})} className="cn-btn ghost" style={{ fontSize: 12, padding: '4px 8px', gap: 4 }}>
          <Plus size={12} strokeWidth={2.4} />
          {t('add')}
        </button>
      </div>

      {failed ? <LoadError isVI={isVi} onRetry={load} compact /> : bonuses?.length === 0 ? (
        <p style={{ margin: 0, padding: 16, fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.5, background: 'var(--c-card)', border: '1px dashed var(--c-line)', borderRadius: 'var(--r-card)' }}>
          {t('empty')}
        </p>
      ) : bonuses && (
        <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 'var(--r-card)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
          <div data-testid="bonus-compare" style={{ padding: 14, display: 'grid', gap: 4 }}>
            <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('soFar', { year: c.year })}</div>
            <div className="tabular" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.01em' }}>{fmt(c.soFar)}</div>
            {c.change === null ? <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.5 }}>{t('noLastYear', { year: last })}</p> : <>
              <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 600, lineHeight: 1.5 }}>
                {t(c.change > 0 ? 'more' : c.change < 0 ? 'less' : 'equal', { year: last, amount: fmt(Math.abs(c.change)) })}
                {c.change !== 0 && c.changePct !== null && ` (${c.change > 0 ? '+' : '−'}${fmtPct(Math.abs(c.changePct), isVi).replace(/^\+/, '')})`}
              </p>
              <FigureRow label={t('lastYearSoFar', { year: last, day: fmtIsoDate(today).slice(0, 5) })} value={fmt(c.lastYearSoFar)} />
              <FigureRow label={t('lastYearAll', { year: last })} value={fmt(c.lastYear)} />
            </>}
          </div>
          {years.map((y, i) => (
            <details key={y.year} data-testid={`bonus-year-${y.year}`} open={i === 0} style={{ borderTop: '1px solid var(--c-line)' }}>
              <summary style={{ minHeight: 44, padding: '10px 14px', cursor: 'pointer', fontSize: 13 }}>
                <span style={{ display: 'inline-flex', width: 'calc(100% - 20px)', justifyContent: 'space-between', gap: 12, verticalAlign: 'middle' }}>
                  <span><strong>{y.year}</strong> · <span style={{ color: 'var(--c-muted)' }}>{t('count', { count: y.bonuses.length })}</span></span>
                  <strong className="tabular">{fmt(y.total)}</strong>
                </span>
              </summary>
              {y.bonuses.map((b) => (
                <button key={b.id} type="button" onClick={() => setForm({ bonus: b })}
                  style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', border: 'none', borderTop: '1px solid var(--c-line)', background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</span>{' '}
                    <span style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtIsoDate(b.receivedDate)}{b.note && ` · ${b.note}`}</span>
                  </span>
                  <span className="tabular" style={{ fontSize: 13, fontWeight: 600, flexShrink: 0 }}>{fmt(b.amount)}</span>
                  <ChevronRight size={16} style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
                </button>
              ))}
            </details>
          ))}
        </div>
      )}

      {form && <BonusFormDialog bonus={form.bonus} desktop={desktop} onClose={() => setForm(null)} onSaved={load} />}
    </section>
  )
}
