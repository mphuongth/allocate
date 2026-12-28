import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import AddTransactionSheet from '../AddTransactionSheet'

let mockLocale = 'en'
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => mockLocale,
}))

// The rate and maturity a term deposit cannot be saved without (#815).
function fillTerm(rate: string, maturity: string) {
  fireEvent.change(screen.getByPlaceholderText('5,5'), { target: { value: rate } })
  fireEvent.change(screen.getByText('maturity').parentElement!.querySelector('input')!, { target: { value: maturity } })
}

beforeEach(() => {
  mockLocale = 'en'
  document.body.style.overflow = ''
  // `ok` like a real Response: the sheet tells a failed load from an empty one.
  vi.stubGlobal('fetch', vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve([]) })))
})

describe('AddTransactionSheet — background scroll lock (issue #219)', () => {
  it('locks body scroll while open', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    expect(document.body.style.overflow).toBe('hidden')
  })

  it('restores body scroll when closed', () => {
    const { rerender } = render(<AddTransactionSheet open onClose={vi.fn()} />)
    expect(document.body.style.overflow).toBe('hidden')

    rerender(<AddTransactionSheet open={false} onClose={vi.fn()} />)
    expect(document.body.style.overflow).toBe('')
  })

  it('does not lock body scroll when never opened', () => {
    render(<AddTransactionSheet open={false} onClose={vi.fn()} />)
    expect(document.body.style.overflow).toBe('')
  })

  it('contains overscroll and clips horizontal overflow so the modal cannot be dragged around', () => {
    const { container } = render(<AddTransactionSheet open onClose={vi.fn()} />)
    const scrollers = Array.from(container.querySelectorAll<HTMLElement>('div')).filter(
      (el) => el.style.overflowY === 'auto'
    )
    expect(scrollers.length).toBeGreaterThan(0)
    for (const el of scrollers) {
      expect(el.style.overscrollBehavior).toBe('contain')
      // overflowX:auto would let any horizontal overflow pan the whole sheet sideways
      expect(el.style.overflowX).toBe('hidden')
    }
  })

  it('renders inputs at 16px so focusing a field does not trigger iOS auto-zoom', () => {
    const { container } = render(<AddTransactionSheet open onClose={vi.fn()} />)
    const fields = container.querySelectorAll<HTMLElement>('input:not([type="checkbox"]):not([type="radio"]), select, textarea')
    expect(fields.length).toBeGreaterThan(0)
    for (const field of fields) {
      expect(parseFloat(getComputedStyle(field).fontSize)).toBeGreaterThanOrEqual(16)
    }
  })
})

describe('AddTransactionSheet — sell holdings load error vs empty', () => {
  it('shows a retry state (not "no holdings") when the holdings fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: false, json: () => Promise.resolve({}) })))

    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'sell' }))

    await waitFor(() => expect(screen.getByTestId('load-error')).toBeInTheDocument())
    expect(screen.queryByText('noHoldings')).not.toBeInTheDocument()
  })

  it('retry re-fetches and clears the error (genuine empty after a successful reload)', async () => {
    // Key off the overview URL — the sheet fires other fetches on open that
    // would otherwise consume a blind call counter.
    let overviewCalls = 0
    vi.stubGlobal('fetch', vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) {
        overviewCalls += 1
        if (overviewCalls === 1) return Promise.resolve({ ok: false, json: () => Promise.resolve({}) })
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    }))

    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'sell' }))
    await waitFor(() => expect(screen.getByTestId('load-error')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('load-error-retry'))

    // A successful (but empty) reload clears the error and shows the genuine
    // "no holdings" state.
    await waitFor(() => expect(screen.getByText('noHoldings')).toBeInTheDocument())
    expect(screen.queryByTestId('load-error')).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — the holding picker while loading, and its figures (#827)', () => {
  it('sell-picker-loading-and-rounding', async () => {
    let answer: (overview: unknown) => void = () => {}
    vi.stubGlobal('fetch', vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) {
        return new Promise((resolve) => { answer = (d) => resolve({ ok: true, json: () => Promise.resolve(d) }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    }))
    const { unmount } = render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByText('Bank'))
    fireEvent.click(screen.getByText('withdraw'))

    // Not known yet is not "you have nothing".
    expect(screen.getByText('loading')).toBeInTheDocument()
    expect(screen.queryByText(/noHoldings/)).not.toBeInTheDocument()

    answer({ goals: [], unallocated: { funds: [], nonFunds: [{ transactionId: 't1', type: 'bank', amount: 12_000_000, currentValue: 12_360_986.301, interestRate: 6, units: null, notes: 'Techcombank' }] } })
    expect(await screen.findByRole('option', { name: /Techcombank/ })).toBeInTheDocument()
    expect(screen.queryByText('loading')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('986,301')
    unmount()

    // A genuinely empty bank list speaks of withdrawing, not selling.
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByText('Bank'))
    fireEvent.click(screen.getByText('withdraw'))
    answer({})
    expect(await screen.findByText('noHoldingsBank')).toBeInTheDocument()
    expect(screen.queryByText('noHoldings')).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — holdings in Vietnamese (#834)', () => {
  it('names an unallocated, unnamed holding and its rate in Vietnamese', async () => {
    mockLocale = 'vi'
    vi.stubGlobal('fetch', vi.fn((url: string, _init?: RequestInit) => Promise.resolve({
      ok: true,
      json: () => Promise.resolve(String(url).includes('/dashboard/overview')
        ? { goals: [], unallocated: { funds: [], nonFunds: [{ transactionId: 't1', type: 'bank', amount: 1_000_000, currentValue: 1_000_000, interestRate: 6, units: null, notes: null }] } }
        : []),
    })))
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByText('Ngân hàng'))
    fireEvent.click(screen.getByText('withdraw'))

    const option = await screen.findByRole('option')
    for (const text of ['Tiền gửi', 'pickNoGoal', '6%/năm']) expect(option).toHaveTextContent(text)
  })
})

describe('AddTransactionSheet — goal selector (issue #232)', () => {
  // /api/v1/savings-goals returns { goals: [...] }, not a bare array — the goal
  // selector must read that shape or it stays empty/hidden.
  it('populates the goal select from the { goals } API shape', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/savings-goals')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [{ goal_id: 'g1', goal_name: 'House Fund' }] }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} />)

    expect(await screen.findByText('House Fund')).toBeInTheDocument()
  })
})

describe('AddTransactionSheet — sell flow (issue #232)', () => {
  it('lists holdings from the overview and posts a fund withdrawal on confirm', async () => {
    const overview = {
      goals: [{ goalId: 'g-a', goalName: 'Goal A', funds: [{ fundId: 'f1', fundName: 'VESAF', quantity: 100, currentNAV: 20000, currentValue: 2_000_000, purchasePrice: 18000, costBasis: 1_800_000, profitLossPercentage: 11.11 }] }],
      unallocated: { funds: [], nonFunds: [] },
    }
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) return Promise.resolve({ ok: true, json: () => Promise.resolve(overview) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('sell'))   // direction = sell → lazy-loads holdings
    // The only holding there is, and still not chosen for the user.
    expect(await screen.findByTestId('sell-holding-option')).toHaveTextContent('Goal A')
    expect(screen.queryByTestId('sell-amount-input')).toBeNull()
    fireEvent.click(screen.getByTestId('sell-holding-option'))
    fireEvent.change(screen.getByTestId('sell-amount-input'), { target: { value: '1000000' } })
    expect(screen.getByText('cashNotTracked')).toBeInTheDocument()
    // The same gain the holding's own sell form shows: cash received less basis (#824).
    fireEvent.click(screen.getByTestId('trade-summary-toggle'))
    expect(screen.getByTestId('trade-summary-rows')).toHaveTextContent('+99.000')
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.transaction_type).toBe('withdrawal')
      expect(body.asset_type).toBe('fund')
      expect(body.fund_id).toBe('f1')
      expect(body.amount_vnd).toBe(999_000)         // less the 0.1% tax, as the holding's own sell form
      expect(body.units_withdrawn).toBe(50)         // 1,000,000 / 20,000 NAV
      expect(body.principal_withdrawn).toBe(900_000) // 50% of cost basis (18,000 × 100)
      // The sell draws down the bucket it was picked from. Posting null here sent
      // it to Unallocated, which the server now refuses outright (#587).
      expect(body.goal_id).toBe('g-a')
    })
  })
})

describe('AddTransactionSheet — buying more of what is held', () => {
  it('takes the goal of the holding picked, and leaves it behind for another kind of asset', async () => {
    const held = (quantity: number) => ({ fundId: 'f1', fundName: 'VESAF', quantity, currentNAV: 20000, currentValue: quantity * 20000, purchasePrice: 18000, costBasis: 1, profitLossPercentage: 0 })
    vi.stubGlobal('fetch', vi.fn((url: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve(
      String(url).includes('/dashboard/overview') ? { goals: [{ goalId: 'g-a', goalName: 'Goal A', funds: [held(100)], nonFunds: [] }], unallocated: { funds: [held(7)], nonFunds: [] } }
        : String(url).includes('/savings-goals') ? { goals: [{ goal_id: 'g-a', goal_name: 'Goal A' }, { goal_id: 'g-b', goal_name: 'Goal B' }] }
          : String(url).includes('/api/funds') ? { funds: [{ id: 'f1', name: 'VESAF', code: 'VESAF', nav: 20000 }] } : []) })))
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    const row = () => screen.getAllByTestId('buy-fund-option').find((o) => o.textContent?.includes('Goal A'))
    await waitFor(() => expect(row()).toBeDefined())
    fireEvent.click(row()!)
    const goal = () => screen.getByTestId('addtx-goal-select')
    expect(goal()).toHaveValue('g-a')
    fireEvent.click(screen.getByText('Gold'))
    expect(goal()).toHaveValue('')
    // A goal the user chose stays.
    fireEvent.change(goal(), { target: { value: 'g-b' } })
    fireEvent.click(screen.getByText('Fund'))
    expect(goal()).toHaveValue('g-b')
  })
})

describe('AddTransactionSheet — fund sell units field (two-way linked)', () => {
  it('entering units fills the amount and posts the matching withdrawal', async () => {
    const overview = {
      goals: [{ goalId: 'g-a', goalName: 'Goal A', funds: [{ fundId: 'f1', fundName: 'VESAF', quantity: 100, currentNAV: 20000, currentValue: 2_000_000, purchasePrice: 18000, costBasis: 1_800_000, profitLossPercentage: 11.11 }] }],
      unallocated: { funds: [], nonFunds: [] },
    }
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) return Promise.resolve({ ok: true, json: () => Promise.resolve(overview) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('sell'))
    fireEvent.click(await screen.findByTestId('sell-holding-option'))
    fireEvent.change(screen.getByTestId('sell-units-input'), { target: { value: '50' } })  // 50 units
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('fund')
      expect(body.amount_vnd).toBe(999_000)          // 50 × 20,000 NAV, less the 0.1% tax
      expect(body.units_withdrawn).toBe(50)
      expect(body.principal_withdrawn).toBe(900_000)  // 50% of cost basis
    })
  })
})

describe('AddTransactionSheet — bank withdraw (received + principal portion)', () => {
  it('posts the cash received and the principal it took out', async () => {
    const overview = {
      goals: [{ goalName: 'Goal A', funds: [], nonFunds: [{ transactionId: 't1', type: 'bank', amount: 5_000_000, currentValue: 5_200_000, interestRate: 6, units: null, notes: 'Techcombank' }] }],
      unallocated: { funds: [], nonFunds: [] },
    }
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) return Promise.resolve({ ok: true, json: () => Promise.resolve(overview) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))
    fireEvent.click(screen.getByText('withdraw'))
    fireEvent.click(await screen.findByTestId('sell-holding-option'))
    fireEvent.click(screen.getByTestId('sell-all-btn'))
    fireEvent.change(screen.getByTestId('sell-interest-input'), { target: { value: '200000' } })
    fireEvent.click(screen.getByTestId('addtx-submit'))
    // Taking everything out is asked once more.
    expect(screen.getByRole('alertdialog')).toHaveTextContent('confirmAllWithdraw')
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      // The POST — a bank buy also GETs the goal's books on the way.
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === 'POST')
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('bank')
      expect(body.parent_transaction_id).toBe('t1')
      expect(body.amount_vnd).toBe(5_200_000)         // cash received
      expect(body.principal_withdrawn).toBe(5_000_000) // full principal removed
    })
  })
})

describe('AddTransactionSheet — sell lists goal-allocated bank/gold (issue #232)', () => {
  it('includes bank/gold holdings attributed to a goal, not just unallocated', async () => {
    const overview = {
      goals: [{ goalName: 'Goal A', funds: [], nonFunds: [{ transactionId: 't1', type: 'bank', amount: 5_000_000, currentValue: 5_200_000, interestRate: 6, units: null, notes: 'Techcombank' }] }],
      unallocated: { funds: [], nonFunds: [] },
    }
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) return Promise.resolve({ ok: true, json: () => Promise.resolve(overview) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))      // asset type = bank
    fireEvent.click(screen.getByText('withdraw'))  // sell direction (bank → Withdraw)

    expect(await screen.findAllByText(/Techcombank/)).not.toHaveLength(0)
  })
})

describe('AddTransactionSheet — gold sell (quantity × price) (issue #232)', () => {
  it('sells gold by quantity (chỉ) and posts proceeds + cost basis', async () => {
    const overview = {
      goals: [],
      unallocated: { funds: [], nonFunds: [{ transactionId: 'g1', type: 'gold', amount: 9_000_000, currentValue: 9_200_000, interestRate: null, units: 1, notes: 'PNJ' }] },
    }
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/dashboard/overview')) return Promise.resolve({ ok: true, json: () => Promise.resolve(overview) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Gold'))    // asset type = gold
    fireEvent.click(screen.getByText('sell'))    // direction = sell
    fireEvent.click(await screen.findByTestId('sell-holding-option'))   // price prefills to 9,200,000
    fireEvent.change(screen.getByTestId('sell-gold-qty-input'), { target: { value: '1' } })  // 1 chỉ
    fireEvent.click(screen.getByTestId('addtx-submit'))   // all of it: asked once more
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.transaction_type).toBe('withdrawal')
      expect(body.asset_type).toBe('gold')
      expect(body.parent_transaction_id).toBe('g1')
      expect(body.units_withdrawn).toBe(1)            // 1 chỉ
      expect(body.amount_vnd).toBe(9_200_000)         // proceeds = 1 × current price
      expect(body.principal_withdrawn).toBe(9_000_000) // cost basis (amount / units × 1)
    })
  })
})

describe('AddTransactionSheet — editable NAV on a fund buy', () => {
  const fundsAndGoals = (url: string, _init?: RequestInit) => {
    if (String(url).includes('/funds')) {
      // Canonical funds-list contract: GET /api/funds → { funds: [...] } (#470).
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ funds: [{ id: 'f1', name: 'VESAF', nav: 20000, code: 'VES', fund_type: 'equity' }] }) })
    }
    if (String(url).includes('/savings-goals')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
  }

  it('prefills NAV from the selected fund and derives units from amount ÷ NAV', async () => {
    const fetchMock = vi.fn(fundsAndGoals)
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    // No fund is chosen for the user.
    fireEvent.click(await screen.findByRole('option', { name: /VESAF/ }))
    // NAV field is present and prefilled with the fund's current NAV (20,000).
    const navInput = await screen.findByTestId('buy-fund-nav-input') as HTMLInputElement
    await waitFor(() => expect(navInput.value).toBe('20.000'))

    // Enter amount; units derive from amount ÷ NAV.
    fireEvent.change(screen.getByPlaceholderText('5.000.000'), { target: { value: '1000000' } })
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === 'POST')
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('fund')
      expect(body.amount_vnd).toBe(1_000_000)
      expect(body.unit_price).toBe(20_000)   // the (default) NAV
      expect(body.units).toBe(50)            // 1,000,000 ÷ 20,000
    })
  })

  it('uses an edited NAV as the unit_price and recomputes units', async () => {
    const fetchMock = vi.fn(fundsAndGoals)
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(await screen.findByRole('option', { name: /VESAF/ }))
    const navInput = await screen.findByTestId('buy-fund-nav-input') as HTMLInputElement
    await waitFor(() => expect(navInput.value).toBe('20.000'))

    fireEvent.change(screen.getByPlaceholderText('5.000.000'), { target: { value: '1000000' } })
    fireEvent.change(navInput, { target: { value: '25000' } })   // override NAV
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === 'POST')
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.unit_price).toBe(25_000)   // edited NAV wins
      expect(body.units).toBe(40)            // 1,000,000 ÷ 25,000
    })
  })
})

describe('AddTransactionSheet — a transaction that lost its fund (#820)', () => {
  // The select's value was '' with no '' option, so the browser showed the first
  // fund as if it were chosen — and with one fund, there was nothing to re-pick.
  it('fund-select-shows-unselected', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/api/funds')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ funds: [{ id: 'f1', name: 'DCDS', code: null, nav: 90_000 }] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()}
        existing={{
          transaction_id: 'tx1', asset_type: 'fund', investment_date: '2026-06-01',
          amount_vnd: 8_000_000, unit_price: 80_000, units: 100, interest_rate: null,
          expiry_date: null, notes: null, fund_id: null, goal_id: null,
        }} />,
    )

    const option = await screen.findByRole('option', { name: /DCDS/ })
    expect(option).toHaveAttribute('aria-selected', 'false')
    fireEvent.click(option)
    expect(screen.getByTestId('buy-fund-picked')).toHaveTextContent('DCDS')

    fireEvent.click(screen.getByText('saveChanges'))
    await waitFor(() => {
      const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PUT')
      expect(put).toBeTruthy()
      // Naming the fund does not rewrite what was bought: the recorded units and
      // price stay, not today's NAV.
      expect(JSON.parse(String((put![1] as RequestInit).body)))
        .toMatchObject({ fund_id: 'f1', amount_vnd: 8_000_000, units: 100, unit_price: 80_000 })
    })
  })
})

describe('AddTransactionSheet — bank term interest receivable (issue #245)', () => {
  // The box should show the interest the user actually receives by maturity,
  // prorated over the deposit term — not the full-year interest.
  it('prorates interest to the maturity date instead of showing interest/yr', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }))
    vi.stubGlobal('fetch', fetchMock)

    const { container } = render(<AddTransactionSheet open onClose={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))   // asset type = bank ('term' is default)
    // The deposit fields follow "Deposit into", which waits for the goal's books.
    fireEvent.change(await screen.findByPlaceholderText('10.000.000'), { target: { value: '100000000' } })
    fireEvent.change(screen.getByPlaceholderText('5,5'), { target: { value: '6' } })

    // DOM order: [0] = maturity (bank section), [1] = transaction date (footer)
    const dateInputs = container.querySelectorAll<HTMLInputElement>('input[type="date"]')
    fireEvent.change(dateInputs[1], { target: { value: '2026-01-01' } })
    fireEvent.change(dateInputs[0], { target: { value: '2026-07-01' } })

    const termDays = (Date.parse('2026-07-01') - Date.parse('2026-01-01')) / 86_400_000  // 181
    const expected = Math.round((100_000_000 * 6 / 100) * termDays / 365)
    expect(screen.getByText('estInterestReceivable')).toBeInTheDocument()
    expect(screen.getByText(`+${expected.toLocaleString('vi-VN')} ₫`)).toBeInTheDocument()
    // The old per-year figure (6,000,000 ₫) must NOT be shown.
    expect(screen.queryByText(`+${(6_000_000).toLocaleString('vi-VN')} ₫`)).not.toBeInTheDocument()
    expect(screen.queryByText('estInterestYr')).not.toBeInTheDocument()
  })

  it('hides the interest box until a maturity date is set', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }))
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))
    fireEvent.change(await screen.findByPlaceholderText('10.000.000'), { target: { value: '100000000' } })
    fireEvent.change(screen.getByPlaceholderText('5,5'), { target: { value: '6' } })

    expect(screen.queryByText('estInterestReceivable')).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — gold unit (issue #232)', () => {
  // Gold is valued per chỉ, so a lượng entry must be normalized: 1 lượng = 10 chỉ.
  it('normalizes a lượng entry to chỉ on save', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }))
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Gold'))          // asset type
    fireEvent.click(screen.getByText('unitLuong'))      // unit = lượng
    fireEvent.click(screen.getByRole('button', { name: 'PNJ' }))
    fireEvent.click(screen.getByRole('button', { name: 'goldKindBar' }))
    fireEvent.change(screen.getByTestId('buy-gold-qty-input'), { target: { value: '1' } })           // 1 lượng
    fireEvent.change(screen.getByTestId('buy-gold-price-input'), { target: { value: '92000000' } }) // ₫/lượng
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions'))
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.units).toBe(10)              // 1 lượng → 10 chỉ
      expect(body.unit_price).toBe(9_200_000)  // ₫ per chỉ
      expect(body.amount_vnd).toBe(92_000_000) // total unchanged
    })
  })
})

describe('AddTransactionSheet — asset-type chips are localized', () => {
  // Regression: ASSET_TYPES carries viLabel but the chips rendered enLabel
  // hardcoded, so the vi locale still showed "Fund / Bank / Gold".
  it('renders English labels in the en locale', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    expect(screen.getByText('Fund')).toBeInTheDocument()
    expect(screen.getByText('Bank')).toBeInTheDocument()
    expect(screen.getByText('Gold')).toBeInTheDocument()
  })

  it('renders Vietnamese labels in the vi locale', () => {
    mockLocale = 'vi'
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Quỹ đầu tư' })).toBeInTheDocument()
    expect(screen.getByText('Ngân hàng')).toBeInTheDocument()
    expect(screen.getByText('Vàng')).toBeInTheDocument()
    // The English labels must no longer be present.
    expect(screen.queryByText('Fund')).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — structured bank (bank_code)', () => {
  // PR0 of "Gộp nhiều nguồn": a deposit's bank is now a structured reference
  // (FK to the banks table), not parsed from the free-text name. The form loads
  // the bank list from /api/v1/banks and sends the chosen code as bank_code.
  const banks = [{ code: 'MB', name: 'MB Bank' }, { code: 'VCB', name: 'Vietcombank' }]
  const withBanks = (extra?: (url: string, init?: RequestInit) => Promise<unknown> | undefined) =>
    vi.fn((url: string, init?: RequestInit) => {
      const r = extra?.(url, init)
      if (r) return r
      if (String(url).includes('/api/v1/banks')) return Promise.resolve({ ok: true, json: () => Promise.resolve(banks) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })

  it('loads the bank list and posts the selected bank_code when creating a deposit', async () => {
    const fetchMock = withBanks()
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))                        // asset type = bank
    await screen.findByRole('option', { name: 'MB Bank' })           // bank list loaded
    fireEvent.change(screen.getByTestId('bank-select'), { target: { value: 'MB' } })
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '10000000' } })
    fillTerm('6', '2099-01-01')
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === 'POST')
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('bank')
      expect(body.bank_code).toBe('MB')
      expect(body.amount_vnd).toBe(10_000_000)
      // The selected bank's name becomes the deposit's stored name (no separate
      // deposit-name field anymore).
      expect(body.notes).toBe('MB Bank')
    })
  })

  it('prefills bank_code in edit mode and sends it on PUT', async () => {
    const fetchMock = withBanks()
    vi.stubGlobal('fetch', fetchMock)

    render(
      <AddTransactionSheet
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        existing={{
          transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-06-01',
          amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 6,
          expiry_date: '2026-12-01', notes: 'Sổ A', fund_id: null, goal_id: null, bank_code: 'VCB',
        }}
      />,
    )

    const sel = await screen.findByTestId('bank-select') as HTMLSelectElement
    await waitFor(() => expect(sel.value).toBe('VCB'))
    fireEvent.click(screen.getByText('saveChanges'))

    await waitFor(() => {
      const put = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions/tx1') && (c[1] as RequestInit)?.method === 'PUT')
      expect(put).toBeTruthy()
      const body = JSON.parse(String((put![1] as RequestInit).body))
      expect(body.asset_type).toBe('bank')
      expect(body.bank_code).toBe('VCB')
      // The user's own note survives an edit that does not touch it (#943).
      expect(body.notes).toBe('Sổ A')
    })
  })

  it('keeps the note typed with a bank selected (#943)', async () => {
    const fetchMock = withBanks()
    vi.stubGlobal('fetch', fetchMock)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))
    await screen.findByRole('option', { name: 'MB Bank' })
    fireEvent.change(screen.getByTestId('bank-select'), { target: { value: 'MB' } })
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '7000000' } })
    fillTerm('5.5', '2099-01-01')
    fireEvent.click(screen.getByTestId('note-open'))
    fireEvent.change(screen.getByPlaceholderText('notePlaceholder'), { target: { value: 'Tiền thưởng Tết của mẹ' } })
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === 'POST')
      expect(post).toBeTruthy()
      expect(JSON.parse(String((post![1] as RequestInit).body))).toMatchObject({ notes: 'Tiền thưởng Tết của mẹ', bank_code: 'MB' })
    })
  })

  it('keeps a note that is another bank’s name through an edit (#943)', async () => {
    const fetchMock = withBanks()
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()}
        existing={{
          transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-06-01',
          amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 6,
          expiry_date: '2026-12-01', notes: 'MB Bank', fund_id: null, goal_id: null, bank_code: 'VCB',
        }} />,
    )
    await screen.findByRole('option', { name: 'MB Bank' })
    expect(screen.getByPlaceholderText('notePlaceholder')).toHaveValue('MB Bank')
    fireEvent.click(screen.getByText('saveChanges'))
    await waitFor(() => {
      const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PUT')
      expect(put).toBeTruthy()
      expect(JSON.parse(String((put![1] as RequestInit).body))).toMatchObject({ notes: 'MB Bank', bank_code: 'VCB' })
    })
  })

  it('a deposit named after its bank opens with no note, and is renamed when its bank changes', async () => {
    const fetchMock = withBanks()
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()}
        existing={{
          transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-06-01',
          amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 6,
          expiry_date: '2026-12-01', notes: 'Vietcombank', fund_id: null, goal_id: null, bank_code: 'VCB',
        }} />,
    )
    await screen.findByRole('option', { name: 'MB Bank' })
    expect(screen.queryByPlaceholderText('notePlaceholder')).toBeNull()
    expect(screen.getByTestId('note-open')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('bank-select'), { target: { value: 'MB' } })
    fireEvent.click(screen.getByText('saveChanges'))
    await waitFor(() => {
      const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PUT')
      expect(put).toBeTruthy()
      expect(JSON.parse(String((put![1] as RequestInit).body))).toMatchObject({ notes: 'MB Bank', bank_code: 'MB' })
    })
  })

  it('renders no separate deposit-name field for a bank deposit — the bank is the name', async () => {
    const fetchMock = withBanks()
    vi.stubGlobal('fetch', fetchMock)

    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} />)

    fireEvent.click(screen.getByText('Bank'))
    await screen.findByTestId('bank-select')
    // The old free-text "Deposit name" field (label t('depositName')) is gone.
    expect(screen.queryByText('depositName')).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — a term deposit is saved whole (#815)', () => {
  const setup = () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/api/v1/banks')) return Promise.resolve({ ok: true, json: () => Promise.resolve([{ code: 'VCB', name: 'Vietcombank' }]) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)
    const sent = (method: string) => fetchMock.mock.calls
      .filter((c) => (c[1] as RequestInit)?.method === method)
      .map((c) => JSON.parse(String((c[1] as RequestInit).body)))
    return { sent }
  }
  const setMaturity = (value: string) =>
    fireEvent.change(screen.getByText('maturity').parentElement!.querySelector('input')!, { target: { value } })
  const save = () => fireEvent.click(screen.getByTestId('addtx-submit'))
  const prefill = { asset_type: 'bank' as const, goal_id: 'g1', amount_vnd: 2_000_000, investment_date: '2025-12-01' }

  it('term-deposit-required-fields', async () => {
    const { sent } = setup()
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} />)
    await screen.findByRole('option', { name: 'Vietcombank' })

    save()
    expect(screen.getByText('bankRequired')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('bank-select'), { target: { value: 'VCB' } })
    save()
    expect(screen.getByText('termRateRequired')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('5,5'), { target: { value: '6' } })
    save()
    expect(screen.getByText('maturityRequired')).toBeInTheDocument()

    // The day it was opened, or before: not a maturity.
    for (const notAfter of ['2025-12-01', '2025-06-01']) {
      setMaturity(notAfter)
      save()
      expect(screen.getByText('maturityNotAfterDeposit')).toBeInTheDocument()
    }
    expect(sent('POST')).toHaveLength(0)

    setMaturity('2026-06-01')
    save()
    await waitFor(() => expect(sent('POST')).toHaveLength(1))
    expect(sent('POST')[0]).toMatchObject({ bank_code: 'VCB', interest_rate: 6, expiry_date: '2026-06-01' })
  })

  it('a deposit saved before without a bank can still be edited, but not stripped of its rate', async () => {
    const { sent } = setup()
    render(<AddTransactionSheet open onClose={vi.fn()}
      existing={{
        transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-06-01',
        amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 6,
        expiry_date: '2026-12-01', notes: 'Sổ A', fund_id: null, goal_id: null, bank_code: null,
      }} />)
    const rate = await screen.findByPlaceholderText('5,5')
    fireEvent.change(rate, { target: { value: '' } })
    save()
    expect(screen.getByText('termRateRequired')).toBeInTheDocument()
    expect(sent('PUT')).toHaveLength(0)

    fireEvent.change(rate, { target: { value: '5' } })
    save()
    await waitFor(() => expect(sent('PUT')).toHaveLength(1))
    expect(sent('PUT')[0]).toMatchObject({ interest_rate: 5, notes: 'Sổ A' })
  })
})

describe('AddTransactionSheet — a refused save points at the field (#880)', () => {
  it('form-error-next-to-field', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      const body = u.includes('/api/funds') ? { funds: [{ id: 'f1', name: 'Fund One', nav: 20000, code: 'F1' }] }
        : u.includes('/api/v1/banks') ? [{ code: 'VCB', name: 'Vietcombank' }]
        : u.includes('/dashboard/overview') ? { goals: [], unallocated: {
          funds: [{ fundId: 'f1', fundName: 'Fund One', quantity: 100, currentNAV: 20000, currentValue: 2_000_000, purchasePrice: 20000, costBasis: 2_000_000, profitLossPercentage: 0 }],
          nonFunds: [
            { transactionId: 'b1', type: 'bank', amount: 5_000_000, currentValue: 5_000_000, interestRate: 6, units: null, notes: 'Book' },
            { transactionId: 'g1', type: 'gold', amount: 9_000_000, currentValue: 9_000_000, interestRate: null, units: 1, notes: 'PNJ' },
          ] } }
        : _init?.method === 'POST' ? { error: 'Refused by the server' } : []
      return Promise.resolve({ ok: _init?.method !== 'POST', json: () => Promise.resolve(body) })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    const fund = await screen.findByRole('option', { name: /Fund One/ })

    const save = () => fireEvent.click(screen.getByTestId('addtx-submit'))
    const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
    // The message is read out with the field it is about, and the field has the focus.
    const refusedAt = (label: string, message: string) => {
      const field = screen.queryByRole('combobox', { name: label }) ?? screen.getByLabelText(label)
      expect(field).toHaveFocus()
      expect(field).toBeInvalid()
      expect(field).toHaveAccessibleDescription(message)
      expect(screen.getAllByText(message)).toHaveLength(1)
      return field
    }

    // Fund buy: which fund, then for how much.
    expect(screen.getByTestId('trade-missing')).toHaveTextContent('fundRequired')
    save()
    refusedAt('pickFund', 'fundRequired')
    fireEvent.click(fund)
    save()
    type(refusedAt('purchaseAmount', 'amountRequired'), '1000000')
    expect(screen.queryByText('amountRequired')).not.toBeInTheDocument()

    // A bank deposit: field by field, in the order they are on screen.
    fireEvent.click(screen.getByText('Bank'))
    await screen.findByTestId('bank-select')
    save()
    type(refusedAt('bank', 'bankRequired'), 'VCB')
    save()
    type(refusedAt('principal', 'amountRequired'), '1000000')
    save()
    type(refusedAt('rate', 'termRateRequired'), '6')
    save()
    type(refusedAt('maturity', 'maturityRequired'), '2020-01-01')
    save()
    refusedAt('maturity', 'maturityNotAfterDeposit')

    // Gold: which of them is missing.
    fireEvent.click(screen.getByText('Gold'))
    save()
    refusedAt('provider', 'goldProviderRequired')
    fireEvent.click(screen.getByRole('button', { name: 'SJC' }))
    // The brand does not say what it is.
    save()
    refusedAt('goldKind', 'goldKindRequired')
    fireEvent.click(screen.getByRole('button', { name: 'goldKindRing' }))
    save()
    type(refusedAt('qty', 'goldQtyRequired'), '1')
    save()
    type(refusedAt('sumPrice / unitChi (₫)', 'goldPriceRequired'), '9000000')
    const day = (screen.getByLabelText('date') as HTMLInputElement).value
    type(screen.getByLabelText('date'), '')
    save()
    type(refusedAt('date', 'dateRequired'), day)

    // What only the server can refuse has no field: it is said by the button.
    save()
    expect(await screen.findByText('Refused by the server')).toHaveAttribute('role', 'alert')

    // Selling: the button answers instead of staying silent.
    fireEvent.click(screen.getByText('sell'))
    fireEvent.click(await screen.findByRole('option', { name: /PNJ/ }))
    save()
    expect(screen.getByTestId('sell-gold-qty-input')).toHaveFocus()
    expect(screen.getByTestId('sell-gold-qty-input')).toHaveAccessibleDescription(/goldQtyRequired/)
    // Another asset is still a sale, of something not chosen yet.
    fireEvent.click(screen.getByText('Fund'))
    save()
    refusedAt('pickSell', 'holdingRequired')
    fireEvent.click(screen.getByRole('option', { name: /Fund One/ }))
    // Over what is held: said while typing, without a save.
    type(screen.getByTestId('sell-units-input'), '101')
    expect(screen.getByTestId('sell-units-input')).toBeInvalid()
    save()
    expect(screen.getByTestId('sell-units-input')).toHaveFocus()
    fireEvent.click(screen.getByText('Bank'))
    fireEvent.click(screen.getByRole('option', { name: /Book/ }))
    type(screen.getByTestId('sell-amount-input'), '1000000')
    save()
    expect(screen.getByTestId('sell-interest-input')).toHaveFocus()

    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')).toHaveLength(1)
  })
})

describe('AddTransactionSheet — Save stays in reach on a phone (#908)', () => {
  it('transaction-form-mobile-footer', async () => {
    const { container } = render(<AddTransactionSheet open onClose={vi.fn()} />)
    const scroller = Array.from(container.querySelectorAll<HTMLElement>('div')).find((el) => el.style.overflowY === 'auto')!
    expect(scroller).toContainElement(screen.getByTestId('buy-amount-input'))
    expect(scroller).not.toContainElement(screen.getByTestId('addtx-submit'))
    expect(scroller).not.toContainElement(screen.getByText('cancel'))
    expect(screen.getByRole('dialog')).toContainElement(screen.getByTestId('addtx-submit'))
  })

  it('shrinks to the screen left above the on-screen keyboard', () => {
    const vv = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: window.innerHeight })
    vi.stubGlobal('visualViewport', vv)
    try {
      render(<AddTransactionSheet open onClose={vi.fn()} />)
      const overlay = screen.getByTestId('dialog-overlay')
      const resize = (height: number, offsetTop: number) => act(() => { Object.assign(vv, { height, offsetTop }); vv.dispatchEvent(new Event('resize')) })

      resize(window.innerHeight - 300, 40)
      expect(overlay.style.inset).toMatch(/^40px 0/)
      expect(overlay.style.height).toBe(`${window.innerHeight - 300}px`)

      resize(window.innerHeight, 0)
      expect(overlay.style.height).toBe('')
      expect(overlay.style.inset).toMatch(/^0(px)?$/)
    } finally {
      vi.stubGlobal('visualViewport', undefined)
    }
  })
})

describe('AddTransactionSheet — a flexible deposit can carry a rate (#870)', () => {
  it('flexible-deposit-rate', async () => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }))
    vi.stubGlobal('fetch', fetchMock)
    const sent = (method: string) => fetchMock.mock.calls.filter((c) => c[1]?.method === method).map((c) => JSON.parse(String(c[1]!.body)))
    const openFlex = () => {
      const view = render(<AddTransactionSheet open onClose={vi.fn()} />)
      fireEvent.click(screen.getByText('Bank'))
      return view
    }

    // Without a rate, then with one.
    for (const [typed, stored] of [['', null], ['0,5', 0.5]] as const) {
      const { unmount } = openFlex()
      fireEvent.click(await screen.findByTestId('deposit-type-flex'))
      fireEvent.change(screen.getByLabelText('principal'), { target: { value: '10000000' } })
      if (typed) fireEvent.change(screen.getByLabelText('rate'), { target: { value: typed } })
      const before = sent('POST').length
      fireEvent.click(screen.getByTestId('addtx-submit'))
      await waitFor(() => expect(sent('POST')).toHaveLength(before + 1))
      expect(sent('POST')[before]).toMatchObject({ asset_type: 'bank', interest_rate: stored, expiry_date: null })
      unmount()
    }

    // Opened again: still flexible, with the rate, and saved as such.
    render(<AddTransactionSheet open onClose={vi.fn()} existing={{
      transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-06-01', amount_vnd: 10_000_000, unit_price: null, units: null,
      interest_rate: 0.5, expiry_date: null, notes: null, fund_id: null, goal_id: null, bank_code: null,
    }} />)
    await waitFor(() => expect(screen.getByLabelText('rate')).toHaveValue('0,5'))
    expect(screen.getByTestId('deposit-type-flex')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(sent('PUT')).toHaveLength(1))
    expect(sent('PUT')[0]).toMatchObject({ interest_rate: 0.5, expiry_date: null })
  })
})

describe('AddTransactionSheet — prefill create mode (plan contribution)', () => {
  it('posts a new bank deposit carrying plan_id and goal_id', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [{ goal_id: 'g1', goal_name: 'Retirement' }] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <AddTransactionSheet
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        prefill={{ asset_type: 'bank', goal_id: 'g1', amount_vnd: 2_000_000, plan_id: 'plan-1', investment_date: '2026-06-01' }}
      />,
    )

    // The goal has no book, so once its books load the sheet opens a new deposit.
    await screen.findByTestId('bank-select')
    fireEvent.click(screen.getByTestId('deposit-type-flex'))
    fireEvent.click(screen.getByTestId('addtx-submit'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === 'POST')
      expect(post).toBeTruthy()
      const body = JSON.parse(String((post![1] as RequestInit).body))
      expect(body.asset_type).toBe('bank')
      expect(body.plan_id).toBe('plan-1')
      expect(body.goal_id).toBe('g1')
      expect(body.amount_vnd).toBe(2_000_000)
    })
  })
})

// Moved down from e2e/add-transaction.spec.ts (#597). The asset-type chips, the
// direction pair and its bank relabelling, and the two footer actions are all
// prop-driven rendering — a real browser proved nothing here beyond six extra
// page loads. The one sheet behaviour that genuinely needs a browser (the title
// sitting outside every scroll container, which depends on real layout) stays
// in the E2E spec.
describe('AddTransactionSheet — asset type / direction matrix', () => {
  it('offers all three asset types', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    for (const label of ['Fund', 'Bank', 'Gold']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
  })

  it('offers Buy and Sell for a fund', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'buy' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'sell' })).toBeInTheDocument()
  })

  it('relabels the directions Deposit / Withdraw once Bank is selected', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Bank' }))

    expect(screen.getByRole('button', { name: 'deposit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'withdraw' })).toBeInTheDocument()
    // The fund wording must be gone, not merely joined by the bank wording.
    expect(screen.queryByRole('button', { name: 'buy' })).not.toBeInTheDocument()
  })

  it('renders the Cancel and Save actions', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'cancel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'saveBuy' })).toBeInTheDocument()
  })

  it('closes when Cancel is clicked', () => {
    const onClose = vi.fn()
    render(<AddTransactionSheet open onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'cancel' }))
    expect(onClose).toHaveBeenCalled()
  })
})

// /api/v1/savings-goals now returns only ACTIVE goals unless asked otherwise
// (#650). This sheet is the edit form for every bank / gold / fund holding, so a
// holding filed under a finished goal arrived with a goal_id that had no option
// to match: the select showed "No goal" while the form still held — and would
// re-send — the finished goal's id. It must ask for the archived goals too, show
// the one this holding belongs to, and keep it unpickable as a destination.
describe('AddTransactionSheet — a holding filed under a finished goal', () => {
  const goals = [
    { goal_id: 'g-active', goal_name: 'Emergency', completed_at: null },
    { goal_id: 'g-done', goal_name: 'House', completed_at: '2026-08-01T00:00:00Z' },
    { goal_id: 'g-other-done', goal_name: 'Car', completed_at: '2026-07-01T00:00:00Z' },
  ]
  const existing = {
    transaction_id: 't1', asset_type: 'bank', investment_date: '2026-06-01',
    amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 5,
    expiry_date: null, notes: null, fund_id: null, goal_id: 'g-done',
  }

  // The active-only answer is what the server really gives an unqualified GET,
  // so a sheet that forgets ?status=all fails here rather than passing on a mock.
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('savings-goals')) {
        const all = url.includes('status=all')
        return Promise.resolve({ json: () => Promise.resolve({ goals: all ? goals : goals.filter((g) => !g.completed_at) }) })
      }
      return Promise.resolve({ json: () => Promise.resolve([]) })
    }))
  })

  it('shows the finished goal the holding belongs to, locked', async () => {
    render(<AddTransactionSheet open onClose={vi.fn()} existing={existing} />)

    const select = await screen.findByTestId('addtx-goal-select')
    await waitFor(() => expect(within(select).getByRole('option', { name: 'House' })).toBeInTheDocument())
    expect((select as HTMLSelectElement).value).toBe('g-done')
    expect(within(select).getByRole('option', { name: 'House' })).toBeDisabled()
  })

  it('leaves every other finished goal out of the picker', async () => {
    render(<AddTransactionSheet open onClose={vi.fn()} existing={existing} />)

    const select = await screen.findByTestId('addtx-goal-select')
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Emergency' })).toBeEnabled())
    expect(within(select).queryByRole('option', { name: 'Car' })).toBeNull()
  })
})

describe('AddTransactionSheet — edit mode savings type', () => {
  const banks = [{ code: 'NCB', name: 'NCB' }]
  const withBanks = () =>
    vi.fn((url: string) => {
      if (String(url).includes('/api/v1/banks')) return Promise.resolve({ ok: true, json: () => Promise.resolve(banks) })
      if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
    })

  const deposit = {
    transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-09-04',
    amount_vnd: 9_500_000, unit_price: null, units: null, interest_rate: 4.75,
    expiry_date: '2026-09-03', notes: null, fund_id: null, goal_id: null, bank_code: 'NCB',
  }
  // A book — anchor or tranche — is the rows that carry a deposit_group_id.
  const book = { ...deposit, deposit_group_id: 'tx1', top_up_lock_days: 30 }

  it('prefills "accumulating" for a deposit book, not the term fallback', async () => {
    vi.stubGlobal('fetch', withBanks())

    render(<AddTransactionSheet open onClose={vi.fn()} existing={book} />)

    const accumulating = await screen.findByTestId('deposit-type-accumulating')
    expect(accumulating).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('deposit-type-term')).toHaveAttribute('aria-pressed', 'false')
  })

  it('prefills the book top-up lock window', async () => {
    vi.stubGlobal('fetch', withBanks())

    render(<AddTransactionSheet open onClose={vi.fn()} existing={book} />)

    await screen.findByTestId('deposit-type-accumulating')
    expect((screen.getByPlaceholderText('30') as HTMLInputElement).value).toBe('30')
  })

  it('does not offer converting a book to another savings type — the PUT cannot do it', async () => {
    vi.stubGlobal('fetch', withBanks())

    render(<AddTransactionSheet open onClose={vi.fn()} existing={book} />)

    const term = await screen.findByTestId('deposit-type-term')
    expect(term).toBeDisabled()
    fireEvent.click(term)
    expect(screen.getByTestId('deposit-type-accumulating')).toHaveAttribute('aria-pressed', 'true')
  })

  it('still prefills "term" for a plain deposit, and leaves the type editable', async () => {
    vi.stubGlobal('fetch', withBanks())

    render(<AddTransactionSheet open onClose={vi.fn()} existing={deposit} />)

    const term = await screen.findByTestId('deposit-type-term')
    expect(term).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('deposit-type-flex')).toBeEnabled()
  })
})

// ─── Saving onto a row the server no longer has (#721) ────────────────────────
//
// A pending DCA row's transaction_id is not stable: seed_and_sync_plan_dca
// deletes it when the month is skipped or the fund's DCA goes off, and re-inserts
// a brand-new row when that reverses. Any page still holding the old id saves
// onto a row that no longer exists — and the answer used to be the server's raw
// English "Transaction not found" painted into a Vietnamese form, above a Save
// button that could only ever fail again.

describe('AddTransactionSheet — the row is gone', () => {
  const banks = [{ code: 'MB', name: 'MB Bank' }, { code: 'VCB', name: 'Vietcombank' }]
  const gone = vi.fn((url: string, init?: RequestInit) => {
    if (String(url).includes('/api/v1/banks')) return Promise.resolve({ ok: true, json: () => Promise.resolve(banks) })
    if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [] }) })
    if ((init as RequestInit)?.method === 'PUT') {
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Transaction not found' }) })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
  })

  const existing = {
    transaction_id: 'tx-gone', asset_type: 'bank' as const, investment_date: '2026-06-01',
    amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 6,
    expiry_date: '2026-12-01', notes: 'Sổ A', fund_id: null, goal_id: null, bank_code: 'VCB',
  }

  // Returns once the PUT has actually been answered — a bare waitFor on "the
  // English is absent" passes on the first tick, before the request resolves.
  async function saveOntoMissingRow(props: Record<string, unknown> = {}) {
    gone.mockClear()
    vi.stubGlobal('fetch', gone)
    render(<AddTransactionSheet open onClose={vi.fn()} existing={existing} {...props} />)
    const sel = await screen.findByTestId('bank-select') as HTMLSelectElement
    await waitFor(() => expect(sel.value).toBe('VCB'))
    fireEvent.click(screen.getByText('saveChanges'))
    await waitFor(() =>
      expect(gone.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PUT')).toBe(true),
    )
  }

  it('never shows the server its own English back to the user', async () => {
    await saveOntoMissingRow({ onStale: vi.fn() })

    expect(screen.queryByText('Transaction not found')).not.toBeInTheDocument()
  })

  // The list this sheet was opened from is the thing that is out of date, so the
  // sheet cannot fix itself by staying open: it hands the screen back and asks
  // for a reload.
  it('closes and asks its opener to reload, rather than offering a save that cannot work', async () => {
    const onClose = vi.fn()
    const onStale = vi.fn()
    await saveOntoMissingRow({ onClose, onStale })

    await waitFor(() => expect(onStale).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
  })

  // Success is a different story and must not be told here.
  it('does not report a save that never happened', async () => {
    const onSaved = vi.fn()
    const onStale = vi.fn()
    await saveOntoMissingRow({ onSaved, onStale })

    await waitFor(() => expect(onStale).toHaveBeenCalled())
    expect(onSaved).not.toHaveBeenCalled()
  })
})

describe('AddTransactionSheet — a term deposit\'s target fund', () => {
  // Where a term deposit's money goes at maturity when it is not renewed
  // (20261001000001). Offered only for a term deposit, and defaulted to the
  // fund whose DCA feeds the deposit's goal — the money was parked from that
  // DCA in the first place.
  const funds = [
    { id: 'f-e1', name: 'VFMVN30 ETF', code: 'E1VFVN30', nav: 25_000, is_dca: true, dca_goal_id: 'g1' },
    { id: 'f-other', name: 'DCDS', code: 'DCDS', nav: 90_000, is_dca: false, dca_goal_id: null },
  ]
  const fetchWith = () => vi.fn((url: string, _init?: RequestInit) => {
    if (String(url).includes('/api/v1/banks')) return Promise.resolve({ ok: true, json: () => Promise.resolve([{ code: 'VCB', name: 'Vietcombank' }]) })
    if (String(url).includes('/api/funds')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ funds }) })
    if (String(url).includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [{ goal_id: 'g1', goal_name: 'Wealth Max' }] }) })
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
  })
  const sent = (fetchMock: ReturnType<typeof fetchWith>, method: string) => {
    const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/investment-transactions') && (c[1] as RequestInit)?.method === method)
    return call ? JSON.parse(String((call[1] as RequestInit).body)) : undefined
  }

  it('offers the target fund for a term deposit only', async () => {
    vi.stubGlobal('fetch', fetchWith())
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByText('Bank'))

    expect(await screen.findByTestId('target-fund-select')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'E1VFVN30 — VFMVN30 ETF' })).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('deposit-type-accumulating'))
    expect(screen.queryByTestId('target-fund-select')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('deposit-type-flex'))
    expect(screen.queryByTestId('target-fund-select')).not.toBeInTheDocument()
  })

  it("defaults to the fund whose DCA feeds the deposit's goal, and posts it", async () => {
    const fetchMock = fetchWith()
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()}
        prefill={{ asset_type: 'bank', goal_id: 'g1', amount_vnd: 10_000_000, investment_date: '2026-06-01' }} />,
    )

    const sel = await screen.findByTestId('target-fund-select') as HTMLSelectElement
    await waitFor(() => expect(sel.value).toBe('f-e1'))
    // A term deposit: a rate and a maturity, without which there is no "at maturity".
    fireEvent.change(screen.getByTestId('bank-select'), { target: { value: 'VCB' } })
    fillTerm('6', '2027-04-01')
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(sent(fetchMock, 'POST')?.target_fund_id).toBe('f-e1'))
  })

  it('keeps the user\'s own choice, including "none"', async () => {
    const fetchMock = fetchWith()
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()}
        prefill={{ asset_type: 'bank', goal_id: 'g1', amount_vnd: 10_000_000, investment_date: '2026-06-01' }} />,
    )

    const sel = await screen.findByTestId('target-fund-select') as HTMLSelectElement
    await waitFor(() => expect(sel.value).toBe('f-e1'))
    fireEvent.change(sel, { target: { value: '' } })
    fireEvent.change(screen.getByTestId('bank-select'), { target: { value: 'VCB' } })
    fillTerm('6', '2027-04-01')
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(sent(fetchMock, 'POST')).toBeTruthy())
    expect(sent(fetchMock, 'POST').target_fund_id).toBeNull()
  })

  it('prefills the stored target fund in edit mode and sends it on PUT', async () => {
    const fetchMock = fetchWith()
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()}
        existing={{
          transaction_id: 'tx1', asset_type: 'bank', investment_date: '2026-06-01',
          amount_vnd: 10_000_000, unit_price: null, units: null, interest_rate: 6,
          expiry_date: '2026-12-01', notes: null, fund_id: null, goal_id: 'g1', bank_code: null,
          target_fund_id: 'f-other',
        }} />,
    )

    const sel = await screen.findByTestId('target-fund-select') as HTMLSelectElement
    // The stored choice wins over the goal's DCA default.
    await waitFor(() => expect(sel.value).toBe('f-other'))
    fireEvent.click(screen.getByText('saveChanges'))
    await waitFor(() => expect(sent(fetchMock, 'PUT')?.target_fund_id).toBe('f-other'))
  })
})

describe('AddTransactionSheet — "Deposit into": an existing book or a new one (#782)', () => {
  const anchor = (id: string, over: Record<string, unknown> = {}) => ({
    transaction_id: id, goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
    deposit_group_id: id, successor_deposit_tx_id: null, expiry_date: '2099-01-01', top_up_lock_days: null,
    notes: `Book ${id}`, interest_rate: 5, investment_date: '2026-01-01', ...over,
  })
  const fetchWith = (books: unknown[] | 'fail') => vi.fn((url: string, _init?: RequestInit) => {
    const u = String(url)
    if (u.includes('/api/funds')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ funds: [] }) })
    if (u.includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [{ goal_id: 'g1', goal_name: 'Y Tế' }] }) })
    if (u.includes('/investment-transactions?')) {
      return books === 'fail'
        ? Promise.resolve({ ok: false, json: () => Promise.resolve({}) })
        : Promise.resolve({ ok: true, json: () => Promise.resolve({ transactions: books }) })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
  })
  const prefill = { asset_type: 'bank' as const, goal_id: 'g1', amount_vnd: 3_000_000, investment_date: '2026-11-04' }
  const posted = (m: ReturnType<typeof fetchWith>) => {
    const c = m.mock.calls.find((x) => (x[1] as RequestInit)?.method === 'POST')
    return c ? JSON.parse(String((c[1] as RequestInit).body)) : undefined
  }
  const choice = (name: RegExp | string) => screen.getByRole('radio', { name })

  it('picks the goal\'s only open book, asks nothing the book already knows, and tops it up', async () => {
    const m = fetchWith([anchor('b1')])
    vi.stubGlobal('fetch', m)
    const onSaved = vi.fn()
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={onSaved} prefill={prefill} />)

    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
    // Bank, deposit type, maturity and lock window belong to the book.
    expect(screen.queryByTestId('bank-select')).not.toBeInTheDocument()
    expect(screen.queryByTestId('deposit-type-accumulating')).not.toBeInTheDocument()
    expect(screen.queryByText('maturity')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(posted(m)).toBeTruthy())
    expect(posted(m)).toMatchObject({ tops_up_deposit_id: 'b1', amount_vnd: 3_000_000, asset_type: 'bank', interest_rate: 5 })
    // The opener can say where the money went.
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ amount: 3_000_000, bookName: 'Book b1' }))
  })

  it('makes no choice when several books are open, and will not save until one is made', async () => {
    const m = fetchWith([anchor('b1'), anchor('b2')])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} />)

    await waitFor(() => expect(choice(/Book b2/)).toBeInTheDocument())
    expect(choice(/Book b1/)).not.toBeChecked()
    expect(choice(/Book b2/)).not.toBeChecked()
    expect(screen.getByTestId('addtx-submit')).toBeDisabled()
    expect(screen.getByTestId('addtx-submit')).toHaveTextContent('chooseBook')

    fireEvent.click(choice('newBook'))
    expect(screen.getByTestId('addtx-submit')).not.toBeDisabled()
    // A new deposit asks the questions a new deposit needs.
    expect(screen.getByTestId('deposit-type-accumulating')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('deposit-type-flex'))
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(posted(m)).toBeTruthy())
    expect(posted(m)).not.toHaveProperty('tops_up_deposit_id')
  })

  it('shows a book that cannot take money today, says why, and offers its successor', async () => {
    vi.stubGlobal('fetch', fetchWith([anchor('b1', { expiry_date: '2026-11-20', top_up_lock_days: 30 })]))
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} />)

    await waitFor(() => expect(choice(/Book b1/)).toBeDisabled())
    expect(screen.getByTestId('book-reason-b1')).toHaveTextContent('bookLocked')
    // No open book → the one place the money can go is a new book.
    expect(choice('newBook')).toBeChecked()
    fireEvent.click(screen.getByTestId('book-successor-b1'))
    expect(await screen.findByRole('dialog', { name: /successor|kế nhiệm/i })).toBeInTheDocument()
  })

  it('goes straight to a new deposit when the goal has no book at all', async () => {
    vi.stubGlobal('fetch', fetchWith([]))
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} />)
    expect(await screen.findByTestId('deposit-type-term')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'newBook' })).not.toBeInTheDocument()
  })

  it('says the books failed to load and will not open a new book over them', async () => {
    const m = fetchWith('fail')
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} />)

    expect(await screen.findByTestId('books-load-error')).toBeInTheDocument()
    expect(screen.queryByTestId('deposit-type-term')).not.toBeInTheDocument()
    expect(screen.getByTestId('addtx-submit')).toBeDisabled()

    m.mockImplementation(fetchWith([anchor('b1')]))
    fireEvent.click(screen.getByTestId('books-load-retry'))
    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
  })

  it('says up front when the amount will count as a pending recurring saving', async () => {
    vi.stubGlobal('fetch', fetchWith([anchor('b1')]))
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} pendingRecurring={[{ name: 'PVcomBank', amount: 3_000_000 }]} />)
    expect(await screen.findByTestId('recurring-match')).toBeInTheDocument()
  })

  it('offers no withdrawal when opened to add money', async () => {
    vi.stubGlobal('fetch', fetchWith([]))
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} depositOnly />)
    await screen.findByTestId('deposit-type-term')
    expect(screen.queryByRole('button', { name: 'withdraw' })).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — "Record" a recurring saving in the same sheet (#782)', () => {
  const anchor = (id: string, over: Record<string, unknown> = {}) => ({
    transaction_id: id, goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
    deposit_group_id: id, successor_deposit_tx_id: null, expiry_date: '2099-01-01', top_up_lock_days: null,
    notes: `Book ${id}`, interest_rate: 5, investment_date: '2026-01-01', ...over,
  })
  const fetchWith = (books: unknown[]) => vi.fn((url: string, _init?: RequestInit) => {
    const u = String(url)
    if (u.includes('/savings-goals')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ goals: [{ goal_id: 'g1', goal_name: 'Y Tế' }] }) })
    if (u.includes('/investment-transactions?')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ transactions: books }) })
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  })
  const prefill = { asset_type: 'bank' as const, goal_id: 'g1', amount_vnd: 3_000_000, investment_date: '2026-11-04', plan_id: 'plan-1' }
  const record = { savingId: 's1', name: 'PVcomBank', amount: 3_000_000, ym: '2026-11', planId: 'plan-1', linkedBookId: 'b1' }
  const planLine = { name: 'PVcomBank', planned: 3_000_000, contributed: 0 }
  const postTo = (m: ReturnType<typeof fetchWith>) => {
    const c = m.mock.calls.find((x) => (x[1] as RequestInit)?.method === 'POST')
    return c ? { url: String(c[0]), body: JSON.parse(String((c[1] as RequestInit).body)) } : undefined
  }
  const choice = (name: RegExp | string) => screen.getByRole('radio', { name })

  it('says which recurring it records, starts on the linked book, and files the month through the recurring\'s top-up', async () => {
    const m = fetchWith([anchor('b2'), anchor('b1')])
    vi.stubGlobal('fetch', m)
    const onSaved = vi.fn()
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={onSaved} prefill={prefill} depositOnly record={record} planLine={planLine} />)

    expect(screen.getByRole('dialog', { name: 'recordTitle' })).toBeInTheDocument()
    expect(screen.getByTestId('record-context')).toBeInTheDocument()
    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
    expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'full')

    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)).toEqual({
      url: '/api/v1/recurring-savings/s1/topup',
      body: { book_id: 'b1', amount_vnd: 3_000_000, interest_rate: 5, investment_date: '2026-11-04', ym: '2026-11', plan_id: 'plan-1' },
    })
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ amount: 3_000_000, bookName: 'Book b1' }))
  })

  // A recurring saving is a bank deposit toward its own goal: recording it into
  // a fund, gold or another goal could only file the month in the wrong place.
  it('asks neither the asset type nor the goal when recording a recurring', async () => {
    vi.stubGlobal('fetch', fetchWith([anchor('b1')]))
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} depositOnly record={record} planLine={planLine} />)
    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
    expect(screen.queryByText('Gold')).not.toBeInTheDocument()
    expect(screen.queryByTestId('addtx-goal-select')).not.toBeInTheDocument()
  })

  it('records into another book as an ordinary top-up, and says what the line still misses', async () => {
    const m = fetchWith([anchor('b2'), anchor('b1')])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={record} planLine={planLine} />)

    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
    fireEvent.click(choice(/Book b2/))
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '2500000' } })
    expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'partial')
    expect(screen.getByTestId('plan-line-preview')).toHaveTextContent('500.000')
    expect(screen.queryByTestId('recurring-match')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.url).toBe('/api/v1/investment-transactions')
    expect(postTo(m)!.body).toMatchObject({ tops_up_deposit_id: 'b2', amount_vnd: 2_500_000, recurring_saving_id: 's1' })
  })

  // Follow-up to #342: a new deposit holding this month's saving on top of other
  // money is written with the month's fulfillment, not tied to the plan.
  it('folds the month into a new deposit larger than the planned amount', async () => {
    const m = fetchWith([])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, linkedBookId: null }} planLine={planLine} />)

    await waitFor(() => expect(screen.getByPlaceholderText('10.000.000')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '103000000' } })
    expect(screen.getByTestId('record-folds')).toBeInTheDocument()
    expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'full')

    fireEvent.click(screen.getByTestId('deposit-type-flex'))
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.url).toBe('/api/v1/investment-transactions')
    expect(postTo(m)!.body).toMatchObject({ amount_vnd: 103_000_000, goal_id: 'g1', folds_recurring_saving_id: 's1', plan_id: null })
  })

  it('records the planned amount into a new deposit the usual way, tied to the plan', async () => {
    const m = fetchWith([])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, linkedBookId: null }} planLine={planLine} />)

    await waitFor(() => expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'full'))
    expect(screen.queryByTestId('record-folds')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('deposit-type-flex'))
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.body).toMatchObject({ amount_vnd: 3_000_000, plan_id: 'plan-1', recurring_saving_id: 's1' })
    expect(postTo(m)!.body).not.toHaveProperty('folds_recurring_saving_id')
  })

  it('counts a larger deposit whole when the user says so', async () => {
    const m = fetchWith([])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, linkedBookId: null }} planLine={planLine} />)
    await waitFor(() => expect(screen.getByPlaceholderText('10.000.000')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '4000000' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'recordWhole' }))
    expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'over')
    fireEvent.click(screen.getByTestId('deposit-type-flex'))
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.body).toMatchObject({ amount_vnd: 4_000_000, plan_id: 'plan-1', recurring_saving_id: 's1' })
  })

  it('tops up a month that already has money in, without folding', async () => {
    const m = fetchWith([])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={{ ...prefill, amount_vnd: 1_000_000 }} depositOnly
      record={{ ...record, linkedBookId: null, amount: 1_000_000, planned: 3_000_000, contributed: 2_000_000 }} planLine={{ ...planLine, contributed: 2_000_000 }} />)
    expect(screen.getByRole('dialog', { name: 'recordMoreTitle' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'full'))
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '5000000' } })
    expect(screen.queryByTestId('record-folds')).not.toBeInTheDocument()
    expect(screen.getByTestId('plan-line-preview')).toHaveAttribute('data-status', 'over')
  })

  it('recurring-saving-remembers-bank', async () => {
    const term = (id: string, over: Record<string, unknown>) => anchor(id, { deposit_group_id: null, amount_vnd: 3_000_000, ...over })
    const m = vi.fn((url: string, init?: RequestInit) => String(url).includes('/banks')
      ? Promise.resolve({ ok: true, json: () => Promise.resolve([{ code: 'VCB', name: 'Vietcombank' }, { code: 'TCB', name: 'Techcombank' }]) })
      : fetchWith([
        term('older', { bank_code: 'VCB', interest_rate: 4.9, investment_date: '2026-09-04', expiry_date: '2026-12-04' }),
        term('last', { bank_code: 'VCB', interest_rate: 5.2, investment_date: '2026-10-04', expiry_date: '2027-04-04' }),
        // Another recurring of the same goal and amount, recorded later.
        term('other', { bank_code: 'TCB', interest_rate: 6, investment_date: '2026-10-09', expiry_date: '2027-10-09' }),
      ])(url, init))
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, name: 'VCB', linkedBookId: null }} />)

    await screen.findByTestId('record-prefilled')
    await waitFor(() => expect(screen.getByPlaceholderText('5,5')).toHaveValue('5,2'))
    expect(m.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'POST')).toBe(false)
    // Nothing left to fill in: six months again, from this deposit's own date.
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m as ReturnType<typeof fetchWith>)).toBeTruthy())
    expect(postTo(m as ReturnType<typeof fetchWith>)!.body).toMatchObject({
      bank_code: 'VCB', interest_rate: 5.2, investment_date: '2026-11-04', expiry_date: '2027-05-04', plan_id: 'plan-1',
    })
  })

  it('moves the prefilled maturity with the deposit date, and leaves one typed by hand', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => String(url).includes('/banks')
      ? Promise.resolve({ ok: true, json: () => Promise.resolve([{ code: 'VCB', name: 'Vietcombank' }]) })
      : fetchWith([
        anchor('last', { deposit_group_id: null, amount_vnd: 3_000_000, bank_code: 'VCB', interest_rate: 5.2, investment_date: '2025-10-04', expiry_date: '2026-10-04' }),
      ])(url, init)))
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, name: 'VCB', linkedBookId: null }} />)
    await screen.findByTestId('record-prefilled')
    const [maturity, date] = [...document.querySelectorAll<HTMLInputElement>('input[type="date"]')]
    await waitFor(() => expect(maturity).toHaveValue('2027-11-04'))
    expect(screen.getByTestId('actual-term')).toBeInTheDocument()
    fireEvent.change(date, { target: { value: '2026-11-20' } })
    await waitFor(() => expect(maturity).toHaveValue('2027-11-20'))
    fireEvent.change(date, { target: { value: '2026-11-22' } })
    await waitFor(() => expect(maturity).toHaveValue('2027-11-22'))
    fireEvent.change(maturity, { target: { value: '2027-05-01' } })
    fireEvent.change(date, { target: { value: '2026-11-10' } })
    expect(maturity).toHaveValue('2027-05-01')
  })

  // A flexible deposit can carry a rate (#870), so only its maturity tells it apart.
  it('repeats a flexible deposit as flexible, with its rate', async () => {
    const m = vi.fn((url: string, init?: RequestInit) => String(url).includes('/banks')
      ? Promise.resolve({ ok: true, json: () => Promise.resolve([{ code: 'VCB', name: 'Vietcombank' }]) })
      : fetchWith([
        anchor('last', { deposit_group_id: null, amount_vnd: 3_000_000, bank_code: 'VCB', interest_rate: 0.5, investment_date: '2026-10-04', expiry_date: null }),
      ])(url, init))
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, name: 'VCB', linkedBookId: null }} />)

    await screen.findByTestId('record-prefilled')
    await waitFor(() => expect(screen.getByTestId('deposit-type-flex')).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m as ReturnType<typeof fetchWith>)).toBeTruthy())
    expect(postTo(m as ReturnType<typeof fetchWith>)!.body).toMatchObject({ bank_code: 'VCB', interest_rate: 0.5, expiry_date: null })
  })

  it('will not file a tranche without its rate', async () => {
    const m = fetchWith([anchor('b1', { interest_rate: null })])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} depositOnly record={record} planLine={planLine} />)

    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
    fireEvent.click(screen.getByTestId('addtx-submit'))
    expect(await screen.findByText('rateRequired')).toBeInTheDocument()
    expect(postTo(m)).toBeUndefined()
  })

  // Case A: the book already has a bank, a term and a rate.
  it('asks only the amount and the date for a top-up, and shows the book\'s rate as something to change', async () => {
    const m = fetchWith([anchor('b1')])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} depositOnly record={record} planLine={planLine} />)
    await waitFor(() => expect(choice(/Book b1/)).toBeChecked())
    expect(screen.queryByTestId('bank-select')).not.toBeInTheDocument()
    expect(screen.queryByTestId('deposit-type-term')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('5,5')).not.toBeInTheDocument()
    expect(screen.getByTestId('book-rate')).toHaveTextContent('bookRateUsed')

    fireEvent.click(screen.getByRole('button', { name: 'changeRate' }))
    fireEvent.change(screen.getByPlaceholderText('5,5'), { target: { value: '4,8' } })
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.body).toMatchObject({ interest_rate: 4.8 })
  })

  // Case C: a term deposit takes no money before it matures.
  it('says where the money waits when the recurring belongs to a term deposit', async () => {
    const m = fetchWith([anchor('t1', { deposit_group_id: null, notes: 'Techcombank', expiry_date: '2027-06-15' })])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, linkedBookId: 't1' }} planLine={planLine} />)
    expect(await screen.findByTestId('record-waits')).toHaveTextContent('recordWaits')
    // Money that waits has no term of its own unless the user gives it one.
    await waitFor(() => expect(screen.getByTestId('deposit-type-flex')).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.url).toBe('/api/v1/investment-transactions')
    expect(postTo(m)!.body).toMatchObject({ amount_vnd: 3_000_000, plan_id: 'plan-1', recurring_saving_id: 's1' })
  })

  it('shows what the month comes to beside Save, not in the middle of the form', async () => {
    vi.stubGlobal('fetch', fetchWith([anchor('b1')]))
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} depositOnly record={record} planLine={planLine} />)
    const preview = await screen.findByTestId('plan-line-preview')
    const date = document.querySelector('input[type="date"]')!
    expect(date.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('addtx-footer')).toHaveTextContent('sumPlan')
  })

  it('leaves the choice open when the linked book refuses today, and its successor takes the month along', async () => {
    const m = fetchWith([anchor('b1', { expiry_date: '2026-11-20', top_up_lock_days: 30 }), anchor('b2')])
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} prefill={prefill} depositOnly record={record} planLine={planLine} />)

    await waitFor(() => expect(choice(/Book b1/)).toBeDisabled())
    expect(choice(/Book b2/)).not.toBeChecked()
    expect(screen.getByTestId('addtx-submit')).toBeDisabled()

    fireEvent.click(screen.getByTestId('book-successor-b1'))
    const sheet = await screen.findByTestId('successor-modal')
    fireEvent.change(within(sheet).getByTestId('successor-expiry'), { target: { value: '2027-06-01' } })
    fireEvent.change(within(sheet).getByTestId('successor-rate'), { target: { value: '4,2' } })
    fireEvent.click(within(sheet).getByTestId('successor-submit'))
    await waitFor(() => expect(postTo(m)).toBeTruthy())
    expect(postTo(m)!.url).toBe('/api/v1/investment-transactions/b1/successor')
    expect(postTo(m)!.body).toMatchObject({ saving_id: 's1', ym: '2026-11', plan_id: 'plan-1', amount_vnd: 3_000_000 })
  })
})

describe('AddTransactionSheet — gold unit switched after typing', () => {
  it('converts the quantity and the price together, and back to what was typed', () => {
    render(<AddTransactionSheet open onClose={vi.fn()} />)
    fireEvent.click(screen.getByText('Gold'))
    const qty = screen.getByPlaceholderText<HTMLInputElement>('1')
    const price = screen.getByPlaceholderText<HTMLInputElement>('9.200.000')
    fireEvent.change(qty, { target: { value: '1' } })
    fireEvent.change(price, { target: { value: '9200003' } })

    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByText('unitLuong'))
      expect(qty.value).toBe('0,1')
      expect(price.value).toBe('92.000.030')
      fireEvent.click(screen.getByText('unitChi'))
      expect(qty.value).toBe('1')
      expect(price.value).toBe('9.200.003')
    }
  })
})

describe('AddTransactionSheet — recording a planned DCA buy', () => {
  // The plan's row exists before the buy does, and carries no units.
  const planned = {
    transaction_id: 't1', asset_type: 'fund', investment_date: '2026-12-01', amount_vnd: 2_000_000,
    unit_price: null, units: null, interest_rate: null, expiry_date: null, notes: null, fund_id: 'f1', goal_id: null,
  }
  let puts = 0
  let answer: () => void = () => {}
  beforeEach(() => {
    puts = 0
    vi.stubGlobal('fetch', vi.fn((url?: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { puts += 1; return new Promise((r) => { answer = () => r({ ok: true, json: async () => ({}) }) }) }
      if (String(url).includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [{ id: 'f1', name: 'Fund One', code: 'F1', nav: 20_000 }] }) })
      return Promise.resolve({ ok: true, json: async () => [] })
    }))
  })

  it('says it records a purchase, and saves nothing when closed', async () => {
    const onSaved = vi.fn()
    render(<AddTransactionSheet open existing={planned} onClose={vi.fn()} onSaved={onSaved} />)
    expect(await screen.findByText('recordBuyTitle')).toBeInTheDocument()
    expect(screen.getByTestId('record-buy-hint')).toBeInTheDocument()
    fireEvent.click(screen.getByText('cancel'))
    expect(puts).toBe(0)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('a second tap while saving records nothing more', async () => {
    const onSaved = vi.fn()
    render(<AddTransactionSheet open existing={planned} onClose={vi.fn()} onSaved={onSaved} />)
    await screen.findAllByText(/F1/)
    const confirm = screen.getByText('recordBuyConfirm')
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => expect(puts).toBe(1))
    answer()
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(puts).toBe(1)
  })

  it('a purchase already recorded is still an edit', async () => {
    render(<AddTransactionSheet open existing={{ ...planned, units: 100, unit_price: 20_000 }} onClose={vi.fn()} />)
    await screen.findAllByText(/F1/)
    expect(screen.queryByText('recordBuyTitle')).not.toBeInTheDocument()
  })
})

describe('AddTransactionSheet — leaving with something typed', () => {
  it('asks first, and keeps what was typed when told to', () => {
    const onClose = vi.fn()
    render(<AddTransactionSheet open onClose={onClose} />)
    const amount = document.querySelector<HTMLInputElement>('input[inputmode=numeric]')!
    fireEvent.input(amount, { target: { value: '5000000' } })
    fireEvent.click(screen.getByLabelText('Close'))
    expect(screen.getByTestId('addtx-discard')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('keepEditing'))
    expect(amount.value).toContain('5')
    fireEvent.click(screen.getByLabelText('Close'))
    fireEvent.click(screen.getByText('discard'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes at once when nothing was typed', () => {
    const onClose = vi.fn()
    render(<AddTransactionSheet open onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('AddTransactionSheet — the month a contribution counts for', () => {
  const fetchMock = () => vi.fn((url: string, _init?: RequestInit) => {
    const u = String(url)
    if (u.includes('/api/funds')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ funds: [{ id: 'f1', name: 'VESAF', code: 'VESAF', nav: 20_000 }] }) })
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  })
  const line = { name: 'VESAF', ym: '2026-12', planned: 3_000_000, contributed: 2_000_000, fundId: 'f1', goalId: null }
  const waiting = {
    transaction_id: 'tx1', asset_type: 'fund', investment_date: '2026-12-26', amount_vnd: 100_000, unit_price: null, units: null,
    interest_rate: null, expiry_date: null, notes: null, fund_id: 'f1', goal_id: null,
  }
  const dateField = () => document.querySelector<HTMLInputElement>('input[type=date]')!
  const saved = (m: ReturnType<typeof fetchMock>, method: string) => {
    const c = m.mock.calls.find((x) => (x[1] as RequestInit)?.method === method)
    return c && JSON.parse(String((c[1] as RequestInit).body))
  }

  it('asks nothing while the day is in the plan\'s month, and names that month', async () => {
    vi.stubGlobal('fetch', fetchMock())
    render(<AddTransactionSheet open onClose={vi.fn()} existing={waiting} planLine={line} planYm="2026-12" />)
    await screen.findAllByText(/VESAF/)
    expect(screen.queryByTestId('plan-month-choice')).toBeNull()
    expect(screen.getByTestId('plan-line-preview')).toHaveTextContent('12/2026')
    expect(screen.getByTestId('plan-line-preview')).toHaveTextContent('2.100.000')
  })

  it('counts for the month of the day, says so, and leaves the plan\'s line as it was', async () => {
    const m = fetchMock()
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} existing={waiting} planLine={line} planYm="2026-12" />)
    await screen.findAllByText(/VESAF/)
    fireEvent.change(dateField(), { target: { value: '2026-11-26' } })

    const radios = within(screen.getByTestId('plan-month-choice')).getAllByRole('radio')
    expect(radios[0]).toBeChecked()
    const preview = screen.getByTestId('plan-line-other-month')
    expect(preview).toHaveTextContent('11/2026')
    expect(preview).toHaveTextContent('2.000.000')
    expect(screen.queryByTestId('plan-line-preview')).toBeNull()

    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(saved(m, 'PUT')).toMatchObject({ investment_date: '2026-11-26', plan_month: '2026-11' }))
  })

  it('counts for the plan once the user says so', async () => {
    const m = fetchMock()
    vi.stubGlobal('fetch', m)
    render(<AddTransactionSheet open onClose={vi.fn()} depositOnly planLine={line} planYm="2026-12"
      prefill={{ asset_type: 'fund', fund_id: 'f1', amount_vnd: 100_000, plan_id: 'p12', investment_date: '2026-11-26' }} />)
    await screen.findAllByText(/VESAF/)
    fireEvent.click(within(screen.getByTestId('plan-month-choice')).getAllByRole('radio')[1])
    expect(screen.getByTestId('plan-line-preview')).toHaveTextContent('2.100.000')
    fireEvent.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(saved(m, 'POST')).toMatchObject({ investment_date: '2026-11-26', plan_month: '2026-12', plan_id: 'p12' }))
  })

  it('opens an edit on the month it is filed under, and asks when the day leaves it', async () => {
    vi.stubGlobal('fetch', fetchMock())
    const bought = { ...waiting, units: 5, unit_price: 20_000 }
    const { unmount } = render(<AddTransactionSheet open onClose={vi.fn()} existing={{ ...bought, investment_date: '2026-11-26', plan_month: '2026-12-01' }} />)
    expect(within(await screen.findByTestId('plan-month-choice')).getAllByRole('radio')[1]).toBeChecked()
    unmount()
    // One no plan counts is asked nothing, whatever its day.
    render(<AddTransactionSheet open onClose={vi.fn()} existing={{ ...bought, plan_month: null }} />)
    fireEvent.change(dateField(), { target: { value: '2026-11-02' } })
    expect(screen.queryByTestId('plan-month-choice')).toBeNull()
  })
})

describe('AddTransactionSheet — a purchase a move paid for', () => {
  const fund = { transaction_id: 'p1', asset_type: 'fund', investment_date: '2026-06-01', amount_vnd: 2_000_000, unit_price: 20_000, units: 100, interest_rate: null, expiry_date: null, notes: 'cũ', fund_id: 'f1', goal_id: null, units_estimated: false }
  const bank = { ...fund, asset_type: 'bank', fund_id: null, units: null, unit_price: null, interest_rate: 6, expiry_date: '2026-12-01', bank_code: 'VCB' }
  const gold = { ...fund, asset_type: 'gold', fund_id: null, notes: 'SJC', gold_kind: 'bar', units: 1, unit_price: 2_000_000 }
  type Sent = { url: string; method?: string; body: Record<string, unknown> }
  const stub = (over: (url: string, init?: RequestInit) => unknown = () => undefined, paid = true) => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method) sent.push({ url, method: init.method, body: JSON.parse(String(init.body)) })
      const refused = over(url, init)
      if (refused) return Promise.resolve({ ok: false, status: 409, json: async () => refused })
      const body = url.includes('paid_for=') ? { transactions: paid ? [{ moved_to_fund_tx_id: 'p1' }] : [] }
        : url.includes('/sale') ? { sale: { type: 'bank', name: 'Sổ', goalId: null, goalName: null, held: { units: null, cost: 2_000_000, price: null }, sale: { id: 'w', date: '2026-06-02', units: null, unitPrice: null, fee: 0, tax: 0, received: 2_100_000, principal: 2_000_000, notes: null, affectsProgress: true }, legs: [{ withdrawalId: 'w', purchaseId: 'p1', type: 'fund', name: 'F1', goalId: null, goalName: null, amount: 2_100_000, units: 105, unitPrice: 20_000, fee: 0, price: 20_000, rate: null, date: '2026-06-02', expiry: null, taken: 0, locked: null }] }, now: { netWorth: 1, profit: {}, goals: [] } }
        : url.includes('/api/funds') ? { funds: [{ id: 'f1', name: 'Fund One', nav: 20000, code: 'F1' }] } : url.includes('/banks') ? [{ code: 'VCB', name: 'Vietcombank' }] : { transaction_id: 'p1' }
      return Promise.resolve({ ok: true, status: 200, json: async () => body })
    }))
    return sent
  }
  const save = () => fireEvent.click(screen.getByTestId('addtx-submit'))
  const note = (v: string) => { const el = screen.getByLabelText('note'); fireEvent.input(el, { target: { value: v } }) }

  it('locks what the move decides, and saves only what is its own', async () => {
    for (const [existing, locked] of [[fund, ['buy-amount-input', 'buy-fund-nav-input', 'buy-units-input', 'buy-fee-input']], [gold, ['buy-gold-qty-input', 'buy-gold-price-input']]] as const) {
      const sent = stub()
      const { unmount } = render(<AddTransactionSheet open onClose={vi.fn()} existing={existing} />)
      await screen.findByTestId('linked-purchase')
      for (const id of locked) expect(screen.getByTestId(id)).toBeDisabled()
      expect(screen.getByLabelText('date')).toBeDisabled()
      expect(screen.getByTestId('addtx-goal-select')).toBeEnabled()
      if (existing === fund) note('mới')
      save()
      await waitFor(() => expect(sent).toHaveLength(1))
      for (const key of ['amount_vnd', 'investment_date', 'fee_vnd', 'units', 'unit_price']) expect(sent[0].body).not.toHaveProperty(key)
      expect(sent[0].body).toMatchObject(existing === fund ? { notes: 'mới' } : { gold_kind: 'bar' })
      unmount()
    }
  })

  it('a deposit keeps its rate and maturity to edit', async () => {
    const sent = stub()
    render(<AddTransactionSheet open onClose={vi.fn()} existing={bank} />)
    await screen.findByTestId('linked-purchase')
    expect(screen.getByLabelText('principal')).toBeDisabled()
    fireEvent.change(screen.getByPlaceholderText('5,5'), { target: { value: '7' } })
    save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toMatchObject({ interest_rate: 7 }); expect(sent[0].body).not.toHaveProperty('amount_vnd')
  })

  it('units priced at a provisional NAV can still be matched to the order, at the same amount', async () => {
    const sent = stub()
    render(<AddTransactionSheet open onClose={vi.fn()} existing={{ ...fund, units_estimated: true }} />)
    await screen.findByText('linkedNav')
    expect(screen.getByTestId('buy-amount-input')).toBeDisabled()
    fireEvent.change(screen.getByTestId('buy-fund-nav-input'), { target: { value: '25000' } })
    fireEvent.change(screen.getByTestId('buy-units-input'), { target: { value: '80' } })
    save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toMatchObject({ units: 80, unit_price: 25_000, units_estimated: false }); expect(sent[0].body).not.toHaveProperty('amount_vnd')
  })

  it('a look-up that found nothing is put right by the refusal', async () => {
    stub((_url, init) => (init?.method === 'PUT' ? { code: 'part_of_sale' } : undefined), false)
    render(<AddTransactionSheet open onClose={vi.fn()} existing={fund} />)
    await screen.findByRole('option', { name: /Fund One/ }).catch(() => null)
    fireEvent.change(screen.getByTestId('buy-amount-input'), { target: { value: '3000000' } })
    save()
    expect(await screen.findByTestId('linked-purchase')).toBeInTheDocument()
    expect(screen.getByTestId('buy-amount-input')).toBeDisabled()
  })

  it('saving the move closes this form, unless something typed here is still to be saved', async () => {
    for (const typing of [false, true]) {
      const sent = stub()
      const onClose = vi.fn(), onSaved = vi.fn()
      const { unmount } = render(<AddTransactionSheet open onClose={onClose} onSaved={onSaved} existing={fund} />)
      await screen.findByTestId('linked-purchase')
      if (typing) note('ghi chú mới')
      fireEvent.click(screen.getByRole('button', { name: 'linkedOpen' }))
      fireEvent.click(await screen.findByTestId('sale-save'))
      if (!typing) { await waitFor(() => expect(onClose).toHaveBeenCalled()); expect(onSaved).toHaveBeenCalledTimes(1) }
      else {
        await screen.findByText('linkedPending')
        expect(onClose).not.toHaveBeenCalled(); expect(onSaved).not.toHaveBeenCalled()
        await waitFor(() => expect(screen.getByTestId('buy-amount-input')).toHaveValue('2.100.000'))
        expect(screen.getByLabelText('note')).toHaveValue('ghi chú mới')
        save()
        await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
        expect(sent.at(-1)!.body).toMatchObject({ notes: 'ghi chú mới' })
      }
      unmount()
    }
  })
})

describe('AddTransactionSheet — recording a month the opening balance already counts', () => {
  const record = { savingId: 's1', name: 'TCB', amount: 5_000_000, ym: '2026-11', planId: 'plan-1', linkedBookId: null }
  const prefill = { asset_type: 'bank' as const, goal_id: 'g1', amount_vnd: 5_000_000, investment_date: '2026-11-04', plan_id: 'plan-1' }
  const balance = { id: 'ob1', saving_id: 's1', goal_id: 'g1', name: 'TCB', month: '2026-11-01', amount_vnd: 5_000_000 }
  const start = async (over: Partial<typeof record> | { linkedBookId: string } = {}, books: unknown[] = [], refusal?: string) => {
    const sent: { url: string; body: Record<string, unknown> }[] = []
    let asked = 0
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sent.push({ url, body: JSON.parse(String(init.body)) })
        if (refusal) return Promise.resolve({ ok: false, status: 409, json: async () => ({ code: refusal, error: 'x' }) })
      }
      if (url.includes('recurring-opening-balances')) asked++
      const body = url.includes('recurring-opening-balances') ? { balances: [balance] } : url.includes('/investment-transactions?') ? { transactions: books } : url.includes('/banks') ? [{ code: 'TCB', name: 'Techcombank' }] : {}
      return Promise.resolve({ ok: true, status: 200, json: async () => body })
    }))
    const onClose = vi.fn()
    render(<AddTransactionSheet open onClose={onClose} onSaved={vi.fn()} prefill={prefill} depositOnly record={{ ...record, ...over }} planLine={{ name: 'TCB', planned: 5_000_000, contributed: 0 }} />)
    await screen.findByTestId('opening-balance-choice')
    if (!books.length) {
      fireEvent.click(await screen.findByTestId('deposit-type-flex'))
    }
    return { sent, onClose, asked: () => asked }
  }
  const save = () => fireEvent.click(screen.getByTestId('addtx-submit'))
  const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))

  it('saves nothing until the user says which money it is; new money is an ordinary deposit', async () => {
    const { sent } = await start()
    save()
    expect(screen.getByTestId('field-error-openingBalance')).toHaveTextContent('needChoice')
    expect(sent).toEqual([])
    pick('isNew'); save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toMatchObject({ recurring_saving_id: 's1', amount_vnd: 5_000_000 })
    expect(sent[0].body).not.toHaveProperty('replaces_opening_balance_id')
  })

  it('money already there replaces the month, after a yes, and is never folded', async () => {
    const { sent } = await start()
    fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: '6000000' } })
    pick('isSame')
    expect(screen.queryByTestId('record-folds')).toBeNull()
    save()
    expect(screen.getByTestId('field-error-openingBalance')).toHaveTextContent('needConfirm')
    fireEvent.click(screen.getByTestId('opening-balance-agree')); save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toMatchObject({ replaces_opening_balance_id: 'ob1', recurring_saving_id: 's1', amount_vnd: 6_000_000 })
    expect(sent[0].body).not.toHaveProperty('folds_recurring_saving_id')
  })

  it('does the same into the linked book', async () => {
    const book = { transaction_id: 'b1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment', deposit_group_id: 'b1', successor_deposit_tx_id: null, expiry_date: '2099-01-01', top_up_lock_days: null, notes: 'Book b1', interest_rate: 5, investment_date: '2026-01-01' }
    const { sent } = await start({ linkedBookId: 'b1' }, [book])
    pick('isSame'); fireEvent.click(screen.getByTestId('opening-balance-agree')); save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ url: '/api/v1/recurring-savings/s1/topup', body: { book_id: 'b1', replaces_opening_balance_id: 'ob1' } })
  })

  it('a balance changed elsewhere is read and asked about again', async () => {
    const { asked } = await start({}, [], 'opening_balance_changed')
    pick('isSame'); fireEvent.click(screen.getByTestId('opening-balance-agree')); save()
    expect(await screen.findByText('changed')).toBeInTheDocument()
    await waitFor(() => expect(asked()).toBe(2))
    expect(screen.getByRole('radio', { name: 'isSame' })).not.toBeChecked()
  })

  it('leaving to check asks first when something is typed', async () => {
    const { onClose } = await start()
    fireEvent.input(screen.getByPlaceholderText('10.000.000'), { target: { value: '6000000' } })
    fireEvent.click(screen.getByTestId('opening-balance-check'))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'discard' })).toHaveAttribute('href', '/dashboard?goal=g1&tab=history')
    fireEvent.click(screen.getByRole('button', { name: 'keepEditing' }))
    expect(screen.queryByTestId('addtx-discard')).toBeNull()
  })

  it('opens from closed, and an answer given before is not kept', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({ ok: true, status: 200, json: async () => url.includes('recurring-opening-balances') ? { balances: [balance] } : url.includes('/banks') ? [] : {} })))
    const sheet = (open: boolean) => <AddTransactionSheet open={open} onClose={vi.fn()} prefill={prefill} depositOnly record={record} />
    const { rerender } = render(sheet(false))
    rerender(sheet(true))
    fireEvent.click(await screen.findByRole('radio', { name: 'isSame' }))
    rerender(sheet(false))
    rerender(sheet(true))
    expect(await screen.findByRole('radio', { name: 'isSame' })).not.toBeChecked()
  })

  it('asks about the plan month too when the day files the money under another, and files the same money where it is', async () => {
    const sent: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') sent.push(JSON.parse(String(init.body)))
      return Promise.resolve({ ok: true, status: 200, json: async () => url.includes('month=2026-11') ? { balances: [balance] } : url.includes('/banks') ? [] : {} })
    }))
    render(<AddTransactionSheet open onClose={vi.fn()} planYm="2026-11" prefill={{ ...prefill, investment_date: '2026-12-05' }} depositOnly record={record} planLine={{ name: 'TCB', planned: 5_000_000, contributed: 0 }} />)
    fireEvent.click(await screen.findByTestId('deposit-type-flex'))
    await screen.findByTestId('opening-balance-choice')
    save()
    expect(screen.getByTestId('field-error-openingBalance')).toHaveTextContent('needChoice')
    pick('isSame')
    const months = screen.getAllByRole('radio').filter((r) => !screen.getByTestId('opening-balance-choice').contains(r))
    expect(months[1]).toBeChecked()
    // Filed under the day's month it is no longer that money: asked again.
    fireEvent.click(months[0])
    expect(screen.getByRole('radio', { name: 'isSame' })).not.toBeChecked()
    pick('isSame'); fireEvent.click(screen.getByTestId('opening-balance-agree')); save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ replaces_opening_balance_id: 'ob1', plan_month: '2026-11' })
  })
})

describe('AddTransactionSheet — correcting a deposit recorded over the opening balance', () => {
  const existing = { transaction_id: 'd1', asset_type: 'bank' as const, transaction_type: 'investment' as const, goal_id: 'g1', amount_vnd: 5_000_000, investment_date: '2026-11-05', plan_month: '2026-11-01', interest_rate: null, expiry_date: null, bank_code: 'TCB', notes: null }
  const recorded = { balanceId: 'ob1', month: '2026-11', part: 5_000_000, left: 0, deposit: { amount: 5_000_000, rate: null, date: '2026-11-05', expiry: null }, countedYm: '2026-11', contributed: 5_000_000, fixed: null, dependents: [] }
  const start = async (over: object = {}, refusal?: string) => {
    const sent: Record<string, unknown>[] = []
    let asked = 0
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        sent.push(JSON.parse(String(init.body)))
        if (refusal) return Promise.resolve({ ok: false, status: 409, json: async () => ({ code: refusal, error: 'x' }) })
      }
      if (url.endsWith('/opening-balance')) asked++
      const body = url.endsWith('/opening-balance') ? { recorded: { ...recorded, ...over } } : url.includes('/banks') ? [{ code: 'TCB', name: 'Techcombank' }] : url.includes('/investment-transactions?') ? { transactions: [] } : {}
      return Promise.resolve({ ok: true, status: 200, json: async () => body })
    }))
    render(<AddTransactionSheet open onClose={vi.fn()} onSaved={vi.fn()} existing={existing as never} />)
    await screen.findByTestId('recorded-balance')
    return { sent, asked: () => asked }
  }
  const amount = (v: string) => fireEvent.change(screen.getByPlaceholderText('10.000.000'), { target: { value: v } })
  const save = () => fireEvent.click(screen.getByTestId('addtx-submit'))

  it('locks what ties it to its month, and saves an amount after a yes with the part already there', async () => {
    const { sent } = await start()
    expect(screen.getByTestId('addtx-goal-select')).toBeDisabled()
    amount('3000000'); save()
    expect(screen.getByTestId('field-error-openingBalance')).toHaveTextContent('needEditConfirm')
    expect(sent).toEqual([])
    fireEvent.click(screen.getByTestId('recorded-balance-agree')); save()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ amount_vnd: 3_000_000, opening_part_vnd: 3_000_000 })
    expect(sent[0]).not.toHaveProperty('plan_month')
  })

  it('a yes to one amount is no yes to another', async () => {
    const { sent } = await start()
    amount('3000000'); fireEvent.click(screen.getByTestId('recorded-balance-agree'))
    amount('2000000'); save()
    expect(screen.getByTestId('field-error-openingBalance')).toHaveTextContent('needEditConfirm')
    expect(sent).toEqual([])
    // Nor when the first amount is typed again.
    amount('3000000')
    expect(screen.getByTestId('recorded-balance-agree')).not.toBeChecked()
  })

  it('keeps a renewed amount as it is', async () => {
    await start({ fixed: 'renewed' })
    expect(screen.getByPlaceholderText('10.000.000')).toBeDisabled()
  })

  it('a balance changed elsewhere is read and asked about again', async () => {
    const { asked } = await start({}, 'opening_balance_dependents')
    amount('3000000'); fireEvent.click(screen.getByTestId('recorded-balance-agree')); save()
    expect(await screen.findByText('changed')).toBeInTheDocument()
    await waitFor(() => expect(asked()).toBe(2))
    await waitFor(() => expect(screen.getByTestId('recorded-balance-agree')).not.toBeChecked())
  })
})
