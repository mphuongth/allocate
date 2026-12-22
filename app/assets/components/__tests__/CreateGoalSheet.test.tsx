import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CreateGoalSheet } from '../CreateGoalSheet'
import { addMonths, todayIso } from '@/lib/dates'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }))

const ymFromNow = (n: number) => addMonths(todayIso(), n).slice(0, 7)

describe('CreateGoalSheet — goal-deadline-in-past (#825)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  async function fill(ym: string) {
    const { container } = render(<CreateGoalSheet open onClose={vi.fn()} onSuccess={vi.fn()} desktop />)
    await userEvent.type(screen.getByPlaceholderText('namePlaceholderSheet'), 'House')
    fireEvent.change(container.querySelector('input[type="month"]')!, { target: { value: ym } })
  }

  it('says the deadline has passed, sends nothing and offers no monthly amount', async () => {
    await fill(ymFromNow(-1))
    expect(screen.queryByTestId('save-per-month')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    expect(screen.getByText('targetDatePast')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts the current month', async () => {
    await fill(ymFromNow(0))
    expect(screen.getByTestId('save-per-month')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  })
})
