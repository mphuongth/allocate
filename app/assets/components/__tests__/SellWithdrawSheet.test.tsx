import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { SellWithdrawSheet } from '../SellWithdrawSheet'
import viMessages from '../../../../messages/vi.json'
import enMessages from '../../../../messages/en.json'

let mockLocale = 'en'
vi.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: () => (key: string) => key,
}))

beforeEach(() => {
  document.body.style.overflow = ''
  vi.stubGlobal('fetch', vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })))
})

describe('SellWithdrawSheet — the deposit rate', () => {
  it.each([['vi', '6%/năm'], ['en', '6%/yr']])('is written in the language (%s, #834)', (locale, text) => {
    mockLocale = locale
    render(<SellWithdrawSheet
      item={{ type: 'bank', name: 'Techcombank', currentValue: 5_200_000, interestRate: 6, transactionId: 't1', purchasePrice: 5_000_000 }}
      open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    mockLocale = 'en'
    expect(screen.getByText(text)).toBeInTheDocument()
  })
})

describe('SellWithdrawSheet — bank withdraw (received + principal portion)', () => {
  it('defaults received to current value and posts received + principal portion', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    const item = {
      type: 'bank' as const, name: 'Techcombank',
      currentValue: 5_200_000, interestRate: 6,
      transactionId: 't1', purchasePrice: 5_000_000,
    }
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('sell-all-btn'))   // amount + received = 5,200,000
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('bank')
      expect(body.parent_transaction_id).toBe('t1')
      expect(body.amount_vnd).toBe(5_200_000)         // cash received
      expect(body.principal_withdrawn).toBe(5_000_000) // full principal removed
    })
  })
})

// The existing coverage above only exercises a FULL withdrawal, where the old
// proportional conversion happened to return the whole principal — so it stayed
// green while every partial withdrawal recorded the wrong principal (#578).
describe('SellWithdrawSheet — partial bank withdrawal where value != principal (#578)', () => {
  // The reported PVcombank book: 20,385,398 of app value on 20,239,452 of
  // principal. The user asks the bank for 4,365,100 and receives 4,366,416.
  const book = {
    type: 'bank' as const, name: 'PVcombank',
    currentValue: 20_385_398, interestRate: 5.5,
    transactionId: 't1', purchasePrice: 20_239_452,
  }

  function enterWithdrawal() {
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '4365100' } })
    fireEvent.change(screen.getByTestId('sell-received-input'), { target: { value: '4366416' } })
  }

  it('previews the entered amount as the principal withdrawn', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    enterWithdrawal()
    // The old proportional conversion previewed 4.333.849 here.
    expect(screen.getByTestId('sell-bank-principal')).toHaveTextContent('4.365.100')
  })

  it('previews the interest the bank actually paid', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    enterWithdrawal()
    expect(screen.getByTestId('sell-bank-gain')).toHaveTextContent('1.316')
  })

  it('previews the principal the bank says remains', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    enterWithdrawal()
    // Remaining PRINCIPAL, not remaining value — it is what the next withdrawal
    // is capped against, and what depositValuation reduces.
    expect(screen.getByTestId('sell-bank-remaining')).toHaveTextContent('15.874.352')
  })

  it('posts the entered principal and the received cash unchanged', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    enterWithdrawal()
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.principal_withdrawn).toBe(4_365_100)
      expect(body.amount_vnd).toBe(4_366_416)
    })
  })

  it('caps the withdrawal at the remaining principal, not the current value', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    // Between principal and current value: the old cap allowed this, and then
    // silently scaled the recorded principal down to fit.
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '20300000' } })
    expect(screen.getByTestId('sell-confirm-btn')).toBeDisabled()
  })

  it('prefills the received amount with the interest accrued on that principal', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '4365100' } })
    // Principal alone would record a withdrawal that earned nothing; the user
    // still edits this down to the slip when an early withdrawal cuts interest.
    const received = screen.getByTestId('sell-received-input') as HTMLInputElement
    expect(Number(received.value.replace(/\./g, ''))).toBe(4_396_577)
  })

  it('fills the remaining principal — and the full current value — from "All"', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.click(screen.getByTestId('sell-all-btn'))
    const amount = screen.getByTestId('sell-amount-input') as HTMLInputElement
    const received = screen.getByTestId('sell-received-input') as HTMLInputElement
    expect(Number(amount.value.replace(/\./g, ''))).toBe(20_239_452)
    expect(Number(received.value.replace(/\./g, ''))).toBe(20_385_398)
    expect(screen.getByTestId('sell-confirm-btn')).not.toBeDisabled()
  })
})

// The app has no cash account, so money taken out of a holding leaves net worth.
// Both sheets used to promise it would move to Unallocated or a "linked" bank
// account; neither happens (#818).
describe('SellWithdrawSheet — says cash is not tracked (#818)', () => {
  it('cash-not-tracked-copy', () => {
    const fund = { type: 'fund' as const, name: 'DCDS', currentValue: 2_000_000, units: 100, navPerUnit: 20_000, fundId: 'f1' }
    const bank = { type: 'bank' as const, name: 'VCB', currentValue: 5_200_000, transactionId: 't1', purchasePrice: 5_000_000 }
    for (const item of [fund, bank]) {
      for (const context of ['goal', 'unallocated'] as const) {
        const { unmount } = render(<SellWithdrawSheet item={item} open context={context} onClose={vi.fn()} onSuccess={vi.fn()} />)
        expect(screen.getByText('cashNotTracked')).toBeInTheDocument()
        expect(screen.queryByText(/move to Unallocated|linked bank account/)).not.toBeInTheDocument()
        unmount()
      }
    }

    // What each form says, in both languages, and which way net worth goes.
    expect(JSON.stringify([viMessages, enMessages])).not.toMatch(/Tiền chuyển về mục Chưa phân bổ|Proceeds move to Unallocated/)
    const says = (copy: string, ...parts: RegExp[]) => parts.forEach((p) => expect(copy).toMatch(p))
    const [viDown, enDown] = [[/không theo dõi tiền mặt/, /tài sản ròng sẽ giảm/], [/doesn't track cash/, /net worth will go down/]]
    const [viUp, enUp] = [[/không theo dõi tiền mặt/, /tài sản ròng sẽ tăng/], [/doesn't track cash/, /net worth will go up/]]
    says(viMessages.addTx.cashNotTracked, ...viDown)
    says(enMessages.addTx.cashNotTracked, ...enDown)
    says(viMessages.debts.cashNotTracked, ...viUp)
    says(enMessages.debts.cashNotTracked, ...enUp)
    says(viMessages.loansGiven.cashNotTrackedLent, ...viUp)
    says(enMessages.loansGiven.cashNotTrackedLent, ...enUp)
    says(viMessages.loansGiven.cashNotTrackedReceived, ...viDown)
    says(enMessages.loansGiven.cashNotTrackedReceived, ...enDown)
  })
})

// The goal-progress preview subtracts its input from the goal's VALUE, and after
// saving, valueNonFundHolding revalues the holding from the remaining principal:
// the goal drops by the withdrawn principal plus its projected interest
// (calcProjectedInterest is linear in principal, so that slice is exact). The cash
// received never enters that calculation — it leaves for Unallocated.
describe('SellWithdrawSheet — goal-progress preview tracks the value released, not the payout', () => {
  // 20M principal carrying 4M of accrued interest, in a goal worth exactly its
  // target. Withdrawing half the principal releases 10M + 2M = 12M of value.
  const book = {
    type: 'bank' as const, name: 'PVcombank',
    currentValue: 24_000_000, interestRate: 6,
    transactionId: 't1', purchasePrice: 20_000_000,
  }
  const goalProps = { context: 'goal' as const, goalId: 'g1', goalProgressValue: 24_000_000, goalTargetAmount: 24_000_000 }

  it('previews the drop from the value released', () => {
    render(<SellWithdrawSheet item={book} open {...goalProps} onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '10000000' } })
    const control = screen.getByTestId('affects-progress-control')
    // 24M → 12M of 24M = 50%. Using the payout would leave 14M → 58%.
    expect(control).toHaveTextContent('50%')
    expect(control).not.toHaveTextContent('58%')
  })

  it('does not shrink the previewed drop when an early withdrawal forfeits the interest', () => {
    render(<SellWithdrawSheet item={book} open {...goalProps} onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '10000000' } })
    // The bank pays back principal only — but the holding is still revalued from
    // the remaining principal, so the goal falls by the same 12M either way. A
    // preview keyed off the payout would promise a smaller drop than it delivers.
    fireEvent.change(screen.getByTestId('sell-received-input'), { target: { value: '10000000' } })
    expect(screen.getByTestId('affects-progress-control')).toHaveTextContent('50%')
  })
})

describe('SellWithdrawSheet — links the withdrawal to its goal (issue #261)', () => {
  it('posts goal_id when withdrawing in a goal context', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    const item = {
      type: 'bank' as const, name: 'Techcombank',
      currentValue: 5_000_000, interestRate: 6,
      transactionId: 't1', purchasePrice: 5_000_000,
    }
    render(<SellWithdrawSheet item={item} open context="goal" goalId="goal-1" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.goal_id).toBe('goal-1')           // linked so the goal-detail fetch returns it
      expect(body.parent_transaction_id).toBe('t1')
    })
  })

  it('keeps goal_id null in the unallocated context', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    const item = {
      type: 'bank' as const, name: 'Techcombank',
      currentValue: 5_000_000, interestRate: 6,
      transactionId: 't1', purchasePrice: 5_000_000,
    }
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.goal_id).toBeNull()
    })
  })
})

describe('SellWithdrawSheet — iOS zoom guard (issue #265)', () => {
  // iOS Safari zooms when a focused native field is < 16px. The amount and
  // received inputs must render at >= 16px on mobile.
  it('renders the sell amount and received inputs at >=16px', () => {
    const item = {
      type: 'bank' as const, name: 'Techcombank',
      currentValue: 5_000_000, interestRate: 6,
      transactionId: 't1', purchasePrice: 5_000_000,
    }
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    for (const id of ['sell-amount-input', 'sell-received-input']) {
      const el = screen.getByTestId(id)
      expect(parseFloat(getComputedStyle(el).fontSize)).toBeGreaterThanOrEqual(16)
    }
  })
})

describe('SellWithdrawSheet — count toward goal progress toggle', () => {
  const bankItem = {
    type: 'bank' as const, name: 'Techcombank',
    currentValue: 5_000_000, interestRate: 6,
    transactionId: 't1', purchasePrice: 5_000_000,
  }

  it('shows the toggle in goal context and posts affects_progress=true by default', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    render(<SellWithdrawSheet item={bankItem} open context="goal" goalId="g1" goalProgressValue={20_000_000} goalTargetAmount={50_000_000} onClose={vi.fn()} onSuccess={vi.fn()} />)

    expect(screen.getByTestId('affects-progress-control')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.affects_progress).toBe(true)
    })
  })

  it('posts affects_progress=false after toggling the switch off', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    render(<SellWithdrawSheet item={bankItem} open context="goal" goalId="g1" goalProgressValue={20_000_000} goalTargetAmount={50_000_000} onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('affects-progress-switch'))
    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.affects_progress).toBe(false)
    })
  })

  it('hides the toggle in the unallocated context', () => {
    render(<SellWithdrawSheet item={bankItem} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.queryByTestId('affects-progress-control')).not.toBeInTheDocument()
  })
})

describe('SellWithdrawSheet — gold sell (quantity × price) (issue #232)', () => {
  it('prefills the price and posts proceeds + cost basis', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)

    const item = {
      type: 'gold' as const, name: 'PNJ Gold',
      currentValue: 9_200_000, units: 1, navPerUnit: 9_200_000,
      transactionId: 'g1', purchasePrice: 9_000_000,
    }
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    // Sale price prefills to the current price (9,200,000); sell 1 chỉ.
    fireEvent.change(screen.getByTestId('sell-gold-qty-input'), { target: { value: '1' } })
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('gold')
      expect(body.parent_transaction_id).toBe('g1')
      expect(body.units_withdrawn).toBe(1)            // 1 chỉ
      expect(body.amount_vnd).toBe(9_200_000)         // proceeds = 1 × current price
      expect(body.principal_withdrawn).toBe(9_000_000) // cost basis = 9,000,000 / 1 × 1
    })
  })
})

describe('SellWithdrawSheet — error path shows a real message (not a raw i18n key)', () => {
  // Regression: the catch/!res.ok paths used useTranslations('Dashboard').t('sellError'),
  // but that namespace/key never existed → the error path leaked a raw key or threw.
  it('renders a localized error when the withdrawal fails without a server message', async () => {
    vi.stubGlobal('fetch', vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: false, json: () => Promise.resolve({}) })))

    const item = {
      type: 'bank' as const, name: 'Techcombank',
      currentValue: 5_000_000, interestRate: 6,
      transactionId: 't1', purchasePrice: 5_000_000,
    }
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      expect(screen.getByText(/an error occurred|please try again/i)).toBeInTheDocument()
    })
    // Must not leak the i18n key or its (wrong) namespace.
    expect(screen.queryByText(/sellError|Dashboard\./)).not.toBeInTheDocument()
  })
})

describe('SellWithdrawSheet — summary strip, tax & bank warning (moved off dashboard E2E)', () => {
  const fundItem = {
    type: 'fund' as const, name: 'VESAF',
    currentValue: 10_000_000, units: 100, navPerUnit: 100_000,
    fundId: 'f1', purchasePrice: 9_000_000,
  }
  const bankItem = {
    type: 'bank' as const, name: 'Techcombank',
    currentValue: 5_000_000, interestRate: 6,
    transactionId: 't1', purchasePrice: 5_000_000,
  }

  it('shows the remaining amount in the summary strip after entering an amount', () => {
    render(<SellWithdrawSheet item={fundItem} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '1000000' } })
    const strip = screen.getByTestId('sell-summary-strip')
    expect(strip).toBeInTheDocument()
    expect(strip).toHaveTextContent(/Remaining after transaction/i)
  })

  it('shows the 0.1% personal income tax row for a fund sell', () => {
    render(<SellWithdrawSheet item={fundItem} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '1000000' } })
    const taxRow = screen.getByTestId('sell-tax-row')
    expect(taxRow).toBeInTheDocument()
    // 0.1% of 1,000,000 = 1,000 (label carries the rate).
    expect(taxRow).toHaveTextContent(/0\.1%/)
    expect(taxRow).toHaveTextContent('1.000')
  })

  it('the "All" button fills the input with the full available amount', () => {
    render(<SellWithdrawSheet item={fundItem} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.click(screen.getByTestId('sell-all-btn'))
    const input = screen.getByTestId('sell-amount-input') as HTMLInputElement
    // vi-VN grouping uses dots as thousand separators.
    expect(Number(input.value.replace(/\./g, ''))).toBe(10_000_000)
  })

  it('shows the early-withdrawal warning for a bank withdrawal', () => {
    render(<SellWithdrawSheet item={bankItem} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    const warning = screen.getByTestId('sell-bank-warning')
    expect(warning).toBeInTheDocument()
    expect(warning).toHaveTextContent(/early withdrawal/i)
  })
})

describe('SellWithdrawSheet — responsive presentation (#248)', () => {
  const item = {
    type: 'fund' as const, name: 'VESAF',
    currentValue: 10_000_000, units: 100, navPerUnit: 100_000,
    fundId: 'f1', purchasePrice: 9_000_000,
  }

  it('docks to the bottom as a sheet on mobile', () => {
    render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByTestId('sell-sheet').style.alignItems).toBe('flex-end')
  })

  it('opens as a centered modal on desktop', () => {
    render(<SellWithdrawSheet item={item} open context="unallocated" desktop onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByTestId('sell-sheet').style.alignItems).toBe('center')
  })

  // issue #256 — on desktop the item card sat flush against the header divider.
  it('pads the body below the header divider on desktop', () => {
    render(<SellWithdrawSheet item={item} open context="unallocated" desktop onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByTestId('sell-body').style.paddingTop).toBe('16px')
  })
})

// #705: the maturity sheet's "Tổng nhận về" is now editable, and this is where
// that number has to land. Opening the withdraw sheet from a maturity close means
// the whole book goes: the amount is the full principal, and the cash is whatever
// the user already told the maturity sheet the bank paid — not the estimate this
// sheet would compute for itself.
describe('SellWithdrawSheet — a payout carried over from the maturity sheet (#705)', () => {
  const book = {
    type: 'bank' as const, name: 'Vikki',
    currentValue: 54_890_294, interestRate: 4.7,
    transactionId: 't9', purchasePrice: 52_400_000,
  }

  it('opens on the full principal with the carried payout as the cash received', () => {
    render(
      <SellWithdrawSheet item={book} open context="unallocated" receivedPrefill={54_500_000} onClose={vi.fn()} onSuccess={vi.fn()} />,
    )
    expect((screen.getByTestId('sell-amount-input') as HTMLInputElement).value).toBe('52.400.000')
    expect((screen.getByTestId('sell-received-input') as HTMLInputElement).value).toBe('54.500.000')
  })

  it('leaves the sheet blank when no payout was carried over', () => {
    render(<SellWithdrawSheet item={book} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect((screen.getByTestId('sell-amount-input') as HTMLInputElement).value).toBe('')
    expect((screen.getByTestId('sell-received-input') as HTMLInputElement).value).toBe('')
  })
})

// Selling a fund posts three numbers that are not the same number: the units
// that left, the basis that went with them, and the cash that arrived. They used
// to come from one field, so a user correcting the cash to match their broker's
// confirmation was silently correcting the quantity too.
describe('SellWithdrawSheet — a fund sale records the cash separately from the units', () => {
  const etf = {
    type: 'fund' as const, name: 'DCVFM VN DIAMOND',
    currentValue: 6_876_000, units: 200, navPerUnit: 34_380,
    fundId: 'f1', purchasePrice: 30_000, costBasis: 6_000_000,
  }

  const postBody = (fetchMock: ReturnType<typeof vi.fn>) => {
    const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
    expect(post).toBeTruthy()
    return JSON.parse(String((post![1] as RequestInit).body))
  }

  it('sells the quantity the amount bought, whatever the cash is edited to', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SellWithdrawSheet item={etf} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    // 100 certificates at 34,380 → 3,438,000 gross; the broker pays 3,430,000
    // after its fee and the 0.1% tax.
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '3438000' } })
    fireEvent.change(screen.getByTestId('sell-received-input'), { target: { value: '3430000' } })
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const body = postBody(fetchMock)
      expect(body.units_withdrawn).toBe(100)     // NOT 99.767…
      expect(body.amount_vnd).toBe(3_430_000)    // the cash that arrived
      expect(body.principal_withdrawn).toBe(3_000_000) // half the basis, by units
    })
  })

  // The app shows a 0.1% tax, so the cash it prefills is what is left after it (#824).
  it('fund-sale-received-net-of-tax', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const fund = { ...etf, currentValue: 2_000_000, units: 100, navPerUnit: 20_000, costBasis: 1_800_000 }
    render(<SellWithdrawSheet item={fund} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    const received = () => (screen.getByTestId('sell-received-input') as HTMLInputElement).value

    // However the sale is entered: by quantity, all of it, or by amount.
    fireEvent.change(screen.getByTestId('sell-units-input'), { target: { value: '50' } })
    expect(received()).toBe('999.000')
    fireEvent.click(screen.getByTestId('sell-all-btn'))
    expect(received()).toBe('1.998.000')
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '1000000' } })
    expect(received()).toBe('999.000')
    expect(screen.getByTestId('sell-tax-row')).toHaveTextContent('1.000')
    // 999,000 received on 900,000 of basis: the tax comes off once.
    expect(screen.getByTestId('sell-summary-strip')).toHaveTextContent('+₫ 99.000')

    // Still the user's to correct.
    fireEvent.change(screen.getByTestId('sell-received-input'), { target: { value: '990000' } })
    expect(received()).toBe('990.000')
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))
    await waitFor(() => expect(postBody(fetchMock))
      .toMatchObject({ amount_vnd: 990_000, units_withdrawn: 50, principal_withdrawn: 900_000 }))
  })

  it('records the sale value less the tax when the cash is left as prefilled', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SellWithdrawSheet item={etf} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '3438000' } })
    expect(Number((screen.getByTestId('sell-received-input') as HTMLInputElement).value.replace(/\./g, '')))
      .toBe(3_434_562)

    fireEvent.click(screen.getByTestId('sell-confirm-btn'))
    await waitFor(() => expect(postBody(fetchMock).amount_vnd).toBe(3_434_562))
  })

  it('tracks the cash when the quantity is what was typed', async () => {
    render(<SellWithdrawSheet item={etf} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-units-input'), { target: { value: '100' } })
    expect(Number((screen.getByTestId('sell-received-input') as HTMLInputElement).value.replace(/\./g, '')))
      .toBe(3_434_562)
  })

  it('takes the fee and tax out of the gain, since that is what they cost', async () => {
    render(<SellWithdrawSheet item={etf} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '3438000' } })
    fireEvent.change(screen.getByTestId('sell-received-input'), { target: { value: '3430000' } })

    // 3,430,000 received against 3,000,000 of basis.
    expect(screen.getByTestId('sell-summary-strip')).toHaveTextContent('430.000')
  })

  it('leaves a bank withdrawal alone', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const bank = {
      type: 'bank' as const, name: 'Techcombank', currentValue: 5_200_000,
      interestRate: 6, transactionId: 't1', purchasePrice: 5_000_000,
    }
    render(<SellWithdrawSheet item={bank} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))

    await waitFor(() => {
      const body = postBody(fetchMock)
      expect(body.amount_vnd).toBe(5_200_000)
      expect(body.principal_withdrawn).toBe(5_000_000)
    })
  })
})

// A fund's value is units × NAV, so it carries a fraction of a đồng. The money
// fields are integer-only and formatIntVN drops the decimal point, so an
// unrounded "All" showed 44.644.087,556573965 as 44.644.087.556.573.965 — and
// the next keystroke in the field turned that display into the real amount.
describe('SellWithdrawSheet — a holding worth a fraction of a đồng', () => {
  const dcds = {
    type: 'fund' as const, name: 'Quỹ DCDS',
    currentValue: 44_644_087.556573965, units: 517.331, navPerUnit: 44_644_087.556573965 / 517.331,
    fundId: 'f1', purchasePrice: 85_000, costBasis: 44_187_928,
  }
  const value = (id: string) => (screen.getByTestId(id) as HTMLInputElement).value

  it('"All" fills whole đồng and sells the entire holding', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SellWithdrawSheet item={dcds} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)

    fireEvent.click(screen.getByTestId('sell-all-btn'))
    expect(value('sell-amount-input')).toBe('44.644.088')
    expect(value('sell-received-input')).toBe('44.599.444')

    // Rounded up, it is above the raw value: that must not read as over the max.
    expect(screen.getByTestId('sell-confirm-btn')).toBeEnabled()
    fireEvent.click(screen.getByTestId('sell-confirm-btn'))
    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(JSON.parse(String(post![1]!.body))).toMatchObject({
        amount_vnd: 44_599_444, units_withdrawn: 517.331, principal_withdrawn: 44_187_928,
      })
    })
  })

  it('accepts the available figure typed by hand, and still refuses a đồng more', () => {
    render(<SellWithdrawSheet item={dcds} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '44644088' } })
    expect(screen.getByTestId('sell-confirm-btn')).toBeEnabled()
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '44644089' } })
    expect(screen.getByTestId('sell-confirm-btn')).toBeDisabled()
  })
})

describe('SellWithdrawSheet — the name of a fund unit (#860)', () => {
  it('fund-unit-one-name', () => {
    const sheet = (item: React.ComponentProps<typeof SellWithdrawSheet>['item']) => {
      const { unmount } = render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
      const text = document.body.textContent ?? ''
      unmount()
      return text
    }
    mockLocale = 'vi'
    const fund = sheet({ type: 'fund', name: 'DCDS', currentValue: 5_000_000, units: 50, navPerUnit: 100_000, fundId: 'f1', purchasePrice: 90_000, costBasis: 4_500_000 })
    const gold = sheet({ type: 'gold', name: 'PNJ', currentValue: 5_000_000, units: 0.5, navPerUnit: 10_000_000, transactionId: 't1', purchasePrice: 4_500_000 })
    mockLocale = 'en'

    expect(fund).toContain('50 CCQ')
    expect(fund).toContain('Số CCQ')
    expect(fund).not.toMatch(/phần|đơn vị/i)
    // Gold keeps its own unit.
    expect(gold).toContain('0,5 chỉ')
    expect(gold).not.toMatch(/phần|CCQ/)

    // The labels the other screens read from the messages.
    const { addTx, transactions, goals, terms, ...rest } = viMessages
    for (const label of [addTx.units, addTx.unitsShort, addTx.unitsToSell, addTx.navLinkHint, transactions.unitsFund,
      transactions.unitsDefault, goals.unitsShort, goals.unitsDefaultLabel, goals.unitsToSellFund, terms.ccq,
      rest.dashboard.unitsHeld, rest.funds.colPricePerUnit, rest.planning.unitsLabel]) expect(label).toContain('CCQ')
  })
})
