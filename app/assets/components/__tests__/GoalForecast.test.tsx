import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import GoalForecast from '../GoalForecast'
import { GoalOutlookBadge } from '../GoalStatusBadge'
import type { GoalData } from '@/features/dashboard/contracts'

const house: GoalData = {
  goalId: 'g', goalName: 'Mua nhà', targetAmount: 2_000_000_000, targetDate: '2031-12',
  currentValue: 616_201_870, totalInvested: 600_000_000, profitLoss: 0, profitLossPercentage: 0,
  progressPercentage: 30.8, transactionCount: 1, funds: [],
  plannedLines: [
    { name: 'VESAF', amount: 3_000_000, kind: 'fund', until: null },
    { name: 'Techcombank', amount: 5_000_000, kind: 'bank', until: null },
  ],
}
const outlook = { targetInFutureMoney: 2_433_000_000, ratePct: 4 } as never

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-26T05:00:00Z')) })
afterEach(() => vi.useRealTimers())

const show = (goal: Partial<GoalData> = {}, inflation = null as never) =>
  render(<GoalForecast goal={{ ...house, ...goal }} inflation={inflation} isVi />)
const value = (label: string) => screen.getByText(label).nextSibling!.textContent!.replace(/\s/g, ' ')
const input = () => screen.getByLabelText('Nếu tôi đóng góp mỗi tháng')
const status = () => screen.queryByTestId('goal-status')?.textContent ?? null

describe('GoalForecast', () => {
  it('opens on the plan and gives the whole house example', () => {
    show()
    expect(input()).toHaveValue('8.000.000')
    expect(screen.getByTestId('goal-forecast-source')).toHaveTextContent(/kế hoạch định kỳ: VESAF .* \+ Techcombank/)
    expect(value('Tháng còn lại')).toBe('60 tháng')
    expect(value('Giá trị dự kiến tại hạn')).toMatch(/^1\.096\.201\.870/)
    expect(value('Thiếu so với mục tiêu')).toMatch(/^903\.798\.130/)
    expect(value('Cần góp mỗi tháng')).toMatch(/^23\.064\.000/)
    expect(value('Cần góp thêm mỗi tháng')).toMatch(/^15\.064\.000/)
    expect(screen.getByText(/Sau 173 tháng/)).toBeInTheDocument()
    expect(status()).toBe('Chậm tiến độ')
    expect(screen.getByText(/Giả định lợi suất 0%/)).toBeInTheDocument()
  })

  it('tries another amount without saving it, and goes back to the plan', () => {
    global.fetch = vi.fn()
    show()
    fireEvent.change(input(), { target: { value: '24.000.000' } })
    expect(status()).toBe('Đúng tiến độ')
    expect(screen.getByTestId('goal-forecast-source')).toHaveTextContent(/không lưu.*8\.000\.000/)
    fireEvent.change(input(), { target: { value: '21000000' } })
    expect(status()).toBe('Có nguy cơ chậm')
    fireEvent.click(screen.getByRole('button', { name: 'Dùng lại số theo kế hoạch' }))
    expect(input()).toHaveValue('8.000.000')
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('keeps an assumed period and no status without a deadline', () => {
    show({ targetDate: null })
    expect(screen.getByTestId('goal-assumed-deadline')).toBeInTheDocument()
    expect(status()).toBeNull()
    expect(value('Dự kiến sau 12 tháng')).toMatch(/^712\.201\.870/)
  })

  it('handles no contribution, no assets, a reached goal and a passed deadline', () => {
    const { unmount } = show({ plannedLines: [], currentValue: 0, progressPercentage: 0 })
    expect(screen.getByText(/chưa có khoản góp hằng tháng/)).toBeInTheDocument()
    expect(value('Giá trị dự kiến tại hạn')).toMatch(/^0/)
    unmount()

    const reached = show({ currentValue: 2_100_000_000, progressPercentage: 100 })
    expect(status()).toBe('Đã đạt mục tiêu')
    expect(screen.queryByLabelText('Nếu tôi đóng góp mỗi tháng')).not.toBeInTheDocument()
    reached.unmount()

    show({ targetDate: '2026-11' })
    expect(status()).toBe('Chậm tiến độ')
    expect(screen.getByText(/Đã qua thời hạn/)).toBeInTheDocument()
    expect(value('Tháng còn lại')).toBe('0 tháng')
    expect(screen.queryByText('Giá trị dự kiến tại hạn')).not.toBeInTheDocument()
  })

  it('says the date rests on the price fixed at the deadline when the target is inflated', () => {
    show({}, outlook)
    expect(screen.queryByTestId('goal-forecast-price-note')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /Giá tương lai/ }))
    expect(screen.getByTestId('goal-forecast-price-note')).toHaveTextContent('mức giá cố định')
    expect(within(screen.getByTestId('goal-forecast-method')).getByText(/chỉ được tính một lần/)).toBeInTheDocument()
  })

  it('warns when a planned line stops before the deadline', () => {
    show({ plannedLines: [{ name: 'TCB', amount: 5_000_000, kind: 'bank', until: '2028-06' }] })
    expect(screen.getByText(/TCB dừng sau 06\/2028/)).toBeInTheDocument()
  })
})

describe('GoalOutlookBadge', () => {
  it('shows the status, except beside the overdue badge', () => {
    const { rerender } = render(<GoalOutlookBadge goal={house} isVi />)
    expect(status()).toBe('Chậm tiến độ')
    rerender(<GoalOutlookBadge goal={{ ...house, targetDate: '2026-01' }} isVi />)
    expect(status()).toBeNull()
  })
})
