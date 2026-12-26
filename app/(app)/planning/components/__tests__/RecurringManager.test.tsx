import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecurringManager from '../RecurringManager'
import type { RecurringTarget } from '../useGoalPlan'
import type { GoalItem } from '@/lib/planning'

// Guard for #688. The other half of Planning's delete confirmations. Like the
// fixed-expense one it had no dialog semantics, no Escape and no focus handling
// — and this is the overlay whose confirm button destroys a saving rule.
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => 'en',
}))
vi.mock('@/lib/formatters', () => ({ fmt: (n: number) => `${n} ₫`, fmtCompact: (n: number) => `${n} ₫` }))

const savings = [
  {
    saving_id: 'rs1', name: 'Monthly transfer', goal_id: null, amount_vnd: 5_000_000,
    effective_from: null, effective_to: null, linked_deposit_tx_id: null,
    savings_goals: null,
  },
]

const show = (over: { target?: RecurringTarget; variant?: 'modal' | 'sheet'; lines?: GoalItem[] | null; onChange?: () => void } = {}) =>
  render(<RecurringManager goals={[{ goal_id: 'g1', goal_name: 'House' }]} year={2027} month={1} lines={null} target={{ tab: 'saving' }} onChange={vi.fn()} {...over} />)

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).includes('dca-plans')) return { ok: true, json: async () => ({ funds: [] }) }
    if (String(url).includes('recurring-savings')) return { ok: true, json: async () => ({ savings }) }
    return { ok: true, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

for (const variant of ['modal', 'sheet'] as const) {
  describe(`RecurringManager (${variant}) — delete confirmation contract (#688)`, () => {
    async function openConfirm() {
      show({ variant })
      const del = await screen.findByTestId('rs-delete')
      await userEvent.click(del)
      return screen.getByTestId('rs-delete-overlay')
    }

    it('is a modal dialog with an accessible name', async () => {
      await openConfirm()

      const dialog = screen.getByRole('dialog', { name: 'Delete this recurring item?' })
      expect(dialog).toHaveAttribute('aria-modal', 'true')
    })

    it('closes on Escape without deleting anything', async () => {
      await openConfirm()

      fireEvent.keyDown(document, { key: 'Escape' })

      await waitFor(() => expect(screen.queryByTestId('rs-delete-overlay')).not.toBeInTheDocument())
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toBe(false)
    })

    it('moves focus into the confirmation and keeps Tab inside it', async () => {
      await openConfirm()
      const dialog = screen.getByRole('dialog')
      expect(dialog).toContainElement(document.activeElement as HTMLElement)

      const buttons = dialog.querySelectorAll<HTMLElement>('button:not([disabled])')
      buttons[buttons.length - 1].focus()
      await userEvent.tab()

      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    })

    it('restores focus to the delete button that opened it', async () => {
      await openConfirm()
      const trigger = screen.getByTestId('rs-delete')

      fireEvent.keyDown(document, { key: 'Escape' })

      await waitFor(() => expect(trigger).toHaveFocus())
    })
  })
}

describe('RecurringManager — loading, empty, failed and listed are four states (#903)', () => {
  const row = savings[0]

  it('says the list failed, with a retry, instead of "nothing yet"', async () => {
    let ok = false
    const read = vi.fn(async () => ok ? { ok: true, json: async () => ({ savings: [row] }) } : { ok: false, status: 500, json: async () => ({}) })
    vi.stubGlobal('fetch', read)
    try {
      show()
      const retry = await screen.findByRole('button', { name: 'Try again' })
      expect(screen.queryByText('No recurring savings yet.')).not.toBeInTheDocument()
      ok = true
      await userEvent.click(retry)
      expect(await screen.findByText(row.name)).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the first item as soon as it is saved, before the list reloads', async () => {
    let reads = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return { ok: true, status: 201, json: async () => row }
      if (String(url).includes('dca-plans')) return { ok: true, json: async () => ({ funds: [] }) }
      if (!String(url).includes('recurring-savings')) return { ok: true, json: async () => ({}) }
      reads += 1
      if (reads > 1) return new Promise(() => {}) // the reload is still on its way
      return { ok: true, json: async () => ({ savings: [] }) }
    }))
    try {
      show()
      await screen.findByText('No recurring savings yet.')
      await userEvent.click(screen.getByTestId('rs-add'))
      await userEvent.type(screen.getByTestId('rs-name'), row.name)
      await userEvent.type(screen.getByTestId('rs-amount'), '100000')
      await userEvent.click(screen.getByTestId('rs-save'))
      expect(await screen.findByText(row.name)).toBeInTheDocument()
      expect(screen.queryByText('No recurring savings yet.')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('RecurringManager — which months a new amount applies to (#905)', () => {
  it('recurring-edit-from-month', async () => {
    const linked = { ...savings[0], amount_vnd: 2_000_000, linked_deposit_tx_id: 'dep-1' }
    const puts: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        puts.push(JSON.parse(String(init.body)))
        return { ok: true, json: async () => linked }
      }
      return { ok: true, json: async () => (String(url).includes('recurring-savings') ? { savings: [linked] } : {}) }
    }))
    try {
      show()
      const editTo = async (amount: string) => {
        await userEvent.click(await screen.findByTestId('rs-edit'))
        expect(screen.queryByTestId('rs-amount-scope')).not.toBeInTheDocument()
        await userEvent.clear(screen.getByTestId('rs-amount'))
        await userEvent.type(screen.getByTestId('rs-amount'), amount)
      }

      // From the month on screen, unless told otherwise — and it says so first.
      await editTo('2500000')
      expect(screen.getByRole('radio', { name: 'From Jan 2027' })).toBeChecked()
      expect(screen.getByRole('status')).toHaveTextContent('Changes from Jan 2027 onwards. Earlier months stay at 2000000 ₫, planned yet or not.')
      await userEvent.click(screen.getByTestId('rs-save'))
      await waitFor(() => expect(puts).toHaveLength(1))
      // The same saving, still linked to its deposit: nothing is split off it.
      expect(puts[0]).toMatchObject({ amount_vnd: 2_500_000, amount_from: '2027-01', linked_deposit_tx_id: 'dep-1' })

      await editTo('2500000')
      await userEvent.click(screen.getByRole('radio', { name: 'Every month' }))
      expect(screen.getByRole('status')).toHaveTextContent('Changes every month, past months included.')
      await userEvent.click(screen.getByTestId('rs-save'))
      await waitFor(() => expect(puts).toHaveLength(2))
      expect(puts[1]).not.toHaveProperty('amount_from')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers no choice when the saving starts in the month on screen, and still says what changes', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true, json: async () => (String(url).includes('recurring-savings') ? { savings: [{ ...savings[0], effective_from: '2027-01-01', effective_to: '2027-06-01' }] } : {}),
    }))
    show()
    await userEvent.click(await screen.findByTestId('rs-edit'))
    await userEvent.type(screen.getByTestId('rs-amount'), '0')
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Changes from Jan 2027 to Jun 2027')
  })
})

describe('RecurringManager — both kinds, their totals and their state', () => {
  const rows = [
    { ...savings[0], saving_id: 'a', name: 'Techcombank', goal_id: 'g1', product: 'Tích luỹ', amount_vnd: 6_000_000, history: [{ until_month: '2027-02-01', amount_vnd: 5_000_000 }], last_recorded_month: '2026-12' },
    { ...savings[0], saving_id: 'b', name: 'VCB', amount_vnd: 1_000_000, off_periods: [{ from_month: '2026-11-01', to_month: null, kind: 'paused' }] },
  ]
  const funds = [
    { id: 'f1', name: 'VESAF', code: 'VESAF', is_dca: true, dca_monthly_amount_vnd: 3_000_000, dca_goal_id: 'g1', history: [], off_periods: [], last_recorded_month: '2027-02' },
    { id: 'f2', name: 'DCDS', code: 'DCDS', is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null, history: [], off_periods: [], last_recorded_month: null },
  ]
  const calls = () => fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => [init.method, url, init.body ? JSON.parse(init.body) : null])
  beforeEach(() => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => ({
      ok: true, json: async () => init?.method ? {} : String(url).includes('dca-plans') ? { funds } : String(url).includes('recurring-savings') ? { savings: rows } : { transactions: [] },
    }))
  })

  it('tells the default total from what the month plans, and says when an amount changes', async () => {
    show({ lines: [{ name: 'Techcombank', type: 'bank', amount: 2_334_488, baseAmount: 5_000_000, isRecurring: true, recurringId: 'a', overridden: true }] })
    expect(await screen.findByTestId('rs-totals')).toHaveTextContent(/Total by default5000000 ₫\/mo.*Planned for Jan 20272334488 ₫/)
    const row = screen.getByTestId('rs-row-a')
    for (const t of ['House', 'Tích luỹ', '5000000 ₫/mo, 6000000 ₫ from 02/2027', '2334488 ₫', 'Active']) expect(row).toHaveTextContent(t)
    expect(screen.getByTestId('rs-row-b')).toHaveTextContent('Paused')
  })

  it('offers deleting only for what was never recorded', async () => {
    show()
    expect(await screen.findByRole('button', { name: 'Delete (made by mistake): VCB' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete (made by mistake): Techcombank' })).not.toBeInTheDocument()
  })

  it('ends an item from the month picked, never one with money in it', async () => {
    show({ target: { tab: 'dca' } })
    await userEvent.click(await screen.findByRole('button', { name: 'End: VESAF' }))
    const month = screen.getByTestId('rs-off-month')
    expect(month).toHaveValue('2027-03') // February is recorded
    fireEvent.change(month, { target: { value: '2027-02' } })
    expect(screen.getByTestId('rs-off-save')).toBeDisabled()
    fireEvent.change(month, { target: { value: '2027-04' } })
    expect(screen.getByText(/Last month in the plan: 03\/2027/)).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('rs-off-save'))
    await waitFor(() => expect(calls()).toEqual([['POST', '/api/v1/recurring-off', { action: 'end', from_month: '2027-04', fund_id: 'f1' }]]))
  })

  it('opens straight on taking a paused item up again', async () => {
    show({ target: { tab: 'saving', resumeId: 'b' } })
    expect(await screen.findByRole('dialog', { name: 'Resume this recurring item' })).toHaveTextContent('VCB')
    await userEvent.click(screen.getByTestId('rs-off-save'))
    await waitFor(() => expect(calls()).toEqual([['POST', '/api/v1/recurring-off', { action: 'resume', from_month: '2027-01', saving_id: 'b' }]]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('says why a stop was refused, and keeps the dialog', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Pause: Techcombank' }))
    fetchMock.mockImplementation(async () => ({ ok: false, status: 409, json: async () => ({ code: 'month_recorded', last_recorded_month: '2027-05' }) }))
    await userEvent.click(screen.getByTestId('rs-off-save'))
    expect(await screen.findByRole('alert')).toHaveTextContent('05/2027')
  })

  it('sets up a DCA for a fund that has none, for the goal it was opened from', async () => {
    show({ target: { tab: 'dca', goalId: 'g1' } })
    const fund = await screen.findByLabelText('Fund')
    expect(fund).not.toHaveTextContent('VESAF')
    expect(screen.getByLabelText('Goal')).toHaveValue('g1')
    await userEvent.selectOptions(fund, 'f2')
    await userEvent.type(screen.getByLabelText('Monthly amount (VND)'), '2000000')
    fireEvent.change(screen.getByTestId('dca-from'), { target: { value: '2027-02' } })
    await userEvent.click(screen.getByTestId('dca-save'))
    await waitFor(() => expect(calls()).toEqual([['PUT', '/api/v1/dca-plans/f2', { amount_vnd: 2_000_000, goal_id: 'g1', from_month: '2027-02' }]]))
  })

  it('changes a DCA from the month on screen, and leaves its last month alone', async () => {
    show({ target: { tab: 'dca', editId: 'f1' } })
    const amount = await screen.findByLabelText('Monthly amount (VND)')
    await userEvent.clear(amount)
    await userEvent.type(amount, '4000000')
    expect(screen.getByRole('radio', { name: 'From Jan 2027' })).toBeChecked()
    await userEvent.click(screen.getByTestId('dca-save'))
    await waitFor(() => expect(calls()).toEqual([['PUT', '/api/v1/dca-plans/f1', { amount_vnd: 4_000_000, goal_id: 'g1', from_month: '2027-01' }]]))
  })
})
