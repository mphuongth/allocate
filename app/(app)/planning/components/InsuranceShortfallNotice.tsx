import { AlertTriangle } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import { businessYearMonth } from '@/lib/dates'
import { insuranceShortfall } from '@/features/planning/planModel'
import { formatInsuranceDueDate } from '@/app/assets/components/insuranceShared'
import type { InsuranceMember } from '@/features/planning/contracts'

/**
 * Premiums that will fall due before enough is set aside (#846). The sum is as
 * of today, so it belongs to the current month's plan only.
 */
export default function InsuranceShortfallNotice({ members, month, year, isVI, collapsible = false }: {
  members: InsuranceMember[]
  month: number
  year: number
  isVI: boolean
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
          ? `Phí bảo hiểm của ${m.member_name} còn thiếu ${fmt(missing)}, hạn đóng ${formatInsuranceDueDate(due)}`
          : `${m.member_name}’s insurance premium is ${fmt(missing)} short, due ${formatInsuranceDueDate(due)}`}
      </div>
      <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
        {isVI
          ? `Phí ${fmt(m.annual_payment_vnd)}. Đã tích lũy ${fmt(m.cycle_saved_vnd ?? 0)}, sẽ để dành thêm ${fmt(planned)} theo kế hoạch.`
          : `Premium ${fmt(m.annual_payment_vnd)}. Saved ${fmt(m.cycle_saved_vnd ?? 0)}, ${fmt(planned)} more planned.`}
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
                ? `${short.length} khoản phí bảo hiểm còn thiếu tổng ${fmt(total)}, hạn gần nhất ${formatInsuranceDueDate(nearest)}`
                : `${short.length} insurance premiums are ${fmt(total)} short, nearest due ${formatInsuranceDueDate(nearest)}`}
            </summary>
            <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>{rows}</div>
          </details>
        ) : rows}
      </div>
    </div>
  )
}
