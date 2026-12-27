'use client'

import { fmt } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import { fmtIsoDate } from './debtShared'
import type { ChartPoint, ChartScope } from './netWorthHistory'
import Sparkline from './Sparkline'

/**
 * The trend line with what it measures, where it began and where it ends. Net worth
 * or total assets: they differ only by what is owed, so the choice shows only when
 * something is. Fewer than two recorded days draw nothing.
 */
export default function NetWorthTrend({ history, loading, totalAssets, totalLiabilities, scope = 'net', onScope, height, isVi }: {
  history: ChartPoint[]
  loading: boolean
  totalAssets: number
  totalLiabilities: number
  scope?: ChartScope
  onScope?: (scope: ChartScope) => void
  height: number
  isVi: boolean
}) {
  const quiet = (text: string) => <div data-testid="trend-empty" style={{ padding: '6px 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>{text}</div>
  if (history.length === 0 && loading) return quiet(isVi ? 'Đang tải biểu đồ…' : 'Loading the chart…')

  // The debts of those days could not be read: then only assets can be drawn.
  const hasNet = history.length > 0 && history.every((p) => p.netWorth != null)
  const shown = hasNet && scope === 'net' ? 'net' : 'assets'
  const pick = (p: ChartPoint) => (shown === 'net' ? p.netWorth! : p.value)
  const today = todayIso()
  // Today is what the card says now, not what was saved earlier in the day.
  const points = [
    ...history.filter((p) => p.date < today).map((p) => ({ date: p.date, value: pick(p) })),
    ...(history.length > 0 ? [{ date: today, value: totalAssets - (shown === 'net' ? totalLiabilities : 0) }] : []),
  ]
  if (points.length < 2) return quiet(isVi ? 'Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên.' : 'The chart appears once there are 2 days of data.')

  const [first, last] = [points[0], points[points.length - 1]]
  const owes = totalLiabilities > 0 || history.some((p) => p.netWorth != null && p.netWorth !== p.value)
  const names: Record<ChartScope, string> = isVi ? { net: 'Tài sản ròng', assets: 'Tổng tài sản' } : { net: 'Net worth', assets: 'Total assets' }
  return (
    <div data-testid="net-worth-trend" data-scope={shown}>
      {owes && hasNet && onScope ? (
        <div role="group" aria-label={isVi ? 'Biểu đồ thể hiện' : 'The chart shows'} style={{ display: 'inline-flex', gap: 2, padding: 2, marginBottom: 8, borderRadius: 8, background: 'var(--c-card-2)' }}>
          {(['net', 'assets'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={shown === s} onClick={() => onScope(s)} className="hit-44" style={{
              border: 'none', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
              background: shown === s ? 'var(--c-card)' : 'transparent', color: shown === s ? 'var(--c-navy)' : 'var(--c-muted)', boxShadow: shown === s ? 'var(--shadow-card)' : 'none',
            }}>{names[s]}</button>
          ))}
        </div>
      ) : (
        <div data-testid="trend-title" style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-muted)', marginBottom: 6 }}>
          {names[owes ? 'assets' : 'net']}{owes && !hasNet && (isVi ? ', chưa trừ nợ' : ', before debts')}
        </div>
      )}
      <Sparkline data={points} positive={last.value >= first.value} height={height} />
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px', marginTop: 4, fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
        <span data-testid="trend-start">{fmtIsoDate(first.date)}: {fmt(first.value)}</span>
        <span data-testid="trend-end">{isVi ? 'Hiện tại' : 'Now'}: {fmt(last.value)}</span>
      </div>
    </div>
  )
}
