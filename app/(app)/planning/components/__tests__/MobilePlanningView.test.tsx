import { describe, it, expect, vi } from 'vitest'
import { challengeMonthState } from '@/lib/savingsChallenge'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MobilePlanningView from '../MobilePlanningView'
import type { MonthlyPlan, FixedExpense, InsuranceMember, OtherExpense, FundInvestment, DirectSaving, RecurringFulfillment, DebtInstallment } from '@/features/planning/contracts'

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: toastErrorMock, success: vi.fn() }) }))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => 'en',
}))

vi.mock('@/lib/formatters', () => ({
  fmt: (n: number) => `${n} ₫`,
  fmtNav: (n: number) => `${n}`,
  fmtCompactNumber: (n: number) => `${n}`,
  fmtCompact: (n: number) => {
    const abs = Math.abs(n)
    const sign = n < 0 ? '-' : ''
    if (abs >= 1_000_000_000) return sign + (abs / 1_000_000_000).toFixed(1) + 'B ₫'
    if (abs >= 1_000_000) return sign + (abs / 1_000_000).toFixed(1) + 'M ₫'
    return `${n} ₫`
  },
}))

const basePlan: MonthlyPlan = {
  id: 'plan-1',
  month: 5,
  year: 2026,
  salary_vnd: 45_000_000,
}

const baseFixedExpenses: FixedExpense[] = [
  { expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 },
  { expense_id: 'fe2', expense_name: 'Utilities', amount_vnd: 1_200_000 },
]

const baseInsuranceMembers: InsuranceMember[] = [
  {
    member_id: 'i1',
    member_name: 'John',
    relationship: 'Self',
    annual_payment_vnd: 18_000_000,
    payment_date: null,
  },
]

const baseOtherExpenses: OtherExpense[] = [
  { id: 'o1', plan_id: 'plan-1', description: 'Family trip', amount_vnd: 6_000_000, created_at: '2026-05-01' },
]

const baseInvestments: FundInvestment[] = [
  {
    transaction_id: 'tx1',
    plan_id: 'plan-1',
    fund_id: 'f1',
    goal_id: 'g1',
    amount_vnd: 5_000_000,
    units: null,
    unit_price: null,
    investment_date: '2026-05-01',
    is_dca_seeded: false,
    funds: { name: 'VFMVF1', nav: 36120 },
    savings_goals: { goal_name: 'Retirement' },
  },
]

const baseSavings: DirectSaving[] = [
  {
    transaction_id: 'sv1',
    plan_id: 'plan-1',
    goal_id: 'g2',
    amount_vnd: 3_000_000,
    interest_rate: null,
    expiry_date: null,
    investment_date: '2026-05-01',
    savings_goals: { goal_name: 'Emergency fund' },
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
  fixedExpenses: [] as FixedExpense[],
  insuranceMembers: [] as InsuranceMember[],
  otherExpenses: [] as OtherExpense[],
  recurringSavings: [],
  recurringSavingOverrides: [],
  recurringFulfillments: [] as RecurringFulfillment[],
  dcaSkips: [],
  dcaPlans: [],
  funds: [],
  goals: [],
  onPlanCreated: vi.fn(),
  onPlanDeleted: vi.fn(), onIncomeSaved: vi.fn(), onOtherExpenseSaved: vi.fn(), onOtherExpenseDeleted: vi.fn(),
  onRefresh: vi.fn(),
  onToast: vi.fn(),
}

describe('MobilePlanningView — no plan', () => {
  it('shows month label in no-plan state', () => {
    render(<MobilePlanningView {...defaultProps} />)
    expect(screen.getAllByText(/May 2026/).length).toBeGreaterThan(0)
  })

  it('shows "Set income" CTA when plan is null', () => {
    render(<MobilePlanningView {...defaultProps} />)
    expect(screen.getByRole('button', { name: /set income/i })).toBeInTheDocument()
  })

  it('does not show salary card when plan is null', () => {
    render(<MobilePlanningView {...defaultProps} />)
    expect(screen.queryByText(/Monthly income/i)).not.toBeInTheDocument()
  })

  it('opens salary sheet when "Set income" is clicked', async () => {
    render(<MobilePlanningView {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /set income/i }))
    // Sheet opens with a "Set income" or similar title
    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })
})

describe('MobilePlanningView — with plan', () => {
  it('shows salary card with "Monthly income" label', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText(/Monthly income/i)).toBeInTheDocument()
  })

  it('shows the exact salary in the salary card, not an abbreviated amount', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    // The salary card renders the income in full (fmt → "45000000 ₫"), not the
    // shortened "45.0M ₫". Scope to the salary card since compact amounts still
    // legitimately appear in the dense allocation card / summary strip.
    const valueEl = screen.getByText(/Monthly income/i).nextElementSibling
    expect(valueEl).toHaveTextContent('45000000 ₫')
    expect(valueEl).not.toHaveTextContent('45.0M')
  })

  // The tile sums savings, insurance and expenses alike — "Outflow"/"Tổng chi"
  // read as spending, so it is named for what it is: income already allocated.
  it('shows the Allocated label in summary strip', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText(/^Allocated$/)).toBeInTheDocument()
    expect(screen.queryByText(/^Outflow$/)).not.toBeInTheDocument()
  })

  it('shows Remaining label in summary strip', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getAllByText(/Remaining/i).length).toBeGreaterThan(0)
  })

  it('shows Saved % label in summary strip', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText(/Saved %/i)).toBeInTheDocument()
  })

  it("shows allocation summary card with \"This month's allocation\" label", () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText(/This month's allocation/i)).toBeInTheDocument()
  })

  it('keeps the allocation card total, remaining and per-row pct on one line so the ₫ never wraps under a fallback font', () => {
    // Fixed expenses (8.5M + 1.2M = 9.7M) drive the card → total 9.7M ₫, remaining +35.3M ₫.
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    const card = screen.getByTestId('planning-alloc-card')
    // Both the big total and the matching category row show "9.7M ₫" — neither may wrap.
    within(card).getAllByText('9.7M ₫').forEach((el) => expect(el).toHaveStyle({ whiteSpace: 'nowrap' }))
    // Remaining value (+35.3M ₫).
    expect(within(card).getByText('+35.3M ₫')).toHaveStyle({ whiteSpace: 'nowrap' })
    // Per-row percentage chip.
    expect(within(card).getByText('22%', { exact: true })).toHaveStyle({ whiteSpace: 'nowrap' })
  })

  it("takes what this month's savings challenge set aside off Remaining — strip and card agree", () => {
    expect(challengeWithSavings.view.savedVnd).toBe(SAVED_IN_CHALLENGE)
    // 45M − 9.7M − 1.18M = 34.12M
    render(<MobilePlanningView {...defaultProps} challenge={challengeWithSavings} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    expect(within(screen.getByTestId('planning-alloc-card')).getByText('+34.1M ₫')).toBeInTheDocument()
    expect(screen.getAllByText('34.1M ₫').length).toBeGreaterThan(0)
  })

  it('shows an edit (pencil) button and a plan menu on the salary card', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByLabelText(/edit/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Plan options' })).toBeInTheDocument()
  })

  it('income-currency-no-wrap', () => {
    render(<MobilePlanningView {...defaultProps} plan={{ ...basePlan, salary_vnd: 123_456_789 }} />)
    // One element holds both the number and its ₫, and may not break between them.
    const income = screen.getByText(/123[.,]?456[.,]?789/)
    expect(income).toHaveTextContent('₫')
    expect(income).toHaveStyle({ whiteSpace: 'nowrap' })
  })

  it('gives the salary-card edit/menu buttons a ≥44px touch target', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByLabelText('Edit income')).toHaveStyle({ minWidth: '44px', minHeight: '44px' })
    expect(screen.getByLabelText('Plan options')).toHaveStyle({ minWidth: '44px', minHeight: '44px' })
  })

  it('opens salary edit sheet when edit button is clicked', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByLabelText(/edit/i))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })

  it('opens delete confirmation when delete button is clicked', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Plan options' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete plan' }))
    expect(screen.getByText(/Delete monthly plan/i)).toBeInTheDocument()
  })
})

describe('MobilePlanningView — fixed expenses section', () => {
  it('shows fixed expenses section when expenses exist', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    expect(screen.getAllByText(/Fixed expenses/i).length).toBeGreaterThan(0)
  })

  it('shows expense names in fixed expenses section', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    expect(screen.getByText('Rent')).toBeInTheDocument()
    expect(screen.getByText('Utilities')).toBeInTheDocument()
  })

  it('shows "Skipped" for a skipped expense (override === 0)', () => {
    const skippedExpenses: FixedExpense[] = [
      { expense_id: 'fe1', expense_name: 'Gym', amount_vnd: 600_000, override: 0 },
    ]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={skippedExpenses} />)
    expect(screen.getByText(/Skipped/i)).toBeInTheDocument()
  })

  it('shows "(overridden)" for an overridden expense', () => {
    const overriddenExpenses: FixedExpense[] = [
      { expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000, override: 5_000_000 },
    ]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={overriddenExpenses} />)
    expect(screen.getByText(/overridden/i)).toBeInTheDocument()
  })

  it('excludes skipped expenses from section total', () => {
    const expenses: FixedExpense[] = [
      { expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 },
      { expense_id: 'fe2', expense_name: 'Gym', amount_vnd: 600_000, override: 0 },
    ]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={expenses} />)
    // Section total is 8.5M only (gym is skipped); totals are compact (#768).
    const section = screen.getByTestId('section-fixed-expenses').closest('[data-testid="budget-section"]') as HTMLElement
    const total = within(section).getByTestId('budget-section-total')
    expect(total).toHaveTextContent('8.5M ₫')
    expect(total).not.toHaveTextContent('9.1M ₫') // 8.5M + 0.6M
  })
})

describe('MobilePlanningView — insurance section', () => {
  it('shows insurance section when members exist', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={baseInsuranceMembers} />)
    expect(screen.getAllByText('Insurance').length).toBeGreaterThan(0)
  })

  it('shows member name in insurance section', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={baseInsuranceMembers} />)
    expect(screen.getByText('John')).toBeInTheDocument()
  })

  it('shows the member relationship label as the row subtitle', () => {
    // baseInsuranceMembers[0].relationship === 'Self' → en label "Self"
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={baseInsuranceMembers} />)
    expect(screen.getByText('Self')).toBeInTheDocument()
  })

  it('shows "Skipped" for an excluded insurance member', () => {
    const excludedMembers: InsuranceMember[] = [
      {
        member_id: 'i1',
        member_name: 'John',
        relationship: 'Self',
        annual_payment_vnd: 18_000_000,
        payment_date: null,
        excluded: true,
      },
    ]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={excludedMembers} />)
    expect(screen.getByText(/Skipped/i)).toBeInTheDocument()
  })
})

describe('MobilePlanningView — other expenses section', () => {
  it('shows other expenses section', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} otherExpenses={baseOtherExpenses} />)
    expect(screen.getAllByText(/Other/i).length).toBeGreaterThan(0)
    expect(screen.getByText('Family trip')).toBeInTheDocument()
  })

  it('shows "Add item" button in other expenses section', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByRole('button', { name: /Add item/i })).toBeInTheDocument()
  })
})

describe('MobilePlanningView — iOS zoom guard (issue #265)', () => {
  // iOS Safari zooms when a focused native field is < 16px. The "Add item" form
  // (description + amount) must render its inputs at >= 16px.
  it('renders the other-expense form inputs at >=16px', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: /Add item/i }))
    const inputs = screen.getAllByRole('textbox')
    expect(inputs.length).toBeGreaterThan(0)
    for (const el of inputs) {
      expect(parseFloat(getComputedStyle(el).fontSize)).toBeGreaterThanOrEqual(16)
    }
  })
})

describe('MobilePlanningView — override sheet rounded corners (issue #319)', () => {
  // The override bottom-sheet animates up with a `transform` (slide-up). On iOS
  // WebKit that composites the layer, and the rounded top corners are only
  // clipped when the card also sets `overflow: hidden` — otherwise the corners
  // render square (issue #319). Assert both the radius and the clip.
  it('gives the override sheet card rounded, clipped top corners', async () => {
    const user = userEvent.setup()
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)

    await user.click(screen.getAllByLabelText('More options')[0])
    await user.click(screen.getByText('Override amount'))

    const title = await screen.findByText('Override amount', { selector: 'p' })
    const card = title.closest('div')!.parentElement as HTMLElement

    expect(card.style.borderRadius).toBe('16px 16px 0 0')
    expect(card.style.overflow).toBe('hidden')
  })
})

describe('MobilePlanningView — by goal section', () => {
  it('shows investments grouped by goal', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} investments={baseInvestments} savings={baseSavings} />)
    expect(screen.getByText('Retirement')).toBeInTheDocument()
    expect(screen.getByText('Emergency fund')).toBeInTheDocument()
  })

  it('shows "By goal" section header', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} investments={baseInvestments} />)
    expect(screen.getByText(/By goal/i)).toBeInTheDocument()
  })
})

describe('MobilePlanningView — allocation summary with all categories', () => {
  it('shows fixed expenses row in allocation summary when expenses exist', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    expect(screen.getAllByText(/Fixed expenses/i).length).toBeGreaterThan(0)
  })

  it('shows insurance row in allocation summary when members exist', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={baseInsuranceMembers} />)
    expect(screen.getAllByText(/Insurance/i).length).toBeGreaterThan(0)
  })

  it('shows over-budget warning when remaining is negative', () => {
    // salary 1M, fixed expenses 2M → remaining -1M → over budget
    const bigExpenses: FixedExpense[] = [
      { expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 2_000_000 },
    ]
    const smallPlan: MonthlyPlan = { id: 'p2', month: 5, year: 2026, salary_vnd: 1_000_000 }
    render(<MobilePlanningView {...defaultProps} plan={smallPlan} fixedExpenses={bigExpenses} />)
    expect(screen.getByText(/Over budget/i)).toBeInTheDocument()
  })
})

describe('MobilePlanningView — collapsible sections', () => {
  it('fixed expenses section is open by default', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    // When open, the expense items are visible
    expect(screen.getByText('Rent')).toBeInTheDocument()
  })

  it('toggles fixed expenses section on header click', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} />)
    // Items are visible initially (section is open)
    expect(screen.getByText('Rent')).toBeInTheDocument()
    // Click the header to collapse
    const sectionBtn = screen.getByTestId('section-fixed-expenses')
    await userEvent.click(sectionBtn)
    // Items should be hidden now
    expect(screen.queryByText('Rent')).not.toBeInTheDocument()
  })
})

describe('MobilePlanningView — recurring savings in By goal', () => {
  const recurringSavings = [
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

  // A planned DCA fund line (seeded, not yet bought) toward Retirement.
  const dcaInvestments: FundInvestment[] = [
    { ...baseInvestments[0], is_dca_seeded: true, units: null },
  ]

  it('renders a recurring saving under its goal and includes it in the planned total', async () => {
    render(
      <MobilePlanningView
        {...defaultProps}
        plan={basePlan}
        investments={dcaInvestments}
        recurringSavings={recurringSavings}
      />,
    )
    // Planned = 5M fund DCA + 2M recurring saving = 7M (full-format),
    // shown in the section header and the goal row.
    expect(screen.getAllByText('7000000 ₫').length).toBeGreaterThan(0)
    // Expand the Retirement goal — recurring saving name becomes visible
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByText('VCB Savings')).toBeInTheDocument()
  })

  it('counts a recorded fund buy as contributed, not just planned', async () => {
    const recorded: FundInvestment[] = [{ ...baseInvestments[0], is_dca_seeded: true, units: 100 }]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} investments={recorded} />)
    // Contributed footer reflects the recorded 5M buy (compact format)
    expect(screen.getByTestId('planning-contributed')).toBeInTheDocument()
    expect(screen.getAllByText(/5\.0M ₫/).length).toBeGreaterThan(0)
  })

  it('shows a skipped recurring saving with a zero effective amount', async () => {
    render(
      <MobilePlanningView
        {...defaultProps}
        plan={basePlan}
        recurringSavings={recurringSavings}
        recurringSavingOverrides={[{ recurring_saving_id: 'rs1', monthly_amount_override_vnd: 0 }]}
      />,
    )
    // Expand the goal — the skipped saving is labelled and struck through
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByText(/Skipped this month/i)).toBeInTheDocument()
  })

  it('exposes a Manage savings action on the By goal section', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    expect(screen.getByTestId('mobile-manage-savings')).toBeInTheDocument()
  })

  it('keeps an open goal open over the reload that follows a save', async () => {
    const props = { ...defaultProps, plan: basePlan, investments: [{ ...baseInvestments[0], is_dca_seeded: true, units: null }] }
    const { rerender } = render(<MobilePlanningView {...props} />)
    await userEvent.click(screen.getByText('Retirement'))
    rerender(<MobilePlanningView {...props} loading />)
    rerender(<MobilePlanningView {...props} />)
    expect(screen.getByRole('button', { name: /Record buy/i })).toBeInTheDocument()
  })

  it('shows a Buy action on a pending DCA fund line', async () => {
    const pending: FundInvestment[] = [{ ...baseInvestments[0], is_dca_seeded: true, units: null }]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} investments={pending} />)
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByRole('button', { name: /Record buy/i })).toBeInTheDocument()
  })

  it('opens the full Add-Transaction sheet (not the mini popup) when Buy is clicked', async () => {
    // The canonical Add-Transaction sheet fetches funds + goals on open.
    const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve(String(url).includes('savings-goals') ? { goals: [] } : []),
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      const pending: FundInvestment[] = [{ ...baseInvestments[0], is_dca_seeded: true, units: null }]
      render(<MobilePlanningView {...defaultProps} plan={basePlan} investments={pending} />)
      await userEvent.click(screen.getByText('Retirement'))
      await userEvent.click(screen.getByRole('button', { name: /Record buy/i }))
      // The full sheet exposes the asset-type picker (Fund / Bank / Gold); the
      // old mini popup only had Price-per-unit + Units fields.
      expect(await screen.findByText('Gold')).toBeInTheDocument()
      expect(screen.queryByText(/Price \/ unit/i)).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // The mobile row is its own component, so the #655 warning has to be wired
  // there too — the desktop test proves nothing about this markup.
  it('warns when the deposit this saving funded was deleted', async () => {
    const orphaned = [{ ...recurringSavings[0], linked_deposit_tx_id: null, unlinked_at: '2026-05-12T03:00:00Z' }]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={orphaned} />)
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByTestId('plan-link-lost-rs1')).toBeInTheDocument()
  })

  it('says nothing about a saving that was never linked', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByText('VCB Savings')).toBeInTheDocument()
    expect(screen.queryByTestId('plan-link-lost-rs1')).not.toBeInTheDocument()
  })

  // On a phone the goal header has no room for a worded button: it squeezed the
  // goal name to "T…" and pushed out the progress bar (#785 review, 360–390px).
  // "Add more" lives at the end of the opened goal, under its "Record" pills.
  it('keeps the goal header free of "Add more" — the name and progress need the width', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    expect(screen.queryByRole('button', { name: /Add more/i })).not.toBeInTheDocument()
  })

  it('ends an opened goal with a full-width "Add more to <goal>" row with a ≥44px touch target', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    await userEvent.click(screen.getByText('Retirement'))
    const btn = screen.getByRole('button', { name: /Add more/i })
    expect(btn).toHaveTextContent('Add more to Retirement')
    expect(btn).toHaveStyle({ width: '100%', minHeight: '44px' })
  })

  it('opens the Add-Transaction sheet when the goal "+" is clicked', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve(String(url).includes('savings-goals') ? { goals: [] } : []),
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
      await userEvent.click(screen.getByText('Retirement'))
      await userEvent.click(screen.getByRole('button', { name: /Add more/i }))
      expect(await screen.findByText('Gold')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // On a 360–390px phone the line put name, sublabel, amount, "Record" and "⋯"
  // in one row: the name was cut to "P…" and the sublabel wrapped word by word.
  // The name and amount now share the first line, the sublabel and actions the
  // second, and neither line ever wraps.
  it('gives a recurring line\'s name the first line with its amount, and the actions the second', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    await userEvent.click(screen.getByText('Retirement'))
    const name = screen.getByText('VCB Savings')
    const head = name.closest('[data-row="head"]') as HTMLElement
    expect(head).not.toBeNull()
    expect(within(head).getByText(/2[.,]?000[.,]?000/)).toBeInTheDocument()
    expect(within(head).queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
    const foot = screen.getByRole('button', { name: /Record deposit/i }).closest('[data-row="foot"]') as HTMLElement
    expect(foot).not.toBeNull()
    expect(within(foot).getByRole('button', { name: 'Saving actions' })).toBeInTheDocument()
  })

  it('keeps a recurring line\'s name and sublabel on one line each, cut with "…"', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    await userEvent.click(screen.getByText('Retirement'))
    const name = screen.getByText('VCB Savings')
    expect(name).toHaveStyle({ whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' })
    const sublabel = (screen.getByRole('button', { name: /Record deposit/i }).closest('[data-row="foot"]') as HTMLElement).firstElementChild as HTMLElement
    expect(sublabel).toHaveStyle({ whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', minWidth: '0' })
  })

  it('labels the pending action "Record", not the done state\'s "Saved"', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByRole('button', { name: /Record deposit/i })).toHaveTextContent(/^Record$/)
  })

  it('shows a Saved/deposit action on a recurring bank saving', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} />)
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByRole('button', { name: /Record deposit/i })).toBeInTheDocument()
  })

  it('hides the Saved action on a skipped recurring saving', async () => {
    render(
      <MobilePlanningView
        {...defaultProps}
        plan={basePlan}
        recurringSavings={recurringSavings}
        recurringSavingOverrides={[{ recurring_saving_id: 'rs1', monthly_amount_override_vnd: 0 }]}
      />,
    )
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
  })

  it('shows the recurring saving as done once a matching deposit is logged', async () => {
    const savings: DirectSaving[] = [
      {
        transaction_id: 'd1', plan_id: 'plan-1', goal_id: 'g1', amount_vnd: 2_000_000,
        interest_rate: null, expiry_date: null, investment_date: '2026-05-10',
        savings_goals: { goal_name: 'Retirement' },
      },
    ]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} savings={savings} />)
    // Goal header reflects the logged contribution (2M in).
    expect(screen.getByText(/2000000 ₫ in/)).toBeInTheDocument()
    // Expand the goal — the line is recorded, so no Record deposit button.
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.queryByRole('button', { name: /Record deposit/i })).not.toBeInTheDocument()
  })

  it('renders a skipped DCA fund with a Restore action', async () => {
    render(
      <MobilePlanningView
        {...defaultProps}
        plan={basePlan}
        goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]}
        funds={[{ id: 'f1', name: 'VFMVF1', nav: 36120, is_dca: true, dca_monthly_amount_vnd: 5_000_000, dca_goal_id: 'g1' }]}
        dcaSkips={[{ fund_id: 'f1' }]}
      />,
    )
    await userEvent.click(screen.getByText('Retirement'))
    expect(screen.getByText('VFMVF1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Restore DCA/i })).toBeInTheDocument()
  })
})

describe('MobilePlanningView — save error feedback (no false success)', () => {
  const fixedExpenses: FixedExpense[] = [{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]
  const recurringSavings = [
    { saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, savings_goals: { goal_name: 'Retirement' } },
  ]

  it('fixed-expense override failure shows an error toast and keeps the sheet open', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'boom' }) }))
    vi.stubGlobal('fetch', fetchMock)
    toastErrorMock.mockClear()
    const onToast = vi.fn()
    try {
      render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={fixedExpenses} onToast={onToast} />)
      await userEvent.click(screen.getByRole('button', { name: 'More options' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Override amount' }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
      expect(onToast).not.toHaveBeenCalled()
      // Sheet stayed open → its Save button is still mounted.
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('skip failure shows an error toast and does not report success', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'boom' }) }))
    vi.stubGlobal('fetch', fetchMock)
    toastErrorMock.mockClear()
    const onToast = vi.fn()
    try {
      render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={fixedExpenses} onToast={onToast} />)
      await userEvent.click(screen.getByRole('button', { name: 'More options' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Skip this month' }))
      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
      expect(onToast).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('recurring override writes once to the correct endpoint (not the insurance endpoint)', async () => {
    const fetchMock = vi.fn((_url?: string, _init?: RequestInit) => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const onToast = vi.fn()
    try {
      render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} onToast={onToast} />)
      await userEvent.click(screen.getByText('Retirement'))
      await userEvent.click(screen.getByRole('button', { name: 'Saving actions' }))
      await userEvent.click(screen.getByRole('menuitem', { name: "Change this month's amount" }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(onToast).toHaveBeenCalled())
      const urls = fetchMock.mock.calls.map((c) => String(c[0]))
      expect(urls.some((u) => u.includes('/recurring-saving-overrides'))).toBe(true)
      // The old SimpleOverrideSheet double-POSTed to the wrong (insurance) endpoint.
      expect(urls.some((u) => u.includes('/insurance-overrides'))).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('MobilePlanningView — kebab closes on scroll', () => {
  it('closes an open plan-line kebab when the page scrolls', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={[{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]} />)
    await userEvent.click(screen.getByRole('button', { name: 'More options' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.scroll(window)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})

describe('MobilePlanningView — kebab menu semantics', () => {
  it('plan-line kebab (fixed expense) exposes a role=menu with menuitems', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={[{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]} />)
    const trigger = screen.getByRole('button', { name: 'More options' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    await userEvent.click(trigger)
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').length).toBeGreaterThan(0)
  })

  it('recurring-saving kebab exposes a role=menu with menuitems', async () => {
    const recurringSavings = [
      { saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, savings_goals: { goal_name: 'Retirement' } },
    ]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} />)
    await userEvent.click(screen.getByText('Retirement'))
    await userEvent.click(screen.getByRole('button', { name: 'Saving actions' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').length).toBeGreaterThan(0)
  })
})

describe('MobilePlanningView — sheet focus a11y (Sheet)', () => {
  it('exposes role=dialog + aria-modal on an open sheet', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit income' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  it('closes a sheet on Escape', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit income' }))
    expect(await screen.findByTestId('mobile-salary-input')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('mobile-salary-input')).not.toBeInTheDocument())
  })
})

describe('MobilePlanningView — insurance section parity + Add member', () => {
  it('shows the insurance section even when there are no members', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={[]} />)
    expect(screen.getByTestId('section-insurance')).toBeInTheDocument()
  })

  it('offers an Add member action and opens the add-insurance sheet', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} insuranceMembers={[]} />)
    await userEvent.click(screen.getByTestId('mobile-add-insurance'))
    expect(await screen.findByTestId('add-insurance-modal')).toBeInTheDocument()
  })
})

describe('MobilePlanningView — overridden-item restore parity + recurring deep-link edit', () => {
  it('offers "Restore default" on an OVERRIDDEN (not skipped) fixed expense', async () => {
    const fixedExpenses: FixedExpense[] = [{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000, override: 10_000_000 }]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={fixedExpenses} />)
    await userEvent.click(screen.getByRole('button', { name: 'More options' }))
    expect(screen.getByRole('menuitem', { name: /Restore default/i })).toBeInTheDocument()
  })

  it('does NOT offer "Restore default" on a plain (non-overridden) fixed expense', async () => {
    const fixedExpenses: FixedExpense[] = [{ expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000 }]
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={fixedExpenses} />)
    await userEvent.click(screen.getByRole('button', { name: 'More options' }))
    expect(screen.queryByRole('menuitem', { name: /Restore default/i })).not.toBeInTheDocument()
  })

  it('"Edit recurring plan" opens the manager straight on that item’s edit form', async () => {
    const recurringSavings = [
      { saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, savings_goals: { goal_name: 'Retirement' } },
    ]
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/recurring-savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ savings: [{ saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, linked_deposit_tx_id: null }] }) })
      }
      if (u.includes('investment-transactions')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ transactions: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} />)
      await userEvent.click(screen.getByText('Retirement'))
      await userEvent.click(screen.getByRole('button', { name: 'Saving actions' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Edit recurring plan' }))
      // List mode would not render the name input; the edit form does, pre-filled.
      const nameInput = await screen.findByTestId('rs-name')
      expect((nameInput as HTMLInputElement).value).toBe('VCB Savings')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('the section "Manage" button opens the manager in LIST mode (no deep-link)', async () => {
    const recurringSavings = [
      { saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, savings_goals: { goal_name: 'Retirement' } },
    ]
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/recurring-savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ savings: [{ saving_id: 'rs1', name: 'VCB Savings', goal_id: 'g1', amount_vnd: 2_000_000, effective_from: null, effective_to: null, linked_deposit_tx_id: null }] }) })
      }
      if (u.includes('investment-transactions')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ transactions: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<MobilePlanningView {...defaultProps} plan={basePlan} recurringSavings={recurringSavings} goals={[{ goal_id: 'g1', goal_name: 'Retirement' }]} />)
      await userEvent.click(screen.getByTestId('mobile-manage-savings'))
      // List mode shows the add button; the edit form (rs-name) is absent.
      expect(await screen.findByTestId('rs-add')).toBeInTheDocument()
      expect(screen.queryByTestId('rs-name')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// Copy parity: these must match the DesktopPlanningView suite's empty-state
// strings byte-for-byte — the two views previously drifted (goals "No allocations
// yet" vs "No investments yet"; a stray trailing period on the mobile ones).
describe('MobilePlanningView — empty-state copy parity', () => {
  it('goals empty state reads "No allocations yet"', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('No allocations yet')).toBeInTheDocument()
  })

  it('fixed-expenses empty state reads "No fixed expenses yet"', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('No fixed expenses yet')).toBeInTheDocument()
  })

  it('insurance empty state reads "No insurance members yet"', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    expect(screen.getByText('No insurance members yet')).toBeInTheDocument()
  })
})

describe('MobilePlanningView — amount unit label uses (VND)', () => {
  it('salary sheet labels the amount "(VND)", matching the app-wide form convention', async () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit income' }))
    expect(await screen.findByText('Monthly income (VND)')).toBeInTheDocument()
    expect(screen.queryByText('Monthly income (₫)')).not.toBeInTheDocument()
  })
})

// An open debt's installment comes out of the month as a read-only line in the
// fixed expenses section — it is edited from the dashboard's Debts section.
describe('MobilePlanningView — debt installments', () => {
  const installments: DebtInstallment[] = [{ debt_id: 'd1', debt_name: 'iPhone 16', amount_vnd: 2_000_000 }]

  it('lists the installment in the fixed expenses section and counts it in the section total', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} debtInstallments={installments} />)
    const section = screen.getByTestId('section-fixed-expenses').closest('[data-testid="budget-section"]') as HTMLElement
    expect(within(section).getByText('iPhone 16')).toBeInTheDocument()
    expect(within(section).getByText('Installment · edit on the Dashboard')).toBeInTheDocument()
    // 8.5M + 1.2M + 2M
    expect(within(section).getByTestId('budget-section-total')).toHaveTextContent('11.7M ₫')
    expect(within(section).getByText('· 3 items')).toBeInTheDocument()
  })

  it('takes the installment off Remaining', () => {
    // 45M − 9.7M − 2M = 33.3M
    render(<MobilePlanningView {...defaultProps} plan={basePlan} fixedExpenses={baseFixedExpenses} debtInstallments={installments} />)
    expect(within(screen.getByTestId('planning-alloc-card')).getByText('+33.3M ₫')).toBeInTheDocument()
  })

  it('offers no skip/override menu on the installment — it is read-only here', () => {
    render(<MobilePlanningView {...defaultProps} plan={basePlan} debtInstallments={installments} />)
    const section = screen.getByTestId('section-fixed-expenses').closest('[data-testid="budget-section"]') as HTMLElement
    expect(within(section).getByText('iPhone 16')).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: 'More options' })).toBeNull()
    expect(within(section).queryByText('No fixed expenses yet')).toBeNull()
  })
})

describe('MobilePlanningView — deleting an other expense (#944)', () => {
  const expense = { id: 'o1', plan_id: 'plan-1', description: 'Family trip', amount_vnd: 6_000_000, created_at: '2026-05-01' }
  const setup = async (ok: boolean) => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve({ ok, json: () => Promise.resolve([]) }))
    vi.stubGlobal('fetch', fetchMock)
    const onOtherExpenseDeleted = vi.fn()
    render(<MobilePlanningView {...defaultProps} plan={basePlan} otherExpenses={[expense]} onOtherExpenseDeleted={onOtherExpenseDeleted} />)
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
