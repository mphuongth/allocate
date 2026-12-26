'use client'

import { useEffect, useState } from 'react'
import type { DebtData } from '@/features/dashboard/contracts'
import type { AssetChange } from '@/lib/assetChange'
import { fmt } from '@/lib/formatters'
import { fmtIsoDate } from './debtShared'
import { RANGE_PARAM, type TimeRange } from './netWorthHistory'

type Answer = { opening: null } | (AssetChange & { opening: { date: string; totalAssets: number }; pricedHoldings: boolean })

const signed = (v: number) => `${Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : ''}${fmt(Math.abs(Math.round(v)))}`

/**
 * Why total assets moved over the chosen range: from the first recorded day to
 * now, line by line, always adding up to the total on screen.
 */
export default function AssetChangeSection({ range, refreshKey, totalAssets, debts, isVi }: {
  range: TimeRange
  refreshKey: number
  totalAssets: number
  debts: DebtData[]
  isVi: boolean
}) {
  const [answer, setAnswer] = useState<{ key: string; data: Answer | null } | null>(null)
  const key = `${range}:${refreshKey}`
  useEffect(() => {
    let current = true
    fetch(`/api/v1/dashboard/change?range=${RANGE_PARAM[range]}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((data: Answer | null) => { if (current) setAnswer({ key, data }) })
    return () => { current = false }
  }, [range, key])

  const loading = answer?.key !== key
  // Kept here so picking another range does not fold the explanation away.
  const [open, setOpen] = useState(false)
  const data = answer?.data ?? null
  const note = (text: string) => <p data-testid="asset-change" style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>{text}</p>
  if (loading) return note(isVi ? 'Đang tính thay đổi tài sản…' : 'Working out the change…')
  if (!data) return note(isVi ? 'Chưa tải được phần giải thích thay đổi tài sản.' : 'The change could not be loaded.')
  if (!data.opening) return note(isVi ? 'Chưa đủ dữ liệu để giải thích thay đổi: cần ít nhất một ngày trước hôm nay được ghi lại trong kỳ này.' : 'Not enough data to explain the change yet: it needs at least one recorded day before today in this period.')

  const { opening } = data
  const total = totalAssets - opening.totalAssets
  const net = data.moneyIn - data.moneyOut
  const rest = total - net - data.lent - data.interest - data.lateEntries
  const repaid = debts.flatMap((d) => d.payments).filter((p) => p.paidDate > opening.date).reduce((s, p) => s + p.principal, 0)
  const entries = (n: number) => (isVi ? `${n} giao dịch` : `${n} entr${n === 1 ? 'y' : 'ies'}`)

  const lines: { id: string; label: string; value: string; sub?: boolean; strong?: boolean }[] = [
    { id: 'opening', label: isVi ? `Đầu kỳ (${fmtIsoDate(opening.date)})` : `Start (${fmtIsoDate(opening.date)})`, value: fmt(opening.totalAssets), strong: true },
    { id: 'net', label: isVi ? 'Dòng tiền ròng' : 'Net money in', value: signed(net) },
    { id: 'in', label: isVi ? `Góp, gửi, mua (${entries(data.countIn)})` : `Added or bought (${entries(data.countIn)})`, value: signed(data.moneyIn), sub: true },
    { id: 'out', label: isVi ? `Rút, bán (${entries(data.countOut)})` : `Withdrawn or sold (${entries(data.countOut)})`, value: signed(-data.moneyOut), sub: true },
    ...(Math.round(data.lent) !== 0 ? [{ id: 'lent', label: isVi ? 'Cho vay thêm, trừ gốc đã thu' : 'Lent out, less principal back', value: signed(data.lent) }] : []),
    { id: 'interest', label: isVi ? 'Lãi tiền gửi' : 'Deposit interest', value: signed(data.interest) },
    ...(Math.round(data.lateEntries) !== 0 ? [{ id: 'late', label: isVi ? 'Ghi bù cho ngày trước kỳ' : 'Entries added later for earlier days', value: signed(data.lateEntries) }] : []),
    { id: 'rest', label: data.pricedHoldings ? (isVi ? 'Giá thị trường và điều chỉnh khác' : 'Market prices and other adjustments') : (isVi ? 'Điều chỉnh khác' : 'Other adjustments'), value: signed(rest) },
    { id: 'closing', label: isVi ? 'Tổng tài sản hiện tại' : 'Total assets now', value: fmt(totalAssets), strong: true },
  ]
  const notes = isVi ? [
    'Tái tục sổ, chuyển giữa các mục tiêu và tiền chờ gộp không phải tiền mới. Bán khoản này mua khoản khác thì tiền vào và tiền ra bù nhau.',
    data.pricedHoldings
      ? 'Phần giá thị trường là phần còn lại sau khi trừ các dòng trên. Cairn chỉ lưu tổng tài sản mỗi ngày, không lưu lịch sử giá, nên không tách riêng được.'
      : 'Điều chỉnh khác là phần còn lại, ví dụ khi bạn sửa hoặc xóa giao dịch cũ.',
    repaid > 0 ? `Bạn đã trả ${fmt(repaid)} gốc nợ trong kỳ. Khoản này làm giảm nợ, không phải lợi nhuận và không nằm trong tổng tài sản.` : 'Đây là tổng tài sản, chưa trừ nợ.',
  ] : [
    'Renewals, moves between goals and money waiting to merge are not new money. Selling one thing to buy another cancels out.',
    data.pricedHoldings
      ? 'Market prices are what is left after the lines above. Cairn keeps only each day’s total, no price history, so it cannot be split further.'
      : 'Other adjustments are what is left, for example when you edit or delete an old entry.',
    repaid > 0 ? `You repaid ${fmt(repaid)} of debt principal in this period. That lowers what you owe; it is not profit and not part of total assets.` : 'This is total assets, before debts.',
  ]

  return (
    <details data-testid="asset-change" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} style={{ marginTop: 12, borderTop: '1px solid var(--c-line)', fontSize: 12.5 }}>
      <summary style={{ cursor: 'pointer', padding: '12px 0 4px', minHeight: 44, lineHeight: 1.5 }}>
        <span style={{ fontWeight: 600 }}>{isVi ? 'Vì sao tài sản thay đổi?' : 'Why did assets change?'}</span>{' '}
        <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: total >= 0 ? 'var(--c-pos)' : 'var(--c-neg)' }}>{signed(total)}</span>{' '}
        <span style={{ color: 'var(--c-muted)' }}>{isVi ? `từ ${fmtIsoDate(opening.date)}` : `since ${fmtIsoDate(opening.date)}`}</span>
      </summary>
      <dl style={{ margin: '4px 0 0' }}>
        {lines.map((l) => (
          <div key={l.id} data-testid={`asset-change-${l.id}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: l.sub ? '2px 0 4px 14px' : '6px 0', borderTop: l.id === 'closing' ? '1px solid var(--c-line)' : undefined, color: l.sub ? 'var(--c-muted)' : undefined, fontSize: l.sub ? 12 : undefined, fontWeight: l.strong ? 600 : undefined }}>
            <dt style={{ minWidth: 0 }}>{l.label}</dt>
            <dd style={{ margin: 0, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{l.value}</dd>
          </div>
        ))}
      </dl>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, listStyle: 'disc', display: 'grid', gap: 4, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
        {notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </details>
  )
}
