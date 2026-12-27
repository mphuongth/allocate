'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import UnitsCheck from '@/app/assets/components/UnitsCheck'
import { fmt, fmtShare } from '@/lib/formatters'
import { fmtFundUnits, fundUnitRule } from '@/lib/fundUnits'
import type { Fund } from '@/features/funds/contracts'
import type { HoldingsState } from './useFundHoldings'

const SHOWN = 4

/**
 * The part of the page about what the user owns: each fund once, however many
 * goals hold it. The library under it is the list of funds to choose from.
 */
export default function FundHoldings({ state, funds }: { state: HoldingsState; funds: Fund[] }) {
  const t = useTranslations('funds')
  const isVi = useLocale() === 'vi'
  const [all, setAll] = useState(false)
  const box = (children: React.ReactNode) => (
    <section data-testid="fund-holdings" aria-label={t('heldTitle')} style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 16, padding: '14px 16px', marginBottom: 6 }}>{children}</section>
  )
  const quiet = (text: string) => box(<><Title text={t('heldTitle')} /><p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--c-muted)', lineHeight: 1.5 }}>{text}</p></>)
  if (state === 'loading') return quiet(t('heldLoading'))
  if (state === 'error') return quiet(t('heldError'))
  if (state.holdings.length === 0) return quiet(t('heldEmpty'))

  const byId = new Map(funds.map((f) => [f.id, f]))
  const kind = (id: string) => ({ code: byId.get(id)?.code, type: byId.get(id)?.fund_type })
  const units = (h: { fundId: string; units: number }, n = h.units) => fmtFundUnits(n, fundUnitRule(kind(h.fundId)))
  const shown = all ? state.holdings : state.holdings.slice(0, SHOWN)
  return box(
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <Title text={t('heldTitle')} />
        <span data-testid="fund-holdings-total" style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(state.total)}</span>
      </div>
      <p style={{ margin: '2px 0 6px', fontSize: 12, color: 'var(--c-muted)' }}>{t('heldHint', { count: state.holdings.length })}</p>
      {shown.map((h) => (
        <details key={h.fundId} data-testid={`fund-holding-${h.fundId}`} style={{ borderTop: '1px solid var(--c-line)' }}>
          <summary style={{ cursor: 'pointer', padding: '10px 0', listStyle: 'none' }}>
            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, fontWeight: 600 }}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{byId.get(h.fundId)?.code ?? h.name}</span>
              <span style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{fmt(h.value)}</span>
            </span>
            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 2, fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
              <span>{t('heldUnits', { units: units(h) })} · <span style={{ color: 'var(--c-navy)', fontWeight: 600 }}>{t('heldPlaces', { count: h.goals.length })} ▾</span> <UnitsCheck units={h.units} fund={kind(h.fundId)} brief /></span>
              <span style={{ flexShrink: 0 }}>{fmtShare(h.share, isVi)}</span>
            </span>
            <span aria-hidden style={{ display: 'block', height: 4, marginTop: 6, borderRadius: 999, background: 'var(--c-track)' }}>
              <span style={{ display: 'block', height: '100%', width: `${h.share}%`, borderRadius: 999, background: 'var(--c-progress)' }} />
            </span>
          </summary>
          <UnitsCheck units={h.units} fund={kind(h.fundId)} />
          <ul style={{ margin: 0, padding: '4px 0 10px 14px', listStyle: 'none', display: 'grid', gap: 6, fontSize: 12.5 }}>
            {h.goals.map((g) => (
              <li key={g.goalId ?? 'none'} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{g.goalName ?? t('dcaGoalUnallocated')}</span>
                <span style={{ flexShrink: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(g.value)} <span style={{ color: 'var(--c-muted)' }}>· {t('heldUnits', { units: units(h, g.units) })}</span></span>
              </li>
            ))}
            <li style={{ display: 'flex', justifyContent: 'space-between', gap: 12, color: 'var(--c-muted)' }}>
              <span>{t('heldProfit')}</span>
              <span style={{ fontVariantNumeric: 'tabular-nums', color: h.profitLoss >= 0 ? 'var(--c-pos)' : 'var(--c-neg)' }}>{h.profitLoss >= 0 ? '+' : '−'}{fmt(Math.abs(h.profitLoss))}</span>
            </li>
            {Math.round(h.realized) !== 0 && (
              <li data-testid="fund-realized" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, color: 'var(--c-muted)' }}>
                <span>{t('heldRealized')}</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', color: h.realized >= 0 ? 'var(--c-pos)' : 'var(--c-neg)' }}>{h.realized >= 0 ? '+' : '−'}{fmt(Math.abs(h.realized))}</span>
              </li>
            )}
          </ul>
        </details>
      ))}
      {state.holdings.length > SHOWN && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} style={{ width: '100%', minHeight: 44, border: 'none', borderTop: '1px solid var(--c-line)', background: 'transparent', color: 'var(--c-navy)', fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
          {all ? t('heldLess') : t('heldMore', { count: state.holdings.length - SHOWN })}
        </button>
      )}
    </>,
  )
}

function Title({ text }: { text: string }) {
  return <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--c-ink)' }}>{text}</h2>
}
