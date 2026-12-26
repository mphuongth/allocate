import { describe, it, expect, vi } from 'vitest'
import { challengeMonthState } from '@/lib/savingsChallenge'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DesktopPlanningView from '../DesktopPlanningView'
import type { MonthlyPlan, FundInvestment, DirectSaving, RecurringSaving, RecurringFulfillment, InsuranceMember, FixedExpense, DebtInstallment } from '@/features/planning/contracts'

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: toastErrorMock, success: vi.fn() }) }))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => 'en',
}))

vi.mock('@/lib/formatters', () => ({
  fmt: (n: number) => `${n} ₫`,
  fmtCompactNumber: (n: number) => `${n}`,
  fmtCompact: (n: number) => {
    const abs = Math.abs(n)
    const sign = n < 0 ? '-' : ''
    if (abs >= 1_000_000_000) return sign + (abs / 1_000_000_000).toFixed(1) + 'B ₫'
    if (abs >= 1_000_000) return sign + (abs / 1_000_000).toFixed(1) + 'M ₫'
    return `${n} ₫`
  },
}))

const basePlan: MonthlyPlan = { id: 'plan-1', month: 5, year: 2026, salary_vnd: 45_000_000 }

const recurringSavings: RecurringSaving[] = [
  {
    saving_id: 'rs1',
    name: 'VCB Savings',
    goal_id: 'g1',
    amount_vnd: 2_000_000,
    effective_from: null,
    effective_to: null,
    savings_goals: { goal_name: 'Retirement' },
  },
]

// A challenge the planning views can render without a network: no tier picked,
// so the card shows its picker and nothing else. These specs are about the plan,
// not the challenge — components/challenge has its own.
const challengeStub = {
  challenge: null,
  unitVnd: null,
  days: [] as number[],
  view: challengeMonthState({ year: 2026, month: 5, unitVnd: null, checkedDays: [] }),
  loading: false,
  error: false,
  busy: false,
  reload: vi.fn(),
  start: vi.fn(async () => true),
  restep: vi.fn(async () => true),
  abandon: vi.fn(async () => true),
  toggleDay: vi.fn(async () => true),
}

// Days 1–4 ticked at a 10,000 step in May 2026 (31 days): (31+30+29+28) × 10,000.
const SAVED_IN_CHALLENGE = 1_180_000
const challengeWithSavings = {
  ...challengeStub,
  unitVnd: 10_000,
  days: [1, 2, 3, 4],
  view: challengeMonthState({ year: 2026, month: 5, unitVnd: 10_000, checkedDays: [1, 2, 3, 4] }),
}

const defaultProps = {
  challenge: challengeStub,
  month: 5,
  year: 2026,
  plan: null as MonthlyPlan | null,
  investments: [] as FundInvestment[],
  savings: [] as DirectSaving[],
  fixedExpenses: [],
  insuranceMembers: [],
  otherExpenses: [],
  recurringSavings: [] as RecurringSaving[],
  recurringSavingOverrides: [],
  recurringFulfillments: [] as RecurringFulfillment[],
  dcaSkips: [],
  dcaPlans: [],
  funds: [],
  goals: [],
  loading: false,
  error: false,
  onRetry: vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onToday: vi.fn(),
  onPlanCreated: vi.fn(),
  onPlanDeleted: vi.fn(), onIncomeSaved: vi.fn(), onOtherExpenseSaved: vi.fn(), onOtherExpenseDeleted: vi.fn(),
  onRefresh: vi.fn(),
  onToast: vi.fn(),
}

describe('DesktopPlanningView — goal header "+" log contribution', () => {
  it('renders a Log contribution button on each goal header', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    expect(screen.getByRole('button', { name: /Add more/i })).toBeInTheDocument()
  })

  it('opens the Add-Transaction sheet when the goal "+" is clicked', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve(String(url).includes('savings-goals') ? { goals: [] } : []),
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
      await userEvent.click(screen.getByRole('button', { name: /Add more/i }))
      // The canonical sheet exposes the asset-type picker (Fund / Bank / Gold).
      expect(await screen.findByText('Gold')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// Deleting the deposit a saving funds unlinks it silently (#655) — the monthly
// line goes on looking healthy while the money stops reaching the book. The
// stamp is the only thing separating this from the many savings that were never
// linked, so the warning has to key on it, not on the absent link.
describe('DesktopPlanningView — a saving whose deposit was deleted', () => {
  // basePlan is May 2026, so the loss has to fall in that month to be this
  // month's news.
  it('warns on the plan line when the linked deposit is gone', () => {
    const orphaned: RecurringSaving[] = [{ ...recurringSavings[0], linked_deposit_tx_id: null, unlinked_at: '2026-05-12T03:00:00Z' }]
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={orphaned} />)
    expect(screen.getByTestId('plan-link-lost-rs1')).toBeInTheDocument()
  })

  // The month on screen reaches the resolver — a link lost in August was intact
  // all through May, and May's plan must not say otherwise.
  it('says nothing in a month that ended before the deletion', () => {
    const orphaned: RecurringSaving[] = [{ ...recurringSavings[0], linked_deposit_tx_id: null, unlinked_at: '2026-08-12T03:00:00Z' }]
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={orphaned} />)
    expect(screen.queryByTestId('plan-link-lost-rs1')).not.toBeInTheDocument()
  })

  it('says nothing about a saving that was never linked', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    expect(screen.queryByTestId('plan-link-lost-rs1')).not.toBeInTheDocument()
  })

  it('says nothing once the saving points at a deposit again', () => {
    const relinked: RecurringSaving[] = [{ ...recurringSavings[0], linked_deposit_tx_id: 'tx-9', unlinked_at: '2026-05-12T03:00:00Z' }]
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={relinked} />)
    expect(screen.queryByTestId('plan-link-lost-rs1')).not.toBeInTheDocument()
  })
})

describe('DesktopPlanningView — recurring deep-link edit', () => {
  it('"Edit recurring plan" opens the manager straight on that item’s edit form', async () => {
    const fetchMock = vi.fn((url: string) => {
      const u = String(url)
      if (u.includes('/api/v1/recurring-savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ savings: [{ saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, linked_deposit_tx_id: null }] }) })
      }
      if (u.includes('investment-transactions')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ transactions: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} />)
      await userEvent.click(screen.getByRole('button', { name: 'Saving actions' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Edit recurring plan' }))
      const nameInput = await screen.findByTestId('rs-name')
      expect((nameInput as HTMLInputElement).value).toBe('VCB Savings')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // The per-month override takes any positive amount, below the default too —
  // the menu item used to read "Save more this month", which hid that you can
  // send less in a month when the goal is nearly met.
  it('"Change this month\'s amount" saves a month amount below the default', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} />)
      await userEvent.click(screen.getByRole('button', { name: 'Saving actions' }))
      await userEvent.click(screen.getByRole('menuitem', { name: "Change this month's amount" }))
      const input = screen.getByDisplayValue('2.000.000')
      await userEvent.clear(input)
      await userEvent.type(input, '500000')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => {
        const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/recurring-saving-overrides'))
        expect(call).toBeDefined()
        expect(JSON.parse(String(call![1]!.body))).toEqual({ recurring_saving_id: 'rs1', monthly_amount_override_vnd: 500_000 })
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('the "Manage savings" button opens the manager in LIST mode (no deep-link)', async () => {
    const fetchMock = vi.fn((url: string) => {
      const u = String(url)
      if (u.includes('/api/v1/recurring-savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ savings: [{ saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, linked_deposit_tx_id: null }] }) })
      }
      if (u.includes('investment-transactions')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ transactions: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} />)
      await userEvent.click(screen.getByTestId('desktop-manage-savings'))
      expect(await screen.findByTestId('rs-add')).toBeInTheDocument()
      expect(screen.queryByTestId('rs-name')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('DesktopPlanningView — recurring bank "Saved" deposit', () => {
  // The action reads as an action and the done state as a state: "Record" until
  // the month is in, "✓ Saved" after — they used to share the word "Saved" (#782).
  it('labels the pending action "Record", not the done state\'s "Saved"', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    expect(screen.getByRole('button', { name: /Record deposit/i })).toHaveTextContent(/^Record$/)
  })

  it('says "Add more" in words on the goal header, and opens it for adding money only', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({
      ok: true, json: () => Promise.resolve(String(url).includes('savings-goals') ? { goals: [] } : String(url).includes('investment-transactions') ? { transactions: [] } : []),
    })))
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
      const add = screen.getByRole('button', { name: /Add more/i })
      expect(add).toHaveTextContent('Add more')
      await userEvent.click(add)
      await screen.findByText('Gold')
      expect(screen.queryByRole('button', { name: 'withdraw' })).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('renders a Saved button on a recurring bank saving row', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    expect(screen.getByText('VCB Savings')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Record deposit/i })).toBeInTheDocument()
  })

  it('does not render a Saved button on a skipped recurring saving', () => {
    render(
      <DesktopPlanningView
        {...defaultProps}
        plan={basePlan}
        recurringSavings={recurringSavings}
        recurringSavingOverrides={[{ recurring_saving_id: 'rs1', monthly_amount_override_vnd: 0 }]}
      />,
    )
    expect(screen.queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
  })

  it('shows the recurring saving as done (no Record deposit button) once a matching deposit is logged, and fills the goal progress', () => {
    const savings: DirectSaving[] = [
      {
        transaction_id: 'd1', plan_id: 'plan-1', goal_id: 'g1', amount_vnd: 2_000_000,
        interest_rate: null, expiry_date: null, investment_date: '2026-05-10',
        savings_goals: { goal_name: 'Retirement' },
      },
    ]
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} savings={savings} />)
    // The line is recorded → the prominent Record deposit pill is gone.
    expect(screen.queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
    // The goal progress reflects the logged contribution (2M of 2M planned).
    expect(screen.getByText('100%')).toBeInTheDocument()
  })

  it('combine: records the line AND fills the goal progress from a fulfillment alone — no deposit', () => {
    // Regression: recording via maturity-combine writes a recurring_saving_fulfillments
    // row, not a plan-scoped deposit. The Plan page used to ignore fulfillments and
    // matched only on goal+amount, so the line stayed "Record deposit" AND the goal
    // progress bar showed 0% / "Nothing yet" forever.
    render(
      <DesktopPlanningView
        {...defaultProps}
        plan={basePlan}
        recurringSavings={recurringSavings}
        recurringFulfillments={[{ recurring_saving_id: 'rs1', amount_vnd: 2_000_000, source: 'maturity-combine' }]}
      />,
    )
    // The line is recorded → the prominent Record deposit pill is gone, even with
    // zero logged deposits this month.
    expect(screen.queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
    // And the goal progress reflects the fulfilled 2M of 2M planned → 100%.
    expect(screen.getByText('100%')).toBeInTheDocument()
    expect(screen.queryByText(/Nothing yet/i)).not.toBeInTheDocument()
  })

  it('book top-up: records the line without double-counting the tranche in contributed', () => {
    // The top-up RPC logs a plan-scoped bank tranche (in `savings`) AND a
    // fulfillment (source 'recurring-topup'). contributed must count it once.
    const savings: DirectSaving[] = [
      {
        transaction_id: 'd1', plan_id: 'plan-1', goal_id: 'g1', amount_vnd: 2_000_000,
        interest_rate: null, expiry_date: null, investment_date: '2026-05-10',
        savings_goals: { goal_name: 'Retirement' },
      },
    ]
    render(
      <DesktopPlanningView
        {...defaultProps}
        plan={basePlan}
        recurringSavings={recurringSavings}
        savings={savings}
        recurringFulfillments={[{ recurring_saving_id: 'rs1', amount_vnd: 2_000_000, source: 'recurring-topup' }]}
      />,
    )
    expect(screen.queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
    expect(screen.getByText('100%')).toBeInTheDocument()
    // Counted once (2000000 ₫), not doubled to 4000000 ₫.
    expect(screen.getByText(/2000000 ₫ in/)).toBeInTheDocument()
    expect(screen.queryByText(/4000000 ₫/)).not.toBeInTheDocument()
  })

  // "Record" opens the same deposit sheet as "Add more", told which recurring it
  // records — it no longer reads the linked book first to pick a different sheet.
  it('opens the deposit sheet in record mode for that recurring, without probing its book', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve(String(url).includes('savings-goals') ? { goals: [] } : String(url).includes('investment-transactions') ? { transactions: [] } : []),
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
      await userEvent.click(screen.getByRole('button', { name: /Record deposit/i }))
      expect(await screen.findByTestId('record-context')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'withdraw' })).not.toBeInTheDocument()
      expect(fetchMock.mock.calls.some((c) => /\/investment-transactions\/[^?]/.test(String(c[0])))).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('DesktopPlanningView — allocation card amounts never wrap', () => {
  it('keeps the total, remaining and per-row pct on one line so the ₫ never drops under a fallback font', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    const card = screen.getByTestId('planning-alloc-card')
    // Big total (2.0M ₫) and the matching category row — "M" and "₫" must not split.
    within(card).getAllByText('2.0M ₫').forEach((el) => expect(el).toHaveStyle({ whiteSpace: 'nowrap' }))
    // Remaining value (+43.0M ₫).
    expect(within(card).getByText('+43.0M ₫')).toHaveStyle({ whiteSpace: 'nowrap' })
    // Per-row percentage chip.
    expect(within(card).getByText('4%', { exact: true })).toHaveStyle({ whiteSpace: 'nowrap' })
  })
})

describe('DesktopPlanningView — jump-to-today affordance', () => {
  it('shows a Today button when viewing a non-current month and calls onToday', async () => {
    const onToday = vi.fn()
    // defaultProps month/year = 5/2026 — not the current month.
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} onToday={onToday} />)
    await userEvent.click(screen.getByRole('button', { name: /^(Today|Hôm nay)$/i }))
    expect(onToday).toHaveBeenCalled()
  })

  it('hides the Today button when already on the current month', () => {
    const now = new Date()
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} month={now.getMonth() + 1} year={now.getFullYear()} />)
    expect(screen.queryByRole('button', { name: /^(Today|Hôm nay)$/i })).not.toBeInTheDocument()
  })
})

describe('DesktopPlanningView — kebab closes on scroll', () => {
  it('closes an open kebab menu when the page scrolls', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} fixedExpenses={[{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]} />)
    await userEvent.click(screen.getByRole('button', { name: 'More options' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.scroll(window)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})

describe('DesktopPlanningView — kebab menu semantics', () => {
  it('exposes a role=menu with menuitems and toggles aria-expanded', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} fixedExpenses={[{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]} />)
    const trigger = screen.getByRole('button', { name: 'More options' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').length).toBeGreaterThan(0)
  })
})

describe('DesktopPlanningView — modal focus a11y (DModal)', () => {
  it('closes the income modal on Escape', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit income' }))
    expect(await screen.findByPlaceholderText('e.g. 45.000.000')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByPlaceholderText('e.g. 45.000.000')).not.toBeInTheDocument()
  })

  it('moves focus into the dialog on open (no autofocus field)', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Plan options' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete plan' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('restores focus to the trigger when the modal closes', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    const trigger = screen.getByRole('button', { name: 'Plan options' })
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete plan' }))
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement).toBe(trigger)
  })
})

describe('DesktopPlanningView — save error feedback (no false success)', () => {
  const fixedExpenses: FixedExpense[] = [{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]

  function stubFailingFetch() {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'boom' }) }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('income save failure shows an error toast and keeps the modal open', async () => {
    stubFailingFetch()
    toastErrorMock.mockClear()
    const onToast = vi.fn()
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} onToast={onToast} />)
      await userEvent.click(screen.getByRole('button', { name: 'Edit income' }))
      const input = await screen.findByPlaceholderText('e.g. 45.000.000')
      await userEvent.clear(input)
      await userEvent.type(input, '50000000')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
      expect(onToast).not.toHaveBeenCalled()
      expect(screen.getByPlaceholderText('e.g. 45.000.000')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('override save failure shows an error toast and keeps the modal open', async () => {
    stubFailingFetch()
    toastErrorMock.mockClear()
    const onToast = vi.fn()
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} fixedExpenses={fixedExpenses} onToast={onToast} />)
      await userEvent.click(screen.getByRole('button', { name: 'More options' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Override amount' }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
      expect(onToast).not.toHaveBeenCalled()
      // Modal stayed open → its name (now shown in both the row and the modal)
      // and Save button are still mounted.
      expect(screen.getAllByText('Rent').length).toBeGreaterThan(1)
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('skip failure shows an error toast and does not report success', async () => {
    stubFailingFetch()
    toastErrorMock.mockClear()
    const onToast = vi.fn()
    try {
      render(<DesktopPlanningView {...defaultProps} plan={basePlan} fixedExpenses={fixedExpenses} onToast={onToast} />)
      await userEvent.click(screen.getByRole('button', { name: 'More options' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Skip this month' }))
      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
      expect(onToast).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('DesktopPlanningView — insurance Add member (no dead-end)', () => {
  it('offers an Add member action even when there are no members', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} insuranceMembers={[]} />)
    expect(screen.getByTestId('desktop-add-insurance')).toBeInTheDocument()
  })

  it('opens the add-insurance modal when Add member is clicked', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} insuranceMembers={[]} />)
    await userEvent.click(screen.getByTestId('desktop-add-insurance'))
    expect(await screen.findByTestId('add-insurance-modal')).toBeInTheDocument()
  })
})

describe('DesktopPlanningView — insurance Relationship + Default columns', () => {
  // 14,000,000 / 12 = 1,166,667 — the default monthly contribution.
  const insuranceMembers: InsuranceMember[] = [
    { member_id: 'i1', member_name: 'John', relationship: 'Spouse', annual_payment_vnd: 14_000_000, payment_date: null },
  ]

  it('renders the Relationship and Default column headers', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} insuranceMembers={insuranceMembers} />)
    expect(screen.getByText('Relationship')).toBeInTheDocument()
    expect(screen.getByText('Default')).toBeInTheDocument()
  })

  it('shows the member relationship label', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} insuranceMembers={insuranceMembers} />)
    expect(screen.getByText('Spouse')).toBeInTheDocument()
  })

  it('shows the default monthly amount (annual ÷ 12) alongside this month', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} insuranceMembers={insuranceMembers} />)
    // Default column + This-month column both show 1,166,667 when not overridden.
    expect(screen.getAllByText('1166667 ₫').length).toBeGreaterThan(0)
  })
})

// Layout / header / summary presence — moved off the planning-desktop E2E spec
// (these were "X is visible" / "shows label" checks running through a browser).
describe('DesktopPlanningView — header & month picker', () => {
  it('renders the Monthly Plan title', () => {
    render(<DesktopPlanningView {...defaultProps} />)
    expect(screen.getByRole('heading', { name: 'Monthly Plan' })).toBeInTheDocument()
  })

  it('renders the month picker showing the year, with prev/next that call their handlers', async () => {
    const onPrev = vi.fn()
    const onNext = vi.fn()
    render(<DesktopPlanningView {...defaultProps} month={5} year={2026} onPrev={onPrev} onNext={onNext} />)
    expect(screen.getByTestId('desktop-month-picker')).toHaveTextContent('2026')
    await userEvent.click(screen.getByTestId('prev-month'))
    expect(onPrev).toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('next-month'))
    expect(onNext).toHaveBeenCalled()
  })
})

describe('DesktopPlanningView — empty state', () => {
  it('shows the empty state with a Set income button when there is no plan', () => {
    render(<DesktopPlanningView {...defaultProps} plan={null} />)
    expect(screen.getByTestId('planning-empty-state')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set income' })).toBeInTheDocument()
  })
})

describe('DesktopPlanningView — summary strip & sections', () => {
  // "Allocated", not "Outflow": the tile sums savings and insurance alongside
  // expenses, so naming it spending misread the month.
  it('shows the Income / Allocated / Remaining / Saved % strip when a plan exists', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    const strip = within(screen.getByTestId('planning-summary-strip'))
    expect(strip.getByText('Income')).toBeInTheDocument()
    expect(strip.getByText('Allocated')).toBeInTheDocument()
    expect(strip.queryByText('Outflow')).not.toBeInTheDocument()
    expect(strip.getByText('Remaining')).toBeInTheDocument()
    expect(strip.getByText('Saved %')).toBeInTheDocument()
  })

  it('computes Remaining as income minus outflow (20M − 3M = 17.0M)', () => {
    render(
      <DesktopPlanningView
        {...defaultProps}
        plan={{ id: 'plan-1', month: 5, year: 2026, salary_vnd: 20_000_000 }}
        fixedExpenses={[{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 3_000_000 }]}
      />,
    )
    // fmtCompact mock renders millions as "<n>.0M ₫".
    expect(within(screen.getByTestId('planning-summary-strip')).getByText('17.0M ₫')).toBeInTheDocument()
  })

  it("takes what this month's savings challenge set aside off Remaining — strip and card agree", () => {
    expect(challengeWithSavings.view.savedVnd).toBe(SAVED_IN_CHALLENGE)
    render(
      <DesktopPlanningView
        {...defaultProps}
        challenge={challengeWithSavings}
        plan={{ id: 'plan-1', month: 5, year: 2026, salary_vnd: 20_000_000 }}
        fixedExpenses={[{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 3_000_000 }]}
      />,
    )
    // 20M − 3M − 1.18M = 15.82M
    expect(within(screen.getByTestId('planning-summary-strip')).getByText('15.8M ₫')).toBeInTheDocument()
    expect(within(screen.getByTestId('planning-alloc-card')).getByText('+15.8M ₫')).toBeInTheDocument()
    // …and the same money counts as saved: 1.18M of 20M ≈ 6%.
    expect(within(screen.getByTestId('planning-summary-strip')).getByText('6%')).toBeInTheDocument()
  })

  it('renders line-item amounts in full (fmt), not abbreviated (fmtCompact)', () => {
    render(
      <DesktopPlanningView
        {...defaultProps}
        plan={basePlan}
        fixedExpenses={[{ expense_id: 'fe1', expense_name: 'E2E Full Amount Rent', amount_vnd: 7_250_000 }]}
      />,
    )
    // The line item uses fmt → "7250000 ₫" (full). (The dense alloc card
    // legitimately shows the same total compact, so we don't assert "7.3M ₫"
    // is absent page-wide — only that the full line-item amount is rendered.)
    expect(screen.getAllByText('7250000 ₫').length).toBeGreaterThan(0)
  })

  it('shows the By goal / Fixed expenses / Insurance section headers when a plan exists', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('By goal')).toBeInTheDocument()
    expect(screen.getByText('Fixed expenses')).toBeInTheDocument()
    expect(screen.getByText('Insurance')).toBeInTheDocument()
  })
})

// Copy parity: the desktop and mobile views hardcode their own empty-state
// strings, and they had drifted (e.g. goals said "No investments yet" on desktop
// but "No allocations yet" on mobile). These lock the shared wording — the mobile
// suite asserts the identical strings.
describe('DesktopPlanningView — empty-state copy parity', () => {
  it('goals empty state reads "No allocations yet"', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('No allocations yet')).toBeInTheDocument()
  })

  it('fixed-expenses empty state reads "No fixed expenses yet"', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('No fixed expenses yet')).toBeInTheDocument()
  })

  it('insurance empty state reads "No insurance members yet"', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('No insurance members yet')).toBeInTheDocument()
  })
})

describe('DesktopPlanningView — amount unit label uses (VND)', () => {
  it('income modal labels the amount "(VND)", matching the app-wide form convention', async () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit income' }))
    expect(await screen.findByText('Monthly income (VND)')).toBeInTheDocument()
    expect(screen.queryByText('Monthly income (₫)')).not.toBeInTheDocument()
  })
})

// An open debt's installment comes out of the month as a read-only line in the
// fixed expenses table — it is edited from the dashboard's Debts section.
describe('DesktopPlanningView — debt installments', () => {
  const installments: DebtInstallment[] = [{ debt_id: 'd1', debt_name: 'iPhone 16', amount_vnd: 2_000_000 }]
  const rent: FixedExpense[] = [{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]

  it('lists the installment among the fixed expenses, read-only', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} fixedExpenses={rent} debtInstallments={installments} />)
    const row = screen.getByText('iPhone 16').closest('tr') as HTMLElement
    expect(within(row).getByText('Installment · edit on the Dashboard')).toBeInTheDocument()
    expect(within(row).getByText('2000000 ₫')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'More options' })).toBeNull()
    // Rent keeps its menu.
    expect(screen.getAllByRole('button', { name: 'More options' })).toHaveLength(1)
  })

  it('counts the installment in the fixed total and takes it off Remaining', () => {
    // 45M − 8.5M − 2M = 34.5M
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} fixedExpenses={rent} debtInstallments={installments} />)
    const card = screen.getByTestId('planning-alloc-card')
    expect(within(card).getByText('+34.5M ₫')).toBeInTheDocument()
    expect(within(card).getAllByText('10.5M ₫').length).toBeGreaterThan(0)
  })

  it('shows the installment instead of the empty note when there are no fixed expenses', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} debtInstallments={installments} />)
    expect(screen.getByText('iPhone 16')).toBeInTheDocument()
    expect(screen.queryByText('No fixed expenses yet')).toBeNull()
  })
})

// Reported from an iPad in portrait (~820px) with the sidebar expanded: 220px
// of sidebar and a fixed 280px allocation rail left the plan itself ~270px, so
// the four summary tiles were cut off and the goal table's header text ran into
// its total. Below Tailwind's xl (1280px) the rail stacks under the plan and
// the strip goes two by two; from xl up the layout is the old one. jsdom has no
// layout, so this pins the responsive classes — and that no inline width or
// grid template overrides them (an inline style beats any class).
describe('DesktopPlanningView — narrow desktop (iPad portrait, sidebar open)', () => {
  it('stacks the allocation rail under the plan below xl, beside it from xl up', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    const body = screen.getByTestId('planning-body')
    expect(body).toHaveClass('flex-col', 'xl:flex-row')
    const rail = screen.getByTestId('planning-alloc-rail')
    expect(rail).toHaveClass('w-full', 'xl:w-[280px]')
    expect(rail.style.width).toBe('')
  })

  it('lays the summary strip out two by two below xl, four across from xl up', () => {
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} />)
    const strip = screen.getByTestId('planning-summary-strip')
    expect(strip).toHaveClass('grid-cols-2', 'xl:grid-cols-4')
    expect(strip.style.gridTemplateColumns).toBe('')
  })
})

describe('DesktopPlanningView — deleting an other expense (#944)', () => {
  const expense = { id: 'o1', plan_id: 'plan-1', description: 'Family trip', amount_vnd: 6_000_000, created_at: '2026-05-01' }
  const setup = async (ok: boolean) => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve({ ok, json: () => Promise.resolve([]) }))
    vi.stubGlobal('fetch', fetchMock)
    const onOtherExpenseDeleted = vi.fn()
    render(<DesktopPlanningView {...defaultProps} plan={basePlan} otherExpenses={[expense]} onOtherExpenseDeleted={onOtherExpenseDeleted} />)
    await userEvent.click(screen.getByRole('button', { name: /^Other/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete expense' }))
    const deletes = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'DELETE').map((c) => c[0])
    return { onOtherExpenseDeleted, deletes }
  }

  it('asks first, then deletes the line it was asked about', async () => {
    const { onOtherExpenseDeleted, deletes } = await setup(true)
    try {
      expect(within(screen.getByTestId('oe-delete-overlay')).getByText(/Family trip/)).toBeInTheDocument()
      expect(deletes()).toEqual([])
      await userEvent.click(screen.getByTestId('oe-delete-confirm'))
      await waitFor(() => expect(onOtherExpenseDeleted).toHaveBeenCalledWith('o1'))
      expect(deletes()).toEqual(['/api/v1/monthly-plans/plan-1/other-expenses/o1'])
      expect(screen.queryByTestId('oe-delete-overlay')).not.toBeInTheDocument()
    } finally { vi.unstubAllGlobals() }
  })

  it('keeps the line and says so when the server refuses', async () => {
    const { onOtherExpenseDeleted } = await setup(false)
    try {
      toastErrorMock.mockClear()
      await userEvent.click(screen.getByTestId('oe-delete-confirm'))
      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
      expect(onOtherExpenseDeleted).not.toHaveBeenCalled()
      expect(screen.getByTestId('oe-delete-overlay')).toBeInTheDocument()
    } finally { vi.unstubAllGlobals() }
  })
})
