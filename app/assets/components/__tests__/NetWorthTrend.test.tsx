import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import NetWorthTrend from '../NetWorthTrend'

const show = (over: Partial<React.ComponentProps<typeof NetWorthTrend>> = {}) =>
  render(<NetWorthTrend history={[{ date: '2026-12-01', value: 100, netWorth: 80 }, { date: '2026-12-27', value: 140, netWorth: 121 }]} loading={false} totalAssets={150} totalLiabilities={18} height={36} isVi {...over} />)
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-27T05:00:00Z')) })
afterEach(() => vi.useRealTimers())

describe('NetWorthTrend', () => {
  it('draws net worth from its first recorded day to the figure on the card, not today’s saved one', () => {
    const onScope = vi.fn()
    show({ onScope })
    expect(screen.getByTestId('net-worth-trend')).toHaveAttribute('data-scope', 'net')
    expect(screen.getByTestId('trend-start')).toHaveTextContent('01/12/2026: 80 ₫')
    expect(screen.getByTestId('trend-end')).toHaveTextContent('Hiện tại: 132 ₫')
    expect(screen.getByRole('button', { name: 'Tài sản ròng' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Tổng tài sản' }))
    expect(onScope).toHaveBeenCalledWith('assets')
  })

  it('draws total assets when asked', () => {
    show({ scope: 'assets', onScope: vi.fn() })
    expect(screen.getByTestId('trend-start')).toHaveTextContent('100 ₫')
    expect(screen.getByTestId('trend-end')).toHaveTextContent('150 ₫')
  })

  it('offers no choice when nothing was ever owed: the two are the same', () => {
    show({ totalLiabilities: 0, onScope: vi.fn(), history: [{ date: '2026-12-01', value: 100, netWorth: 100 }] })
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(screen.getByTestId('trend-title')).toHaveTextContent(/^Tài sản ròng$/)
  })

  it('says it draws assets when the debts of those days are not known', () => {
    show({ onScope: vi.fn(), history: [{ date: '2026-12-01', value: 100 }] })
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(screen.getByTestId('trend-title')).toHaveTextContent('Tổng tài sản, chưa trừ nợ')
    expect(screen.getByTestId('trend-end')).toHaveTextContent('150 ₫')
  })

  it('draws nothing from one day, and tells loading from having no data', () => {
    const { container, rerender } = show({ history: [{ date: '2026-12-27', value: 140, netWorth: 121 }] })
    expect(container.querySelector('svg')).toBeNull()
    expect(screen.getByTestId('trend-empty')).toHaveTextContent('Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên.')
    rerender(<NetWorthTrend history={[]} loading totalAssets={1} totalLiabilities={0} height={36} isVi />)
    expect(screen.getByTestId('trend-empty')).toHaveTextContent('Đang tải biểu đồ…')
  })
})
