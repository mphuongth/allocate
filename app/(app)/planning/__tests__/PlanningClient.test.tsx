import { describe, it, expect, vi } from 'vitest'
import { act, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PlanningClient from '../PlanningClient'
import { debtInstallmentsForMonth } from '@/lib/debts'
import { notifyOverviewChanged } from '@/features/dashboard/overviewData'

// PlanningClient owns the toast sink for the whole Plan page. Regression guard:
// it used to keep a local `useState` toast that was never rendered, so every
// confirmation ("Income updated", "Skipped X", …) was silently dropped. It must
// route through the globally-mounted sonner Toaster instead.
const { toastMock } = vi.hoisted(() => {
  const fn = vi.fn()
  return { toastMock: Object.assign(fn, { error: vi.fn(), success: vi.fn() }) }
})
vi.mock('sonner', () => ({ toast: toastMock }))

const i18n = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => i18n.locale,
}))

vi.mock('@/components/navigation/NavigationContext', () => ({
  useNavigation: () => ({ setMobileTopBar: vi.fn() }),
}))

// A failed load is tried again before it is reported. That has its own tests at
// the end of this file; the rest are about what is shown once it has given up,
// so they skip the waiting.
const pacing = vi.hoisted(() => ({ retryDelays: [] as number[] }))
vi.mock('@/lib/readPacing', async (original) => ({
  ...(await original<typeof import('@/lib/readPacing')>()),
  get READ_RETRY_DELAYS_MS() { return pacing.retryDelays },
}))

const FULL_PLAN = {
  id: 'plan-1', month: 5, year: 2026, salary_vnd: 45_000_000,
  fixed_expense_overrides: [], fixed_expenses: [], excluded_insurance: [],
  insurance_overrides: [], insurance_members: [], fund_investments: [],
  direct_savings: [], other_expenses: [], goals: [], funds: [],
  recurring_savings: [], recurring_saving_overrides: [], dca_skips: [], recurring_fulfillments: [],
}

describe('PlanningClient — error vs empty on plan fetch', () => {
  it('shows an error state (not the empty "set income" state) when the fetch fails with 500', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: 'boom' }) }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      // Error state appears in both the desktop + mobile views.
      expect((await screen.findAllByTestId('planning-error-state')).length).toBeGreaterThan(0)
      // It must NOT be mistaken for the legit "no plan yet" empty state.
      expect(screen.queryByTestId('planning-empty-state')).not.toBeInTheDocument()
      // A retry affordance is offered.
      expect(screen.getAllByRole('button', { name: /Try again/i }).length).toBeGreaterThan(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the empty state on 404 (no plan yet), not the error state', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/monthly-plans?')) {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Plan not found for this month' }) })
      }
      // The 404 branch still loads master fixed expenses + insurance members.
      if (u.includes('fixed-expenses')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ expenses: [] }) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ members: [] }) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      expect((await screen.findAllByTestId('planning-empty-state')).length).toBeGreaterThan(0)
      expect(screen.queryByTestId('planning-error-state')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does not get stuck on the skeleton when the fetch rejects (network error) → shows error', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('offline')))
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      expect((await screen.findAllByTestId('planning-error-state')).length).toBeGreaterThan(0)
      expect(screen.queryByTestId('planning-loading')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('retry refetches and renders the plan once the request succeeds', async () => {
    let call = 0
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/monthly-plans?')) {
        call += 1
        if (call === 1) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: 'boom' }) })
        return Promise.resolve({ ok: true, json: () => Promise.resolve(FULL_PLAN) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      const retry = (await screen.findAllByRole('button', { name: /Try again/i }))[0]
      await userEvent.click(retry)
      await waitFor(() => expect(screen.queryByTestId('planning-error-state')).not.toBeInTheDocument())
      // The plan content (income editor) is now shown.
      expect((await screen.findAllByRole('button', { name: 'Edit income' })).length).toBeGreaterThan(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — retry gives feedback', () => {
  // The Retry press used to leave the error card on screen, unchanged, for the
  // whole length of the refetch — on a backend waking up from idle, many
  // seconds. Pressing it read as "the button does nothing".
  it('replaces the error card with the loading state as soon as Retry is pressed', async () => {
    let call = 0
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/monthly-plans?')) {
        call += 1
        if (call === 1) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: 'boom' }) })
        return new Promise(() => {}) // still in flight
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ challenge: null, days: [] }) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      const retry = (await screen.findAllByRole('button', { name: /Try again/i }))[0]
      await userEvent.click(retry)
      expect(screen.queryByTestId('planning-error-state')).not.toBeInTheDocument()
      expect(screen.getByTestId('planning-loading')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the error again (not an endless skeleton) when a retry answers with a body it cannot read', async () => {
    let call = 0
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/monthly-plans?')) {
        call += 1
        if (call === 1) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: 'boom' }) })
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('cut off')) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ challenge: null, days: [] }) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      const retry = (await screen.findAllByRole('button', { name: /Try again/i }))[0]
      await userEvent.click(retry)
      expect((await screen.findAllByTestId('planning-error-state')).length).toBeGreaterThan(0)
      expect(screen.queryByTestId('planning-loading')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — toast delivery', () => {
  it('surfaces a confirmation toast (via sonner) after a successful income edit', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      // GET the full monthly plan (initial load + refetch after save).
      if (u.includes('/api/v1/monthly-plans?')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(FULL_PLAN) })
      }
      // PUT the income update.
      return Promise.resolve({ ok: true, json: () => Promise.resolve(FULL_PLAN) })
    })
    vi.stubGlobal('fetch', fetchMock)
    toastMock.mockClear()
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      const editBtn = await within(desktop).findByRole('button', { name: 'Edit income' })
      await userEvent.click(editBtn)
      const input = await within(desktop).findByPlaceholderText('e.g. 45.000.000')
      await userEvent.clear(input)
      await userEvent.type(input, '50000000')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))
      // The dead-sink bug meant toast was never called; now it reaches sonner.
      await waitFor(() => expect(toastMock).toHaveBeenCalled())
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // Regression: desktop edited income via PATCH, but /api/v1/monthly-plans/[id]
  // only handles PUT (no PATCH export → Next.js returns 405). The save then
  // failed silently with the error toast. Mobile already used PUT — this pins
  // desktop to the same method so both views hit a real handler.
  it('updates an existing plan with PUT (not PATCH → 405) from the desktop income editor', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/monthly-plans?')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(FULL_PLAN) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve(FULL_PLAN) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      const editBtn = await within(desktop).findByRole('button', { name: 'Edit income' })
      await userEvent.click(editBtn)
      const input = await within(desktop).findByPlaceholderText('e.g. 45.000.000')
      await userEvent.clear(input)
      await userEvent.type(input, '50000000')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))

      await waitFor(() => {
        const updateCall = fetchMock.mock.calls.find(
          ([u, opts]) => String(u) === `/api/v1/monthly-plans/${FULL_PLAN.id}` && opts,
        )
        expect(updateCall).toBeTruthy()
        expect((updateCall![1] as RequestInit).method).toBe('PUT')
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// The monthly-plan read hands back the month's debt installments; they must
// reach both views as read-only fixed lines.
describe('PlanningClient — debt installments', () => {
  it('renders the installments the plan read returns', async () => {
    localStorage.clear()
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes('/api/v1/monthly-plans?')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({
          ...FULL_PLAN,
          debt_installments: [{ debt_id: 'd1', debt_name: 'iPhone 16', amount_vnd: 2_000_000 }],
        }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      // Desktop and mobile views are both mounted.
      expect(await screen.findAllByText('iPhone 16')).toHaveLength(2)
      expect(screen.getAllByText('Debt · edit on the Dashboard')).toHaveLength(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('instalment-shows-paid', async () => {
    localStorage.clear()
    const line = { debt_name: 'iPhone 16', amount_vnd: 2_000_000 }
    // The month's line exactly as the server derives it from the payments.
    const debt = {
      debt_id: 'd1', debt_name: line.debt_name, kind: 'installment' as const, lender: null, principal_vnd: 24_000_000,
      interest_method: 'none' as const, annual_rate_pct: 0, term_months: 12, monthly_payment_vnd: line.amount_vnd,
      first_due_date: '2026-05-05', debt_payments: [{ payment_id: 'p1', paid_date: '2026-05-04', amount_vnd: line.amount_vnd }],
    }
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve(String(url).includes('/api/v1/monthly-plans?')
        ? { ...FULL_PLAN, debt_installments: debtInstallmentsForMonth([debt], '2026-05') }
        : {}),
    })))
    try {
      render(<PlanningClient />)
      expect(await screen.findAllByText('iPhone 16')).toHaveLength(2)
      expect(screen.getAllByText('Debt · paid')).toHaveLength(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// Creating or deleting a plan moves the recurring money the Overview counts, so
// both drop its cached snapshot (#814).
describe('PlanningClient — the Overview snapshot', () => {
  it('is dropped when the plan is created and when it is deleted', async () => {
    localStorage.clear()
    let exists = false
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') exists = true
      if (init?.method === 'DELETE') exists = false
      if (String(url).includes('/api/v1/monthly-plans?') && !exists) {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'none' }) })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(FULL_PLAN) })
    }))
    const cached = 'dashboardOverviewCache_test'
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(desktop).findByRole('button', { name: 'Set income' }))
      const input = within(desktop).getByPlaceholderText('e.g. 45.000.000')
      await userEvent.type(input, '45000000')
      localStorage.setItem(cached, '{}')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))
      await within(desktop).findByRole('button', { name: 'Edit income' })
      expect(localStorage.getItem(cached)).toBeNull()

      localStorage.setItem(cached, '{}')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Plan options' }))
      await userEvent.click(within(desktop).getByRole('menuitem', { name: 'Delete plan' }))
      await userEvent.click(within(within(desktop).getByRole('dialog')).getByRole('button', { name: 'Delete plan' }))
      await waitFor(() => expect(localStorage.getItem(cached)).toBeNull())
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — income of a month with no plan', () => {
  /** The month has no plan until one is POSTed; the 404 names the last income. */
  function stubEmptyMonth(previous: number | null) {
    localStorage.clear()
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (String(url).includes('/api/v1/monthly-plans?')) {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'none', previous_salary_vnd: previous, previous_salary_month: previous ? '2026-12' : null }) })
      }
      if (init?.method === 'POST') return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve(FULL_PLAN) })
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }
  const posts = (m: ReturnType<typeof stubEmptyMonth>) => m.mock.calls.filter(([, init]) => init?.method === 'POST')

  it('prefill-previous-income', async () => {
    try {
      // AC1: both editors open on the last income, and nothing is saved by opening.
      let fetchMock = stubEmptyMonth(45_000_000)
      const { unmount } = render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      const [mobileOpen] = (await screen.findAllByRole('button', { name: 'Set income' })).filter((b) => !desktop.contains(b))
      await userEvent.click(mobileOpen)
      expect(screen.getByTestId('mobile-salary-input')).toHaveValue('45.000.000')
      expect(screen.getByTestId('suggested-income-note')).toHaveTextContent('Suggested from your 12/2026 income.')
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      await userEvent.click(within(desktop).getByRole('button', { name: 'Set income' }))
      const input = within(desktop).getByPlaceholderText('e.g. 45.000.000')
      expect(input).toHaveValue('45.000.000')
      expect(posts(fetchMock)).toHaveLength(0)

      // AC2: the user can change it, and the changed figure is what is saved.
      await userEvent.clear(input)
      expect(input).toHaveValue('')
      await userEvent.type(input, '50000000')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(posts(fetchMock)).toHaveLength(1))
      expect(JSON.parse(String(posts(fetchMock)[0][1]?.body)).salary_vnd).toBe(50_000_000)
      unmount()

      // AC3: no earlier month → an empty field.
      fetchMock = stubEmptyMonth(null)
      render(<PlanningClient />)
      const again = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(again).findByRole('button', { name: 'Set income' }))
      expect(within(again).getByPlaceholderText('e.g. 45.000.000')).toHaveValue('')
      expect(posts(fetchMock)).toHaveLength(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers the earlier income again once the month\'s plan is deleted', async () => {
    localStorage.clear()
    let exists = true
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') exists = false
      if (String(url).includes('/api/v1/monthly-plans?') && !exists) {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'none', previous_salary_vnd: 30_000_000 }) })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(FULL_PLAN) })
    }))
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(desktop).findByRole('button', { name: 'Plan options' }))
      await userEvent.click(within(desktop).getByRole('menuitem', { name: 'Delete plan' }))
      await userEvent.click(within(within(desktop).getByRole('dialog')).getByRole('button', { name: 'Delete plan' }))
      await userEvent.click(await within(desktop).findByRole('button', { name: 'Set income' }))
      await waitFor(() => expect(within(desktop).getByPlaceholderText('e.g. 45.000.000')).toHaveValue('30.000.000'))
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// The title changed at once while the old month's figures — and its plan id,
// which every save writes to — stayed on screen until the new month landed.
describe('PlanningClient — changing month', () => {
  // The page opens on the business month; the other months are read off the URL.
  const planFor = (url: string) => {
    const q = new URL(url, 'http://x').searchParams
    const month = Number(q.get('month')), year = Number(q.get('year'))
    return { ...FULL_PLAN, id: `plan-${year}-${month}`, month, year, salary_vnd: 45_000_000 }
  }
  const isPlanRead = (url: string) => url.includes('/api/v1/monthly-plans?')
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

  it('month-switch-hides-old-data', async () => {
    localStorage.clear()
    const pending: Array<{ url: string; answer: (r: unknown) => void }> = []
    let first = true
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (isPlanRead(String(url)) && !first) {
        return new Promise((resolve) => { pending.push({ url: String(url), answer: resolve }) })
      }
      if (isPlanRead(String(url))) {
        first = false
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({
          ...planFor(String(url)), fixed_expenses: [{ expense_id: 'fe1', expense_name: 'Old month rent', amount_vnd: 9_000_000 }],
        }) })
      }
      if (init?.method === 'POST') {
        return new Promise((resolve) => { pending.push({ url: String(url), answer: resolve }) })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      expect(await screen.findAllByText('Old month rent')).toHaveLength(2)

      // A save is still in flight for the old month when the user moves on.
      await userEvent.click(within(desktop).getAllByRole('button', { name: 'More options' })[0])
      await userEvent.click(within(desktop).getByRole('menuitem', { name: 'Skip this month' }))
      const save = pending.pop()!

      await userEvent.click(screen.getByTestId('next-month'))
      // AC2/AC3: the skeleton, in both views — no old figure, nothing to save into.
      expect(screen.queryByText('Old month rent')).not.toBeInTheDocument()
      expect(screen.getByTestId('planning-loading')).toBeInTheDocument()
      expect(screen.getByTestId('mobile-planning-skeleton')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Edit income' })).not.toBeInTheDocument()

      // The late save answers: it must not reload the old month over the new one.
      await waitFor(() => expect(pending).toHaveLength(1))
      const newMonth = pending.pop()!
      save.answer({ ok: true, status: 200, json: () => Promise.resolve({}) })
      await flush()
      expect(pending).toHaveLength(0)

      // AC4: the new month fails → the error card, never the old figures.
      newMonth.answer({ ok: false, status: 500, json: () => Promise.resolve({}) })
      expect(await screen.findAllByTestId('planning-error-state')).toHaveLength(2)
      expect(screen.queryByText('Old month rent')).not.toBeInTheDocument()

      // Back again: a save now goes to the plan of the month in the title.
      await userEvent.click(screen.getByTestId('prev-month'))
      await waitFor(() => expect(pending).toHaveLength(1))
      const back = pending.pop()!
      back.answer({ ok: true, status: 200, json: () => Promise.resolve(planFor(back.url)) })
      await userEvent.click(await within(desktop).findByRole('button', { name: 'Edit income' }))
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))
      const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!
      expect(put[0]).toBe(`/api/v1/monthly-plans/${planFor(back.url).id}`)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the snapshot of the month moved to while it reloads', async () => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve(isPlanRead(String(url)) ? planFor(String(url)) : {}),
    })))
    try {
      render(<PlanningClient />)
      await screen.findAllByRole('button', { name: 'Edit income' })
      await userEvent.click(screen.getByTestId('next-month'))
      await screen.findAllByRole('button', { name: 'Edit income' })
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
      await userEvent.click(screen.getByTestId('prev-month'))
      expect(screen.getAllByRole('button', { name: 'Edit income' })).toHaveLength(2)
      expect(screen.queryByTestId('planning-loading')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// A save reloaded the whole plan behind a skeleton. That hid the saved figure
// for as long as the load took (#882), and unmounted "Other", which came back
// collapsed (#871).
describe('PlanningClient — what was just saved shows at once', () => {
  /** The first plan read answers; every later one hangs, as on a slow server. */
  function stubSlowReload(answerWrite: (url: string, init: RequestInit) => unknown, exists = true) {
    localStorage.clear()
    let reads = 0
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(answerWrite(String(url), init)) })
      if (String(url).includes('/api/v1/monthly-plans?')) {
        reads += 1
        if (reads > 1) return new Promise(() => {})
        return Promise.resolve(exists
          ? { ok: true, status: 200, json: () => Promise.resolve(FULL_PLAN) }
          : { ok: false, status: 404, json: () => Promise.resolve({ error: 'none' }) })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
    }))
  }

  it('income-save-speed', async () => {
    try {
      stubSlowReload(() => ({ ...FULL_PLAN, salary_vnd: 51_000_000 }))
      const { unmount } = render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(desktop).findByRole('button', { name: 'Edit income' }))
      const input = within(desktop).getByPlaceholderText('e.g. 45.000.000')
      await userEvent.clear(input)
      await userEvent.type(input, '51000000')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))
      // Desktop strip and phone card, with the rest of the plan still there.
      expect(await within(screen.getByTestId('planning-summary-strip')).findAllByText(/^51(\.0)?M/)).not.toHaveLength(0)
      expect(screen.getByText(/51[.,]000[.,]000/)).toBeInTheDocument()
      expect(screen.queryByTestId('planning-loading')).not.toBeInTheDocument()
      unmount()

      // A month's first income: the rest of its plan has to load, the income does not.
      stubSlowReload(() => ({ ...FULL_PLAN, salary_vnd: 52_000_000 }), false)
      render(<PlanningClient />)
      const fresh = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(fresh).findByRole('button', { name: 'Set income' }))
      await userEvent.type(within(fresh).getByPlaceholderText('e.g. 45.000.000'), '52000000')
      await userEvent.click(within(fresh).getByRole('button', { name: 'Save' }))
      expect(await within(screen.getByTestId('planning-skeleton-summary')).findByText(/^52(\.0)?M/)).toBeInTheDocument()
      expect(screen.getByText(/52[.,]000[.,]000/)).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('other-expense-stays-open', async () => {
    try {
      stubSlowReload((_url, init) => ({ id: 'o1', plan_id: 'plan-1', created_at: '2026-05-02', ...JSON.parse(String(init.body)) }))
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(desktop).findByRole('button', { name: /^Other/ }))
      await userEvent.click(within(desktop).getByRole('button', { name: 'Add item' }))
      await userEvent.type(within(desktop).getByPlaceholderText('e.g. Buy laptop...'), 'Laptop')
      await userEvent.type(within(desktop).getByPlaceholderText('0'), '20000000')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))

      // Still open, the new line in it and marked — on the phone view as well.
      const line = await within(desktop).findByText('Laptop')
      expect(line.closest('tr')).toHaveStyle({ background: 'var(--c-pos-tint)' })
      expect(within(desktop).getByRole('button', { name: 'Add item' })).toBeInTheDocument()
      expect(screen.getAllByText('Laptop')).toHaveLength(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a deleted other expense leaves the list and the total at once (#944)', async () => {
    localStorage.clear()
    let reads = 0
    const row = { id: 'o1', plan_id: 'plan-1', description: 'Laptop', amount_vnd: 20_000_000, created_at: '2026-05-02' }
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return Promise.resolve({ ok: true, status: 204 })
      // The re-read behind the delete never answers: the page must not wait for it.
      if (String(url).includes('/api/v1/monthly-plans?') && ++reads > 1) return new Promise(() => {})
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ...FULL_PLAN, other_expenses: [row] }) })
    }))
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      const header = await within(desktop).findByRole('button', { name: /^Other/ })
      expect(header).toHaveTextContent(/20/)
      await userEvent.click(header)
      await userEvent.click(within(desktop).getByRole('button', { name: 'Delete expense' }))
      await userEvent.click(screen.getByTestId('oe-delete-confirm'))
      await waitFor(() => expect(screen.queryByText('Laptop')).not.toBeInTheDocument())
      expect(header).not.toHaveTextContent(/20/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps the saved figure when the re-read behind it fails', async () => {
    localStorage.clear()
    let reads = 0
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (!init?.method && String(url).includes('/api/v1/monthly-plans?') && ++reads > 1) {
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(FULL_PLAN) })
    }))
    try {
      render(<PlanningClient />)
      const desktop = screen.getByTestId('desktop-planning')
      await userEvent.click(await within(desktop).findByRole('button', { name: 'Edit income' }))
      const input = within(desktop).getByPlaceholderText('e.g. 45.000.000')
      await userEvent.clear(input)
      await userEvent.type(input, '51000000')
      await userEvent.click(within(desktop).getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(reads).toBe(2))
      expect(await screen.findByText(/51[.,]000[.,]000/)).toBeInTheDocument()
      expect(screen.queryByTestId('planning-error-state')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — deleting the plan (#866)', () => {
  it('delete-plan-button-label', async () => {
    localStorage.clear()
    i18n.locale = 'vi'
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(init || !url ? {} : FULL_PLAN) }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      render(<PlanningClient />)
      const menus = await screen.findAllByRole('button', { name: 'Tuỳ chọn kế hoạch' })
      expect(menus).toHaveLength(2) // desktop strip and phone card
      for (const menu of menus) {
        // No bare delete button beside the income; the menu names what it deletes.
        expect(screen.queryByRole('button', { name: /delete|x[oó][aá]/i })).not.toBeInTheDocument()
        await userEvent.click(menu)
        await userEvent.click(screen.getByRole('menuitem', { name: 'Xóa kế hoạch' }))
        // Still asks first.
        const dialog = screen.getByRole('dialog', { name: /^Xóa kế hoạch .+\?$/ })
        expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
        await userEvent.click(within(dialog).getByRole('button', { name: 'Huỷ' }))
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      }
    } finally {
      i18n.locale = 'en'
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — a delete that fails (#929)', () => {
  it('mobile-delete-plan-error', async () => {
    localStorage.clear()
    toastMock.mockClear()
    let refuse = true
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => Promise.resolve(init?.method === 'DELETE' && refuse
      ? { ok: false, status: 500, json: () => Promise.resolve({}) }
      : { ok: true, status: 200, json: () => Promise.resolve(FULL_PLAN) })))
    try {
      render(<PlanningClient />)
      const phoneMenu = (await screen.findAllByRole('button', { name: 'Plan options' }))
        .find((b) => !screen.getByTestId('desktop-planning').contains(b))!
      await userEvent.click(phoneMenu)
      await userEvent.click(screen.getByRole('menuitem', { name: 'Delete plan' }))
      const dialog = screen.getByRole('dialog', { name: /^Delete the .+ plan\?$/ })
      const confirm = within(dialog).getByRole('button', { name: 'Delete plan' })
      await userEvent.click(confirm)
      await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Something went wrong — please try again'))
      expect(dialog).toBeInTheDocument()
      expect(toastMock).not.toHaveBeenCalled()

      // Pressing again works, and closes it as before.
      refuse = false
      await userEvent.click(within(dialog).getByRole('button', { name: 'Delete plan' }))
      await waitFor(() => expect(toastMock).toHaveBeenCalledWith('Plan deleted'))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — what "% saved" counts (#844)', () => {
  it('savings-rate-explained', async () => {
    localStorage.clear()
    i18n.locale = 'vi'
    // The reported month: 25% with savings alone, 30% once insurance joins.
    const plan = {
      ...FULL_PLAN, salary_vnd: 20_000_000,
      recurring_savings: [{ saving_id: 'rs1', name: 'VCB', goal_id: null, amount_vnd: 5_000_000, effective_from: null, effective_to: null, savings_goals: null }],
      insurance_members: [{ member_id: 'm1', member_name: 'An', relationship: 'self', annual_payment_vnd: 12_000_000, payment_date: null }],
      fixed_expenses: [{ expense_id: 'fe1', expense_name: 'Thuê nhà', amount_vnd: 16_000_000 }],
    }
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve({
      ok: true, status: 200, json: () => Promise.resolve(String(url).includes('/api/v1/monthly-plans?') ? plan : {}),
    })))
    try {
      render(<PlanningClient />)
      expect(await screen.findAllByText('30%')).toHaveLength(2)
      // Desktop and phone: the parts of the figure, so the insurance is no surprise.
      expect(screen.getAllByText(/^Tỷ lệ tiết kiệm: \(mục tiêu 5 triệu ₫ \+ bảo hiểm 1 triệu ₫\) ÷ thu nhập\. Có tính cả/)).toHaveLength(2)
    } finally {
      i18n.locale = 'en'
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — a save made outside the page (#928)', () => {
  // The phone's "+" opens a sheet that floats over whatever page is on screen.
  it('planning-reloads-after-plus', async () => {
    localStorage.clear()
    let salary = 45_000_000
    let reads = 0
    let release = () => {}
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/v1/monthly-plans?') && ++reads > 1) await new Promise<void>((r) => { release = r })
      return { ok: true, status: 200, json: async () => ({ ...FULL_PLAN, salary_vnd: salary }) }
    }))
    try {
      const { unmount } = render(<PlanningClient />)
      expect(await screen.findByText(/45[.,]000[.,]000/)).toBeInTheDocument()

      salary = 46_000_000
      act(() => notifyOverviewChanged())
      await waitFor(() => expect(reads).toBe(2))
      // The figures stay up while the new ones load.
      expect(screen.queryByTestId('planning-loading')).not.toBeInTheDocument()
      expect(screen.getByText(/45[.,]000[.,]000/)).toBeInTheDocument()
      await act(async () => release())
      expect(await screen.findByText(/46[.,]000[.,]000/)).toBeInTheDocument()

      unmount()
      act(() => notifyOverviewChanged())
      expect(reads).toBe(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlanningClient — stepping quickly through months', () => {
  const planReads = (mock: ReturnType<typeof vi.fn>) =>
    mock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/api/v1/monthly-plans?'))
  const challengeReads = (mock: ReturnType<typeof vi.fn>) =>
    mock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/api/v1/savings-challenges?'))

  function setUp(answer: (url: string) => { ok: boolean; status: number; body: unknown }) {
    pacing.retryDelays = [1_500, 4_000]
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-23T03:00:00Z'))
    localStorage.clear()
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/api/v1/monthly-plans?')) {
        const { ok, status, body } = answer(u)
        return Promise.resolve({ ok, status, json: () => Promise.resolve(body) })
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ challenge: null, days: [] }) })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }
  const tearDown = () => { pacing.retryDelays = []; vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear() }

  it('loads only the month it stops on, not every month passed on the way', async () => {
    const fetchMock = setUp((u) => ({
      ok: true, status: 200, body: { ...FULL_PLAN, month: Number(new URL(u, 'http://x').searchParams.get('month')) },
    }))
    try {
      render(<PlanningClient />)
      await screen.findAllByRole('button', { name: 'Edit income' })
      fetchMock.mockClear()

      for (let i = 0; i < 9; i++) act(() => { screen.getByTestId('prev-month').click() })
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })

      expect(planReads(fetchMock)).toEqual(['/api/v1/monthly-plans?month=3&year=2026&full=true'])
      expect(challengeReads(fetchMock)).toHaveLength(1)
      expect(challengeReads(fetchMock)[0]).toContain('month=3')
      expect(screen.getAllByRole('button', { name: 'Edit income' }).length).toBeGreaterThan(0)
    } finally { tearDown() }
  })

  it('tries a month again on its own before asking the user to', async () => {
    let failures = 2
    const fetchMock = setUp(() => failures-- > 0
      ? { ok: false, status: 503, body: { error: 'Offline' } }
      : { ok: true, status: 200, body: { ...FULL_PLAN, month: 12 } })
    try {
      render(<PlanningClient />)
      await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
      expect(screen.queryByTestId('planning-error-state')).not.toBeInTheDocument()
      expect(screen.getByTestId('planning-loading')).toBeInTheDocument()

      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(planReads(fetchMock)).toHaveLength(3)
      expect(screen.queryByTestId('planning-error-state')).not.toBeInTheDocument()
      expect(screen.getAllByRole('button', { name: 'Edit income' }).length).toBeGreaterThan(0)
    } finally { tearDown() }
  })

  it('does not repeat a read the server refused for good', async () => {
    const fetchMock = setUp(() => ({ ok: false, status: 401, body: { error: 'Unauthorized' } }))
    try {
      render(<PlanningClient />)
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(planReads(fetchMock)).toHaveLength(1)
      expect(screen.getAllByTestId('planning-error-state').length).toBeGreaterThan(0)
    } finally { tearDown() }
  })
})

describe('PlanningClient — a first goal made from the plan', () => {
  it('saves it, re-reads the month and keeps the plan on screen', async () => {
    let goals: { goal_id: string; goal_name: string }[] = []
    const posts: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') { posts.push(String(url)); goals = [{ goal_id: 'g1', goal_name: 'House' }]; return { ok: true, status: 201, json: async () => goals[0] } }
      if (String(url).includes('/monthly-plans?')) return { ok: true, status: 200, json: async () => ({ ...FULL_PLAN, goals }) }
      return { ok: true, status: 200, json: async () => ({}) }
    }))
    try {
      render(<PlanningClient />)
      await userEvent.click(within((await screen.findAllByTestId('plan-no-goals'))[0]).getByRole('button', { name: 'Create a goal' }))
      await userEvent.type(screen.getByLabelText('nameLabelSheet'), 'House')
      await userEvent.type(screen.getByLabelText('targetLabelSheet'), '100000000')
      await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
      expect((await screen.findAllByRole('button', { name: 'Plan contributions for House' })).length).toBeGreaterThan(0)
      // A goal only: no asset, no transaction, and the income is where it was.
      expect(posts).toEqual(['/api/v1/savings-goals'])
      expect(screen.queryByTestId('planning-empty-state')).not.toBeInTheDocument()
      expect(screen.getAllByText(/45[.,]000[.,]000/).length).toBeGreaterThan(0)
    } finally { vi.unstubAllGlobals() }
  })
})
