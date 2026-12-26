import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DGoalItemRow } from '../desktopPlanningRows'
import { GoalAllocationRow } from '../planningRows'
import type { GoalItem } from '@/lib/planning'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

// The plan and what went in are two numbers: a line never shows one for the other.

const M = 1_000_000
const line = (over: Partial<GoalItem>): GoalItem =>
  ({ name: 'VESAF', type: 'fund', amount: 3 * M, isDCA: true, isFundDca: true, fundId: 'f1', ...over })
const handlers = () => ({
  onSkip: vi.fn(), onRestore: vi.fn(), onOverride: vi.fn(), onEdit: vi.fn(), onRecordBuy: vi.fn(), onRecordDeposit: vi.fn(),
  onTopUp: vi.fn(), onDcaSkip: vi.fn(), onDcaRestore: vi.fn(), onDcaPark: vi.fn(), onDcaUnpark: vi.fn(),
})

const desktop = (item: GoalItem, isVI = true) => {
  const h = handlers()
  render(<table><tbody><DGoalItemRow item={item} isVI={isVI} {...h} /></tbody></table>)
  return h
}
const mobile = (item: GoalItem, isVI = true) => {
  const h = handlers()
  render(<GoalAllocationRow isVI={isVI} entry={{ goalId: 'g', goalName: 'Mua nhà', isUnallocated: false, totalAllocated: 3 * M, contributed: 0, items: [item] }}
    onRecSkip={h.onSkip} onRecRestore={h.onRestore} onRecOverride={h.onOverride} onRecEdit={h.onEdit} onRecordBuy={h.onRecordBuy}
    onRecordDeposit={h.onRecordDeposit} onLogContribution={vi.fn()} onTopUp={h.onTopUp} onDcaSkip={h.onDcaSkip} onDcaRestore={h.onDcaRestore}
    onDcaPark={h.onDcaPark} onDcaUnpark={h.onDcaUnpark} />)
  return h
}

describe.each([['desktop', desktop], ['mobile', mobile]])('%s plan line', (label, draw) => {
  const open = async () => { if (label === 'mobile') await userEvent.click(screen.getByText('Mua nhà')) }

  it('shows planned, in, missing and the share when part is in', async () => {
    const h = draw(line({ contributed: 2 * M, recorded: false }))
    await open()
    const p = screen.getByTestId('plan-line-progress')
    for (const s of ['Đã góp một phần', 'Dự kiến', '3.000.000', 'Đã góp', '2.000.000', 'Còn thiếu', '1.000.000', '66,7%']) expect(p).toHaveTextContent(s)
    await userEvent.click(within(p).getByRole('button', { name: 'Ghi nhận khoản góp bổ sung' }))
    expect(h.onTopUp).toHaveBeenCalledOnce()
    await userEvent.click(within(p).getByRole('button', { name: 'Điều chỉnh kế hoạch tháng này' }))
    expect(h.onOverride).toHaveBeenCalledOnce()
  })

  it('says how far beyond the plan it went', async () => {
    draw(line({ contributed: 4 * M, recorded: true }), false)
    await open()
    const p = screen.getByTestId('plan-line-progress')
    expect(p).toHaveTextContent('Beyond the plan')
    expect(p).toHaveTextContent('1.000.000')
    expect(within(p).queryByRole('button')).toBeNull()
  })

  it('shows no progress before the first contribution, and offers adjusting', async () => {
    const h = draw(line({ contributed: 0 }))
    await open()
    expect(screen.queryByTestId('plan-line-progress')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Tùy chọn khoản góp quỹ' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Điều chỉnh kế hoạch tháng này' }))
    expect(h.onOverride).toHaveBeenCalledOnce()
  })

  it('no longer offers to skip or park a line with money in it', async () => {
    draw(line({ contributed: 2 * M }))
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Tùy chọn khoản góp quỹ' }))
    expect(screen.queryByText('Bỏ qua tháng này')).toBeNull()
    expect(screen.queryByText('Gửi tiết kiệm thay')).toBeNull()
  })
})
