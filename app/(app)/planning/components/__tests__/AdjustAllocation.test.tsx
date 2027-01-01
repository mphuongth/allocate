import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { GoalRow } from '@/lib/planning'
import { businessYearMonth } from '@/lib/dates'

const { toastMock } = vi.hoisted(() => ({ toastMock: Object.assign(vi.fn(), { error: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: toastMock }))
import AdjustAllocation from '../AdjustAllocation'

const goal: GoalRow = {
  goalId: 'g', goalName: 'Mua nhà', totalAllocated: 8_000_000, contributed: 1_000_000, isUnallocated: false,
  items: [
    { name: 'TCB', type: 'bank', amount: 5_000_000, baseAmount: 5_000_000, isRecurring: true, recurringId: 'r1', contributed: 1_000_000 },
    { name: 'VESAF', type: 'fund', amount: 3_000_000, baseAmount: 3_000_000, isFundDca: true, fundId: 'f1' },
  ],
}
const { month, year } = businessYearMonth()
const ym = `${year}-${String(month).padStart(2, '0')}`
// Income 58M, allocated 60.7M.
const show = (over: Record<string, unknown> = {}) => {
  const onSaved = vi.fn()
  render(<AdjustAllocation desktop isVI planId="p" month={month} year={year} income={58_000_000} remaining={-2_700_000}
    byGoal={[goal]} otherExpenses={[{ id: 'o1', plan_id: 'p', description: 'Quà', amount_vnd: 700_000, created_at: '' }]}
    recurringOverrides={[]} locked={{ fixed: 20_000_000, debt: 5_000_000, insurance: 2_000_000, challenge: 0 }} onSaved={onSaved} {...over} />)
  return onSaved
}
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân bổ' }))
const type = (key: string, value: string) => fireEvent.change(within(screen.getByTestId(`adjust-${key}`)).getByRole('textbox'), { target: { value } })
const summary = () => screen.getByTestId('adjust-summary')
const confirm = () => screen.getByRole('button', { name: 'Xác nhận điều chỉnh' })
const calls = () => (global.fetch as ReturnType<typeof vi.fn>).mock.calls.map(([url, init]) => [init.method, String(url).replace('/api/v1/', ''), init.body ? JSON.parse(init.body) : null])

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => [{ id: 'ov', recurring_saving_id: 'r1' }] })) as never
})

describe('AdjustAllocation', () => {
  it('can be opened with nothing missing, and says where the month stands', () => {
    show({ remaining: 1_500_000 })
    expect(screen.queryByTestId('plan-deficit')).not.toBeInTheDocument()
    expect(screen.getByTestId('plan-balance')).toHaveTextContent(/1\.500\.000/)
    open()
    expect(screen.getByTestId('adjust-gap-before')).toHaveTextContent(/Dư 1\.500\.000/)
    type('dca:f1', '4500000')
    expect(screen.getByTestId('adjust-gap-after')).toHaveTextContent(/Vừa đủ/)
    expect(confirm()).toBeEnabled()
  })

  it('says it is the tax settlement that left the month short, and changes nothing by itself', () => {
    show({ income: 42_000_000, remaining: -6_000_000, taxed: true })
    expect(screen.getByTestId('plan-deficit')).toHaveTextContent(/Kế hoạch tháng này đang thiếu 6\.000\.000 ₫ sau khi điều chỉnh thuế\./)
    expect(screen.getByRole('button', { name: 'Điều chỉnh kế hoạch' })).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('says nothing when nothing can be adjusted', () => {
    show({ remaining: 0, byGoal: [], otherExpenses: [] })
    expect(screen.queryByTestId('plan-balance')).not.toBeInTheDocument()
  })

  it('cuts a whole group by what is missing, and never below what is in', () => {
    const [tcb, vesaf] = goal.items
    show({ byGoal: [{ ...goal, items: [tcb, { ...tcb, name: 'VCB', recurringId: 'r2', amount: 1_000_000, contributed: 0 }, vesaf] }] }); open()
    expect(screen.getByTestId('adjust-gap-before')).toHaveTextContent(/Thiếu 2\.700\.000/)
    fireEvent.click(within(screen.getByTestId('adjust-group-rec')).getByRole('button', { name: /^Giảm đều cả nhóm 2\.700\.000/ }))
    // By how much each can give: 4 of r1 (1 is in), 1 of r2.
    expect(within(screen.getByTestId('adjust-rec:r1')).getByRole('textbox')).toHaveValue('2.840.000')
    expect(within(screen.getByTestId('adjust-rec:r2')).getByRole('textbox')).toHaveValue('460.000')
    expect(screen.getByTestId('adjust-gap-after')).toHaveTextContent(/Vừa đủ/)
  })

  it('keeps a line that is fully in apart: it can only go up', () => {
    const [tcb, vesaf] = goal.items
    show({ byGoal: [{ ...goal, items: [tcb, { ...vesaf, contributed: 3_000_000, recorded: true }] }] }); open()
    const done = screen.getByTestId('adjust-group-done')
    expect(within(done).getByTestId('adjust-dca:f1')).toBeInTheDocument()
    expect(within(done).queryByRole('button', { name: /Giảm/ })).not.toBeInTheDocument()
  })

  it('shows what is missing, and balances as a flexible line comes down', () => {
    show()
    expect(screen.getByTestId('plan-deficit')).toHaveTextContent(/thiếu 2\.700\.000/)
    open()
    expect(summary()).toHaveTextContent(/60\.700\.000.*Còn cần cân đối 2\.700\.000/)
    expect(confirm()).toBeDisabled()
    type('dca:f1', '1.300.000')
    expect(summary()).toHaveTextContent(/Còn cần cân đối 1\.000\.000/)
    type('dca:f1', '300.000')
    expect(summary()).toHaveTextContent(/58\.000\.000.*Kế hoạch đã cân bằng/)
    expect(screen.getByText(/Trước 3\.000\.000.*sau 300\.000/)).toBeInTheDocument()
  })

  it('keeps fixed costs, debt and insurance out of reach', () => {
    show(); open()
    const locked = screen.getByTestId('adjust-locked')
    expect(locked).toHaveTextContent(/Chi phí cố định.*Trả nợ.*bảo hiểm/)
    expect(within(locked).queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('writes nothing when cancelled', () => {
    const onSaved = show(); open()
    type('dca:f1', '300000')
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }))
    expect(global.fetch).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('by default changes this month only, and can be undone', async () => {
    const onSaved = show(); open()
    fireEvent.click(within(screen.getByTestId('adjust-dca:f1')).getByRole('button', { name: /^Giảm đủ 2\.700\.000/ }))
    type('rec:r1', '4500000')
    fireEvent.click(confirm())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls()).toEqual([
      ['POST', 'monthly-plans/p/recurring-saving-overrides', { recurring_saving_id: 'r1', monthly_amount_override_vnd: 4_500_000 }],
      ['POST', 'monthly-plans/p/dca-amounts', { fund_id: 'f1', amount_vnd: 300_000 }],
    ])
    vi.mocked(global.fetch).mockClear()
    await toastMock.mock.calls[0][1].action.onClick()
    expect(calls().map((c) => c.slice(0, 2))).toEqual([
      ['DELETE', 'monthly-plans/p/dca-amounts/f1'],
      ['GET', 'monthly-plans/p/recurring-saving-overrides'],
      ['DELETE', 'monthly-plans/p/recurring-saving-overrides/ov'],
    ])
  })

  it('changes the recurring plan from this month on when asked', async () => {
    const onSaved = show(); open()
    fireEvent.click(screen.getByRole('radio', { name: `Từ tháng ${month}/${year} trở đi` }))
    type('rec:r1', '4000000'); type('dca:f1', '1000000')
    fireEvent.click(confirm())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls()).toEqual([
      ['PUT', 'recurring-savings/r1', { amount_vnd: 4_000_000, amount_from: ym }],
      ['POST', 'monthly-plans/p/dca-amounts', { fund_id: 'f1', amount_vnd: 1_000_000, from_this_month: true }],
    ])
  })

  it('does not offer that from a past month', () => {
    show({ year: year - 1 }); open()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('refuses to go below what is already in', () => {
    show(); open()
    type('rec:r1', '900000')
    expect(screen.getByText(/Đã góp 1\.000\.000/)).toBeInTheDocument()
    expect(confirm()).toBeDisabled()
  })

  it('puts back what it wrote when a later line fails', async () => {
    vi.mocked(global.fetch).mockImplementation(async (url, init) => ({ ok: !(String(url).includes('other-expenses') && init?.method === 'DELETE'), json: async () => [] }) as never)
    show(); open()
    type('dca:f1', ''); type('other:o1', '')
    fireEvent.click(confirm())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(calls().map((c) => c.slice(0, 2))).toContainEqual(['DELETE', 'monthly-plans/p/dca-skips/f1'])
  })

  it.each([
    ['refused the removal: the expense is still there and is not added twice', false, [{ id: 'o1' }], 0],
    ['lost the answer after removing it: the expense is added back', false, [], 1],
  ])('when the server %s', async (_what, removed, rows, posts) => {
    vi.mocked(global.fetch).mockImplementation(async (_url, init) => ({ ok: init?.method === 'DELETE' ? removed : true, json: async () => rows }) as never)
    show(); open()
    type('other:o1', '')
    fireEvent.click(confirm())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(calls().filter(([method, url]) => method === 'POST' && url.endsWith('other-expenses'))).toHaveLength(posts)
  })
})
