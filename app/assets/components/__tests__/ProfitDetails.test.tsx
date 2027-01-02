import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import ProfitDetails, { HoldingProfit } from '../ProfitDetails'

const profit = { contributed: 42_000_000, withdrawn: 0, costHeld: 43_450_000, realized: 1_450_000, unrealized: 5_800_000, total: 7_250_000, percentage: 17.26 }

describe('ProfitDetails', () => {
  it('shows what was made, what is on paper, and on how much money', () => {
    render(<ProfitDetails profit={profit} isVi />)
    expect(screen.getByTestId('profit-realized')).toHaveTextContent('Trong đó, lãi/lỗ đã thực hiện+1.450.000 ₫')
    expect(screen.getByTestId('profit-unrealized')).toHaveTextContent('Lãi/lỗ đang giữ (chưa thực hiện)+5.800.000 ₫')
    expect(screen.getByTestId('profit-total')).toHaveTextContent('Lãi/lỗ từ trước đến nay+7.250.000 ₫')
    expect(screen.getByTestId('profit-contributed')).toHaveTextContent('Vốn góp thực tế42.000.000 ₫')
    expect(screen.getByTestId('profit-cost')).toHaveTextContent('Giá vốn còn nắm giữ43.450.000 ₫')
    // The whole first, then its two parts.
    const ids = [...document.querySelectorAll('[data-testid^="profit-"] dt')].map((e) => e.parentElement!.dataset.testid)
    expect(ids.slice(0, 3)).toEqual(['profit-total', 'profit-realized', 'profit-unrealized'])
    expect(screen.queryByTestId('profit-withdrawn')).not.toBeInTheDocument()
    expect(screen.getByText(/\+17,26% = lãi\/lỗ từ trước đến nay ÷ vốn góp thực tế. Đây không phải lãi suất theo năm/)).toBeInTheDocument()
  })

  it('words a goal its own way, and says when some interest was never recorded', () => {
    render(<ProfitDetails profit={{ ...profit, withdrawn: 9_850_000, realized: -5 }} isVi={false} goal unknownInterest={2} />)
    expect(screen.getByTestId('profit-contributed')).toHaveTextContent('Money put into this goal')
    expect(screen.getByTestId('profit-withdrawn')).toHaveTextContent('Taken out of this goal9.850.000 ₫')
    expect(screen.getByTestId('profit-realized')).toHaveTextContent('−5 ₫')
    expect(screen.getByText(/2 renewal\(s\) have no interest recorded/)).toBeInTheDocument()
  })
})

describe('HoldingProfit', () => {
  it('adds what was sold only when something was, and nothing when nothing is known', () => {
    const { rerender, container } = render(<HoldingProfit gain={5} isVi />)
    expect(screen.getByTestId('holding-profit')).toHaveTextContent(/^Chưa thực hiện \+5 ₫$/)
    rerender(<HoldingProfit gain={5} realized={-3} isVi />)
    expect(screen.getByTestId('holding-profit')).toHaveTextContent('Đã thực hiện −3 ₫')
    rerender(<HoldingProfit gain={null} isVi />)
    expect(container).toBeEmptyDOMElement()
  })
})
