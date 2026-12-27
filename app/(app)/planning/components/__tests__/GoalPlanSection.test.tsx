import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Goal } from '@/features/planning/contracts'
import GoalPlanSection, { type GoalPlanHandlers } from '../GoalPlanSection'
import { goalPlan } from '@/features/planning/goalPlan'
import type { GoalItem, GoalRow } from '@/lib/planning'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'vi' }))

// The plan and what went in are two numbers: a row never shows one for the other,
// and both layouts say and offer the same.

const M = 1_000_000
const VESAF: GoalItem = { name: 'VinaCapital VESAF', type: 'fund', amount: 3 * M, isDCA: true, isFundDca: true, fundId: 'f1' }
const TCB: GoalItem = { name: 'Techcombank', type: 'bank', amount: 5 * M, isRecurring: true, recurringId: 'r1' }
const h = Object.fromEntries(['record', 'contribute', 'transactions', 'history', 'adjust', 'editPlan', 'restoreAmount', 'skip', 'resume', 'include', 'park', 'unpark', 'setUp']
  .map((k) => [k, vi.fn()])) as unknown as { [K in keyof GoalPlanHandlers]: Mock<GoalPlanHandlers[K]> }
beforeEach(() => vi.clearAllMocks())

const house = (items: GoalItem[]): GoalRow => ({
  goalId: 'g', goalName: 'Mua nhà', isUnallocated: false, items,
  totalAllocated: items.reduce((s, i) => s + (i.skipped ? 0 : i.amount), 0), contributed: items.reduce((s, i) => s + (i.contributed ?? 0), 0),
})

const createGoal = vi.fn()

describe.each([['desktop', true], ['mobile', false]])('goals on %s', (_n, desktop) => {
  const draw = (items: GoalItem[], over: Partial<Parameters<typeof GoalPlanSection>[0]> = {}) => {
    const goal = house(items)
    render(<GoalPlanSection desktop={desktop} isVI when="tháng này" future={false} h={h} plans={[goalPlan(goal, over.future)]} noPlan={[]} isOpen={() => true} onToggle={vi.fn()} onCreateGoal={createGoal} {...over} />)
    return goal
  }
  const menu = async (name: string) => {
    await userEvent.click(screen.getByRole('button', { name: `Tùy chọn ${name}` }))
    return screen.getByRole('menu')
  }

  it('creates the first goal from here, and shows a new one ready to plan', async () => {
    draw([], { plans: [] })
    const empty = screen.getByTestId('plan-no-goals')
    for (const line of ['Bạn muốn dành tiền cho mục tiêu nào?', 'Tạo mục tiêu để lên kế hoạch tiết kiệm hoặc đầu tư hàng tháng.']) expect(empty).toHaveTextContent(line)
    await userEvent.click(within(empty).getByRole('button', { name: 'Tạo mục tiêu' }))
    expect(createGoal).toHaveBeenCalled()
  })

  it('opens the goals without a plan when there is nothing else', async () => {
    const goal = { goal_id: 'n', goal_name: 'Du lịch' } as Goal
    draw([], { plans: [], noPlan: [goal] })
    expect(screen.queryByTestId('plan-no-goals')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Lập kế hoạch góp cho Du lịch' }))
    expect(h.setUp).toHaveBeenCalledWith(goal)
  })

  it('sums a goal up in one row: planned, in, missing and the share', () => {
    draw([{ ...VESAF, contributed: 3 * M, recorded: true }, TCB])
    const row = screen.getByRole('button', { name: /Mua nhà/ })
    for (const s of ['2 khoản góp', '8.000.000', '3.000.000', 'Còn thiếu', '5.000.000', '37,5%']) expect(row).toHaveTextContent(s)
  })

  it('gives each line its state and one main thing to do', async () => {
    const goal = draw([{ ...VESAF, contributed: 3 * M, recorded: true }, TCB])
    const vesaf = screen.getByTestId('plan-dca-f1'), tcb = screen.getByTestId('plan-recurring-r1')
    expect(vesaf).toHaveTextContent(/3\.000\.000.*\/ 3\.000\.000.*Đã góp đủ/)
    await userEvent.click(within(vesaf).getByRole('button', { name: 'Xem giao dịch' }))
    expect(h.transactions).toHaveBeenCalledWith(goal.items[0])
    expect(tcb).toHaveTextContent(/0.*\/ 5\.000\.000.*Chưa góp/)
    await userEvent.click(within(tcb).getByRole('button', { name: 'Ghi nhận đã gửi' }))
    expect(h.record).toHaveBeenCalledWith(goal, goal.items[1])
  })

  it('offers what is missing once part is in, and no longer skips or parks it', async () => {
    const goal = draw([{ ...TCB, amount: 2_334_488, baseAmount: 5 * M, overridden: true, contributed: 1 * M }])
    const line = screen.getByTestId('plan-recurring-r1')
    for (const s of ['Đã góp một phần', '1.334.488', '42,8%', 'Đã điều chỉnh riêng tháng này', 'mặc định 5.000.000']) expect(line).toHaveTextContent(s)
    await userEvent.click(within(line).getByRole('button', { name: 'Ghi nhận phần còn thiếu' }))
    expect(h.record).toHaveBeenCalledWith(goal, goal.items[0])
    const m = await menu('Techcombank')
    expect(within(m).queryByText('Bỏ qua tháng này')).toBeNull()
    await userEvent.click(within(m).getByText('Khôi phục mức mặc định'))
    expect(h.restoreAmount).toHaveBeenCalledOnce()
  })

  it('says how far beyond the plan a line went, and that it covers no other line', () => {
    draw([{ ...VESAF, contributed: 4 * M, recorded: true }, TCB])
    expect(screen.getByTestId('plan-dca-f1')).toHaveTextContent(/Góp vượt kế hoạch.*\+1\.000\.000/)
    expect(screen.getByTestId('plan-goal-g')).toHaveTextContent(/1\.000\.000.*không bù cho khoản còn thiếu/)
    expect(screen.getByTestId('plan-goal-missing-g')).toHaveAttribute('data-missing', String(5 * M))
  })

  it('names every other thing a line can do', async () => {
    draw([VESAF])
    const m = await menu('VinaCapital VESAF')
    expect(within(m).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Xem lịch sử đóng góp', 'Điều chỉnh riêng tháng này', 'Sửa mức định kỳ', 'Gửi tiết kiệm thay', 'Bỏ qua tháng này'])
    await userEvent.click(within(m).getByText('Gửi tiết kiệm thay'))
    expect(h.park).toHaveBeenCalledOnce()
  })

  it('brings a skipped line back, and takes up a paused one', async () => {
    draw([{ ...TCB, skipped: true }, { ...VESAF, skipped: true, off: 'paused' }])
    await userEvent.click(within(screen.getByTestId('plan-recurring-r1')).getByRole('button', { name: 'Khôi phục kế hoạch tháng' }))
    expect(h.include).toHaveBeenCalledOnce()
    await userEvent.click(within(screen.getByTestId('plan-dca-f1')).getByRole('button', { name: 'Tiếp tục định kỳ' }))
    expect(h.resume).toHaveBeenCalledOnce()
  })

  it('says where a parked DCA went, and offers the undo instead of a purchase', async () => {
    draw([{ ...VESAF, parkedIn: { transactionId: 'dep-1', name: 'Sổ VCB 6 th.', amount: 3 * M } }])
    const line = screen.getByTestId('plan-dca-f1')
    expect(line).toHaveTextContent('Sổ VCB 6 th.')
    expect(line).toHaveTextContent('Đã gửi tiết kiệm thay')
    expect(within(line).queryByRole('button', { name: /Ghi nhận/ })).toBeNull()
    await userEvent.click(within(await menu('VinaCapital VESAF')).getByText('Huỷ gửi tiết kiệm (xoá sổ)'))
    expect(h.unpark).toHaveBeenCalledOnce()
  })

  it('calls nothing late in a month that has not come', () => {
    draw([TCB], { future: true })
    expect(screen.getByTestId('plan-recurring-r1')).toHaveTextContent('Chưa đến kỳ')
  })

  it('keeps goals with nothing planned apart and closed, each with a way to plan', async () => {
    const goal = { goal_id: 'g2', goal_name: 'Du lịch' }
    draw([VESAF], { noPlan: [goal] })
    const none = screen.getByTestId('goals-without-plan')
    expect(none).not.toHaveTextContent('Du lịch')
    await userEvent.click(within(none).getByRole('button', { name: /1 mục tiêu/ }))
    await userEvent.click(within(none).getByRole('button', { name: 'Lập kế hoạch góp cho Du lịch' }))
    expect(h.setUp).toHaveBeenCalledWith(goal)
  })
})
