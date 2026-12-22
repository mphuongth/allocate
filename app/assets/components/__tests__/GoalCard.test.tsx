import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GoalCard from '../GoalCard'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key }))

const baseProps = {
  goalName: 'Emergency Fund',
  targetAmount: 100_000_000,
  currentValue: 60_000_000,
  progressValue: 60_000_000,
  locale: 'en',
  profitLoss: 5_000_000,
  profitLossPercentage: 9.09,
  progressPercentage: 60,
  transactionCount: 3,
  onClick: vi.fn(),
}

describe('GoalCard', () => {
  it('renders the goal name', () => {
    render(<GoalCard {...baseProps} />)
    expect(screen.getByText('Emergency Fund')).toBeInTheDocument()
  })

  it('renders the current value formatted', () => {
    render(<GoalCard {...baseProps} />)
    expect(screen.getByText('60.000.000 ₫')).toBeInTheDocument()
  })

  it('shows progress percentage chip', () => {
    render(<GoalCard {...baseProps} />)
    expect(screen.getByText('60%')).toBeInTheDocument()
  })

  it('shows 0% for a goal with nothing in it yet (#900)', () => {
    render(<GoalCard {...baseProps} currentValue={0} progressValue={0} profitLoss={0} profitLossPercentage={0} progressPercentage={0} transactionCount={0} />)
    expect(screen.getByText('0%')).toBeInTheDocument()
  })

  it('shows positive P&L in pos color', () => {
    render(<GoalCard {...baseProps} />)
    const plSpan = screen.getByText(/\+.*9\.09%/)
    expect(plSpan).toHaveStyle({ color: 'var(--c-pos)' })
  })

  it('shows negative P&L in neg color', () => {
    render(<GoalCard {...baseProps} profitLoss={-2_000_000} profitLossPercentage={-3.6} />)
    // The P&L span contains the fmtCompact + fmtPct combination; just check color
    const button = screen.getByRole('button')
    // Find the span with neg color style
    const negSpan = button.querySelector('span[style*="var(--c-neg)"]')
    expect(negSpan).not.toBeNull()
  })

  it('hides progress bar and target when targetAmount is null', () => {
    render(<GoalCard {...baseProps} targetAmount={null} />)
    expect(screen.queryByText(/goalTarget/)).not.toBeInTheDocument()
  })

  it('calls onClick prop when card is clicked', async () => {
    const onClick = vi.fn()
    render(<GoalCard {...baseProps} onClick={onClick} />)
    await userEvent.click(screen.getByText('Emergency Fund'))
    expect(onClick).toHaveBeenCalled()
  })

  it('passes transactionCount to the transactions label so ICU pluralization can resolve', () => {
    // Mocked next-intl returns `${key}:${JSON.stringify(params)}` when params are passed.
    // Asserting on this confirms the call site sends the count to next-intl,
    // which is what enables "1 transaction" vs "5 transactions" in real en.json.
    render(<GoalCard {...baseProps} transactionCount={1} />)
    expect(screen.getByText('transactions:{"count":1}')).toBeInTheDocument()
  })

  it('passes plural transactionCount to the transactions label', () => {
    render(<GoalCard {...baseProps} transactionCount={5} />)
    expect(screen.getByText('transactions:{"count":5}')).toBeInTheDocument()
  })

  // When a withdrawal was taken with "count toward progress" OFF, the bar (which
  // runs off progressValue) sits higher than the net-worth currentValue. A
  // reconciling caption explains why the bar is fuller than the value held.
  it('shows a reconciling caption when progressValue exceeds the net-worth currentValue', () => {
    render(<GoalCard {...baseProps} currentValue={90_900_000} progressValue={121_900_000} />)
    expect(screen.getByTestId('progress-credit-note')).toHaveTextContent('31.0M ₫')
  })

  it('omits the caption when progressValue equals currentValue (no off-progress withdrawal)', () => {
    render(<GoalCard {...baseProps} currentValue={60_000_000} progressValue={60_000_000} />)
    expect(screen.queryByTestId('progress-credit-note')).not.toBeInTheDocument()
  })
})

describe('GoalCard — a finished goal (#650)', () => {
  // Finishing liquidates every holding, so currentValue is 0 from then on. The
  // card must read the completion snapshot or it reports the goal at 0%.
  const finishedProps = {
    ...baseProps,
    currentValue: 0,
    progressValue: 0,
    progressPercentage: 0,
    completedAt: '2026-08-13T02:00:00Z',
    completionValue: 121_900_000,
    completionPercentage: 100,
  }

  it('reads Completed · 100% off the snapshot, not off the empty balance', () => {
    render(<GoalCard {...finishedProps} />)
    expect(screen.getByTestId('goal-completed-badge')).toHaveTextContent('Completed · 100%')
  })

  it('shows what the goal finished at', () => {
    render(<GoalCard {...finishedProps} />)
    expect(screen.getByText('121.900.000 ₫')).toBeInTheDocument()
  })

  it('withholds the live P&L and transaction count', () => {
    render(<GoalCard {...finishedProps} profitLoss={0} profitLossPercentage={0} transactionCount={0} />)
    expect(screen.queryByText(/0\.00%/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^transactions/)).not.toBeInTheDocument()
  })

  it('leaves an active goal chip alone', () => {
    render(<GoalCard {...baseProps} />)
    expect(screen.queryByTestId('goal-completed-badge')).not.toBeInTheDocument()
  })
})

describe('GoalCard — goal-deadline-in-past (#825)', () => {
  it('marks an unreached goal overdue, and only that', () => {
    const { rerender } = render(<GoalCard {...baseProps} targetDate="2020-01" />)
    expect(screen.getByTestId('goal-overdue-badge')).toHaveTextContent('Overdue')
    rerender(<GoalCard {...baseProps} targetDate="2020-01" locale="vi" />)
    expect(screen.getByTestId('goal-overdue-badge')).toHaveTextContent('Quá hạn')
    rerender(<GoalCard {...baseProps} targetDate="2020-01" progressPercentage={100} />)
    expect(screen.queryByTestId('goal-overdue-badge')).not.toBeInTheDocument()
    rerender(<GoalCard {...baseProps} targetDate={null} />)
    expect(screen.queryByTestId('goal-overdue-badge')).not.toBeInTheDocument()
  })
})

describe('GoalCard — zero-percent-has-no-sign (#833)', () => {
  it('shows a return that rounds to zero in a neutral colour', () => {
    render(<GoalCard {...baseProps} profitLoss={-90} profitLossPercentage={-0.001} />)
    expect(screen.getByText(/· 0\.00%/)).toHaveStyle({ color: 'var(--c-muted)' })
  })
})
