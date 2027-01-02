'use client'

// Dashboard "Cần xử lý" card: everything that asks something of the user, most
// pressing first, each with what is wrong, how much, by when, and a button into
// the flow that settles it (see features/dashboard/attention). Purely
// presentational — the parent works out the items and handles the actions.

import { useState } from 'react'
import { AlertTriangle, Building2, CalendarDays, CheckCircle2, Coins, CreditCard, GitMerge, HandCoins, PiggyBank, Shield, Target, TrendingUp } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import { daysUntilIso } from '@/lib/dates'
import { forecastVnd, perMonthVnd } from '@/lib/goalForecast'
import { fmtTxDate } from '@/features/dashboard/transactionUtils'
import type { AttentionItem, AttentionLevel } from '@/features/dashboard/attention'
import { fmtIsoDate } from './debtShared'
import { fmtFundUnits, fundUnitRule } from '@/lib/fundUnits'

const LEVEL: Record<AttentionLevel, { vi: string; en: string; color: string; bg: string }> = {
  now: { vi: 'Cần làm ngay', en: 'Act now', color: 'var(--c-neg)', bg: 'var(--c-neg-tint)' },
  soon: { vi: 'Sắp đến hạn', en: 'Coming up', color: 'var(--c-warn)', bg: 'var(--c-warn-tint)' },
  watch: { vi: 'Nên xem lại', en: 'Worth a look', color: 'var(--c-ink-2)', bg: 'var(--c-card-2)' },
}

const ICON = {
  plan_deficit: AlertTriangle, contribution: PiggyBank, deposit: Building2, debt: CreditCard, loan: HandCoins,
  insurance: Shield, goal: Target, fund_price: TrendingUp, gold_price: Coins, estimate: CalendarDays,
}

/** More than this and the rest fold away, so the first ones stay in sight. */
const SHOWN = 2

function dueText(date: string, isVi: boolean): string {
  const n = daysUntilIso(date)
  if (n < 0) return isVi ? `Quá hạn ${-n} ngày` : `${-n}d overdue`
  if (n === 0) return isVi ? 'Đến hạn hôm nay' : 'Due today'
  if (n === 1) return isVi ? 'Đến hạn ngày mai' : 'Due tomorrow'
  return isVi ? `Còn ${n} ngày · ${fmtIsoDate(date)}` : `In ${n} days · ${fmtIsoDate(date)}`
}

const listed = (names: string[], isVi: boolean) =>
  names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} ${isVi ? 'và' : 'and'} ${names.length - 2} ${isVi ? 'khoản khác' : 'more'}`

/** The words of one alert: the problem, the figures under it, and its button. */
function wording(item: AttentionItem, isVi: boolean): { title: string; lines: string[]; action: string } {
  const amount = fmt(item.amount)
  const due = item.date ? dueText(item.date, isVi) : ''
  switch (item.kind) {
    case 'plan_deficit': return isVi
      ? { title: `Kế hoạch tháng này thiếu ${amount}`, lines: ['Đã phân bổ nhiều hơn thu nhập'], action: 'Điều chỉnh' }
      : { title: `This month’s plan is ${amount} short`, lines: ['More is allocated than comes in'], action: 'Adjust' }
    case 'contribution': return isVi
      ? { title: item.partly ? `Còn ${item.count} khoản chưa góp đủ` : `Còn ${item.count} khoản góp chưa ghi nhận`, lines: [`${amount} · hết tháng ${fmtIsoDate(item.date!)}`, listed(item.names, true)], action: 'Ghi nhận' }
      : { title: item.partly ? `${item.count} contribution${item.count === 1 ? '' : 's'} not complete yet` : `${item.count} contribution${item.count === 1 ? '' : 's'} not recorded yet`, lines: [`${amount} · month ends ${fmtIsoDate(item.date!)}`, listed(item.names, false)], action: 'Record' }
    case 'deposit': return {
      title: item.dep.inv.name, lines: [`${amount} · ${isVi ? due.replace('Đến hạn', 'Đáo hạn') : due}`,
        // Renew or move is decided on today's 12-month rate (Settings threshold) — a book has no such choice.
        ...(item.dep.inv.depositGroupId ? [] : [isVi ? 'Xem lãi suất 12 tháng hiện hành để chọn gửi lại hay chuyển sang quỹ đầu tư' : "Check today's 12-month rate to choose renew or move to fund"])],
      action: isVi ? 'Xử lý' : 'Handle',
    }
    case 'debt': return { title: isVi ? `Trả nợ: ${item.name}` : `Debt payment: ${item.name}`, lines: [`${amount} · ${due}`], action: isVi ? 'Ghi trả nợ' : 'Record' }
    case 'loan': return { title: isVi ? `Thu tiền cho vay: ${item.name}` : `Loan to collect: ${item.name}`, lines: [`${amount} · ${due}`], action: isVi ? 'Xử lý' : 'Handle' }
    case 'insurance': return { title: isVi ? `Phí bảo hiểm: ${item.name}` : `Insurance premium: ${item.name}`, lines: [`${amount} · ${due}`], action: isVi ? 'Xử lý' : 'Handle' }
    case 'goal': {
      const state = item.deadlinePassed ? (isVi ? 'đã qua hạn' : 'is past its deadline')
        : item.status === 'at_risk' ? (isVi ? 'có nguy cơ chậm' : 'may finish late') : (isVi ? 'chậm tiến độ' : 'is behind')
      return {
        title: `${item.name} ${state}`,
        lines: [item.deadlinePassed ? (isVi ? `Còn thiếu ${amount}` : `${amount} still missing`)
          : isVi ? `Dự kiến thiếu ${fmt(forecastVnd(item.amount))} · cần ${fmt(perMonthVnd(item.needed))}/tháng` : `${fmt(forecastVnd(item.amount))} short at the deadline · needs ${fmt(perMonthVnd(item.needed))}/month`],
        action: isVi ? 'Xem' : 'Open',
      }
    }
    case 'fund_price': return isVi
      ? { title: 'Giá quỹ đã cũ', lines: [`${listed(item.names, true)} · ghi nhận lần cuối ${fmtIsoDate(item.date!)}`], action: 'Cập nhật' }
      : { title: 'Fund prices are old', lines: [`${listed(item.names, false)} · last recorded ${fmtIsoDate(item.date!)}`], action: 'Update' }
    case 'gold_price': return isVi
      ? { title: item.date ? 'Giá vàng đã cũ' : 'Chưa có giá vàng', lines: [item.date ? `Ghi nhận lần cuối ${fmtIsoDate(item.date)}` : 'Vàng đang được tính theo giá mua'], action: 'Cập nhật' }
      : { title: item.date ? 'The gold price is old' : 'No gold price yet', lines: [item.date ? `Last recorded ${fmtIsoDate(item.date)}` : 'Gold is counted at what it cost'], action: 'Update' }
    case 'estimate': {
      const p = item.purchase
      return {
        title: p.fundCode || p.fundName,
        lines: [isVi
          ? `Cập nhật số CCQ khớp lệnh · ${fmtFundUnits(p.units, fundUnitRule({ code: p.fundCode }))} CCQ ước tính · mua ${fmtTxDate(p.investmentDate, 'vi')}`
          : `Update the filled units · ${fmtFundUnits(p.units, fundUnitRule({ code: p.fundCode }))} estimated · bought ${fmtTxDate(p.investmentDate, 'en')}`],
        action: isVi ? 'Cập nhật' : 'Update',
      }
    }
  }
}

export default function AttentionCard({ items, isVi, clear = false, onAct, clusters = [], onMergeCluster, style }: {
  items: AttentionItem[]
  isVi: boolean
  /** Everything was checked: with no items, say so instead of showing nothing. */
  clear?: boolean
  onAct: (item: AttentionItem) => void
  // A goal's deposits maturing close together (see detectMergeClusters). Each
  // banner opens the resolve sheet on the anchor with the siblings preselected.
  clusters?: { anchorId: string; size: number }[]
  onMergeCluster?: (anchorId: string) => void
  style?: React.CSSProperties
}) {
  const [all, setAll] = useState(false)
  if (!items.length) {
    if (!clear) return null
    return (
      <div data-testid="attention-clear" className="cn-card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', fontSize: 13, color: 'var(--c-ink-2)', ...style }}>
        <CheckCircle2 size={16} color="var(--c-pos)" style={{ flexShrink: 0 }} />
        {isVi ? 'Hiện không có việc nào cần xử lý' : 'Nothing needs your attention right now'}
      </div>
    )
  }
  const head = LEVEL[items[0].level === 'watch' ? 'soon' : items[0].level]
  const shown = all ? items : items.slice(0, SHOWN)
  // Folded away is not out of sight: how many of the rest cannot wait is on the button.
  const urgent = items.slice(SHOWN).filter((i) => i.level === 'now').length

  return (
    <section data-testid="maturity-action-card" aria-label={isVi ? 'Cần xử lý' : 'Needs attention'} className="cn-card" style={{ overflow: 'hidden', ...style }}>
      <div style={{ padding: '11px 16px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--c-line)' }}>
        <AlertTriangle size={15} strokeWidth={2.2} color={head.color} />
        <h2 style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: '0.02em', flex: 1 }}>
          {isVi ? 'Cần xử lý' : 'Needs attention'}
        </h2>
        <span data-testid="maturity-action-count" style={{ fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 999, background: head.bg, color: head.color }}>
          {items.length}
        </span>
      </div>
      {clusters.map((c) => (
        <div
          key={c.anchorId}
          data-testid={`merge-cluster-banner-${c.anchorId}`}
          style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--c-card-2)', borderBottom: '1px solid var(--c-line)' }}
        >
          <GitMerge size={15} strokeWidth={2.2} style={{ color: 'var(--c-navy)', flexShrink: 0 }} />
          <span style={{ fontSize: 12.5, fontWeight: 600, flex: 1, minWidth: 0 }}>
            {isVi ? `${c.size} sổ đáo hạn sát nhau` : `${c.size} deposits maturing close together`}
          </span>
          <button onClick={() => onMergeCluster?.(c.anchorId)} className="cn-btn" style={{ padding: '6px 12px', minHeight: 44, fontSize: 12, fontWeight: 600, gap: 5, flexShrink: 0 }}>
            <GitMerge size={12} strokeWidth={2.2} />
            {isVi ? 'Gộp lại' : 'Merge'}
          </button>
        </div>
      ))}
      <ul style={{ listStyle: 'none', margin: 0, padding: '0 16px' }}>
        {shown.map((item, i) => {
          const { title, lines, action } = wording(item, isVi)
          const level = LEVEL[item.level]
          const Icon = ICON[item.kind]
          return (
            <li key={item.id} data-testid={`attention-${item.id}`} data-level={item.level} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: i === 0 ? 'none' : '1px solid var(--c-line)' }}>
              <span aria-hidden style={{ width: 34, height: 34, borderRadius: 9, background: level.bg, color: level.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon size={16} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: level.color }}>{isVi ? level.vi : level.en}</div>
                <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{title}</div>
                {lines.map((line) => (
                  <div key={line} style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>{line}</div>
                ))}
              </div>
              <button
                onClick={() => onAct(item)}
                aria-label={`${action}: ${title}`}
                className={`cn-btn${item.level === 'watch' ? '' : ' primary'}`}
                style={{ padding: '7px 13px', minHeight: 44, fontSize: 12.5, flexShrink: 0 }}
              >
                {action}
              </button>
            </li>
          )
        })}
      </ul>
      {items.length > SHOWN && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="cn-btn ghost" style={{ width: '100%', minHeight: 44, fontSize: 12.5, borderRadius: 0, borderTop: '1px solid var(--c-line)' }}>
          {all ? (isVi ? 'Thu gọn' : 'Show less') : (isVi ? `Xem thêm ${items.length - SHOWN} việc${urgent ? ` (${urgent} việc cần làm ngay)` : ''}` : `Show ${items.length - SHOWN} more${urgent ? ` (${urgent} to act on now)` : ''}`)}
        </button>
      )}
    </section>
  )
}
