import type { OverrideType } from '../usePlanningActions'

// A month's own amount for one line: which month it is for, and what it leaves alone.

const isContribution = (type: OverrideType) => type === 'rec' || type === 'dca'

/** `month`: the month on screen by its own name (planModel's monthInText). */
export function overrideTitle(month: string, isVI: boolean): string {
  return isVI ? `Điều chỉnh riêng ${month}` : `Change ${month} only`
}

export function OverrideScope({ type, month, isVI }: { type: OverrideType; month: string; isVI: boolean }) {
  const every = isContribution(type)
    ? (isVI ? 'Để đổi các tháng sau, chọn “Sửa mức định kỳ”.' : 'To change later months too, choose “Edit the recurring plan”.')
    : type === 'fe'
      ? (isVI ? 'Để đổi mọi tháng, mở “Quản lý” ở mục Chi phí cố định.' : 'To change every month, open “Manage” under Fixed expenses.')
      : (isVI ? 'Phí và hạn đóng sửa ở chi tiết bảo hiểm.' : 'The premium and its due date are edited in the insurance detail.')
  return (
    <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
      {isVI ? `Chỉ đổi số tiền dự kiến của ${month}; giao dịch đã ghi nhận giữ nguyên. ` : `Only the amount planned for ${month} changes; what is recorded stays. `}{every}
    </p>
  )
}
