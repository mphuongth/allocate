import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import UnallocatedSection from '../UnallocatedSection'
import { SUCCESS_FLASH_MS } from '../../successFlash'

// Resolve real copy from the catalogs so the assertion checks rendered text.
let mockLocale = 'en'
vi.mock('next-intl', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const catalogs: Record<string, Record<string, Record<string, unknown>>> = {
    en: require('../../../../messages/en.json'),
    vi: require('../../../../messages/vi.json'),
  }
  /* eslint-enable @typescript-eslint/no-require-imports */
  const resolve = (ns: string | undefined, key: string) => {
    const dict = ns ? catalogs[mockLocale][ns] : catalogs[mockLocale]
    return key.split('.').reduce((o: Record<string, unknown> | undefined, k: string) =>
      (o == null ? undefined : o[k] as Record<string, unknown>), dict) ?? key
  }
  return {
    useTranslations: (ns?: string) => (key: string) => resolve(ns, key),
    useLocale: () => mockLocale,
  }
})

const baseProps = {
  unallocatedAmount: 9_000_000,
  funds: [],
  nonFunds: [],
  onFundClick: vi.fn(),
  onAssignToGoal: vi.fn(),
  onSellFund: vi.fn(),
  onAssignNonFundToGoal: vi.fn(),
  onSellNonFund: vi.fn(),
}

const fundItem = (over: Record<string, unknown> = {}) => ({
  fundId: 'f1', fundName: 'VESAF', fundType: 'equity', quantity: 1234.5678,
  currentNAV: 31_214, currentValue: 38_000_000, purchasePrice: 30_000,
  costBasis: 37_000_000, profitLoss: 1_000_000, profitLossPercentage: 2.7, goalId: null,
  ...over,
}) as never

describe('UnallocatedSection — an ETF row says what its price is', () => {
  it('calls an ETF’s price a market price, not a NAV', () => {
    // The stored number is the exchange's closing price. An ETF has a NAV too,
    // published by its manager — a different number on the same day — so "NAV"
    // here labels one figure with the other's name.
    render(<UnallocatedSection {...baseProps} funds={[fundItem({ fundName: 'DIAMOND', fundType: 'etf', currentNAV: 34_380 })]} />)
    const row = screen.getByText(/34,380|34\.380/)
    expect(row.textContent).not.toMatch(/NAV/)
  })

  it('still calls an open-ended fund’s price a NAV', () => {
    render(<UnallocatedSection {...baseProps} funds={[fundItem()]} />)
    expect(screen.getByText(/NAV/)).toBeInTheDocument()
  })

  it('counts ETF certificates whole', () => {
    // HOSE trades ETF certificates in whole units; "100.00" is a quantity that
    // cannot exist.
    render(<UnallocatedSection {...baseProps} funds={[fundItem({ fundType: 'etf', quantity: 100 })]} />)
    expect(screen.getByText(/\b100\b/)).toBeInTheDocument()
    expect(screen.queryByText(/100[.,]00/)).not.toBeInTheDocument()
  })
})

describe('UnallocatedSection — explains what "Unallocated" means', () => {
  it('shows a one-line hint when the section is expanded (mobile)', () => {
    render(<UnallocatedSection {...baseProps} />)
    expect(screen.getByText(/not yet linked to a goal/i)).toBeInTheDocument()
  })

  it('shows the hint in the desktop card too', () => {
    render(<UnallocatedSection {...baseProps} desktopCard />)
    expect(screen.getByText(/not yet linked to a goal/i)).toBeInTheDocument()
  })
})

describe('UnallocatedSection — rows in Vietnamese (#834)', () => {
  it('leaves no English in the rate, the maturity date or the gold unit', () => {
    mockLocale = 'vi'
    const row = { amount: 5_000_000, currentValue: 5_200_000, interestRate: null, expiryDate: null, investmentDate: '2026-01-01', units: null }
    render(<UnallocatedSection {...baseProps} desktopCard nonFunds={[
      { ...row, transactionId: 'b', type: 'bank', notes: 'TCB', interestRate: 6, expiryDate: '2027-12-01' },
      { ...row, transactionId: 'g', type: 'gold', notes: 'SJC', units: 2 },
    ]} />)
    mockLocale = 'en'
    expect(screen.getByText('Ngân hàng · 6%/năm · đáo hạn 1/12/2027')).toBeInTheDocument()
    expect(screen.getByText('Vàng · 2 chỉ')).toBeInTheDocument()
  })
})

// The success flash and the dashboard refresh used to be two independent timers
// of the same duration, one owned here and one owned by DashboardClient. The
// refresh drops the now-assigned row, which unmounts this section — so it could
// tear the success state down before it had been shown for its full duration
// (#567). One owner, one timer: this component ends the flash and asks for the
// refresh in the same tick.
describe('UnallocatedSection — desktop assign success flash', () => {
  const item = {
    transactionId: 'tx-1',
    type: 'bank',
    amount: 5_000_000,
    currentValue: 5_200_000,
    interestRate: 6,
    expiryDate: null,
    investmentDate: '2026-01-01',
    notes: 'Term deposit',
    units: null,
  }

  const goalsResponse = {
    goals: [{ goal_id: 'goal-1', goal_name: 'House Fund', current_value: 0, target_amount: 100_000_000, progress_percentage: 0 }],
  }

  // `findBy*` polls on timers, which are faked here, so the flow is driven with
  // explicit microtask flushes instead.
  const flush = () => act(async () => { await Promise.resolve() })

  // `fireEvent` rather than `userEvent`: userEvent's own internal delays run on
  // the timers this suite fakes, and it never settles.
  async function openAssignFlow(props: Partial<React.ComponentProps<typeof UnallocatedSection>> = {}) {
    const view = render(<UnallocatedSection {...baseProps} nonFunds={[item]} desktopCard {...props} />)

    fireEvent.click(screen.getByTestId('unallocated-row'))
    fireEvent.click(screen.getByTestId('action-assign'))
    await flush() // goals fetch resolves
    fireEvent.click(screen.getByText('House Fund'))
    fireEvent.click(screen.getByRole('button', { name: /confirm assignment/i }))
    await flush() // assignment resolves, success state renders
    return view
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => goalsResponse })))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('does not ask for the refresh until the success flash has run', async () => {
    const onAssigned = vi.fn()
    await openAssignFlow({ onDesktopAssign: vi.fn(async () => {}), onDesktopAssigned: onAssigned })

    expect(screen.getByText(/assigned to/i)).toBeInTheDocument()
    expect(onAssigned).not.toHaveBeenCalled()

    await act(async () => { vi.advanceTimersByTime(SUCCESS_FLASH_MS - 1) })
    expect(screen.getByText(/assigned to/i)).toBeInTheDocument()
    expect(onAssigned).not.toHaveBeenCalled()
  })

  it('ends the flash and asks for the refresh in the same tick', async () => {
    const onAssigned = vi.fn()
    await openAssignFlow({ onDesktopAssign: vi.fn(async () => {}), onDesktopAssigned: onAssigned })
    expect(screen.getByText(/assigned to/i)).toBeInTheDocument()

    await act(async () => { vi.advanceTimersByTime(SUCCESS_FLASH_MS) })

    expect(screen.queryByText(/assigned to/i)).not.toBeInTheDocument()
    expect(onAssigned).toHaveBeenCalledTimes(1)
  })

  it('leaves the modal open on failure, with no refresh', async () => {
    const onAssigned = vi.fn()
    await openAssignFlow({
      onDesktopAssign: vi.fn(async () => { throw new Error('Failed to assign') }),
      onDesktopAssigned: onAssigned,
    })

    expect(screen.getByText(/failed to assign/i)).toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(SUCCESS_FLASH_MS * 2) })
    expect(onAssigned).not.toHaveBeenCalled()
  })

  // Crossing the 768px breakpoint mid-flash swaps DashboardClient's desktop tree
  // for the mobile one and unmounts this section. The assignment has already
  // been written by then, so cancelling the refresh would leave the other layout
  // rendering the item as unallocated — the flash is what gets abandoned, not
  // the refresh.
  it('still asks for the refresh when the section unmounts mid-flash', async () => {
    const onAssigned = vi.fn()
    const { unmount } = await openAssignFlow({
      onDesktopAssign: vi.fn(async () => {}),
      onDesktopAssigned: onAssigned,
    })
    expect(screen.getByText(/assigned to/i)).toBeInTheDocument()

    await act(async () => { unmount() })

    expect(onAssigned).toHaveBeenCalledTimes(1)
  })

  it('leaves no pending timer behind after unmounting mid-flash', async () => {
    const onAssigned = vi.fn()
    const { unmount } = await openAssignFlow({
      onDesktopAssign: vi.fn(async () => {}),
      onDesktopAssigned: onAssigned,
    })
    await act(async () => { unmount() })

    await act(async () => { vi.advanceTimersByTime(SUCCESS_FLASH_MS * 2) })

    expect(onAssigned).toHaveBeenCalledTimes(1)
  })

  it('does not ask for a refresh when nothing was assigned', async () => {
    const onAssigned = vi.fn()
    const { unmount } = render(
      <UnallocatedSection {...baseProps} nonFunds={[item]} desktopCard
        onDesktopAssign={vi.fn(async () => {})} onDesktopAssigned={onAssigned} />
    )

    await act(async () => { unmount() })

    expect(onAssigned).not.toHaveBeenCalled()
  })
})

describe('UnallocatedSection — zero-percent-has-no-sign (#833)', () => {
  it('shows a return that rounds to zero in a neutral colour', () => {
    render(<UnallocatedSection {...baseProps} funds={[fundItem({ profitLoss: -90, profitLossPercentage: -0.001 })]} />)
    expect(screen.getByText('0.00%')).toHaveStyle({ color: 'var(--c-muted)' })
  })
})
