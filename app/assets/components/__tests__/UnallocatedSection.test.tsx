import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import UnallocatedSection from '../UnallocatedSection'
import { SUCCESS_FLASH_MS } from '../../successFlash'
import { SellWithdrawSheet } from '../SellWithdrawSheet'
import { buildInvRows } from '../goalDetailRows'
import { fmtGoldUnits, fmtHoldingUnits } from '@/lib/formatters'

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
    useTranslations: (ns?: string) => (key: string, values: Record<string, unknown> = {}) =>
      String(resolve(ns, key)).replace(/\{(\w+)\}/g, (_, k) => String(values[k])),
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

// English said "0,5 chi" here, "0.5 units" on the Overview and "0,5 units" in a
// goal. One unit — the one gold is bought in — and English decimals (#884).
describe('gold quantities in English', () => {
  const gold = { transactionId: 'g1', type: 'gold', amount: 4_000_000, currentValue: 4_600_000, interestRate: null, expiryDate: null, investmentDate: '2026-01-01', notes: 'PNJ', units: 0.5 }

  it('gold-unit-english: reads "0.5 chỉ" on every holding surface', () => {
    const list = render(<UnallocatedSection {...baseProps} nonFunds={[gold]} />)
    expect(screen.getByTestId('unallocated-row')).toHaveTextContent('0.5 chỉ')
    list.unmount()

    const item = { type: 'gold' as const, name: 'PNJ', currentValue: 4_600_000, units: 0.5, navPerUnit: 9_200_000, purchasePrice: 4_000_000, transactionId: 'g1' }
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByTestId('sell-body')).toHaveTextContent('0.5 chỉ')
    fireEvent.change(screen.getByTestId('sell-gold-qty-input'), { target: { value: '0,2' } })
    fireEvent.click(screen.getByTestId('trade-summary-toggle'))
    expect(screen.getByTestId('trade-summary')).toHaveTextContent('0.2 chỉ')
    expect(screen.getByTestId('trade-summary')).toHaveTextContent('0.3 chỉ')
    fireEvent.change(screen.getByTestId('sell-gold-qty-input'), { target: { value: '0,6' } })
    expect(screen.getByTestId('field-error-goldQty')).toBeInTheDocument()

    // The goal's holding rows and the Overview allocation go through these two.
    const [row] = buildInvRows([{ transaction_id: 'g1', transaction_type: 'investment', asset_type: 'gold', amount_vnd: 4_000_000, units: 0.5, investment_date: '2026-01-01' } as never], [], 9_200_000, false)
    expect(fmtHoldingUnits(row.units!, row.type, false)).toBe('0.5 chỉ')
    expect(fmtGoldUnits(0.5, false)).toBe('0.5 chỉ')
  })
})

describe('UnallocatedSection — where a gold price comes from', () => {
  const gold = { transactionId: 'g1', type: 'gold', amount: 7_000_000, currentValue: 6_500_000, interestRate: null, expiryDate: null, investmentDate: '2026-01-01', notes: 'SJC', units: 1 }

  it('gold-price-source: names the source and the age of the price on a gold row', () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString()
    const { rerender } = render(<UnallocatedSection {...baseProps} nonFunds={[gold]} goldPriceUpdatedAt={twoHoursAgo} />)
    expect(screen.getByTestId('unallocated-row')).toHaveTextContent('DOJI price · recorded 2h ago')

    rerender(<UnallocatedSection {...baseProps} nonFunds={[gold]} goldPriceUpdatedAt={twoHoursAgo} desktopCard />)
    expect(screen.getByTestId('unallocated-row')).toHaveTextContent('DOJI price · recorded 2h ago')

    // No price stored: the row is valued at what was paid, so no source is claimed.
    rerender(<UnallocatedSection {...baseProps} nonFunds={[gold]} goldPriceUpdatedAt={null} />)
    expect(screen.getByTestId('unallocated-row')).toHaveTextContent('At cost · no gold price yet')
  })
})

describe('UnallocatedSection — assigning several holdings at once', () => {
  const holding = (id: string, notes: string) => ({ transactionId: id, type: 'bank', amount: 5_000_000, currentValue: 5_000_000, interestRate: null, expiryDate: null, investmentDate: '2026-01-01', notes, units: null })
  const nonFunds = [holding('t1', 'ACB'), holding('t2', 'VCB'), holding('t3', 'Left alone')]

  it('assign-many-holdings: sends the three chosen in one request, and says so when none was assigned', async () => {
    const onAssignedMany = vi.fn()
    let ok = false
    const posts: { url: string; body: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') {
        return { ok: true, json: async () => ({ goals: [{ goal_id: 'goal-1', goal_name: 'House Fund' }] }) }
      }
      posts.push({ url, body: JSON.parse(String(init.body)) })
      return { ok, json: async () => (ok ? {} : { error: 'One of these holdings has already been moved.' }) }
    }))
    render(<UnallocatedSection {...baseProps} funds={[fundItem()]} nonFunds={nonFunds} onAssignedMany={onAssignedMany} />)

    fireEvent.click(screen.getByText('Select several'))
    for (const name of ['VESAF', 'ACB', 'VCB']) fireEvent.click(screen.getByText(name))
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3)

    fireEvent.click(screen.getByTestId('assign-selected'))
    fireEvent.click(await screen.findByText('House Fund'))
    fireEvent.click(screen.getByText('Confirm assignment'))
    // Refused: the reason is shown, the choice is kept, and nothing is refreshed.
    expect(await screen.findByText('One of these holdings has already been moved.')).toBeInTheDocument()
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(onAssignedMany).not.toHaveBeenCalled()

    ok = true
    fireEvent.click(screen.getByText('Confirm assignment'))
    expect(await screen.findByText('Assigned to')).toBeInTheDocument()
    await waitFor(() => expect(onAssignedMany).toHaveBeenCalledTimes(1), { timeout: 3000 })
    const request = { url: '/api/v1/investment-transactions/assign', body: { goal_id: 'goal-1', fund_ids: ['f1'], transaction_ids: ['t1', 't2'] } }
    expect(posts).toEqual([request, request])
    expect(screen.queryByText('3 selected')).not.toBeInTheDocument()
    vi.unstubAllGlobals()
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
