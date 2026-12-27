import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import MonthPlanCard from '../MonthPlanCard'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string, v?: object) => (v ? `${k}:${JSON.stringify(v)}` : k) }))

const answer = (status: number, body: object = {}) => {
  global.fetch = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
}

describe('MonthPlanCard', () => {
  it('shows the income of a planned month and links to the plan', async () => {
    answer(200, { salary_vnd: 30_000_000 })
    render(<MonthPlanCard />)
    expect(await screen.findByText(/monthPlanIncome.*30\.000\.000/)).toBeInTheDocument()
    expect(screen.getByTestId('month-plan-card')).toHaveAttribute('href', '/planning')
    // Asking for the full plan would create the month's planned DCA rows.
    expect(vi.mocked(global.fetch).mock.calls[0][0]).not.toContain('full')
  })

  it('invites to plan a month that has no plan', async () => {
    answer(404)
    render(<MonthPlanCard />)
    expect(await screen.findByText('monthPlanNone')).toBeInTheDocument()
  })

  it('claims nothing when the plan could not be read', async () => {
    answer(500)
    render(<MonthPlanCard />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    await Promise.resolve()
    expect(screen.queryByTestId('month-plan-card')).not.toBeInTheDocument()
  })
})
