import { fmt } from '@/lib/formatters'
import { contributionProgress } from '@/lib/planning'
import { contributionLabel } from '@/features/planning/planModel'
import { displayYm } from '@/lib/planPeriod'
import { leavesPlanLine, type PlanLineContext } from './addTransactionModel'

// Where the plan's line stands once this purchase or deposit is saved. The plan
// itself never moves: too little leaves a part missing, too much goes beyond it.
export default function PlanLinePreview({ line, countedYm, amount, fundId, goalId, isVI }: {
  line: PlanLineContext
  /** 'YYYY-MM' this will count for; another than the line's month leaves the line as it is. */
  countedYm?: string
  amount: number
  fundId: string
  goalId: string
  isVI: boolean
}) {
  if (leavesPlanLine(line, { fundId, goalId })) {
    return (
      <p data-testid="plan-line-left" style={{ margin: 0, background: 'var(--c-warn-tint)', color: 'var(--c-warn)', borderRadius: 10, padding: '9px 12px', fontSize: 12, lineHeight: 1.5 }}>
        {isVI
          ? `Bạn đã chọn quỹ hoặc mục tiêu khác, nên khoản này không tính vào kế hoạch “${line.name}” của tháng.`
          : `You chose another fund or goal, so this will not count toward “${line.name}” in this month's plan.`}
      </p>
    )
  }
  const lineMonth = line.ym ? displayYm(line.ym) : null
  if (line.ym && countedYm && countedYm !== line.ym) {
    const other = displayYm(countedYm)
    return (
      <div data-testid="plan-line-other-month" aria-live="polite" style={{ background: 'var(--c-warn-tint)', borderRadius: 10, padding: '9px 12px', display: 'grid', gap: 4, fontSize: 12, lineHeight: 1.5, color: 'var(--c-ink)' }}>
        <strong style={{ fontWeight: 600 }}>{isVI ? `Khoản này tính vào tháng ${other}, theo ngày giao dịch.` : `This counts for ${other}, by its date.`}</strong>
        <span>
          {isVI
            ? `Kế hoạch tháng ${lineMonth} giữ nguyên: đã góp ${fmt(line.contributed)} / ${fmt(line.planned)}.`
            : `The ${lineMonth} plan stays as it is: ${fmt(line.contributed)} / ${fmt(line.planned)} in.`}
        </span>
      </div>
    )
  }
  const after = line.contributed + amount
  const { status, remaining, over } = contributionProgress(line.planned, after)
  const done = status === 'full' || status === 'over'
  const rows: [string, string, string?][] = [
    [lineMonth ? (isVI ? `Dự kiến tháng ${lineMonth}` : `Planned for ${lineMonth}`) : isVI ? 'Dự kiến tháng này' : 'Planned this month', fmt(line.planned)],
    ...(line.contributed > 0 ? [[isVI ? 'Đã góp trước đó' : 'Already in', fmt(line.contributed)] as [string, string]] : []),
    ...(amount > 0 ? [[isVI ? 'Sau khi lưu' : 'After saving', fmt(after)] as [string, string]] : []),
    ...(amount > 0 && remaining > 0 ? [[isVI ? 'Còn thiếu' : 'Still to go', fmt(remaining), 'var(--c-warn)'] as [string, string, string]] : []),
    ...(amount > 0 && over > 0 ? [[isVI ? 'Vượt kế hoạch' : 'Beyond the plan', fmt(over), 'var(--c-navy)'] as [string, string, string]] : []),
  ]
  return (
    <div data-testid="plan-line-preview" data-status={status} aria-live="polite" style={{ background: 'var(--c-card-2)', borderRadius: 10, padding: '9px 12px', display: 'grid', gap: 4, fontSize: 12, lineHeight: 1.45 }}>
      {rows.map(([label, value, color]) => (
        <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ color: 'var(--c-muted)' }}>{label}</span>
          <strong style={{ fontWeight: 600, color: color ?? 'var(--c-ink)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</strong>
        </div>
      ))}
      {amount > 0 && (
        <span style={{ justifySelf: 'start', marginTop: 2, fontWeight: 600, color: done ? 'var(--c-pos)' : 'var(--c-warn)' }}>
          {contributionLabel(status, isVI)}
        </span>
      )}
    </div>
  )
}
