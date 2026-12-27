import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { OverviewEmptyState } from '../OverviewEmptyState'

// Mock next-intl so t('key') returns the key — keeps assertions language-agnostic.
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))
const planOf = (status: number, body: object = {}) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: status < 400, status, json: async () => body })))
beforeEach(() => planOf(404))
afterEach(() => vi.unstubAllGlobals())

describe('OverviewEmptyState', () => {
  it('renders the three onboarding actions', () => {
    render(<OverviewEmptyState onAddAsset={() => {}} onAddGoal={() => {}} onAddInsurance={() => {}} />)
    expect(screen.getByText('addGoal')).toBeInTheDocument()
    expect(screen.getByText('addFund')).toBeInTheDocument()
    expect(screen.getByText('addInsurance')).toBeInTheDocument()
  })

  it('opens the in-page goal sheet instead of navigating to settings (#1)', () => {
    const onAddGoal = vi.fn()
    render(<OverviewEmptyState onAddAsset={() => {}} onAddGoal={onAddGoal} onAddInsurance={() => {}} />)
    fireEvent.click(screen.getByText('addGoal'))
    expect(onAddGoal).toHaveBeenCalledTimes(1)
  })

  it('opens the in-page insurance sheet for the insurance action (#1)', () => {
    const onAddInsurance = vi.fn()
    render(<OverviewEmptyState onAddAsset={() => {}} onAddGoal={() => {}} onAddInsurance={onAddInsurance} />)
    fireEvent.click(screen.getByText('addInsurance'))
    expect(onAddInsurance).toHaveBeenCalledTimes(1)
  })

  it('points the fund action at the funds library page', () => {
    const { container } = render(<OverviewEmptyState onAddAsset={() => {}} onAddGoal={() => {}} onAddInsurance={() => {}} />)
    const fundLink = container.querySelector('a[href="/funds"]')
    expect(fundLink).not.toBeNull()
    expect(fundLink).toHaveTextContent('addFund')
  })

  it('lifts the action card on hover (shadow-pop) and resets on leave', () => {
    render(<OverviewEmptyState onAddAsset={() => {}} onAddGoal={() => {}} onAddInsurance={() => {}} />)
    const card = screen.getByText('addGoal').closest('button') as HTMLButtonElement
    expect(card).not.toBeNull()
    expect(card.style.boxShadow).toBe('var(--shadow-card)')
    fireEvent.mouseEnter(card)
    expect(card.style.boxShadow).toBe('var(--shadow-pop)')
    fireEvent.mouseLeave(card)
    expect(card.style.boxShadow).toBe('var(--shadow-card)')
  })

  it('uses Cairn design tokens, not raw Tailwind indigo/emoji (#1)', () => {
    const { container } = render(<OverviewEmptyState onAddAsset={() => {}} onAddGoal={() => {}} onAddInsurance={() => {}} />)
    // No leftover indigo utility classes from the pre-migration markup.
    expect(container.querySelector('[class*="indigo"]')).toBeNull()
    // No emoji glyphs — icons are lucide SVGs now.
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.innerHTML).not.toMatch(/📊|🎯|💰|🛡️/)
  })
})

describe('OverviewEmptyState — three ways to start', () => {
  it('asks what is owned before opening its form, and links to the month plan', () => {
    const onAddAsset = vi.fn()
    render(<OverviewEmptyState onAddGoal={() => {}} onAddAsset={onAddAsset} onAddInsurance={() => {}} />)
    expect(screen.queryByTestId('first-investment-gold')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('empty-record-asset'))
    expect(onAddAsset).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('first-investment-gold'))
    expect(onAddAsset).toHaveBeenCalledWith('gold')
    expect(screen.getByTestId('empty-plan-month')).toHaveAttribute('href', '/planning')
  })

  it('says the month is planned already instead of starting over', async () => {
    planOf(200, { salary_vnd: 30_000_000 })
    render(<OverviewEmptyState onAddGoal={() => {}} onAddAsset={() => {}} onAddInsurance={() => {}} />)
    expect(await screen.findByText('emptyHasPlan')).toBeInTheDocument()
    expect(screen.getByTestId('month-plan-card')).toBeInTheDocument()
    expect(screen.queryByTestId('empty-plan-month')).not.toBeInTheDocument()
    expect(screen.getByText('addGoal')).toBeInTheDocument()
  })
})
