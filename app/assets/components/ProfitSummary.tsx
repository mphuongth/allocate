import type { Profit } from '@/lib/profit'
import { fmtPct } from '@/lib/formatters'
import { isZeroPct } from '@/lib/gainTone'
import { lifetimeGainLabel } from '@/lib/profitLabels'

const tone = (v: number) => (Math.round(v) === 0 ? 'var(--c-muted)' : v > 0 ? 'var(--c-pos)' : 'var(--c-neg)')

/**
 * The profit under the net worth figure. What is held now and everything since the
 * start can have opposite signs, so each is named; while nothing sold has made or
 * lost anything they are the same figure, given once. `profit` is absent in a
 * payload cached before sales were counted: its total is only what was held.
 */
export default function ProfitSummary({ profit, total, percentage, isVi, amount }: {
  profit?: Profit
  total: number
  percentage: number
  isVi: boolean
  /** Writes an amount, with its sign, the way the panel around it does. */
  amount: (value: number) => React.ReactNode
}) {
  const heldLabel = isVi ? 'Lãi/lỗ đang giữ' : 'Gain/loss on what is held'
  const pct = ` (${fmtPct(percentage, isVi)})`
  const pctTone = isZeroPct(percentage) ? 'var(--c-muted)' : tone(total)
  const rows = [
    ...(!profit ? [{ id: 'held', label: heldLabel, value: total, pct, color: pctTone }] : []),
    ...(profit && Math.round(profit.realized) !== 0 ? [{ id: 'held', label: heldLabel, value: profit.unrealized, pct: '', color: tone(profit.unrealized) }] : []),
    ...(profit ? [{ id: 'lifetime', label: lifetimeGainLabel(isVi), value: total, pct, color: pctTone }] : []),
  ]
  return (
    <div style={{ display: 'grid', gap: 3, marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>
      {rows.map((r) => (
        <div key={r.id} data-testid={`profit-${r.id}`} style={{ fontSize: r.id === 'held' ? 13 : 12, fontWeight: r.id === 'held' ? 600 : 500, lineHeight: 1.45, color: 'var(--c-muted)' }}>
          {r.label}:{' '}
          <span style={{ color: r.color }}>{Math.round(r.value) === 0 ? '0 ₫' : amount(r.value)}{r.pct}</span>
        </div>
      ))}
    </div>
  )
}
