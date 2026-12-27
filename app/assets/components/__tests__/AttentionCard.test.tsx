import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import AttentionCard from '../AttentionCard'
import type { InvRow } from '../goalDetailShared'
import type { AttentionItem } from '@/features/dashboard/attention'
import { todayIso, addDaysIso } from '@/lib/dates'

const inDays = (n: number) => addDaysIso(todayIso(), n)
const deposit = (id: string, days: number, over: Partial<InvRow> = {}): AttentionItem => ({
  id: `deposit:${id}`, kind: 'deposit', level: days <= 0 ? 'now' : 'soon', date: inDays(days), amount: 10_000_000,
  dep: { goalId: null, raw: {} as never, inv: { id, name: id, type: 'bank', value: 1, expiryDate: inDays(days), ...over } as InvRow },
})
const show = (items: AttentionItem[], over: Partial<React.ComponentProps<typeof AttentionCard>> = {}, folded = false) => {
  const onAct = vi.fn()
  render(<AttentionCard items={items} isVi onAct={onAct} {...over} />)
  const more = screen.queryByRole('button', { name: /^Xem thêm/ })
  if (more && !folded) fireEvent.click(more)
  return onAct
}

describe('AttentionCard', () => {
  it('shows nothing until everything was checked, then says there is nothing', () => {
    show([])
    expect(document.body.textContent).toBe('')
    show([], { clear: true })
    expect(screen.getByText('Hiện không có việc nào cần xử lý')).toBeInTheDocument()
    expect(screen.queryByTestId('maturity-action-card')).not.toBeInTheDocument()
  })

  it('says what is wrong, how pressing it is, how much and by when, and opens the flow for it', () => {
    const items: AttentionItem[] = [
      { id: 'plan', kind: 'plan_deficit', level: 'now', date: null, amount: 2_700_000 },
      { id: 'debt:d', kind: 'debt', level: 'now', date: inDays(-3), amount: 5_000_000, targetId: 'd', name: 'Vay xe' },
      { id: 'goal:g', kind: 'goal', level: 'watch', date: '2031-12-01', amount: 903_000_000, targetId: 'g', name: 'Mua nhà', status: 'behind', deadlinePassed: false, needed: 23_063_301.2 },
    ]
    const onAct = show(items)
    expect(screen.getByTestId('maturity-action-count')).toHaveTextContent('3')
    expect(screen.getByTestId('attention-plan')).toHaveTextContent(/Cần làm ngay.*thiếu 2\.700\.000/)
    expect(screen.getByTestId('attention-debt:d')).toHaveTextContent(/Trả nợ: Vay xe.*5\.000\.000.*Quá hạn 3 ngày/)
    expect(screen.getByTestId('attention-goal:g')).toHaveTextContent(/Nên xem lại.*Mua nhà chậm tiến độ.*903\.000\.000.*23\.064\.000/)
    fireEvent.click(within(screen.getByTestId('attention-debt:d')).getByRole('button'))
    expect(onAct).toHaveBeenCalledWith(items[1])
  })

  it('words each remaining kind', () => {
    show([
      { id: 'contributions', kind: 'contribution', level: 'soon', date: inDays(2), amount: 8_000_000, count: 3, names: ['VESAF', 'TCB', 'SJC'], partly: false },
      { id: 'loan:l', kind: 'loan', level: 'soon', date: inDays(1), amount: 1, targetId: 'l', name: 'Bình' },
      { id: 'insurance:i', kind: 'insurance', level: 'soon', date: inDays(20), amount: 1, targetId: 'i', name: 'An' },
      { id: 'fund-prices', kind: 'fund_price', level: 'watch', date: '2026-01-02', amount: 1, names: ['VESAF'] },
    ])
    expect(screen.getByTestId('attention-contributions')).toHaveTextContent(/Còn 3 khoản góp chưa ghi nhận.*VESAF, TCB và 1 khoản khác/)
    expect(screen.getByTestId('attention-loan:l')).toHaveTextContent(/Thu tiền cho vay: Bình.*Đến hạn ngày mai/)
    expect(screen.getByTestId('attention-insurance:i')).toHaveTextContent(/Phí bảo hiểm: An.*Còn 20 ngày/)
    expect(screen.getByTestId('attention-fund-prices')).toHaveTextContent(/Giá quỹ đã cũ.*02\/01\/2026/)
  })

  it('says so when some of the contributions are only partly in', () => {
    show([{ id: 'contributions', kind: 'contribution', level: 'soon', date: inDays(2), amount: 1, count: 3, names: [], partly: true }])
    expect(screen.getByTestId('attention-contributions')).toHaveTextContent('Còn 3 khoản chưa góp đủ')
  })

  it('shows the two most pressing, the total, and how many of the rest cannot wait', () => {
    show([-2, -1, 0, 2, 3, 4].map((n) => deposit(`Sổ ${n}`, n)), {}, true)
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByTestId('maturity-action-count')).toHaveTextContent('6')
    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm 4 việc (1 việc cần làm ngay)' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
  })

  it.each([[0, 'Đáo hạn hôm nay'], [1, 'Đáo hạn ngày mai'], [5, 'Còn 5 ngày'], [-2, 'Quá hạn 2 ngày']])('a deposit %i days from maturity reads "%s"', (days, text) => {
    show([deposit('a', days)])
    expect(screen.getByTestId('attention-deposit:a')).toHaveTextContent(text)
  })

  it("reminds the user of the 12-month rate for a term deposit, not for a book", () => {
    show([deposit('a', 3), deposit('b', 3, { depositGroupId: 'b' })])
    expect(screen.getByTestId('attention-deposit:a')).toHaveTextContent(/lãi suất 12 tháng/)
    expect(screen.getByTestId('attention-deposit:b')).not.toHaveTextContent(/lãi suất 12 tháng/)
  })

  it('asks for the filled units of a purchase priced at an estimated NAV', () => {
    show([{ id: 'estimate:x', kind: 'estimate', level: 'soon', date: null, amount: 1, purchase: {
      transactionId: 'x', fundId: 'f', fundName: 'VFMVN30 ETF', fundCode: 'E1VFVN30', goalId: null, amount: 1, units: 4119.67, unitPrice: 1, investmentDate: inDays(-2),
    } }])
    expect(screen.getByTestId('attention-estimate:x')).toHaveTextContent(/E1VFVN30.*Cập nhật số CCQ khớp lệnh/)
  })

  it('offers to merge deposits maturing close together', () => {
    const onMergeCluster = vi.fn()
    show([deposit('a', 1), deposit('b', 2)], { clusters: [{ anchorId: 'b', size: 2 }], onMergeCluster })
    const banner = screen.getByTestId('merge-cluster-banner-b')
    expect(banner).toHaveTextContent('2 sổ')
    fireEvent.click(within(banner).getByRole('button'))
    expect(onMergeCluster).toHaveBeenCalledWith('b')
  })
})
