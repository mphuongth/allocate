import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import DesktopGoalCard from '../DesktopGoalCard'
import type { GoalData } from '@/features/dashboard/contracts'

const mockGoal: GoalData = {
  goalId: 'goal-1',
  goalName: 'Emergency Fund',
  targetAmount: 120_000_000,
  targetDate: null,
  currentValue: 60_000_000,
  progressValue: 60_000_000,
  totalInvested: 55_000_000,
  profitLoss: 5_000_000,
  profitLossPercentage: 9.09,
  progressPercentage: 50,
  transactionCount: 3,
  funds: [],
}

const baseProps = { goal: mockGoal, locale: 'en', onClick: vi.fn() }

describe('DesktopGoalCard — progress credit note', () => {
  it('shows a reconciling caption when progressValue exceeds the net-worth currentValue', () => {
    const goal = { ...mockGoal, currentValue: 90_900_000, progressValue: 121_900_000, progressPercentage: 100 }
    render(<DesktopGoalCard {...baseProps} goal={goal} />)
    expect(screen.getByTestId('progress-credit-note')).toHaveTextContent('31.0M ₫')
  })

  it('omits the caption when progressValue equals currentValue', () => {
    render(<DesktopGoalCard {...baseProps} />)
    expect(screen.queryByTestId('progress-credit-note')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalCard — a finished goal (#650)', () => {
  // Its holdings were liquidated to pay for the thing it was for, so the live
  // balance is zero. Reading that would report the achievement as nothing.
  const finished: GoalData = {
    ...mockGoal,
    currentValue: 0,
    progressValue: 0,
    progressPercentage: 0,
    completedAt: '2026-08-13T02:00:00Z',
    completionValue: 121_900_000,
    completionPercentage: 100,
  }

  it('reads Completed · 100% off the snapshot, not off the empty balance', () => {
    render(<DesktopGoalCard {...baseProps} goal={finished} />)
    expect(screen.getByTestId('goal-completed-badge')).toHaveTextContent('Completed · 100%')
  })

  it('shows what the goal finished at, not its zero balance', () => {
    render(<DesktopGoalCard {...baseProps} goal={finished} />)
    expect(screen.getByText('121.900.000 ₫')).toBeInTheDocument()
  })

  it('withholds the live P&L and transaction count', () => {
    // Every one of them describes holdings the goal no longer has, so the
    // overview recomputes them to zero — "+0 ₫ · 0.00%" under a goal with
    // years of profitable history says something false.
    render(<DesktopGoalCard {...baseProps} goal={{ ...finished, profitLoss: 0, profitLossPercentage: 0, transactionCount: 0 }} />)
    expect(screen.queryByText(/0\.00%/)).not.toBeInTheDocument()
    expect(screen.queryByText(/transaction/)).not.toBeInTheDocument()
  })

  it('leaves an active goal chip alone', () => {
    render(<DesktopGoalCard {...baseProps} />)
    expect(screen.queryByTestId('goal-completed-badge')).not.toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
  })
})

describe('DesktopGoalCard — goal-deadline-in-past (#825)', () => {
  it('marks an unreached goal overdue, but not a finished one', () => {
    const goal = { ...baseProps.goal, targetDate: '2020-01' }
    const { rerender } = render(<DesktopGoalCard {...baseProps} goal={goal} />)
    expect(screen.getByTestId('goal-overdue-badge')).toHaveTextContent('Overdue')
    rerender(<DesktopGoalCard {...baseProps} goal={{ ...goal, completedAt: '2026-08-13T02:00:00Z', completionValue: 1, completionPercentage: 40 }} />)
    expect(screen.queryByTestId('goal-overdue-badge')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalCard — zero-percent-has-no-sign (#833)', () => {
  it('shows a return that rounds to zero in a neutral colour', () => {
    render(<DesktopGoalCard {...baseProps} goal={{ ...baseProps.goal, profitLoss: -90, profitLossPercentage: -0.001 }} />)
    expect(screen.getByText(/· 0\.00%/)).toHaveStyle({ color: 'var(--c-muted)' })
  })
})
