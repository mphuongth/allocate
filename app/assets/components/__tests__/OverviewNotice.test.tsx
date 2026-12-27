import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import OverviewNotice from '../OverviewNotice'
import FirstInvestmentCard from '../FirstInvestmentCard'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

describe('OverviewNotice (#900)', () => {
  it('says the figures are updating', () => {
    render(<OverviewNotice updating error="" onRetry={() => {}} />)
    expect(screen.getByText('updatingFigures').closest('[role="status"]')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers a retry when they could not be', () => {
    const onRetry = vi.fn()
    render(<OverviewNotice updating={false} error="Saved, not updated" onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Saved, not updated')
    fireEvent.click(screen.getByText('tryAgain'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('is silent otherwise', () => {
    const { container } = render(<OverviewNotice updating={false} error="" onRetry={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('FirstInvestmentCard (#900)', () => {
  it('asks what the first one is, then leads to adding it', () => {
    const onAdd = vi.fn()
    render(<FirstInvestmentCard onAdd={onAdd} />)
    fireEvent.click(screen.getByRole('button', { name: 'firstInvestmentBtn' }))
    expect(onAdd).not.toHaveBeenCalled()
    expect(screen.getAllByTestId(/^first-investment-/)).toHaveLength(3)
    fireEvent.click(screen.getByTestId('first-investment-gold'))
    expect(onAdd.mock.calls).toEqual([['gold']])
  })
})
