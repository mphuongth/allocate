import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DesktopGoalDetail from '../DesktopGoalDetail'
import { DeleteGoalConfirmSheet } from '../goalDetailDialogs'
import type { GoalData } from '@/features/dashboard/contracts'
import { addMonths, businessYearMonth, todayIso } from '@/lib/dates'

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastErrorMock, success: vi.fn() } }))
// The desktop sell/withdraw flow now renders the shared SellWithdrawSheet, which
// reads useLocale() — provide the same intl mock its own tests use (#467).
const { localeRef } = vi.hoisted(() => ({ localeRef: { current: 'en' } }))
vi.mock('next-intl', () => ({ useLocale: () => localeRef.current, useTranslations: () => (key: string) => key }))

const mockGoal: GoalData = {
  goalId: 'goal-1',
  goalName: 'House Fund',
  targetAmount: 500_000_000,
  targetDate: null,
  currentValue: 9_000_000,
  totalInvested: 9_000_000,
  profitLoss: 0,
  profitLossPercentage: 0,
  progressPercentage: 1.8,
  transactionCount: 1,
  funds: [],
}

const baseProps = {
  goal: mockGoal,
  locale: 'en',
  onClose: vi.fn(),
  onDataChanged: vi.fn(),
}

describe('DesktopGoalDetail — add-to-goal CTA', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
  })

  it('renders an "Add to this goal" CTA and calls onAddToGoal when clicked', async () => {
    const onAddToGoal = vi.fn()
    render(<DesktopGoalDetail {...baseProps} onAddToGoal={onAddToGoal} />)

    await userEvent.click(await screen.findByTestId('goal-add-to-goal'))
    expect(onAddToGoal).toHaveBeenCalledTimes(1)
  })

  it('withholds the CTA on a finished goal (#650)', async () => {
    // A completed goal is absent from the add-transaction sheet's own goal list
    // and the server refuses money into one, so the button could only 409.
    render(<DesktopGoalDetail
      {...baseProps}
      goal={{ ...mockGoal, completedAt: '2026-08-13T02:00:00Z', completionValue: 121_900_000, completionPercentage: 100 }}
      onAddToGoal={vi.fn()}
    />)
    expect(screen.queryByTestId('goal-add-to-goal')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — recurring saving from the goal (#913)', () => {
  it('opens the form for this goal and keeps the panel open after saving', async () => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ transactions: [] }) })) as unknown as typeof fetch
    const onDataChanged = vi.fn()
    const onRenewed = vi.fn()
    const { rerender } = render(<DesktopGoalDetail {...baseProps} onDataChanged={onDataChanged} onRenewed={onRenewed} />)

    await userEvent.click(screen.getByTestId('goal-add-recurring'))
    expect(screen.getByTestId('rs-goal')).toHaveDisplayValue('House Fund')
    await userEvent.type(screen.getByTestId('rs-amount'), '5000000')
    await userEvent.click(screen.getByTestId('rs-save'))
    await waitFor(() => expect(onRenewed).toHaveBeenCalledTimes(1))
    expect(onDataChanged).not.toHaveBeenCalled()

    rerender(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, completedAt: '2026-08-13T02:00:00Z', completionValue: 1, completionPercentage: 100 }} />)
    expect(screen.queryByTestId('goal-add-recurring')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — delete failure feedback', () => {
  beforeEach(() => {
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
  })

  it('shows an error toast and keeps the goal (no onDataChanged) when the delete fails', async () => {
    const onDataChanged = vi.fn()
    render(<DesktopGoalDetail {...baseProps} onDataChanged={onDataChanged} />)

    await userEvent.click(screen.getByRole('button', { name: 'Goal options' }))
    await userEvent.click(await screen.findByText('Delete goal'))

    // Confirm modal
    await screen.findByText('Delete goal?')
    await userEvent.click(await screen.findByRole('button', { name: 'Delete goal' }))

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
    // A failed delete must NOT signal success.
    expect(onDataChanged).not.toHaveBeenCalled()
    // The confirm modal stays open so the user can retry.
    expect(screen.getByText('Delete goal?')).toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — investments load error vs empty', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-err', transaction_type: 'investment', asset_type: 'bank',
    fund_id: null, fund_name: null, investment_date: '2026-01-01', amount_vnd: 9_000_000,
    units: null, interest_rate: 6.5, notes: 'Techcombank', principal_withdrawn: null, units_withdrawn: null,
  }

  it('shows a retry state (not "No investments yet") when the transactions fetch fails', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })

    render(<DesktopGoalDetail {...baseProps} />)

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

    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => expect(screen.getByTestId('load-error')).toBeInTheDocument())

    await userEvent.click(screen.getByTestId('load-error-retry'))

    await waitFor(() => expect(screen.getByText('Techcombank')).toBeInTheDocument())
    expect(screen.queryByTestId('load-error')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — gold sell uses current price (issue #251)', () => {
  // Bought 1 chỉ at 9,000,000. Current market price is 9,200,000.
  const mockGoldTx = {
    transaction_id: 'tx-gold-1',
    transaction_type: 'investment',
    asset_type: 'gold',
    fund_id: null,
    fund_name: null,
    investment_date: '2026-01-01',
    amount_vnd: 9_000_000,
    units: 1,
    interest_rate: null,
    notes: 'PNJ Gold',
    principal_withdrawn: null,
    units_withdrawn: null,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockGoldTx] }) })
      }
      if (url.includes('gold-price')) {
        return Promise.resolve({ ok: true, json: async () => ({ price_per_chi: 9_200_000 }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('prefills the sale price with the current gold price, not the buy price', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => screen.getByText('PNJ Gold'))

    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await waitFor(() => expect(screen.getByText('Sell')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Sell'))

    const priceInput = await screen.findByTestId('sell-gold-price-input')
    // Must be the live market price (9.200.000), not the 9.000.000 buy price.
    await waitFor(() => expect((priceInput as HTMLInputElement).value).toBe('9.200.000'))
  })
})

describe('DesktopGoalDetail — bank withdrawal links to the goal (issue #261)', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-1',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    parent_transaction_id: null,
    investment_date: '2026-01-01',
    amount_vnd: 10_000_000,
    units: null,
    interest_rate: 6,
    notes: 'Techcombank',
    principal_withdrawn: null,
    units_withdrawn: null,
  }

  let postBody: Record<string, unknown> | null

  beforeEach(() => {
    postBody = null
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('investment-transactions') && init?.method === 'POST') {
        postBody = JSON.parse(String(init.body))
        return Promise.resolve({ ok: true, json: async () => ({}) })
      }
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('posts the withdrawal with the goal_id so it is no longer shown at full value', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => screen.getByText('Techcombank'))

    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await waitFor(() => expect(screen.getByText('Withdraw')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Withdraw'))

    // Fill the full balance, then confirm the withdrawal.
    await userEvent.click(await screen.findByTestId('sell-all-btn'))
    await userEvent.type(screen.getByTestId('sell-interest-input'), '0')
    await userEvent.click(screen.getByTestId('sell-confirm-btn'))
    await userEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => expect(postBody).not.toBeNull())
    expect(postBody!.transaction_type).toBe('withdrawal')
    expect(postBody!.parent_transaction_id).toBe('tx-bank-1')
    expect(postBody!.goal_id).toBe('goal-1')
    // Count-toward-progress defaults ON.
    expect(postBody!.affects_progress).toBe(true)
  })

  it('posts affects_progress=false when the progress toggle is switched off', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => screen.getByText('Techcombank'))

    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await waitFor(() => expect(screen.getByText('Withdraw')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Withdraw'))

    // Switch off "Count toward goal progress", then withdraw the full balance.
    await userEvent.click(await screen.findByTestId('affects-progress-switch'))
    await userEvent.click(await screen.findByTestId('sell-all-btn'))
    await userEvent.type(screen.getByTestId('sell-interest-input'), '0')
    await userEvent.click(screen.getByTestId('sell-confirm-btn'))
    await userEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => expect(postBody).not.toBeNull())
    expect(postBody!.affects_progress).toBe(false)
  })
})

describe('DesktopGoalDetail — History date matches Recent activity (issue #300)', () => {
  const mockTx = {
    transaction_id: 'tx-1',
    transaction_type: 'investment',
    asset_type: 'gold',
    fund_id: null,
    fund_name: null,
    investment_date: '2026-01-01',
    amount_vnd: 9_000_000,
    units: 1,
    interest_rate: null,
    notes: 'PNJ Gold',
    principal_withdrawn: null,
    units_withdrawn: null,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockTx] }) })
      }
      if (url.includes('gold-price')) {
        return Promise.resolve({ ok: true, json: async () => ({ price_per_chi: 9_200_000 }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('renders the History row date in the same "01 Jan 2026" format as the Recent activity card', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => screen.getByText('PNJ Gold'))

    await userEvent.click(screen.getByRole('button', { name: 'History' }))

    // Must match fmtTxDate (day: 2-digit, month: short, year: numeric — en-GB),
    // not the browser-default "1/1/2026" the History tab used to print. The raw
    // `new Date('2026-01-01')` also parsed as UTC midnight, shifting the day in
    // negative-offset timezones — fmtTxDate pins it to local midnight.
    await waitFor(() => expect(screen.getByText(/01 Jan 2026$/)).toBeInTheDocument())
    expect(screen.queryByText('1/1/2026')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — held settlement reads neutrally in History', () => {
  // A parked ("Để dành gộp") settlement is a withdrawal whose cash is still held for
  // a merge. In History it must carry the neutral "For merge" pill, not render as a
  // red "−" withdrawal. Locks that the History tab calls txKind at render time.
  const heldTx = {
    transaction_id: 'tx-held-1',
    transaction_type: 'withdrawal',
    held_for_merge: true,
    consumed_by_inv_id: null,
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    parent_transaction_id: 'src-1',
    investment_date: '2026-06-01',
    amount_vnd: 10_000_000,
    interest_rate: null,
    notes: 'Parked deposit',
    principal_withdrawn: 10_000_000,
    units_withdrawn: null,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [heldTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('shows the neutral "For merge" pill in the History tab', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await userEvent.click(await screen.findByRole('button', { name: 'History' }))
    // The pill renders ONLY for kind held/consumed — its presence proves txKind ran
    // and the row did not fall through to the red withdrawal branch.
    expect(await screen.findByText('For merge')).toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — bank maturity in Options modal (issue #263)', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-1',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    parent_transaction_id: null,
    investment_date: '2026-01-01',
    amount_vnd: 10_000_000,
    units: null,
    interest_rate: 6,
    expiry_date: '2030-08-15',
    notes: 'Techcombank',
    principal_withdrawn: null,
    units_withdrawn: null,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('shows the maturity date and time-left for a bank deposit', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => screen.getByText('Techcombank'))

    await userEvent.click(screen.getByRole('button', { name: 'Options' }))

    // Bank info strip: interest rate + maturity date + time left.
    await waitFor(() => expect(screen.getByText('Maturity')).toBeInTheDocument())
    expect(screen.getByText('15 Aug 2030')).toBeInTheDocument()
    expect(screen.getByText('Time left')).toBeInTheDocument()
    expect(screen.getByText(/days left/)).toBeInTheDocument()
    expect(screen.getByText('6%/yr')).toBeInTheDocument()
  })

  it('does not show a maturity row when the deposit has no expiry', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [{ ...mockBankTx, expiry_date: null }] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    render(<DesktopGoalDetail {...baseProps} />)
    await waitFor(() => screen.getByText('Techcombank'))
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))

    await waitFor(() => expect(screen.getByText('6%/yr')).toBeInTheDocument())
    expect(screen.queryByText('Maturity')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — progress credit note (decoupled progress vs net worth)', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
  })

  const creditedGoal: GoalData = {
    ...mockGoal,
    currentValue: 90_900_000,
    progressValue: 121_900_000,
    targetAmount: 120_000_000,
    progressPercentage: 100,
  }

  it('shows a reconciling caption when the bar (progressValue) exceeds net worth', () => {
    render(<DesktopGoalDetail {...baseProps} goal={creditedGoal} />)
    expect(screen.getByTestId('progress-credit-note')).toHaveTextContent('31.0M ₫')
  })

  it('omits the caption when there is no off-progress withdrawal credited', () => {
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, progressValue: mockGoal.currentValue }} />)
    expect(screen.queryByTestId('progress-credit-note')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — calculator reconciles its shortfall against net worth', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
  })

  // Bar reads complete (progressValue ≥ target) but the calculator runs off net
  // worth, so "Still needed" stays > 0. A note explains the gap.
  const creditedGoal: GoalData = {
    ...mockGoal,
    currentValue: 90_900_000,
    progressValue: 121_900_000,
    targetAmount: 120_000_000,
    progressPercentage: 100,
  }

  it('explains why the calculator shows a shortfall while the bar reads complete', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={creditedGoal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')
    await waitFor(() => expect(screen.getByTestId('progress-gather-note')).toHaveTextContent('31.0M ₫'))
  })

  it('omits the gather note when progress equals net worth', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={{ ...creditedGoal, progressValue: 90_900_000, progressPercentage: 76 }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')
    await waitFor(() => expect(screen.getByText('Still needed today')).toBeInTheDocument())
    expect(screen.queryByTestId('progress-gather-note')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — calculator in current or future prices (#854)', () => {
  it('goal-today-or-future-price', async () => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ transactions: [] }) })) as unknown as typeof fetch
    // 60M due in a year: 62.4M at the default 4%.
    const goal = { ...mockGoal, currentValue: 0, targetAmount: 60_000_000, targetDate: addMonths(todayIso(), 12).slice(0, 7) }
    render(<DesktopGoalDetail {...baseProps} goal={goal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    const amount = screen.getByPlaceholderText('0')
    const min = screen.getByRole('button', { name: 'Min' })

    expect(screen.getByRole('radio', { name: /Today's prices/ })).toBeChecked()
    await userEvent.click(min)
    expect(amount).toHaveValue('5.000.000')

    await userEvent.click(screen.getByRole('radio', { name: /Future prices.*62\.4M/ }))
    await userEvent.click(min)
    expect(amount).toHaveValue('5.200.000')
    // Paying that minimum lands on the deadline, and the goal itself is unchanged.
    expect(screen.getByText('In 12 months · on time')).toBeInTheDocument()
    expect(screen.getByText(/^Target 60/)).toBeInTheDocument()
  })

  it('offers no choice without a deadline: there is no future price to use', async () => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ transactions: [] }) })) as unknown as typeof fetch
    render(<DesktopGoalDetail {...baseProps} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — singular month wording (issue #262)', () => {
  // 1,000,000₫ left to reach the target.
  const nearGoal: GoalData = { ...mockGoal, targetAmount: 10_000_000, currentValue: 9_000_000, targetDate: null }

  // Format a YYYY-MM string `n` months from today. Built from the first of the
  // month: setMonth on today's date overflows when the day doesn't exist in the
  // target month, so run on the 31st this returned n+1 months and the test failed
  // with "2 months early" — the comment claiming determinism was the bug.
  function monthsFromNow(n: number): string {
    const d = new Date()
    const t = new Date(d.getFullYear(), d.getMonth() + n, 1)
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
  })

  it('says "In 1 month" (not "1 months") when the projection is a single month', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={nearGoal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))

    // Contributing the full remaining amount finishes in exactly one month.
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')

    await waitFor(() => expect(screen.getByText('In 1 month')).toBeInTheDocument())
    expect(screen.queryByText('In 1 months')).not.toBeInTheDocument()
  })

  it('says "1 month early" (not "1 months early") when finishing one month ahead', async () => {
    // Deadline two months out; finishing in one month is one month early.
    render(<DesktopGoalDetail {...baseProps} goal={{ ...nearGoal, targetDate: monthsFromNow(2) }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.type(screen.getByPlaceholderText('0'), '1000000')

    await waitFor(() => expect(screen.getByText(/1 month early/)).toBeInTheDocument())
    expect(screen.queryByText(/months early/)).not.toBeInTheDocument()
  })

  it('shows a gold holding in chỉ, with the source and age of its price', async () => {
    const oneUnitGold = {
      transaction_id: 'tx-gold-1',
      transaction_type: 'investment',
      asset_type: 'gold',
      fund_id: null,
      fund_name: null,
      investment_date: '2026-01-01',
      amount_vnd: 9_000_000,
      units: 1,
      interest_rate: null,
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
    render(<DesktopGoalDetail {...baseProps} onEditHolding={onEditHolding} />)
    await waitFor(() => screen.getByText('PNJ Gold'))

    expect(await screen.findByText('DOJI price · recorded 2h ago')).toBeInTheDocument()
    expect(screen.getByText('1 chỉ')).toBeInTheDocument()
    expect(screen.queryByText(/units?$/)).not.toBeInTheDocument()

    // Its menu opens the edit form of the transaction behind it (#858).
    fireEvent.click(screen.getByLabelText('Options'))
    fireEvent.click(await screen.findByText('Edit'))
    await waitFor(() => expect(onEditHolding).toHaveBeenCalledWith({ transactionIds: ['tx-gold-1'] }))
  })

  it('shows "1 month" (not "1 months") on the edit-sheet target badge', async () => {
    const { container } = render(<DesktopGoalDetail {...baseProps} goal={nearGoal} />)

    await userEvent.click(screen.getByRole('button', { name: 'Goal options' }))
    await waitFor(() => expect(screen.getByText('Edit goal')).toBeInTheDocument())
    await userEvent.click(screen.getByText('Edit goal'))

    // A deadline one month out makes the target badge read "1 month".
    const dateInput = await waitFor(() => {
      const el = container.querySelector('input[type="month"]')
      if (!el) throw new Error('date input not mounted yet')
      return el as HTMLInputElement
    })
    fireEvent.change(dateInput, { target: { value: monthsFromNow(1) } })

    await waitFor(() => expect(screen.getByText('1 month')).toBeInTheDocument())
    expect(screen.queryByText('1 months')).not.toBeInTheDocument()
  })
})

// Desktop half of #640 — same rule as the mobile sheet: a synthesized recurring
// contribution is value in the goal, not a transaction, so it carries no
// withdraw / sell / unassign / renew menu.
describe('DesktopGoalDetail — recurring contributions are not holdings (#640)', () => {
  const recurringRow = {
    transaction_id: 'recurring:saving-1:2026-08-01',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    parent_transaction_id: null,
    investment_date: '2026-08-01',
    amount_vnd: 5_000_000,
    units: null,
    interest_rate: null,
    expiry_date: null,
    notes: 'PVComBank',
    principal_withdrawn: null,
    units_withdrawn: null,
    is_recurring: true,
  }
  const bankTx = { ...recurringRow, transaction_id: 'tx-bank', amount_vnd: 20_000_000, interest_rate: 0, notes: 'Real deposit', is_recurring: false }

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
    render(<DesktopGoalDetail {...baseProps} />)

    await waitFor(() => expect(screen.getByText('PVComBank')).toBeInTheDocument())
    expect(screen.getByText('Recurring')).toBeInTheDocument()
    expect(screen.getByText('Real deposit')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Options$/ })).toHaveLength(1)
  })
})

// The goal bar runs off progressValue — currentValue with every
// affects_progress=false withdrawal added back. The withdraw sheet's progress
// preview was handed currentValue instead, so a goal reading 100% on the card
// opened its withdraw preview at 86%: the same bar, two numbers.
describe('DesktopGoalDetail — the withdraw preview starts from the goal bar, not net worth', () => {
  const mockBankTx = {
    transaction_id: 'tx-bank-1',
    transaction_type: 'investment',
    asset_type: 'bank',
    fund_id: null,
    fund_name: null,
    parent_transaction_id: null,
    investment_date: '2026-01-01',
    amount_vnd: 86_000_000,
    units: null,
    interest_rate: 6,
    notes: 'Techcombank',
    principal_withdrawn: null,
    units_withdrawn: null,
  }
  // 14M already withdrawn but still credited: the bar is full, net worth is 86%.
  const creditedGoal: GoalData = {
    ...mockGoal, funds: [], targetAmount: 100_000_000,
    currentValue: 86_000_000, progressValue: 100_000_000, progressPercentage: 100,
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) =>
      url.includes('investment-transactions')
        ? Promise.resolve({ ok: true, json: async () => ({ transactions: [mockBankTx] }) })
        : Promise.resolve({ ok: true, json: async () => ({}) }))
  })

  it('previews the progress the card shows', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={creditedGoal} />)
    await waitFor(() => screen.getByText('Techcombank'))

    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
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
describe('DesktopGoalDetail — purchasing power', () => {
  // Far enough out that the horizon stays open as the calendar moves, and
  // derived from the BUSINESS month so a UTC runner agrees with Vietnam.
  const futureYm = `${businessYearMonth().year + 5}-06`

  it('shows the inflation outlook without opening any tab', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, targetDate: futureYm }} />)
    expect(await screen.findByTestId('inflation-outlook')).toBeInTheDocument()
    // The full card, not a teaser: both directions and the scenario band.
    expect(screen.getByTestId('inflation-target-future')).toBeInTheDocument()
    expect(screen.getByTestId('inflation-savings-today')).toBeInTheDocument()
    expect(screen.getAllByTestId(/^inflation-scenario-/)).toHaveLength(3)
  })

  it('falls back to the horizon ladder when the goal has no deadline', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, targetDate: null }} />)
    // Most goals never get a target month. Silence there read as "the feature
    // isn't here" rather than "you haven't told me when", so the card drops to a
    // ladder of horizons instead of inventing a date.
    expect(await screen.findByTestId('inflation-outlook')).toBeInTheDocument()
    expect(screen.getByTestId('inflation-ladder-10')).toBeInTheDocument()
    expect(screen.getByTestId('inflation-set-deadline')).toBeInTheDocument()
    expect(screen.queryByTestId('inflation-target-future')).toBeNull()
  })

  it('stays silent for a goal with no target amount at all', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, targetAmount: null, targetDate: null }} />)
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
          transaction_id: 'bank-1', transaction_type: 'investment', asset_type: 'bank',
          fund_id: null, investment_date: '2026-01-01', amount_vnd: 240_000_000,
          units: null, unit_price: null, interest_rate: 5.6, expiry_date: null,
          notes: 'NCB', principal_withdrawn: null, units_withdrawn: null,
        }] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, targetDate: null, funds: [] }} />)
    const line = await screen.findByTestId('inflation-real-return')
    expect(line).toHaveAttribute('data-sign', 'positive')
    // …and the standing-still line is gone, because this money is not standing still.
    expect(screen.queryByTestId('inflation-year-loss')).toBeNull()
  })

  it('does not repeat itself inside the calculator tab', async () => {
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, targetDate: futureYm }} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Forecast' }))
    expect(screen.getAllByTestId('inflation-outlook')).toHaveLength(1)
  })
})

// The History tab read `fund_name`, which the transactions API never sends —
// the fund's name arrives on the `funds` embed — so every fund row read
// "Investment" / "Khoản đầu tư" with nothing saying which fund it was.
describe('DesktopGoalDetail — History names the fund', () => {
  const fundBuy = {
    transaction_id: 'tx-fund-1',
    transaction_type: 'investment',
    asset_type: 'fund',
    fund_id: 'fund-1',
    parent_transaction_id: null,
    investment_date: '2026-03-01',
    amount_vnd: 4_000_000,
    units: 150,
    interest_rate: null,
    expiry_date: null,
    notes: null,
    principal_withdrawn: null,
    units_withdrawn: null,
    funds: { id: 'fund-1', name: 'DCDS', nav: 26_000 },
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('investment-transactions')) {
        return Promise.resolve({ ok: true, json: async () => ({ transactions: [fundBuy] }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('shows the fund name on its History row', async () => {
    render(<DesktopGoalDetail {...baseProps} />)
    await userEvent.click(await screen.findByRole('button', { name: 'History' }))

    await waitFor(() => expect(screen.getByText('DCDS')).toBeInTheDocument())
    expect(screen.queryByText('Investment')).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — the Min button (#816)', () => {
  it('goal-minimum-rounds-up: paying exactly the minimum reaches the goal on time', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
    // 42,639,014₫ short over 12 months = 3,553,251.17₫ a month. Rounded to the
    // nearest đồng that is 2₫ short of the target, i.e. a 13th month.
    const { year, month } = businessYearMonth()
    const goal: GoalData = {
      ...mockGoal, targetAmount: 60_000_000, currentValue: 17_360_986,
      targetDate: `${year + 1}-${String(month).padStart(2, '0')}`,
    }
    render(<DesktopGoalDetail {...baseProps} goal={goal} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forecast' }))
    await userEvent.click(screen.getByRole('button', { name: 'Min' }))

    expect(screen.getByPlaceholderText('0')).toHaveValue('3.554.000')
    expect(await screen.findByText(/In 12 months/)).toBeInTheDocument()
    expect(screen.queryByText(/late/)).not.toBeInTheDocument()
  })
})

describe('DesktopGoalDetail — goal-deadline-in-past (#825)', () => {
  const overdue: GoalData = { ...mockGoal, targetDate: '2020-01' }
  let patches: Record<string, unknown>[]
  beforeEach(() => {
    patches = []
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') patches.push(JSON.parse(init.body as string))
      return Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) })
    })
  })

  async function openEdit() {
    const { container } = render(<DesktopGoalDetail {...baseProps} goal={overdue} />)
    await userEvent.click(screen.getByRole('button', { name: 'Goal options' }))
    await userEvent.click(await screen.findByText('Edit goal'))
    return waitFor(() => {
      const el = container.querySelector('input[type="month"]')
      if (!el) throw new Error('date input not mounted yet')
      return el as HTMLInputElement
    })
  }

  it('marks an unreached goal overdue', () => {
    render(<DesktopGoalDetail {...baseProps} goal={overdue} />)
    expect(screen.getByTestId('goal-overdue-badge')).toHaveTextContent('Overdue')
  })

  it('refuses a new deadline in the past without sending it', async () => {
    fireEvent.change(await openEdit(), { target: { value: '2020-02' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getByText("Target date can't be in the past")).toBeInTheDocument()
    expect(patches).toEqual([])
  })

  it('still renames an overdue goal whose deadline is left alone', async () => {
    await openEdit()
    const name = screen.getByDisplayValue('House Fund')
    await userEvent.clear(name)
    await userEvent.type(name, 'Renamed')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ goal_name: 'Renamed', target_date: '2020-01-01' })
  })
})

describe('DesktopGoalDetail — what deleting a goal does to its assets (#828)', () => {
  it('goal-delete-keeps-assets-copy: says the assets are kept, in both languages and on both surfaces', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
    const copy = {
      vi: 'Mục tiêu "House Fund" sẽ bị xoá vĩnh viễn. Tài sản trong mục tiêu được giữ lại và chuyển về “Chưa phân bổ”.',
      en: '"House Fund" will be permanently deleted. Its assets are kept and move to “Unallocated”.',
    }
    for (const locale of ['vi', 'en'] as const) {
      localeRef.current = locale
      const desktop = render(<DesktopGoalDetail {...baseProps} locale={locale} />)
      await userEvent.click(screen.getByRole('button', { name: /^(Goal options|Tùy chọn mục tiêu)$/ }))
      await userEvent.click(await screen.findByTestId('goal-delete-action'))
      expect(await screen.findByText(copy[locale])).toBeInTheDocument()
      expect(screen.queryByText(/liên kết đầu tư|linked investments/)).not.toBeInTheDocument()
      desktop.unmount()

      const mobile = render(
        <DeleteGoalConfirmSheet open goalName="House Fund" isDeleting={false} onCancel={vi.fn()} onConfirm={vi.fn()} />,
      )
      expect(screen.getByText(copy[locale])).toBeInTheDocument()
      mobile.unmount()
    }
    localeRef.current = 'en'
  })
})

describe('DesktopGoalDetail — a return that rounds to zero (#833)', () => {
  it('zero-percent-has-no-sign: reads 0.00% in a neutral colour', () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, json: async () => ({ transactions: [] }) }),
    )
    render(<DesktopGoalDetail {...baseProps} goal={{ ...mockGoal, funds: [], profitLoss: -90, profitLossPercentage: -0.001 }} />)
    expect(screen.getByText('0.00%')).toHaveStyle({ color: 'var(--c-muted)' })
  })
})
