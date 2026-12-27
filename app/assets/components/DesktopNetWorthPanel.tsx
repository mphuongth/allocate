'use client'

import { ArrowDownToLine } from 'lucide-react'
import { fmt, fmtCompact, fmtGoldUnits, fmtPct, fmtTimeAgo, fmtShare } from '@/lib/formatters'
import { gainTone } from '@/lib/gainTone'
import { CairnLoader } from '@/components/ui/CairnLoader'
import type { DashboardData } from '@/features/dashboard/contracts'
import type { AllocationTotals } from '@/features/dashboard/overviewData'
import { TIME_RANGES, type TimeRange, type ChartPoint } from './netWorthHistory'
import NetWorthScope from './NetWorthScope'
import Sparkline from './Sparkline'

// Taller than the mobile card's — the desktop panel has the room for it.
const SPARKLINE_HEIGHT = 40

const ALLOC_COLORS: Record<string, { color: string; label: string; labelVi: string }> = {
  fund:  { color: 'var(--c-accent-fund)', label: 'Funds',   labelVi: 'Quỹ đầu tư' },
  bank:  { color: 'var(--c-accent-bank)', label: 'Savings', labelVi: 'Tiết kiệm' },
  gold:  { color: 'var(--c-fund-gold)', label: 'Gold',    labelVi: 'Vàng' },
  stock: { color: 'var(--c-accent-stock)', label: 'Stock',   labelVi: 'Cổ phiếu' },
  // Named "ETF" in both languages — the listing's own name, and the one the
  // broker app uses. Separate from `fund` (that is the point of the slice) and
  // from `stock`, the retired asset type nothing refreshes.
  etf:   { color: 'var(--c-fund-etf)', label: 'ETF', labelVi: 'ETF' },
}

interface Props {
  data: DashboardData
  allocationTotals: AllocationTotals | null
  goldUnits?: number
  locale: string
  refreshing?: boolean
  navUpdatedAt?: string | null
  onDownloadReport: () => void
  // History + range owned by the parent so the range persists across the
  // desktop↔mobile breakpoint switch (#5).
  history?: ChartPoint[]
  /** The history has not answered yet, so too few points is not "no data". */
  historyLoading?: boolean
  timeRange?: TimeRange
  onRangeChange?: (range: TimeRange) => void
  /** Why the total moved over the range (AssetChangeSection). */
  change?: React.ReactNode
}

// The panel was drawn for the dashboard's 300px column, where a full amount
// does not fit, so it showed every figure compact (945.4M ₫). Below xl that
// column stacks full width (#806) and the compact figures sat in a mostly empty
// card, each up to ±50,000 ₫ off. The card is a size container: narrower than
// @md (28rem) the compact form shows, wider the exact one the goal cards use.
function Amount({ value, locale, signed = false }: { value: number; locale: string; signed?: boolean }) {
  const plus = signed && value >= 0 ? '+' : ''
  const compact = plus + fmtCompact(value, locale)
  const full = (value < 0 ? '-' : plus) + fmt(Math.abs(value))
  return (
    <>
      <span className="@md:hidden">{compact}</span>
      <span className="hidden @md:inline">{full}</span>
    </>
  )
}

export default function DesktopNetWorthPanel({ data, allocationTotals, goldUnits, locale, refreshing, navUpdatedAt, onDownloadReport, history = [], historyLoading = false, timeRange = '1Y', onRangeChange, change }: Props) {
  const { netWorth } = data
  const isPos = netWorth.overallProfitLoss >= 0
  const isVi = locale === 'vi'

  const segments = allocationTotals ? (() => {
    const raw: Record<string, number> = {
      fund: allocationTotals.fundTotal,
      etf: allocationTotals.etfTotal,
      bank: allocationTotals.bankTotal,
      gold: allocationTotals.goldTotal,
      stock: allocationTotals.stockTotal,
    }
    const total = Object.values(raw).reduce((a, b) => a + b, 0)
    return Object.entries(raw)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([type, value]) => ({
        type,
        value,
        pct: total > 0 ? (value / total) * 100 : 0,
        color: ALLOC_COLORS[type]?.color ?? 'var(--c-accent-other)',
        label: isVi ? (ALLOC_COLORS[type]?.labelVi ?? type) : (ALLOC_COLORS[type]?.label ?? type),
      }))
  })() : []

  // The API reports one figure under both names, so the grid says it once (#852).
  const sameValue = Math.round(netWorth.currentValue) === Math.round(netWorth.totalAssets)
  const liabilities = { l: isVi ? 'Nợ' : 'Liabilities', v: netWorth.totalLiabilities }
  const totalLent = netWorth.totalLent ?? 0
  const kpis = [
    { l: isVi ? 'Vốn đã góp'      : 'Invested',     v: netWorth.totalInvested - totalLent },
    ...(sameValue ? [] : [{ l: isVi ? 'Giá trị hiện tại' : 'Current value', v: netWorth.currentValue }]),
    { l: isVi ? 'Tổng tài sản'     : 'Total Assets',  v: netWorth.totalAssets },
    ...(sameValue ? [] : [liabilities]),
  ]
  // Full-width rows under the grid.
  const rows = [
    ...(sameValue ? [liabilities] : []),
    ...(totalLent > 0 ? [{ l: isVi ? 'Đang cho vay' : 'Lent out', v: totalLent }] : []),
  ]

  return (
    <div data-testid="desktop-net-worth-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="cn-card @container" style={{ padding: '22px 20px 18px' }}>
        {/* Label */}
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6 }}>
          {isVi ? 'Tài sản ròng đang theo dõi' : 'Tracked net worth'}
        </div>

        {/* Value — pulses + shows an XS Cairn while re-fetching (value stays visible).
            The `num-refresh` wrapper is what scopes the `.num` pulse animation. */}
        <div className={refreshing ? 'num-refresh' : undefined} style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1, color: 'var(--c-ink)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className={refreshing ? 'num' : undefined}><Amount locale={locale} value={netWorth.netWorth} /></span>
          {refreshing && <CairnLoader label={isVi ? 'Đang tải' : 'Loading'} size={14} variant="muted" />}
        </div>

        {/* P&L chip */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '3px 7px', borderRadius: 999, fontSize: 11, fontWeight: 600,
            ...gainTone(netWorth.overallProfitLossPercentage),
          }}>
            {fmtPct(netWorth.overallProfitLossPercentage, isVi)}
          </span>
          <span style={{ fontSize: 12, color: isPos ? 'var(--c-pos)' : 'var(--c-neg)', fontWeight: 500 }}>
            <Amount locale={locale} value={netWorth.overallProfitLoss} signed />
          </span>
          <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>
            {isVi ? 'tổng thể' : 'overall'}
          </span>
        </div>

        {/* Sparkline */}
        <div style={{ marginTop: 16, paddingBottom: 4 }}>
          {history.length > 1
            ? <Sparkline data={history} positive={isPos} height={SPARKLINE_HEIGHT} />
            : <div style={{ height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>{historyLoading ? (isVi ? 'Đang tải…' : 'Loading…') : (isVi ? 'Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên' : 'The chart appears once there are 2 days of data')}</span>
              </div>
          }
          {history.length > 1 && data.netWorth.totalLiabilities > 0 && <div data-testid="chart-is-assets" style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>{isVi ? 'Biểu đồ: tổng tài sản, chưa trừ nợ' : 'Chart: total assets, before debts'}</div>}
        </div>

        {/* Range pills */}
        <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
          {TIME_RANGES.map((r) => (
            <button
              key={r}
              onClick={() => onRangeChange?.(r)}
              aria-pressed={timeRange === r}
              style={{
                flex: 1, padding: '4px 0',
                border: 'none', cursor: 'pointer',
                background: timeRange === r ? 'var(--c-navy-tint)' : 'transparent',
                color: timeRange === r ? 'var(--c-navy)' : 'var(--c-muted)',
                fontSize: 11, fontWeight: 600, borderRadius: 5,
                fontFamily: 'inherit',
                transition: 'background 120ms, color 120ms',
              }}
            >
              {r}
            </button>
          ))}
        </div>

        {change}

        {/* KPI grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 1, marginTop: 16, background: 'var(--c-line)', borderRadius: 10, overflow: 'hidden' }}>
          {kpis.map((k, i) => (
            <div key={i} style={{ background: 'var(--c-card)', padding: '10px 12px' }}>
              <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{k.l}</div>
              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}><Amount locale={locale} value={k.v} /></div>
            </div>
          ))}
          {rows.map((r) => (
            <div key={r.l} style={{ gridColumn: '1 / -1', background: 'var(--c-card)', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{r.l}</div>
              <div style={{ fontSize: 13, fontWeight: 600 }}><Amount locale={locale} value={r.v} /></div>
            </div>
          ))}
        </div>

        {/* Allocation bar + breakdown */}
        {segments.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div
              data-testid="allocation-bar"
              style={{ display: 'flex', height: 7, borderRadius: 999, overflow: 'hidden', gap: 1.5, background: 'var(--c-track-soft)' }}
            >
              {segments.map((seg, i) => (
                <div
                  key={seg.type}
                  style={{
                    width: `${seg.pct}%`,
                    background: seg.color,
                    borderRadius: i === 0
                      ? '999px 0 0 999px'
                      : i === segments.length - 1
                        ? '0 999px 999px 0'
                        : 0,
                  }}
                />
              ))}
            </div>
            {/* Breakdown — one row per segment */}
            <div style={{ display: 'flex', flexDirection: 'column', marginTop: 10 }}>
              {segments.map((seg, i) => (
                <div
                  key={seg.type}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr auto auto',
                    alignItems: 'center',
                    gap: 8,
                    padding: '7px 0',
                    borderTop: i === 0 ? 'none' : '1px solid var(--c-line)',
                  }}
                >
                  <div style={{ width: 8, height: 8, borderRadius: 2, background: seg.color, flexShrink: 0 }} />
                  {/* Gold's quantity sits under its label; the value column stays VND (#763). */}
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span style={{ fontSize: 12, color: 'var(--c-ink)', fontWeight: 500 }}>{seg.label}</span>
                    {seg.type === 'gold' && goldUnits != null && goldUnits > 0 && (
                      <span data-testid="allocation-units-gold" style={{ fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
                        {fmtGoldUnits(goldUnits, isVi)}
                      </span>
                    )}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums', minWidth: 32, textAlign: 'right' }}>
                    {fmtShare(seg.pct, isVi)}
                  </span>
                  <span data-testid={`allocation-value-${seg.type}`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums', minWidth: 64, textAlign: 'right' }}>
                    <Amount locale={locale} value={seg.value} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        <NetWorthScope
          totalAssets={netWorth.totalAssets} totalLiabilities={netWorth.totalLiabilities} totalLent={totalLent} isVi={isVi}
          breakdownTotal={segments.reduce((sum, seg) => sum + seg.value, 0)}
        />
      </div>

      {/* Download report */}
      <button
        data-testid="generate-report-btn"
        onClick={onDownloadReport}
        className="cn-btn"
        style={{ width: '100%', justifyContent: 'center', gap: 7, fontSize: 13, padding: '10px 14px' }}
      >
        <ArrowDownToLine size={15} strokeWidth={2} />
        {isVi ? 'Xuất báo cáo' : 'Download report'}
      </button>

      {navUpdatedAt && (
        <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', textAlign: 'center' }}>
          {isVi ? 'NAV cập nhật' : 'NAV updated'} {fmtTimeAgo(navUpdatedAt, locale)}
        </p>
      )}
    </div>
  )
}
