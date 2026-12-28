'use client'

import type { Profit } from '@/lib/profit'
import { fmt, fmtPct } from '@/lib/formatters'
import { lifetimeGainLabel } from '@/lib/profitLabels'

const signed = (v: number) => `${Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : ''}${fmt(Math.abs(v))}`
const tone = (v: number) => (Math.round(v) === 0 ? undefined : v > 0 ? 'var(--c-pos)' : 'var(--c-neg)')

/**
 * Where a profit figure comes from: made already or still on paper, and on how much
 * money. `goal`: what came from another goal counts as put into this one.
 */
export default function ProfitDetails({ profit, isVi, goal = false, unknownInterest = 0, style }: {
  profit: Profit
  isVi: boolean
  goal?: boolean
  unknownInterest?: number
  style?: React.CSSProperties
}) {
  const rows: { id: string; label: string; value: string; color?: string; strong?: boolean; part?: boolean }[] = [
    { id: 'total', label: lifetimeGainLabel(isVi), value: signed(profit.total), color: tone(profit.total), strong: true },
    { id: 'realized', label: isVi ? 'Trong đó, lãi/lỗ đã thực hiện' : 'Of which realised gain/loss', value: signed(profit.realized), color: tone(profit.realized), part: true },
    { id: 'unrealized', label: isVi ? 'Lãi/lỗ đang giữ (chưa thực hiện)' : 'Gain/loss on what is held (unrealised)', value: signed(profit.unrealized), color: tone(profit.unrealized), part: true },
    { id: 'contributed', label: goal ? (isVi ? 'Vốn đưa vào mục tiêu' : 'Money put into this goal') : (isVi ? 'Vốn góp thực tế' : 'Money put in'), value: fmt(profit.contributed) },
    ...(Math.round(profit.withdrawn) > 0 ? [{ id: 'withdrawn', label: goal ? (isVi ? 'Đã chuyển ra khỏi mục tiêu' : 'Taken out of this goal') : (isVi ? 'Số tiền đã rút khỏi danh mục' : 'Taken out of the portfolio'), value: fmt(profit.withdrawn) }] : []),
    { id: 'cost', label: isVi ? 'Giá vốn còn nắm giữ' : 'Cost of what is held', value: fmt(profit.costHeld) },
  ]
  const pct = fmtPct(profit.percentage, isVi)
  const notes = isVi ? [
    'Đã thực hiện: từ phần đã bán, rút hoặc tất toán. Chưa thực hiện: trên phần đang giữ, theo giá hiện tại. Lãi nhập gốc khi tái tục vẫn là chưa thực hiện cho tới khi bạn rút.',
    `Tỷ suất tích lũy ${pct} = lãi/lỗ từ trước đến nay ÷ ${goal ? 'vốn đưa vào mục tiêu' : 'vốn góp thực tế'}. Đây không phải lãi suất theo năm và không tính thời gian góp.`,
    goal
      ? 'Tiền chuyển giữa các tài sản trong cùng mục tiêu không tính là vốn mới. Tiền từ mục tiêu khác chuyển sang thì có.'
      : 'Bán khoản này rồi chuyển thẳng sang khoản khác trong Cairn không tính là vốn mới. Nếu bạn ghi hai giao dịch rời nhau, Cairn hiểu là rút ra rồi góp lại.',
    ...(unknownInterest > 0 ? [`Có ${unknownInterest} kỳ tái tục không ghi tiền lãi, nên phần tăng thêm của các kỳ đó đang được tính là vốn góp.`] : []),
  ] : [
    'Realised: on what was sold, withdrawn or settled. Unrealised: on what you still hold, at today’s price. Interest renewed into a deposit stays unrealised until you take it out.',
    `${pct} = gain/loss since the start ÷ ${goal ? 'money put into this goal' : 'money put in'}. It is not a yearly rate and does not weigh time.`,
    goal
      ? 'Money moved between assets of this goal is not new money. Money from another goal is.'
      : 'Selling one asset straight into another in Cairn is not new money. Recorded as two separate entries, it reads as taken out and put back in.',
    ...(unknownInterest > 0 ? [`${unknownInterest} renewal(s) have no interest recorded, so what they grew by counts as money put in.`] : []),
  ]
  return (
    <details data-testid="profit-details" style={{ borderTop: '1px solid var(--c-line)', marginTop: 12, fontSize: 12.5, ...style }}>
      <summary style={{ cursor: 'pointer', padding: '12px 0 4px', minHeight: 44, lineHeight: 1.5, fontWeight: 600 }}>
        {isVi ? 'Chi tiết lãi/lỗ và vốn' : 'Gain, loss and capital'}
      </summary>
      <dl style={{ margin: '4px 0 0' }}>
        {rows.map((r) => (
          <div key={r.id} data-testid={`profit-${r.id}`} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, padding: '6px 0', paddingLeft: r.part ? 12 : 0, borderBottom: r.id === 'unrealized' ? '1px solid var(--c-line)' : undefined, fontWeight: r.strong ? 600 : undefined }}>
            <dt style={{ minWidth: 0 }}>{r.label}</dt>
            <dd style={{ margin: '0 0 0 auto', fontVariantNumeric: 'tabular-nums', color: r.color }}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, listStyle: 'disc', display: 'grid', gap: 4, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
        {notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </details>
  )
}

/** One holding's gain, with what the part already sold made when there was one. */
export function HoldingProfit({ gain, realized = 0, isVi, style }: { gain: number | null; realized?: number; isVi: boolean; style?: React.CSSProperties }) {
  if (gain == null && Math.round(realized) === 0) return null
  return (
    <div data-testid="holding-profit" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums', ...style }}>
      {gain != null && <span>{isVi ? 'Chưa thực hiện' : 'Unrealised'} <b style={{ color: tone(gain) }}>{signed(gain)}</b></span>}
      {Math.round(realized) !== 0 && <span>{isVi ? 'Đã thực hiện' : 'Realised'} <b style={{ color: tone(realized) }}>{signed(realized)}</b></span>}
    </div>
  )
}
