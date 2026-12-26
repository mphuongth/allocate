import type { OverrideType } from '../usePlanningActions'

// A month's own amount for one line. For what is put aside every month, the
// dialog says what it leaves alone: the other months, and the money already in.

const isContribution = (type: OverrideType) => type === 'rec' || type === 'dca'

export function overrideTitle(type: OverrideType, isVI: boolean): string {
  if (isContribution(type)) return isVI ? 'Điều chỉnh kế hoạch tháng này' : "Change this month's amount"
  return isVI ? 'Ghi đè số tiền' : 'Override amount'
}

export function OverrideScope({ type, isVI }: { type: OverrideType; isVI: boolean }) {
  if (!isContribution(type)) return null
  const every = type === 'dca'
    ? (isVI ? 'Để đổi mọi tháng, sửa số tiền DCA trong Thư viện quỹ.' : 'To change every month, edit the DCA amount in the fund library.')
    : (isVI ? 'Để đổi mọi tháng, chọn “Sửa kế hoạch định kỳ”.' : 'To change every month, choose “Edit recurring plan”.')
  return (
    <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
      {isVI ? 'Chỉ đổi số tiền dự kiến của tháng này; các khoản đã góp giữ nguyên. ' : "Only this month's planned amount changes; what is already in stays. "}{every}
    </p>
  )
}
