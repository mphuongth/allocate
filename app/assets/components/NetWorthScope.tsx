'use client'

import { fmtCompact } from '@/lib/formatters'

/**
 * What the net worth figure covers and how it is worked out. "Net worth" alone read
 * as everything the user owns; it is only what they track here. The breakdown bar
 * has its own total — loans given are assets but not a slice of it — so that is
 * stated too.
 */
export default function NetWorthScope({ totalAssets, totalLiabilities, totalLent, breakdownTotal, isVi }: {
  totalAssets: number
  totalLiabilities: number
  totalLent: number
  breakdownTotal: number
  isVi: boolean
}) {
  const money = (v: number) => fmtCompact(v, isVi ? 'vi' : 'en')
  const lines = isVi ? [
    'Chỉ gồm những gì bạn ghi nhận trong Cairn, không phải toàn bộ tài sản của bạn. Cairn không theo dõi tiền mặt và số dư tài khoản thanh toán.',
    `Tài sản ròng = tổng tài sản (${money(totalAssets)}) − nợ (${money(totalLiabilities)}).`,
    ...(totalLent > 0 ? [`Tổng tài sản đã gồm ${money(totalLent)} đang cho vay (phần gốc chưa thu). Khoản này không phải vốn đầu tư.`] : []),
    ...(breakdownTotal > 0 ? [`Phần trăm trong biểu đồ tính trên ${money(breakdownTotal)}${totalLent > 0 ? ', không gồm khoản cho vay' : ''}.`] : []),
    ...(totalLent > 0 ? ['Tỷ suất tổng thể tính trên vốn đã góp cộng với tiền đang cho vay.'] : []),
  ] : [
    'Only what you record in Cairn, not everything you own. Cairn does not track cash or everyday account balances.',
    `Net worth = total assets (${money(totalAssets)}) − liabilities (${money(totalLiabilities)}).`,
    ...(totalLent > 0 ? [`Total assets include ${money(totalLent)} lent out (principal not yet back). That is not invested money.`] : []),
    ...(breakdownTotal > 0 ? [`Percentages in the chart are of ${money(breakdownTotal)}${totalLent > 0 ? ', without money lent out' : ''}.`] : []),
    ...(totalLent > 0 ? ['The overall return is worked out on money put in plus money lent out.'] : []),
  ]
  return (
    <details data-testid="net-worth-scope" style={{ marginTop: 12, fontSize: 12, color: 'var(--c-muted)' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 32, lineHeight: '32px' }}>
        {isVi ? 'Con số này được tính thế nào?' : 'How is this worked out?'}
      </summary>
      <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.55, display: 'grid', gap: 4, listStyle: 'disc' }}>
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </details>
  )
}
