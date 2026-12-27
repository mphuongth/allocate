'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronDown, TrendingUp, TrendingDown } from 'lucide-react'
import { heroSize, fmt, fmtCompact, fmtGoldUnits, fmtPct, fmtShare } from '@/lib/formatters'
import { gainTone } from '@/lib/gainTone'
import { CairnLoader } from '@/components/ui/CairnLoader'
import { TIME_RANGES, type ChartScope, type TimeRange, type ChartPoint } from './netWorthHistory'
import type { Profit } from '@/lib/profit'
import NetWorthScope from './NetWorthScope'
import NetWorthTrend from './NetWorthTrend'
import ProfitDetails from './ProfitDetails'

// Shorter than the desktop panel's — this card sits in a denser mobile stack.
const SPARKLINE_HEIGHT = 36

const ALLOC_COLORS = {
  fund:  'var(--c-accent-fund)',
  bank:  'var(--c-accent-bank)',
  gold:  'var(--c-fund-gold)',
  stock: 'var(--c-accent-stock)',
  etf:   'var(--c-fund-etf)',
} as const

function AllocationBar({ fund, bank, gold, stock, etf = 0, goldUnits, locale }: { fund: number; bank: number; gold: number; stock: number; etf?: number; goldUnits?: number; locale: string }) {
  const isVi = locale === 'vi'
  const total = fund + bank + gold + stock + etf
  if (total <= 0) return null
  const segments = [
    { key: 'fund',  value: fund,  color: ALLOC_COLORS.fund,  label: isVi ? 'Quỹ đầu tư' : 'Fund' },
    // "ETF" in both languages: it is what the listing is called and what the
    // broker app calls it. Its own slice rather than part of "Quỹ" — that is the
    // thing the user wanted to see — and never merged into "Cổ phiếu", which is
    // the retired asset type whose value nothing refreshes.
    { key: 'etf',   value: etf,   color: ALLOC_COLORS.etf,   label: 'ETF' },
    { key: 'bank',  value: bank,  color: ALLOC_COLORS.bank,  label: isVi ? 'Tiết kiệm' : 'Bank' },
    { key: 'gold',  value: gold,  color: ALLOC_COLORS.gold,  label: isVi ? 'Vàng'      : 'Gold' },
    { key: 'stock', value: stock, color: ALLOC_COLORS.stock, label: isVi ? 'Cổ phiếu'  : 'Stock' },
  ].filter((s) => s.value > 0)

  // The value column is how rows compare, so it is VND on every row. Gold's
  // quantity is extra detail, shown under its label rather than instead of the
  // money (#763).
  const unitsFor = (key: string) =>
    key === 'gold' && goldUnits != null && goldUnits > 0 ? fmtGoldUnits(goldUnits, isVi) : null

  return (
    <div data-testid="allocation-bar" style={{ marginTop: 14 }}>
      {/* Bar */}
      <div style={{ height: 8, borderRadius: 999, overflow: 'hidden', display: 'flex', gap: 1, background: 'var(--c-track-soft)' }}>
        {segments.map((s, i) => (
          <div
            key={s.key}
            style={{
              flex: s.value / total,
              background: s.color,
              minWidth: 4,
              borderRadius: i === 0 ? '999px 0 0 999px' : i === segments.length - 1 ? '0 999px 999px 0' : 0,
            }}
          />
        ))}
      </div>
      {/* Breakdown — one row per segment */}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 10 }}>
        {segments.map((s, i) => {
          const pct = (s.value / total) * 100
          return (
            <div
              key={s.key}
              style={{
                display: 'grid',
                gridTemplateColumns: 'auto 1fr auto auto',
                alignItems: 'center',
                gap: 8,
                padding: '8px 0',
                borderTop: i === 0 ? 'none' : '1px solid var(--c-line)',
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontSize: 13, color: 'var(--c-ink)', fontWeight: 500 }}>{s.label}</span>
                {unitsFor(s.key) && (
                  <span data-testid={`allocation-units-${s.key}`} style={{ fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {unitsFor(s.key)}
                  </span>
                )}
              </span>
              <span style={{ fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums', minWidth: 36, textAlign: 'right' }}>
                {fmtShare(pct, isVi)}
              </span>
              <span data-testid={`allocation-value-${s.key}`} style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums', minWidth: 64, textAlign: 'right' }}>
                {fmtCompact(s.value, locale)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface Props {
  totalAssets: number
  totalLiabilities: number
  /** Principal lent out and not yet back — already inside totalAssets. */
  totalLent?: number
  netWorth: number
  totalInvested: number
  currentValue: number
  overallProfitLoss: number
  overallProfitLossPercentage: number
  allocationBar?: { fund: number; bank: number; gold: number; stock: number; etf?: number; goldUnits?: number }
  refreshing?: boolean
  // History + range are owned by the parent so the selected range survives a
  // desktop↔mobile breakpoint switch (#5). Optional with safe defaults so the
  // card still renders standalone (e.g. in unit tests).
  history?: ChartPoint[]
  /** The history has not answered yet, so too few points is not "no data". */
  historyLoading?: boolean
  timeRange?: TimeRange
  onRangeChange?: (range: TimeRange) => void
  /** What the chart draws; the explanation under it follows. */
  chartScope?: ChartScope
  onChartScope?: (scope: ChartScope) => void
  /** What the overall figure is made of; absent in a payload cached before it. */
  profit?: Profit
  unknownInterestCycles?: number
  /** Why the total moved over the range (AssetChangeSection). */
  change?: React.ReactNode
}

export default function NetWorthCard({
  totalAssets, totalLiabilities, totalLent = 0, netWorth, totalInvested, currentValue,
  overallProfitLoss, overallProfitLossPercentage, allocationBar, refreshing,
  history = [], historyLoading = false, timeRange = '1Y', onRangeChange, change, chartScope, onChartScope, profit, unknownInterestCycles,
}: Props) {
  const locale = useLocale()
  const t = useTranslations('dashboard')
  const isVi = locale === 'vi'
  const plPositive = overallProfitLoss >= 0
  // The figure, the trend and one tap for the rest: on a phone the full breakdown
  // pushed what needs doing below the fold.
  const [detailsOpen, setDetailsOpen] = useState(false)

  const nothingYet = totalAssets === 0 && history.length === 0 && !historyLoading
  // The API reports one figure under both names, so the grid says it once (#852).
  const sameValue = Math.round(currentValue) === Math.round(totalAssets)
  const kpis = [
    { label: t(profit ? 'moneyPutIn' : 'invested'), value: profit ? profit.contributed : totalInvested - totalLent },
    ...(sameValue ? [] : [{ label: t('currentValue'), value: currentValue }]),
    { label: t('totalAssets'),  value: totalAssets },
    ...(sameValue ? [] : [{ label: t('liabilities'), value: totalLiabilities }]),
  ]
  // Full-width rows under the grid. Money lent out is part of total assets; its
  // row says how much, so the day of lending doesn't read as a jump from nowhere.
  const rows = [
    ...(sameValue ? [{ label: t('liabilities'), value: totalLiabilities }] : []),
    ...(totalLent > 0 ? [{ label: t('lentOut'), value: totalLent }] : []),
  ]

  return (
    <div data-testid="net-worth-card" style={{
      background: 'var(--c-card)',
      border: '1px solid var(--c-line)',
      borderRadius: 'var(--r-card)',
      boxShadow: 'var(--shadow-card)',
      padding: '16px 18px',
    }}>
      {/* Label */}
      <div style={{
        fontSize: 11, fontWeight: 600, letterSpacing: '0.06em',
        textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6,
      }}>
        {t('netWorth')}
      </div>

      {/* Hero number — pulses + shows an XS Cairn while re-fetching (value stays visible).
          The `num-refresh` wrapper is what scopes the `.num` pulse animation. */}
      <div className={refreshing ? 'num-refresh' : undefined} style={{
        fontSize: heroSize(fmt(netWorth), 32), fontWeight: 600, letterSpacing: '-0.025em',
        fontVariantNumeric: 'tabular-nums', color: 'var(--c-ink)',
        lineHeight: 1.1, display: 'flex', alignItems: 'center', gap: 8,
      }}>
        <span
          className={refreshing ? 'num' : undefined}
          style={{ overflowWrap: 'anywhere', minWidth: 0 }}
        >
          {fmt(netWorth)}
        </span>
        {refreshing && <CairnLoader label={locale === 'vi' ? 'Đang tải' : 'Loading'} size={14} variant="muted" />}
      </div>

      {/* P&L row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 999,
          ...gainTone(overallProfitLossPercentage),
        }}>
          {plPositive
            ? <TrendingUp size={12} strokeWidth={2.2} />
            : <TrendingDown size={12} strokeWidth={2.2} />}
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {fmtPct(overallProfitLossPercentage, isVi)}
          </span>
        </span>
        <span style={{
          fontSize: 13, fontVariantNumeric: 'tabular-nums',
          color: plPositive ? 'var(--c-pos)' : 'var(--c-neg)',
        }}>
          {overallProfitLoss >= 0 ? '+' : ''}{fmtCompact(overallProfitLoss, locale)}
        </span>
        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('overall')}</span>
      </div>

      <div style={{ marginTop: 14 }}>
        <NetWorthTrend history={history} loading={historyLoading} totalAssets={totalAssets} totalLiabilities={totalLiabilities} scope={chartScope} onScope={onChartScope} height={SPARKLINE_HEIGHT} isVi={isVi} />
      </div>

      {/* Range pills: nothing to choose a period of before the first asset */}
      {!nothingYet && <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
        {TIME_RANGES.map((r) => (
          <button
            key={r}
            onClick={() => onRangeChange?.(r)}
            aria-pressed={timeRange === r}
            className="hit-44"
            style={{
              flex: 1, padding: '5px 0',
              border: 'none', cursor: 'pointer',
              background: timeRange === r ? 'var(--c-navy-tint)' : 'transparent',
              color: timeRange === r ? 'var(--c-navy)' : 'var(--c-muted)',
              fontSize: 11, fontWeight: 600, borderRadius: 6,
              fontFamily: 'inherit',
              transition: 'background 120ms, color 120ms',
            }}
          >
            {r}
          </button>
        ))}
      </div>}

      {!nothingYet && change}

      <button
        type="button"
        data-testid="net-worth-details-toggle"
        aria-expanded={detailsOpen}
        onClick={() => setDetailsOpen((o) => !o)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: '100%', minHeight: 44, marginTop: 8, marginBottom: detailsOpen ? 0 : -10,
          border: 'none', background: 'transparent', color: 'var(--c-navy)', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
        }}
      >
        {t(detailsOpen ? 'netWorthLess' : 'netWorthMore')}
        <ChevronDown size={16} style={{ transform: detailsOpen ? 'rotate(180deg)' : undefined, transition: 'transform 150ms' }} />
      </button>

      {detailsOpen && <>
      {/* KPI grid */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)',
        gap: 1, marginTop: 4,
        background: 'var(--c-line)', borderRadius: 10, overflow: 'hidden',
      }}>
        {kpis.map((k) => (
          <div key={k.label} style={{ background: 'var(--c-card)', padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{k.label}</div>
            <div style={{
              fontSize: 14, fontWeight: 600, marginTop: 2,
              fontVariantNumeric: 'tabular-nums',
            }}>
              {fmtCompact(k.value, locale)}
            </div>
          </div>
        ))}
        {rows.map((r) => (
          <div key={r.label} style={{ gridColumn: '1 / -1', background: 'var(--c-card)', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{r.label}</div>
            <div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(r.value, locale)}</div>
          </div>
        ))}
      </div>

      {profit && <ProfitDetails profit={profit} isVi={isVi} unknownInterest={unknownInterestCycles} />}

      {/* Allocation bar */}
      {allocationBar && <AllocationBar {...allocationBar} locale={locale} />}
      <NetWorthScope
        totalAssets={totalAssets} totalLiabilities={totalLiabilities} totalLent={totalLent} isVi={isVi}
        breakdownTotal={allocationBar ? allocationBar.fund + allocationBar.bank + allocationBar.gold + allocationBar.stock + (allocationBar.etf ?? 0) : 0}
      />
      </>}
    </div>
  )
}
