import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import { businessYearMonth } from '@/lib/dates'
import { insuranceOutlook, insuranceShortfall } from '@/features/planning/planModel'
import { formatInsuranceDueDate } from '@/app/assets/components/insuranceShared'
import type { InsuranceMember } from '@/features/planning/contracts'

/**
 * Premiums that will fall due before enough is set aside (#846). The sum is as
 * of today, so it belongs to the current month's plan only.
 */
export default function InsuranceShortfallNotice({ members, month, year, isVI, onAdjust, collapsible = false }: {
  members: InsuranceMember[]
  month: number
  year: number
  isVI: boolean
  /** Change what the month sets aside for this member. */
  onAdjust: (member: InsuranceMember) => void
  /** On a phone: several premiums fold behind their total. */
  collapsible?: boolean
}) {
  const now = businessYearMonth()
  if (month !== now.month || year !== now.year) return null
  const short = members.flatMap((m) => {
    const s = insuranceShortfall(m, now)
    return s ? [{ m, ...s }] : []
  })
  if (short.length === 0) return null

  const folded = collapsible && short.length > 1
  const total = short.reduce((sum, s) => sum + s.missing, 0)
  const nearest = short.map((s) => s.due).sort()[0]
  const rows = short.map(({ m, missing, planned, due }) => (
    <div key={m.member_id}>
      <div style={{ fontWeight: 600, color: 'var(--c-ink)' }}>
        {isVI
          ? `Phí bảo hiểm của ${m.member_name}: dự kiến thiếu ${fmt(missing)} khi đến hạn ${formatInsuranceDueDate(due)}`
          : `${m.member_name}’s insurance premium: expected ${fmt(missing)} short when due ${formatInsuranceDueDate(due)}`}
      </div>
      <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
        {isVI
          ? `Phí ${fmt(m.annual_payment_vnd)}. Đã tích lũy ${fmt(m.cycle_saved_vnd ?? 0)}, sẽ để dành thêm ${fmt(planned)} theo kế hoạch.`
          : `Premium ${fmt(m.annual_payment_vnd)}. Saved ${fmt(m.cycle_saved_vnd ?? 0)}, ${fmt(planned)} more planned.`}
        {' '}{isVI ? `Để đủ, cần thêm ${fmt(insuranceOutlook(m, now).perMonth)} mỗi tháng đến hạn.` : `To cover it, add ${fmt(insuranceOutlook(m, now).perMonth)} a month until then.`}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
        <button type="button" className="cn-btn" onClick={() => onAdjust(m)} style={{ minHeight: 40, fontSize: 12, fontWeight: 600 }}>{isVI ? 'Điều chỉnh khoản để dành' : 'Adjust the set-aside'}</button>
        <Link className="cn-btn ghost" href={`/dashboard?insurance=${m.member_id}`} style={{ minHeight: 40, fontSize: 12, color: 'var(--c-navy)', textDecoration: 'none' }}>{isVI ? 'Xem chi tiết' : 'Open the detail'}</Link>
      </div>
    </div>
  ))

  return (
    <div
      data-testid="insurance-shortfall"
      style={{
        display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px',
        background: 'var(--c-warn-tint)', borderRadius: 12, fontSize: 13, lineHeight: 1.5,
      }}
    >
      <AlertTriangle size={16} color="var(--c-warn)" style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ minWidth: 0, display: 'grid', gap: 8 }}>
        {folded ? (
          <details>
            <summary style={{ fontWeight: 600, color: 'var(--c-ink)', cursor: 'pointer', padding: '4px 0' }}>
              {isVI
                ? `${short.length} khoản phí bảo hiểm dự kiến thiếu tổng ${fmt(total)} khi đến hạn, gần nhất ${formatInsuranceDueDate(nearest)}`
                : `${short.length} insurance premiums are expected ${fmt(total)} short, nearest due ${formatInsuranceDueDate(nearest)}`}
            </summary>
            <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>{rows}</div>
          </details>
        ) : rows}
      </div>
    </div>
  )
}
