import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render as rtlRender, screen } from '@testing-library/react'
import NetWorthCard from '../NetWorthCard'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] })

const baseProps = {
  totalAssets: 500_000_000,
  totalLiabilities: 0,
  netWorth: 500_000_000,
  totalInvested: 400_000_000,
  currentValue: 450_000_000,
  overallProfitLoss: 100_000_000,
  overallProfitLossPercentage: 25,
}

// The breakdown sits behind one tap; these tests are about what is in it.
const renderCollapsed = rtlRender
const render = (ui: React.ReactElement) => {
  const view = rtlRender(ui)
  fireEvent.click(screen.getByTestId('net-worth-details-toggle'))
  return view
}

describe('NetWorthCard — compact by default', () => {
  it('shows the figure and its change, with the breakdown one tap away', () => {
    renderCollapsed(<NetWorthCard {...baseProps} allocationBar={{ fund: 300_000_000, bank: 0, gold: 0, stock: 0 }} />)
    expect(screen.getByText('500.000.000 ₫')).toBeInTheDocument()
    expect(screen.queryByTestId('allocation-bar')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('net-worth-details-toggle'))
    expect(screen.getByTestId('allocation-bar')).toBeInTheDocument()
    expect(screen.getByTestId('net-worth-details-toggle')).toHaveAttribute('aria-expanded', 'true')
  })

  it('offers no period to choose before there is anything to draw', () => {
    const { rerender } = renderCollapsed(<NetWorthCard {...baseProps} totalAssets={0} netWorth={0} currentValue={0} change={<p>why it changed</p>} />)
    expect(screen.getByTestId('trend-empty')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '1Y' })).not.toBeInTheDocument()
    expect(screen.queryByText('why it changed')).not.toBeInTheDocument()
    rerender(<NetWorthCard {...baseProps} change={<p>why it changed</p>} />)
    expect(screen.getByRole('button', { name: '1Y' })).toBeInTheDocument()
    expect(screen.getByText('why it changed')).toBeInTheDocument()
  })
})

describe('NetWorthCard — what the figure covers', () => {
  it('says where the profit comes from, and how much was put in from outside', () => {
    const profit = { contributed: 42_000_000, withdrawn: 0, costHeld: 43_450_000, realized: 1_450_000, unrealized: 5_800_000, total: 7_250_000, percentage: 17.26 }
    render(<NetWorthCard {...baseProps} profit={profit} />)
    expect(screen.getByText('moneyPutIn').parentElement).toHaveTextContent('42.0M')
    expect(screen.getByTestId('profit-realized')).toHaveTextContent('+1.450.000 ₫')
  })

  it('never cuts a long figure: it shows whole, smaller', () => {
    render(<NetWorthCard {...baseProps} netWorth={123_456_789_012} />)
    expect(parseFloat(screen.getByText('123.456.789.012 ₫').parentElement!.style.fontSize)).toBeLessThan(32)
  })

  it('does not call money lent out invested, and says the chart leaves it out', () => {
    render(<NetWorthCard {...baseProps} totalInvested={410_000_000} totalLent={10_000_000} allocationBar={{ fund: 490_000_000, bank: 0, gold: 0, stock: 0 }} />)
    expect(screen.getByText('invested').parentElement).toHaveTextContent('400.0M')
    expect(screen.getByTestId('net-worth-scope')).toHaveTextContent('of 490.000.000 ₫, without money lent out')
  })
})

describe('NetWorthCard', () => {
  it('renders net worth formatted', () => {
    render(<NetWorthCard {...baseProps} />)
    // Hero uses fmt(netWorth) → full precision e.g. 500.000.000 ₫
    const matches = screen.getAllByText('500.000.000 ₫')
    expect(matches.length).toBeGreaterThan(0)
    expect(matches[0]).toBeInTheDocument()
  })

  it('renders overall P&L in positive color when positive', () => {
    render(<NetWorthCard {...baseProps} />)
    // P/L uses fmtCompact: "+100.0M ₫" with inline color var(--c-pos)
    const plEl = screen.getByText(/\+100\.0M/)
    expect(plEl).toHaveStyle({ color: 'var(--c-pos)' })
  })

  it('renders overall P&L in negative color when negative', () => {
    render(<NetWorthCard {...baseProps} overallProfitLoss={-50_000_000} overallProfitLossPercentage={-10} />)
    const plEl = screen.getByText(/-50\.0M/)
    expect(plEl).toHaveStyle({ color: 'var(--c-neg)' })
  })

  it('renders allocation breakdown with amount column per segment', () => {
    render(<NetWorthCard {...baseProps} allocationBar={{ fund: 300_000_000, bank: 110_000_000, gold: 0, stock: 40_000_000 }} />)
    // The allocation bar itself renders when there are investments (the
    // dashboard E2E used to assert this testid through a browser).
    expect(screen.getByTestId('allocation-bar')).toBeInTheDocument()
    // Distinct values that don't collide with P/L (100M) so getByText is unambiguous
    expect(screen.getAllByText(/300\.0M/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/110\.0M/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/40\.0M/).length).toBeGreaterThan(0)
  })

  it('gives ETFs their own slice, separate from funds and from legacy stock', () => {
    // The point of holding an ETF is seeing it as its own line. Folded into
    // "Quỹ" it is invisible; folded into "Cổ phiếu" it sits under the retired
    // asset type, whose value is a number the user typed once and nothing
    // refreshes.
    render(<NetWorthCard {...baseProps} allocationBar={{
      fund: 300_000_000, bank: 0, gold: 0, stock: 40_000_000, etf: 25_000_000,
    }} />)

    expect(screen.getByText('ETF')).toBeInTheDocument()
    expect(screen.getAllByText(/25\.0M/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/300\.0M/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/40\.0M/).length).toBeGreaterThan(0)
  })

  it('leaves the ETF row out when nothing is held in one', () => {
    render(<NetWorthCard {...baseProps} allocationBar={{ fund: 300_000_000, bank: 0, gold: 0, stock: 0, etf: 0 }} />)
    expect(screen.queryByText('ETF')).not.toBeInTheDocument()
  })

  it('counts ETFs toward the percentages the other slices are measured against', () => {
    // An ETF worth as much as the fund holding makes each of them half the bar.
    render(<NetWorthCard {...baseProps} allocationBar={{ fund: 50_000_000, bank: 0, gold: 0, stock: 0, etf: 50_000_000 }} />)
    expect(screen.getAllByText('50%')).toHaveLength(2)
  })

  it('does not render the allocation bar when there is no allocation data', () => {
    render(<NetWorthCard {...baseProps} />)
    expect(screen.queryByTestId('allocation-bar')).not.toBeInTheDocument()
  })

  // The value column compares rows, so every row speaks VND — gold too. The
  // quantity moves under the label instead of replacing the money (#763).
  it('shows gold in VND in the value column, with its units underneath', () => {
    render(<NetWorthCard {...baseProps} allocationBar={{ fund: 100_000_000, bank: 0, gold: 80_000_000, stock: 0, goldUnits: 12 }} />)
    expect(screen.getByTestId('allocation-value-gold')).toHaveTextContent('80.0M ₫')
    expect(screen.getByTestId('allocation-value-fund')).toHaveTextContent('100.0M ₫')
    expect(screen.getByTestId('allocation-units-gold')).toHaveTextContent('12 chỉ')
  })

  it('shows no units line for gold when goldUnits is not provided', () => {
    render(<NetWorthCard {...baseProps} allocationBar={{ fund: 100_000_000, bank: 0, gold: 80_000_000, stock: 0 }} />)
    expect(screen.queryByTestId('allocation-units-gold')).toBeNull()
  })

  it('falls back to monetary value for gold when goldUnits not provided', () => {
    render(<NetWorthCard {...baseProps} allocationBar={{ fund: 100_000_000, bank: 0, gold: 80_000_000, stock: 0 }} />)
    // No goldUnits → shows the compact value (80.0M)
    expect(screen.getAllByText(/80\.0M/).length).toBeGreaterThan(0)
  })

  // The range pills are 22px tall; their tap area must still be 44 (#766).
  it('gives every range pill a 44px hit area', () => {
    render(<NetWorthCard {...baseProps} />)
    const pills = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed'))
    expect(pills.length).toBeGreaterThan(0)
    for (const pill of pills) expect(pill).toHaveClass('hit-44')
  })
})

// Money lent out is inside total assets (lib/loansGiven); the card says how
// much of it, so a jump in assets the day of lending is explained.
describe('NetWorthCard — money lent out', () => {
  it('shows what is lent out when there is any', () => {
    render(<NetWorthCard {...baseProps} totalLent={90_000_000} />)
    expect(screen.getByText('lentOut').parentElement).toHaveTextContent('90.0M')
  })

  it('leaves the line out when nothing is lent', () => {
    render(<NetWorthCard {...baseProps} totalLent={0} />)
    expect(screen.queryByText('lentOut')).not.toBeInTheDocument()
  })
})

describe('NetWorthCard — zero-percent-has-no-sign (#833)', () => {
  it('shows a return that rounds to zero in a neutral chip', () => {
    render(<NetWorthCard {...baseProps} overallProfitLoss={-90} overallProfitLossPercentage={-0.001} />)
    expect(screen.getByText('0.00%').parentElement).toHaveStyle({ color: 'var(--c-muted)' })
  })
})
