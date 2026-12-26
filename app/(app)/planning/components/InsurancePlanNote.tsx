import { fmt } from '@/lib/formatters'
import { businessYearMonth } from '@/lib/dates'
import { insuranceOutlook, insuranceRow } from '@/features/planning/planModel'
import { formatInsuranceDueDate, relationshipLabel } from '@/app/assets/components/insuranceShared'
import type { InsuranceMember } from '@/features/planning/contracts'

/**
 * Under a member's set-aside for the month: the premium it is for, when it is due and
 * how much of it is there. What is missing today is not yet a problem; what would
 * still be missing on the due date is, so the two are said apart.
 */
export default function InsurancePlanNote({ member, isVI, when, current, relationship = false }: {
  member: InsuranceMember
  isVI: boolean
  when: string
  /** The month on screen is today's: what is set aside is known as of now only. */
  current: boolean
  /** No column of its own for it (a phone). */
  relationship?: boolean
}) {
  const row = insuranceRow(member)
  const o = insuranceOutlook(member, businessYearMonth())
  const rel = relationship ? relationshipLabel(member.relationship, isVI) : null
  const first = [
    rel,
    row.excluded ? (isVI ? `Bỏ qua ${when}` : `Skipped ${when}`) : null,
    row.overridden ? (isVI ? `Đã điều chỉnh riêng · mặc định ${fmt(row.defaultMonthly)}` : `Own amount · default ${fmt(row.defaultMonthly)}`) : null,
  ].filter(Boolean).join(' · ')
  return (
    <span data-testid={`insurance-note-${member.member_id}`} style={{ display: 'grid', gap: 1, fontVariantNumeric: 'tabular-nums' }}>
      {first && <span>{first}</span>}
      <span>
        {isVI ? `Phí ${fmt(o.fee)}/năm` : `Premium ${fmt(o.fee)}/yr`}
        {o.due && <> · {isVI ? 'hạn đóng' : 'due'} {formatInsuranceDueDate(o.due)}</>}
      </span>
      {current && o.saved !== null && (
        <span>{isVI ? 'Đã để dành' : 'Set aside'} {fmt(o.saved)}{o.missingNow! > 0 && <> · {isVI ? 'hiện còn thiếu' : 'missing now'} {fmt(o.missingNow!)}</>}</span>
      )}
      {current && o.due && o.saved !== null && (o.shortAtDue > 0
        ? <span style={{ color: 'var(--c-warn)', fontWeight: 600 }}>{isVI ? `Dự kiến thiếu ${fmt(o.shortAtDue)} khi đến hạn` : `Expected ${fmt(o.shortAtDue)} short on the due date`}</span>
        : <span style={{ color: 'var(--c-pos)' }}>{isVI ? 'Dự kiến đủ khi đến hạn' : 'On track for the due date'}</span>)}
    </span>
  )
}
