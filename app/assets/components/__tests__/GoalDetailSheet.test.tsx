import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GoalDetailSheet from '../GoalDetailSheet'
import type { GoalData } from '@/features/dashboard/contracts'
import { addMonths, businessYearMonth, todayIso } from '@/lib/dates'

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (k: string) => k,
}))

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastErrorMock, success: vi.fn() } }))

const mockFund = {
  fundId: 'fund-1',
  fundName: 'VNINDEX ETF',
  fundType: 'equity',
  quantity: 100,
  currentNAV: 25_000,
  currentValue: 2_500_000,
  purchasePrice: 22_000,
  costBasis: 2_200_000,
  profitLoss: 300_000,
  profitLossPercentage: 13.64,
  goalId: 'goal-1',
}

const mockGoal: GoalData = {
  goalId: 'goal-1',
  goalName: 'House Fund',
  targetAmount: 500_000_000,
  targetDate: null,
  currentValue: 2_500_000,
  totalInvested: 2_200_000,
  profitLoss: 300_000,
  profitLossPercentage: 13.64,
  progressPercentage: 0.5,
  transactionCount: 1,
  funds: [mockFund],
}

const mockTx = {
  transaction_id: 'tx-1',
  transaction_type: 'buy',
  asset_type: 'fund',
  fund_id: 'fund-1',
  fund_name: 'VNINDEX ETF',
  fund_code: 'VNIDX',
  investment_date: '2024-01-15',
  amount_vnd: 2_200_000,
  units: 100,
  unit_price: 22_000,
  interest_rate: null,
  expiry_date: null,
  notes: null,
  principal_withdrawn: null,
  units_withdrawn: null,
}

const mockPurchaseHistory = [
  { nav_at_purchase: 22_000, units_purchased: 100, investment_date: '2024-01-15', created_at: '2024-01-15T00:00:00Z' },
]

beforeEach(() => {
  global.fetch = vi.fn().mockImplementation((url: string) => {
    if (url.includes('investment-transactions')) {
      return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockTx] }) })
    }
    if (url.includes('fund-investments')) {
      return Promise.resolve({ ok: true, json: async () => mockPurchaseHistory })
    }
    return Promise.resolve({ ok: true, json: async () => ({}) })
  })
})

const baseProps = {
  goal: mockGoal,
  open: true,
  onClose: vi.fn(),
  onDataChanged: vi.fn(),
}

describe('GoalDetailSheet — add-to-goal CTA', () => {
  it('renders an "Add to this goal" CTA and calls onAddToGoal when clicked', async () => {
    const onAddToGoal = vi.fn()
    render(<GoalDetailSheet {...baseProps} onAddToGoal={onAddToGoal} />)

    await userEvent.click(await screen.findByTestId('goal-add-to-goal'))
    expect(onAddToGoal).toHaveBeenCalledTimes(1)
  })

  it('withholds the CTA on a finished goal (#650)', async () => {
    render(<GoalDetailSheet
      {...baseProps}
      goal={{ ...mockGoal, completedAt: '2026-08-13T02:00:00Z', completionValue: 121_900_000, completionPercentage: 100 }}
      onAddToGoal={vi.fn()}
    />)
    expect(screen.queryByTestId('goal-add-to-goal')).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — recurring saving from the goal (#913)', () => {
  it('goal-add-recurring-saving', async () => {
    localStorage.setItem('planningCache_1_2026', '{}')
    const onDataChanged = vi.fn()
    const { rerender } = render(<GoalDetailSheet {...baseProps} onDataChanged={onDataChanged} />)

    await userEvent.click(await screen.findByTestId('goal-add-recurring'))
    const dialog = screen.getByRole('dialog', { name: 'Add recurring saving' })
    const { year, month } = businessYearMonth()
    const thisMonth = `${year}-${String(month).padStart(2, '0')}`
    expect(screen.getByTestId('rs-goal')).toHaveDisplayValue('House Fund')
    expect(screen.getByTestId('rs-from')).toHaveValue(thisMonth)
    // Nothing retroactive until the start is cleared or moved back, and then it says so.
    expect(screen.queryByTestId('rs-retroactive')).not.toBeInTheDocument()
    fireEvent.change(screen.getByTestId('rs-from'), { target: { value: '' } })
    expect(screen.getByTestId('rs-retroactive')).toHaveTextContent('with no start month this enters every month’s plan')
    fireEvent.change(screen.getByTestId('rs-from'), { target: { value: '2025-03' } })
    expect(screen.getByTestId('rs-retroactive')).toHaveTextContent('from 03/2025')
    fireEvent.change(screen.getByTestId('rs-from'), { target: { value: thisMonth } })
    expect(screen.queryByTestId('rs-retroactive')).not.toBeInTheDocument()
    // The bank is a field of its own, and the goal's name is not put in it.
    expect(screen.getByLabelText('Bank / product (optional)')).toHaveValue('')
    await userEvent.type(screen.getByTestId('rs-product'), 'Techcombank')

    await userEvent.type(screen.getByTestId('rs-amount'), '5000000')
    await userEvent.click(screen.getByTestId('rs-save'))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    const post = vi.mocked(global.fetch).mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(post[0]).toBe('/api/v1/recurring-savings')
    expect(JSON.parse(String(post[1]!.body))).toMatchObject({
      goal_id: 'goal-1', name: 'House Fund', product: 'Techcombank', amount_vnd: 5_000_000, effective_from: thisMonth, effective_to: null,
    })
    expect(onDataChanged).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('planningCache_1_2026')).toBeNull()

    rerender(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, completedAt: '2026-08-13T02:00:00Z', completionValue: 1, completionPercentage: 100 }} />)
    expect(screen.queryByTestId('goal-add-recurring')).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — calculator in future prices (#854)', () => {
  it('works the minimum out from the target after inflation once chosen', async () => {
    const goal = { ...mockGoal, currentValue: 0, targetAmount: 60_000_000, targetDate: addMonths(todayIso(), 12).slice(0, 7) }
    render(<GoalDetailSheet {...baseProps} goal={goal} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Forecast' }))
    await userEvent.click(screen.getByRole('radio', { name: /Future prices/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Min' }))
    expect(screen.getByPlaceholderText('0')).toHaveValue('5.200.000')
  })
})

describe('GoalDetailSheet — delete failure feedback', () => {
  it('shows an error toast and keeps the sheet open (no onClose) when the delete fails', async () => {
    toastErrorMock.mockClear()
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('savings-goals') && init?.method === 'DELETE') {
        return Promise.resolve({ ok: false, json: async () => ({}) })
      }
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    const onClose = vi.fn()
    const onDataChanged = vi.fn()

    render(<GoalDetailSheet {...baseProps} onClose={onClose} onDataChanged={onDataChanged} />)

    await userEvent.click(await screen.findByTestId('goal-options-btn'))
    await userEvent.click(await screen.findByTestId('goal-delete-action'))
    await userEvent.click(await screen.findByTestId('goal-delete-confirm'))

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
    expect(onClose).not.toHaveBeenCalled()
    expect(onDataChanged).not.toHaveBeenCalled()
  })
})

describe('GoalDetailSheet — investments load error vs empty', () => {
  // A goal with no overview funds, so the investments list depends entirely on
  // the (failing) transactions fetch.
  const noFundGoal: GoalData = { ...mockGoal, funds: [], currentValue: 9_000_000, transactionCount: 1 }
  const mockBankTx = {
    transaction_id: 'tx-bank-err', transaction_type: 'investment', asset_type: 'bank',
    fund_id: null, fund_name: null, investment_date: '2026-01-01', amount_vnd: 9_000_000,
    units: null, interest_rate: 6.5, notes: 'Techcombank', principal_withdrawn: null, units_withdrawn: null,
  }

  it('shows a retry state (not "No investments yet") when the transactions fetch fails', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })

    render(<GoalDetailSheet {...baseProps} goal={noFundGoal} />)

    await waitFor(() => expect(screen.getByTestId('load-error')).toBeInTheDocument())
    expect(screen.queryByText('No investments yet')).not.toBeInTheDocument()
  })

  it('retry re-fetches and renders the investments on success', async () => {
    let call = 0
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        call += 1
        if (call === 1) return Promise.resolve({ ok: false, json: async () => ({}) })
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    render(<GoalDetailSheet {...baseProps} goal={noFundGoal} />)
    await waitFor(() => expect(screen.getByTestId('load-error')).toBeInTheDocument())

    await userEvent.click(screen.getByTestId('load-error-retry'))

    await waitFor(() => expect(screen.getByText('Techcombank')).toBeInTheDocument())
    expect(screen.queryByTestId('load-error')).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — DCA pending row filtering', () => {
  it('excludes DCA-seeded rows with null units from transaction history', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockTx] }) })
      }
      if (url.includes('fund-investments')) {
        return Promise.resolve({
          ok: true,
          json: async () => [
            // real transaction
            { nav_at_purchase: 22_000, units_purchased: 100, investment_date: '2024-01-15', created_at: '2024-01-15T00:00:00Z', is_dca_seeded: false },
            // pending DCA placeholder — should be excluded
            { nav_at_purchase: null, units_purchased: null, investment_date: '2026-05-01', created_at: '2026-05-01T00:00:00Z', is_dca_seeded: true },
          ],
        })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    render(<GoalDetailSheet {...baseProps} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText('Transaction history').length > 0)
    await userEvent.click(screen.getAllByText('Transaction history')[0])
    await waitFor(() => screen.getByRole('heading', { name: 'VNINDEX ETF' }))

    // Only 1 real row — the pending DCA row must not appear
    expect(screen.getAllByText('Buy')).toHaveLength(1)
    // DCA row date (May 2026) must not be in the document
    expect(screen.queryByText(/May.*2026/i)).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — History date matches Recent activity (issue #300)', () => {
  it('renders the History row date in the same "15 Jan 2024" format as the Recent activity card', async () => {
    render(<GoalDetailSheet {...baseProps} />)
    await waitFor(() => expect(screen.getByText('VNINDEX ETF')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'History' }))

    // Must match fmtTxDate (day: 2-digit, month: short, year: numeric — en-GB),
    // not the browser-default "1/15/2024" the History tab used to print.
    await waitFor(() => expect(screen.getByText(/15 Jan 2024$/)).toBeInTheDocument())
    expect(screen.queryByText('1/15/2024')).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — held settlement reads neutrally in History', () => {
  // Mobile mirror of the desktop History check: a parked settlement must show the
  // neutral "For merge" pill, not a red "−" withdrawal. Locks that the mobile History
  // tab calls txKind at render time.
  const heldTx = {
    transaction_id: 'tx-held-m1',
    transaction_type: 'withdrawal',
    held_for_merge: true,
    consumed_by_inv_id: null,
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    investment_date: '2026-06-01',
    amount_vnd: 10_000_000,
    units: null,
    unit_price: null,
    interest_rate: null,
    expiry_date: null,
    notes: 'Parked deposit',
    principal_withdrawn: 10_000_000,
    units_withdrawn: null,
  }

  it('shows the neutral "For merge" pill in the History tab', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [heldTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} />)
    await userEvent.click(await screen.findByRole('button', { name: 'History' }))
    expect(await screen.findByText('For merge')).toBeInTheDocument()
  })
})

describe('GoalDetailSheet — transaction history integration', () => {
  it('opens TransactionHistorySheet when "Transaction history" is tapped on a fund', async () => {
    render(<GoalDetailSheet {...baseProps} />)

    // Wait for the goal sheet and investments to load
    await waitFor(() => expect(screen.getByText('VNINDEX ETF')).toBeInTheDocument())

    // Tap the ⋯ options button on the fund row
    const optionsBtn = screen.getByRole('button', { name: /^Options$/ })
    await userEvent.click(optionsBtn)

    // InvestmentActionSheet appears — tap "Transaction history" action
    await waitFor(() => expect(screen.getAllByText('Transaction history').length).toBeGreaterThan(0))
    await userEvent.click(screen.getAllByText('Transaction history')[0])

    // TransactionHistorySheet should now be visible with the fund name as h1
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'VNINDEX ETF' })).toBeInTheDocument()
    )
  })

  it('fetches purchase history when TransactionHistorySheet opens', async () => {
    render(<GoalDetailSheet {...baseProps} />)

    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText('Transaction history').length > 0)
    await userEvent.click(screen.getAllByText('Transaction history')[0])

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('fund-investments?fund_id=fund-1')
    ))
  })

  it('closes TransactionHistorySheet and returns to goal view via Back button', async () => {
    render(<GoalDetailSheet {...baseProps} />)

    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText('Transaction history').length > 0)
    await userEvent.click(screen.getAllByText('Transaction history')[0])
    await waitFor(() => screen.getByRole('heading', { name: 'VNINDEX ETF' }))

    // Click back in the history sheet
    await userEvent.click(screen.getByTestId('history-back-btn'))

    // TransactionHistorySheet should be gone (its h1 = fund name disappears)
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'VNINDEX ETF' })).not.toBeInTheDocument()
    )
  })
})

describe('GoalDetailSheet — unassign from goal', () => {
  it('InvestmentActionSheet exposes an "Unassign from goal" option', async () => {
    render(<GoalDetailSheet {...baseProps} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() =>
      expect(screen.getAllByText(/unassign from goal/i).length).toBeGreaterThan(0)
    )
  })

  it('opens the confirmation sheet when Unassign is tapped', async () => {
    render(<GoalDetailSheet {...baseProps} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText(/unassign from goal/i).length > 0)
    // Click the action-sheet row labeled "Unassign from goal"
    await userEvent.click(screen.getAllByText(/unassign from goal/i)[0])
    // The confirm sheet uses a different title ("Unassign from goal?")
    await waitFor(() =>
      expect(screen.getByText(/unassign from goal\?/i)).toBeInTheDocument()
    )
  })

  it('moves the fund out of this goal only when confirmed (fund row)', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/investment-transactions') && (!init || init.method === undefined || init.method === 'GET')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockTx] }) })
      }
      if (url.includes('/api/v1/fund-investments?fund_id=')) {
        // Bare array — matches the real route (the object shape hid the #467 no-op).
        return Promise.resolve({ ok: true, json: async () => [{ id: 'fi-1' }, { id: 'fi-2' }] })
      }
      if (url.includes('/api/v1/fund-investments/assign')) {
        return Promise.resolve({ ok: true, json: async () => ({ moved: 2 }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    global.fetch = fetchMock

    const onDataChanged = vi.fn()
    render(<GoalDetailSheet {...baseProps} onDataChanged={onDataChanged} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText(/unassign from goal/i).length > 0)
    await userEvent.click(screen.getAllByText(/unassign from goal/i)[0])
    await waitFor(() => screen.getByText(/unassign from goal\?/i))

    // The confirm button is labeled "Unassign" (without ?), distinct from the action-row text
    const confirmBtn = screen.getByRole('button', { name: /^unassign$/i })
    await userEvent.click(confirmBtn)

    // One scoped move: this fund, out of THIS goal, back to Unallocated (#589).
    await waitFor(() => {
      const moves = (fetchMock.mock.calls as Array<[string, RequestInit | undefined]>).filter(
        ([url]) => url.includes('/api/v1/fund-investments/assign')
      )
      expect(moves.length).toBe(1)
      expect(JSON.parse(String(moves[0][1]?.body)))
        .toEqual({ fund_id: 'fund-1', from_goal_id: 'goal-1', to_goal_id: null })
    })
    await waitFor(() => expect(onDataChanged).toHaveBeenCalled())
  })

  it('cancelling the confirm sheet does not fire any fetch', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/investment-transactions') && (!init || init.method === undefined)) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    global.fetch = fetchMock

    render(<GoalDetailSheet {...baseProps} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText(/unassign from goal/i).length > 0)
    await userEvent.click(screen.getAllByText(/unassign from goal/i)[0])
    await waitFor(() => screen.getByText(/unassign from goal\?/i))

    fetchMock.mockClear()
    await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }))

    // No further fetch calls (especially no PATCH or PUT)
    const writes = (fetchMock.mock.calls as Array<[string, RequestInit | undefined]>).filter(
      ([, init]) => init?.method === 'PATCH' || init?.method === 'PUT' || init?.method === 'DELETE'
    )
    expect(writes.length).toBe(0)
  })
})

describe('GoalDetailSheet — investment options Sell / history (issue #224)', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-1',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    fund_code: null,
    investment_date: '2026-01-01',
    amount_vnd: 5_000_000,
    units: null,
    unit_price: null,
    interest_rate: null,
    expiry_date: null,
    notes: 'Techcombank',
    principal_withdrawn: null,
    units_withdrawn: null,
  }
  const bankGoal: GoalData = { ...mockGoal, funds: [] }

  it('opens the Sell sheet when "Sell" is tapped on a fund investment', async () => {
    render(<GoalDetailSheet {...baseProps} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => expect(screen.getByText('Sell')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Sell'))
    await waitFor(() => expect(screen.getByTestId('sell-sheet')).toBeInTheDocument())
  })

  it('opens the Withdraw sheet when "Withdraw" is tapped on a bank investment', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} goal={bankGoal} />)
    await waitFor(() => screen.getByText('Techcombank'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => expect(screen.getByText('Withdraw')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Withdraw'))
    await waitFor(() => expect(screen.getByTestId('sell-sheet')).toBeInTheDocument())
  })

  it('switches to the History tab when "Transaction history" is tapped on a non-fund investment', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} goal={bankGoal} />)
    await waitFor(() => screen.getByText('Techcombank'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => expect(screen.getByText('Transaction history')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Transaction history'))

    // Non-fund history has no per-investment sheet, so it falls back to the
    // goal's History tab (the tab button becomes active).
    await waitFor(() => {
      const historyTab = screen.getByRole('button', { name: 'History' })
      expect(historyTab.style.borderBottom).toContain('var(--c-navy)')
    })
  })
})

describe('GoalDetailSheet — bank maturity in Options sheet (issue #263)', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-1',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    fund_code: null,
    investment_date: '2026-01-01',
    amount_vnd: 5_000_000,
    units: null,
    unit_price: null,
    interest_rate: 6,
    expiry_date: '2030-08-15',
    notes: 'Techcombank',
    principal_withdrawn: null,
    units_withdrawn: null,
  }
  const bankGoal: GoalData = { ...mockGoal, funds: [] }

  it('shows the maturity date and time-left for a bank deposit', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} goal={bankGoal} />)
    await waitFor(() => screen.getByText('Techcombank'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))

    await waitFor(() => expect(screen.getByText('Maturity')).toBeInTheDocument())
    expect(screen.getByText('15 Aug 2030')).toBeInTheDocument()
    expect(screen.getByText('Time left')).toBeInTheDocument()
    expect(screen.getByText(/days left/)).toBeInTheDocument()
    expect(screen.getByText('6%/yr')).toBeInTheDocument()
  })
})

describe('GoalDetailSheet — gold sell uses current price (issue #251)', () => {
  // Bought 1 chỉ at 9,000,000. Current market price is 9,200,000.
  const mockGoldTx = {
    transaction_id: 'tx-gold-1',
    transaction_type: 'investment',
    asset_type: 'gold',
    fund_id: null,
    fund_name: null,
    fund_code: null,
    investment_date: '2026-01-01',
    amount_vnd: 9_000_000,
    units: 1,
    unit_price: 9_000_000,
    interest_rate: null,
    expiry_date: null,
    notes: 'PNJ Gold',
    principal_withdrawn: null,
    units_withdrawn: null,
  }
  const goldGoal: GoalData = { ...mockGoal, funds: [] }

  it('prefills the sale price with the current gold price, not the buy price', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockGoldTx] }) })
      }
      if (url.includes('gold-price')) {
        return Promise.resolve({ ok: true, json: async () => ({ price_per_chi: 9_200_000 }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    render(<GoalDetailSheet {...baseProps} goal={goldGoal} />)
    await waitFor(() => screen.getByText('PNJ Gold'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => expect(screen.getByText('Sell')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Sell'))

    const priceInput = await screen.findByTestId('sell-gold-price-input')
    // Must be the live market price (9.200.000), not the 9.000.000 buy price.
    await waitFor(() => expect((priceInput as HTMLInputElement).value).toBe('9.200.000'))
  })
})

describe('GoalDetailSheet — singular month wording (issue #262)', () => {
  // 1,000,000₫ left to reach the target, no deadline.
  const nearGoal: GoalData = { ...mockGoal, targetAmount: 10_000_000, currentValue: 9_000_000, targetDate: null, funds: [] }

  it('says "In 1 month" (not "1 months") when the projection is a single month', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )

    render(<GoalDetailSheet {...baseProps} goal={nearGoal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))

    // Contributing the full remaining amount finishes in exactly one month.
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')

    await waitFor(() => expect(screen.getByText('In 1 month')).toBeInTheDocument())
    expect(screen.queryByText('In 1 months')).not.toBeInTheDocument()
  })

  it('shows a gold holding in chỉ, with the source and age of its price', async () => {
    const oneUnitGold = {
      transaction_id: 'tx-gold-1',
      transaction_type: 'investment',
      asset_type: 'gold',
      fund_id: null,
      fund_name: null,
      fund_code: null,
      investment_date: '2026-01-01',
      amount_vnd: 9_000_000,
      units: 1,
      unit_price: 9_000_000,
      interest_rate: null,
      expiry_date: null,
      notes: 'PNJ Gold',
      principal_withdrawn: null,
      units_withdrawn: null,
    }
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [oneUnitGold] }) })
      }
      if (url.includes('gold-price')) {
        return Promise.resolve({ ok: true, json: async () => ({ price_per_chi: 9_200_000, updated_at: new Date(Date.now() - 2 * 3_600_000).toISOString() }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    const onEditHolding = vi.fn()
    render(<GoalDetailSheet {...baseProps} onEditHolding={onEditHolding} goal={nearGoal} />)
    await waitFor(() => screen.getByText('PNJ Gold'))

    expect(await screen.findByText('DOJI price · recorded 2h ago')).toBeInTheDocument()
    expect(screen.getByText('1 chỉ')).toBeInTheDocument()
    expect(screen.queryByText(/units?$/)).not.toBeInTheDocument()

    // Its menu opens the edit form of the transaction behind it (#858).
    fireEvent.click(screen.getByText('PNJ Gold'))
    fireEvent.click(await screen.findByText('Edit'))
    await waitFor(() => expect(onEditHolding).toHaveBeenCalledWith({ transactionIds: ['tx-gold-1'] }))
  })
})

describe('GoalDetailSheet — progress credit note (decoupled progress vs net worth)', () => {
  // Net worth held = 90.9M (after a 31M off-progress withdrawal); the bar still
  // counts the 31M, so progressValue = 121.9M against a 120M target → 100%.
  const creditedGoal: GoalData = {
    ...mockGoal,
    funds: [],
    currentValue: 90_900_000,
    progressValue: 121_900_000,
    targetAmount: 120_000_000,
    progressPercentage: 100,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
  })

  it('keeps net worth as the big number but runs the bar fraction off progressValue so it matches the bar', () => {
    render(<GoalDetailSheet {...baseProps} goal={creditedGoal} />)
    // Big "current value" stays net worth.
    expect(screen.getByText('90.900.000 ₫')).toBeInTheDocument()
    // Fraction next to the bar uses progressValue (matches the 100% bar), not net worth.
    expect(screen.getByText(/121\.9M ₫ \/ 120\.0M ₫ target/)).toBeInTheDocument()
    expect(screen.queryByText(/90\.9M ₫ \/ 120\.0M ₫ target/)).not.toBeInTheDocument()
  })

  it('explains the gap with a reconciling caption naming the credited amount', () => {
    render(<GoalDetailSheet {...baseProps} goal={creditedGoal} />)
    expect(screen.getByTestId('progress-credit-note')).toHaveTextContent('31.0M ₫')
  })

  it('omits the caption and keeps the fraction on net worth when progress equals net worth', () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...creditedGoal, progressValue: 90_900_000, progressPercentage: 76 }} />)
    expect(screen.queryByTestId('progress-credit-note')).not.toBeInTheDocument()
    expect(screen.getByText(/90\.9M ₫ \/ 120\.0M ₫ target/)).toBeInTheDocument()
  })

  it('explains the shortfall in the Calculator tab (net worth based) while the bar reads complete', async () => {
    render(<GoalDetailSheet {...baseProps} goal={creditedGoal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')
    await waitFor(() => expect(screen.getByTestId('progress-gather-note')).toHaveTextContent('31.0M ₫'))
  })

  it('omits the calculator gather note when progress equals net worth', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...creditedGoal, progressValue: 90_900_000, progressPercentage: 76 }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')
    await waitFor(() => expect(screen.getByText('Still needed today')).toBeInTheDocument())
    expect(screen.queryByTestId('progress-gather-note')).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — refreshKey triggers refetch', () => {
  it('refetches /investment-transactions when refreshKey changes', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/v1/investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    global.fetch = fetchMock

    const { rerender } = render(<GoalDetailSheet {...baseProps} refreshKey={0} />)
    await waitFor(() =>
      expect(
        (fetchMock.mock.calls as Array<[string]>).filter(
          ([url]) => url.includes('/api/v1/investment-transactions?goal_id=goal-1')
        ).length
      ).toBe(1)
    )

    rerender(<GoalDetailSheet {...baseProps} refreshKey={1} />)
    await waitFor(() =>
      expect(
        (fetchMock.mock.calls as Array<[string]>).filter(
          ([url]) => url.includes('/api/v1/investment-transactions?goal_id=goal-1')
        ).length
      ).toBeGreaterThanOrEqual(2)
    )
  })

  it('shows a tx again on refetch even if it was previously unassigned in the same session', async () => {
    // Regression: the unassign flow appends the tx id to a local
    // unassignedIds[] to hide the row optimistically. If the user then
    // re-assigns the same tx (from Unallocated → goal A), the API
    // response includes it but the optimistic filter still hides it.
    // The refetch must clear unassignedIds so the new server response
    // is the source of truth.
    let assigned = true
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/investment-transactions') && (!init || init.method === undefined || init.method === 'GET')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ transactions: assigned ? [mockTx] : [] }),
        })
      }
      if (url.includes('/api/v1/fund-investments?fund_id=')) {
        return Promise.resolve({ ok: true, json: async () => [{ id: 'fi-1' }] })
      }
      if (url.includes('/api/v1/fund-investments/assign')) {
        // Simulate that the unassign succeeded: the next GET will omit the tx
        assigned = false
        return Promise.resolve({ ok: true, json: async () => ({ moved: 1 }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    global.fetch = fetchMock

    const { rerender } = render(<GoalDetailSheet {...baseProps} refreshKey={0} />)
    await waitFor(() => screen.getByText('VNINDEX ETF'))

    // 1) Unassign the tx
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => screen.getAllByText(/unassign from goal/i).length > 0)
    await userEvent.click(screen.getAllByText(/unassign from goal/i)[0])
    await waitFor(() => screen.getByText(/unassign from goal\?/i))
    await userEvent.click(screen.getByRole('button', { name: /^unassign$/i }))

    // 2) Row vanishes optimistically — unassignedIds contains the tx
    await waitFor(() => expect(screen.queryByText('VNINDEX ETF')).not.toBeInTheDocument())

    // 3) User re-assigns elsewhere; the server now returns the tx again.
    // A dashboard refresh (refreshKey bump) must clear unassignedIds so the
    // re-assigned tx becomes visible without a hard reload.
    assigned = true
    rerender(<GoalDetailSheet {...baseProps} refreshKey={1} />)

    await waitFor(() => expect(screen.getByText('VNINDEX ETF')).toBeInTheDocument(), { timeout: 3_000 })
  })
})

// A recurring saving has no investment_transactions row — the goal-detail load
// merges the API's synthesized `recurring:<id>:<date>` rows into the same list.
// They are real value in the goal, but nothing about them can be withdrawn,
// sold, unassigned or renewed: posting that synthetic id is the 400 in #640.
describe('GoalDetailSheet — recurring contributions are not holdings (#640)', () => {
  const recurringRow = {
    ...mockTx,
    transaction_id: 'recurring:saving-1:2026-08-01',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    investment_date: '2026-08-01',
    amount_vnd: 5_000_000,
    units: null,
    unit_price: null,
    notes: 'PVComBank',
    is_recurring: true,
  }
  const bankTx = {
    ...mockTx,
    transaction_id: 'tx-bank',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    amount_vnd: 20_000_000,
    units: null,
    unit_price: null,
    interest_rate: 0,
    notes: 'Real deposit',
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('recurring-contributions')) {
        return Promise.resolve({ ok: true, json: async () => ({ contributions: [recurringRow] }) })
      }
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [bankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('shows the contribution but offers no Options menu for it', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, funds: [] }} />)

    await waitFor(() => expect(screen.getByText('PVComBank')).toBeInTheDocument())
    // Labelled for what it is, so the missing menu reads as intent, not a gap.
    expect(screen.getByText('Recurring')).toBeInTheDocument()
    // Exactly one row is actionable: the real deposit.
    expect(screen.getByText('Real deposit')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Options$/ })).toHaveLength(1)
  })
})

// #656: the credited tranche's "Merged from <A>" line used to die with the
// successor's first renewal — the tranche is deleted and the anchor's
// deposit_group_id is cleared, so the book stops rendering as a book and the
// top-up strip that hosted the label is gone. The marker now rides onto the
// renewal snapshot, and the History tab is where it gets said.
describe('GoalDetailSheet — merge provenance on a renewed row (#656)', () => {
  const snapshot = {
    transaction_id: 'snap-1',
    transaction_type: 'investment',
    asset_type: 'bank',
    investment_date: '2026-08-01',
    amount_vnd: 8_300_000,
    notes: 'VCB 6-month book',
    renewed_from_transaction_id: 'book-1',
    merged_from_book_id: 'book-a',
    interest_rate: 5,
    expiry_date: null,
    units: null,
    unit_price: null,
    principal_withdrawn: null,
    units_withdrawn: null,
  }
  // The source book, named but dissolved — it is what useGoalDetailData backfills
  // so the label has something to say.
  const sourceBook = {
    ...snapshot,
    transaction_id: 'book-a',
    notes: 'PVcomBank A',
    renewed_from_transaction_id: null,
    merged_from_book_id: null,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('ids=')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [sourceBook] }) })
      }
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [snapshot] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('names the book that paid for a renewal snapshot', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, funds: [] }} />)

    await userEvent.click(await screen.findByRole('button', { name: /history/i }))
    const row = await screen.findByTestId('history-renewed-row')
    expect(row).toHaveTextContent('Merged from PVcomBank A')
    // The row still reads as the renewal it is; the provenance is added to it,
    // not substituted for it.
    expect(row).toHaveTextContent('Renewed')
  })

  it('says nothing on a renewal no book paid for', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({
          transactions: [{ ...snapshot, merged_from_book_id: null }],
        }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, funds: [] }} />)

    await userEvent.click(await screen.findByRole('button', { name: /history/i }))
    const row = await screen.findByTestId('history-renewed-row')
    expect(row).not.toHaveTextContent(/Merged from/)
  })

  // The common case, and the one the off-page fixture above hides: a recent merge
  // leaves the source among the goal's own rows. useGoalDetailData deliberately
  // keeps those OUT of bookNames — `nameOnly` skips ids already `present` — so a
  // lookup that reads bookNames alone falls back to the anonymous wording for
  // exactly the merges most likely to be on screen. buildInvRows already merges
  // on-page notes over the map for the same reason.
  it('names an on-page source from the rows already loaded', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({
          transactions: [snapshot, sourceBook],
        }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, funds: [] }} />)

    await userEvent.click(await screen.findByRole('button', { name: /history/i }))
    const row = await screen.findByTestId('history-renewed-row')
    expect(row).toHaveTextContent('Merged from PVcomBank A')
  })
})

// Guard for #688. A full-screen sheet with no dialog semantics at all: nothing
// announced it as a modal, Escape did nothing, and focus stayed on the goal card
// behind it, so Tab walked the dashboard underneath.
describe('GoalDetailSheet — dialog contract (#688)', () => {
  it('is a modal dialog named by the goal heading it already shows', async () => {
    render(<GoalDetailSheet {...baseProps} />)

    const dialog = await screen.findByRole('dialog', { name: mockGoal.goalName })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  it('closes on Escape', async () => {
    const onClose = vi.fn()
    render(<GoalDetailSheet {...baseProps} onClose={onClose} />)
    await screen.findByRole('dialog')

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('moves focus into the sheet and keeps Tab inside it', async () => {
    render(<GoalDetailSheet {...baseProps} />)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toContainElement(document.activeElement as HTMLElement)

    const focusables = dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')
    focusables[focusables.length - 1].focus()
    await userEvent.tab()

    expect(dialog).toContainElement(document.activeElement as HTMLElement)
  })
})

// Mobile counterpart of the desktop wiring: the preview's baseline is the bar's
// numerator (progressValue), not net worth.
describe('GoalDetailSheet — the withdraw preview starts from the goal bar, not net worth', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-credited',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    fund_code: null,
    investment_date: '2026-01-01',
    amount_vnd: 86_000_000,
    units: null,
    unit_price: null,
    interest_rate: 6,
    expiry_date: null,
    notes: 'Techcombank',
    principal_withdrawn: null,
    units_withdrawn: null,
  }
  const creditedGoal: GoalData = {
    ...mockGoal, funds: [], targetAmount: 100_000_000,
    currentValue: 86_000_000, progressValue: 100_000_000, progressPercentage: 100,
  }

  it('previews the progress the goal header shows', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) =>
      url.includes('investment-transactions')
        ? Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
        : Promise.resolve({ ok: true, json: async () => ({}) }))

    render(<GoalDetailSheet {...baseProps} goal={creditedGoal} />)
    await waitFor(() => screen.getByText('Techcombank'))
    await userEvent.click(screen.getByRole('button', { name: /^Options$/ }))
    await waitFor(() => expect(screen.getByText('Withdraw')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Withdraw'))

    const control = await screen.findByTestId('affects-progress-control')
    expect(control).toHaveTextContent('100%')
    expect(control).not.toHaveTextContent('86%')
  })
})

// The purchasing-power card sits with the progress bar, not behind the
// calculator tab. It was in that tab first and the answer to "how much do I
// really need" turned out to be invisible: the tab is where a user goes to
// PLAY with a monthly amount, on purpose, whereas this is something they have
// to see without going looking for it. So the assertion that matters is that it
// renders with NO tab interaction at all.
describe('GoalDetailSheet — purchasing power', () => {
  // Far enough out that the horizon stays open as the calendar moves, and
  // derived from the BUSINESS month so a UTC runner agrees with Vietnam.
  const futureYm = `${businessYearMonth().year + 5}-06`

  it('shows the inflation outlook without opening any tab', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, targetDate: futureYm }} />)
    expect(await screen.findByTestId('inflation-outlook')).toBeInTheDocument()
    // The full card, not a teaser: both directions and the scenario band.
    expect(screen.getByTestId('inflation-target-future')).toBeInTheDocument()
    expect(screen.getByTestId('inflation-savings-today')).toBeInTheDocument()
    expect(screen.getAllByTestId(/^inflation-scenario-/)).toHaveLength(3)
  })

  it('falls back to the horizon ladder when the goal has no deadline', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, targetDate: null }} />)
    // Most goals never get a target month. Silence there read as "the feature
    // isn't here" rather than "you haven't told me when", so the card drops to a
    // ladder of horizons instead of inventing a date.
    expect(await screen.findByTestId('inflation-outlook')).toBeInTheDocument()
    expect(screen.getByTestId('inflation-ladder-10')).toBeInTheDocument()
    expect(screen.getByTestId('inflation-set-deadline')).toBeInTheDocument()
    expect(screen.queryByTestId('inflation-target-future')).toBeNull()
  })

  it('stays silent for a goal with no target amount at all', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, targetAmount: null, targetDate: null }} />)
    // Wait for the surface to be past its load before asserting an ABSENCE.
    await screen.findByRole('button', { name: 'Forecast' })
    expect(screen.queryByTestId('inflation-outlook')).toBeNull()
  })


  it('nets the deposit rate against inflation for a goal held in term deposits', async () => {
    // The wiring that matters: the holding rows this surface builds must carry
    // interestRate through to the card, or the line silently never appears.
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [{
          ...mockTx, transaction_id: 'bank-1', asset_type: 'bank', fund_id: null,
          fund_name: null, notes: 'NCB', units: null, unit_price: null,
          amount_vnd: 240_000_000, interest_rate: 5.6,
        }] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, targetDate: null, funds: [] }} />)
    const line = await screen.findByTestId('inflation-real-return')
    expect(line).toHaveAttribute('data-sign', 'positive')
    // …and the standing-still line is gone, because this money is not standing still.
    expect(screen.queryByTestId('inflation-year-loss')).toBeNull()
  })

  it('does not repeat itself inside the calculator tab', async () => {
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, targetDate: futureYm }} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Forecast' }))
    expect(screen.getAllByTestId('inflation-outlook')).toHaveLength(1)
  })
})

describe('GoalDetailSheet — the Min button (#816)', () => {
  it('goal-minimum-rounds-up: paying exactly the minimum reaches the goal on time', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
    // 42,639,014₫ short over 12 months = 3,553,251.17₫ a month. Rounded to the
    // nearest đồng that is 2₫ short of the target, i.e. a 13th month.
    const { year, month } = businessYearMonth()
    const goal: GoalData = {
      ...mockGoal, targetAmount: 60_000_000, currentValue: 17_360_986,
      targetDate: `${year + 1}-${String(month).padStart(2, '0')}`, funds: [],
    }
    render(<GoalDetailSheet {...baseProps} goal={goal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.click(screen.getByRole('button', { name: 'Min' }))

    expect(screen.getByPlaceholderText('0')).toHaveValue('3.554.000')
    expect(await screen.findByText(/In 12 months/)).toBeInTheDocument()
    expect(screen.queryByText(/late/)).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — a deadline that has passed (#825)', () => {
  it('goal-deadline-in-past: marks an unreached goal overdue and stops claiming a month is left', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
    const overdue: GoalData = { ...mockGoal, targetDate: '2020-01', funds: [] }
    const { rerender } = render(<GoalDetailSheet {...baseProps} goal={overdue} />)
    expect(screen.getByTestId('goal-overdue-badge')).toHaveTextContent('Overdue')

    // The calculator's floor of one month is arithmetic, not time remaining.
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')
    expect(screen.getByText('Months left').nextSibling).toHaveTextContent('0')
    expect(screen.queryByText(/early/)).not.toBeInTheDocument()

    // Reached, or due this month: not overdue.
    rerender(<GoalDetailSheet {...baseProps} goal={{ ...overdue, progressPercentage: 100 }} />)
    expect(screen.queryByTestId('goal-overdue-badge')).not.toBeInTheDocument()
    const { year, month } = businessYearMonth()
    rerender(<GoalDetailSheet {...baseProps} goal={{ ...overdue, targetDate: `${year}-${String(month).padStart(2, '0')}` }} />)
    expect(screen.queryByTestId('goal-overdue-badge')).not.toBeInTheDocument()
  })
})

describe('GoalDetailSheet — a return that rounds to zero (#833)', () => {
  it('zero-percent-has-no-sign: reads 0.00% in a neutral colour', () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
    render(<GoalDetailSheet {...baseProps} goal={{ ...mockGoal, funds: [], profitLoss: -90, profitLossPercentage: -0.001 }} />)
    expect(screen.getByText('0.00%')).toHaveStyle({ color: 'var(--c-muted)' })
  })
})
