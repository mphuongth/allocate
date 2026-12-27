'use client'

import { useEffect, useState } from 'react'
import type { AssetChange } from '@/lib/assetChange'
import type { DebtChange } from '@/lib/debts'
import { fmt } from '@/lib/formatters'
import { fmtIsoDate } from './debtShared'
import { RANGE_PARAM, type ChartScope, type TimeRange } from './netWorthHistory'

type Answer = { opening: null } | (AssetChange & { opening: { date: string; totalAssets: number }; pricedHoldings: boolean; debts: DebtChange; countedMonths: { count: number; amount: number } })

const signed = (v: number) => `${Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : ''}${fmt(Math.abs(Math.round(v)))}`

/**
 * Why net worth moved over the chosen range: from the first recorded day to now,
 * line by line, always adding up to the figure on screen. With the chart on total
 * assets it explains those, and what is owed plays no part.
 */
export default function AssetChangeSection({ range, refreshKey, totalAssets, liabilities: owedNow, isVi, scope = 'net' }: {
  range: TimeRange
  refreshKey: number
  totalAssets: number
  liabilities: number
  isVi: boolean
  scope?: ChartScope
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
  const assetsOnly = scope === 'assets'
  const liabilities = assetsOnly ? 0 : owedNow
  const what = assetsOnly ? (isVi ? 'tổng tài sản' : 'total assets') : (isVi ? 'tài sản ròng' : 'net worth')
  const What = what[0].toUpperCase() + what.slice(1)
  // Kept here so picking another range does not fold the explanation away.
  const [open, setOpen] = useState(false)
  const data = answer?.data ?? null
  const note = (text: string) => <p data-testid="asset-change" style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>{text}</p>
  if (loading) return note(isVi ? `Đang tính thay đổi ${what}…` : 'Working out the change…')
  if (!data) return note(isVi ? `Chưa tải được phần giải thích thay đổi ${what}.` : 'The change could not be loaded.')
  if (!data.opening) return note(isVi ? 'Chưa đủ dữ liệu để giải thích thay đổi: cần ít nhất một ngày trước hôm nay được ghi lại trong kỳ này.' : 'Not enough data to explain the change yet: it needs at least one recorded day before today in this period.')

  const { opening } = data
  const debts = assetsOnly ? { owed: 0, borrowed: 0, repaid: 0 } : data.debts
  const start = opening.totalAssets - debts.owed
  const total = totalAssets - liabilities - start
  const net = data.moneyIn - data.moneyOut
  // What is owed grew by what was borrowed and interest left unpaid, less what was repaid.
  const owedLess = debts.owed - liabilities
  const unpaidInterest = owedLess + debts.borrowed - debts.repaid
  const rest = total - net - data.lent - data.interest - data.lateEntries - data.countedMonths.amount - owedLess
  const hasDebts = debts.owed > 0 || debts.borrowed > 0 || liabilities > 0
  const entries = (n: number) => (isVi ? `${n} giao dịch` : `${n} entr${n === 1 ? 'y' : 'ies'}`)

  const lines: { id: string; label: string; value: string; sub?: boolean; strong?: boolean }[] = [
    { id: 'opening', label: isVi ? `${What} đầu kỳ (${fmtIsoDate(opening.date)})` : `${What} at the start (${fmtIsoDate(opening.date)})`, value: fmt(start), strong: true },
    ...(debts.owed > 0 ? [{ id: 'start-split', label: isVi ? `Tài sản ${fmt(opening.totalAssets)}, trừ nợ ${fmt(debts.owed)}` : `Assets ${fmt(opening.totalAssets)}, less debts ${fmt(debts.owed)}`, value: '', sub: true }] : []),
    { id: 'net', label: isVi ? 'Tiền vào trừ tiền ra' : 'Money in less money out', value: signed(net) },
    { id: 'in', label: isVi ? `Góp, gửi, mua (${entries(data.countIn)})` : `Added or bought (${entries(data.countIn)})`, value: signed(data.moneyIn), sub: true },
    { id: 'out', label: isVi ? `Rút, bán (${entries(data.countOut)})` : `Withdrawn or sold (${entries(data.countOut)})`, value: signed(-data.moneyOut), sub: true },
    ...(Math.round(data.lent) !== 0 ? [{ id: 'lent', label: isVi ? 'Cho vay thêm, trừ gốc đã thu' : 'Lent out, less principal back', value: signed(data.lent) }] : []),
    { id: 'interest', label: isVi ? 'Lãi tiền gửi' : 'Deposit interest', value: signed(data.interest) },
    ...(hasDebts ? [
      { id: 'debts', label: isVi ? 'Thay đổi nghĩa vụ nợ' : 'Change in debts', value: signed(owedLess) },
      ...(debts.borrowed > 0 ? [{ id: 'borrowed', label: isVi ? 'Vay mới' : 'New borrowing', value: signed(-debts.borrowed), sub: true }] : []),
      ...(debts.repaid > 0 ? [{ id: 'repaid', label: isVi ? 'Đã trả gốc' : 'Principal repaid', value: signed(debts.repaid), sub: true }] : []),
      ...(Math.round(unpaidInterest) !== 0 ? [{ id: 'debt-interest', label: isVi ? 'Lãi vay đến hạn chưa trả' : 'Interest due and unpaid', value: signed(unpaidInterest), sub: true }] : []),
    ] : []),
    ...(data.countedMonths.count > 0 ? [{ id: 'counted-months', label: isVi ? `Số dư đầu kỳ của khoản định kỳ (${data.countedMonths.count} khoản)` : `Opening balances of recurring savings (${data.countedMonths.count})`, value: signed(data.countedMonths.amount) }] : []),
    ...(Math.round(data.lateEntries) !== 0 ? [{ id: 'late', label: isVi ? 'Ghi bù cho ngày trước kỳ' : 'Entries added later for earlier days', value: signed(data.lateEntries) }] : []),
    { id: 'rest', label: data.pricedHoldings ? (isVi ? 'Lãi/lỗ đầu tư và điều chỉnh khác' : 'Investment gain or loss, and other adjustments') : (isVi ? 'Điều chỉnh khác' : 'Other adjustments'), value: signed(rest) },
    { id: 'closing', label: isVi ? `${What} hiện tại` : `${What} now`, value: fmt(totalAssets - liabilities), strong: true },
  ]
  const made = Math.round(data.realized ?? 0)
  const notes = isVi ? [
    ...(made !== 0 ? [`Trong kỳ, bạn đã chốt ${made > 0 ? 'lãi' : 'lỗ'} ${fmt(Math.abs(made))} từ các khoản bán, rút hoặc tất toán. Con số này tính từ lúc mua, nên có thể gồm cả phần tăng giảm trước kỳ.`] : []),
    'Tái tục sổ, chuyển giữa các mục tiêu và tiền chờ gộp không phải tiền mới. Bán khoản này mua khoản khác thì tiền vào và tiền ra bù nhau.',
    data.pricedHoldings
      ? 'Lãi/lỗ đầu tư là phần còn lại sau khi trừ các dòng trên. Cairn chỉ lưu tổng tài sản mỗi ngày, không lưu lịch sử giá, nên không tách riêng được.'
      : 'Điều chỉnh khác là phần còn lại, ví dụ khi bạn sửa hoặc xóa giao dịch cũ.',
    ...(hasDebts ? ['Tiền vay không phải thu nhập: nếu gửi vào Cairn, nó làm tăng tiền vào và tăng nợ bằng nhau. Trả gốc làm giảm nợ, không phải lợi nhuận.'] : []),
  ] : [
    ...(made !== 0 ? [`In this period you made a ${made > 0 ? 'gain' : 'loss'} of ${fmt(Math.abs(made))} on what you sold, withdrew or settled. It counts from the day you bought, so part of it may be older than the period.`] : []),
    'Renewals, moves between goals and money waiting to merge are not new money. Selling one thing to buy another cancels out.',
    data.pricedHoldings
      ? 'Investment gain or loss is what is left after the lines above. Cairn keeps only each day’s total, no price history, so it cannot be split further.'
      : 'Other adjustments are what is left, for example when you edit or delete an old entry.',
    ...(hasDebts ? ['Borrowed money is not income: put into Cairn, it adds the same to money in and to what you owe. Repaying principal lowers what you owe; it is not profit.'] : []),
  ]

  return (
    <details data-testid="asset-change" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} style={{ marginTop: 12, borderTop: '1px solid var(--c-line)', fontSize: 12.5 }}>
      <summary style={{ cursor: 'pointer', padding: '12px 0 4px', minHeight: 44, lineHeight: 1.5 }}>
        <span style={{ fontWeight: 600 }}>{isVi ? `Vì sao ${what} thay đổi?` : `Why did ${what} change?`}</span>{' '}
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
