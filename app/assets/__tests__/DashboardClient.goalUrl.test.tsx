import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSyncExternalStore } from 'react'
import DashboardClient from '../DashboardClient'

// Next keeps useSearchParams in step with pushState/replaceState and popstate; so does this.
const { listeners } = vi.hoisted(() => ({ listeners: new Set<() => void>() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    () => window.location.search,
  )),
}))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (k: string) => k }))
const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }))

const goal = (goalId: string, goalName: string) => ({
  goalId, goalName, targetAmount: 100_000_000, targetDate: null, currentValue: 10_000_000, totalInvested: 10_000_000,
  profitLoss: 0, profitLossPercentage: 0, progressPercentage: 10, transactionCount: 1, funds: [], nonFunds: [],
})
const overview = {
  netWorth: {
    totalAssets: 20_000_000, totalLiabilities: 0, netWorth: 20_000_000, totalInvested: 20_000_000, currentValue: 20_000_000,
    overallProfitLoss: 0, overallProfitLossPercentage: 0, navStale: false, hasGold: false, navUpdatedAt: null,
  },
  goals: [goal('g1', 'House'), goal('g2', 'Car')],
  unallocated: { totalValue: 0, funds: [], nonFunds: [] },
  byType: { bank: 0, gold: 0, stock: 0 },
  insurance: [{
    insuranceId: 'i1', insuranceName: 'Minh Tran', coverageType: 'Self', annualPremium: 12_000_000, amountSaved: 0, savingsProgressPercentage: 0, status: 'on_track',
    nextPaymentDate: '2099-01-15', dueDate: '2099-01-15', lastPaymentDate: null, paidPeriod: null,
  }], debts: [], loansGiven: [], estimatedPurchases: [],
}

const realPush = window.history.pushState
const realReplace = window.history.replaceState
const notify = () => listeners.forEach((cb) => cb())
const realWidth = window.innerWidth
let overviewLoads = 0

beforeEach(() => {
  overviewLoads = 0
  toastError.mockClear()
  localStorage.clear()
  realPush.call(window.history, null, '', '/dashboard')
  window.history.pushState = function (...args) { realPush.apply(window.history, args); notify() }
  window.history.replaceState = function (...args) { realReplace.apply(window.history, args); notify() }
  window.addEventListener('popstate', notify)
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('48rem') && window.innerWidth >= 768, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).includes('dashboard/overview')) { overviewLoads++; return { ok: true, status: 200, json: async () => overview } }
    return { ok: true, status: 200, json: async () => ({}) }
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState = realPush
  window.history.replaceState = realReplace
  window.removeEventListener('popstate', notify)
  window.innerWidth = realWidth
})

const path = () => window.location.pathname + window.location.search
const browserBack = () => act(async () => {
  await new Promise<void>((resolve) => { window.addEventListener('popstate', () => resolve(), { once: true }); window.history.back() })
})
const mobile = () => { window.innerWidth = 390 }
const desktop = () => { window.innerWidth = 1280 }

describe('DashboardClient — a goal has its own address (#867)', () => {
  it('goal-has-own-url', async () => {
    mobile()
    const { unmount } = render(<DashboardClient userId="u1" />)
    const depth = window.history.length

    await userEvent.click(await screen.findByText('House'))
    expect(path()).toBe('/dashboard?goal=g1')
    expect(await screen.findByRole('dialog', { name: 'House' })).toBeInTheDocument()

    // The phone's Back: the Overview, not the page before it.
    await browserBack()
    expect(path()).toBe('/dashboard')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'House' })).not.toBeInTheDocument())

    // The app's own back button leaves nothing extra behind for the next Back.
    await userEvent.click(screen.getByText('House'))
    await userEvent.click(await screen.findByTestId('goal-back-btn'))
    await waitFor(() => expect(path()).toBe('/dashboard'))
    expect(window.history.length).toBe(depth + 1)
    unmount()

    // The address on its own opens that goal; closing it stays in the app.
    window.history.replaceState(null, '', '/dashboard?goal=g2')
    render(<DashboardClient userId="u1" />)
    const reopened = await screen.findByRole('dialog', { name: 'Car' })
    await userEvent.click(within(reopened).getByTestId('goal-back-btn'))
    expect(path()).toBe('/dashboard')
  })

  it('does the same in the desktop panel, and one Back leaves the panel after switching goals', async () => {
    desktop()
    render(<DashboardClient userId="u1" />)
    await userEvent.click(await screen.findByText('House'))
    expect(path()).toBe('/dashboard?goal=g1')
    expect(screen.getByTestId('desktop-goal-detail')).toHaveTextContent('House')

    await userEvent.click(screen.getByText('Car'))
    expect(path()).toBe('/dashboard?goal=g2')
    expect(screen.getByTestId('desktop-goal-detail')).toHaveTextContent('Car')

    await browserBack()
    expect(path()).toBe('/dashboard')
    expect(screen.queryByTestId('desktop-goal-detail')).not.toBeInTheDocument()
  })

  it('opens on the forecast from a link that asks for it, in both layouts', async () => {
    for (const layout of [desktop, mobile]) {
      layout()
      window.history.replaceState(null, '', '/dashboard?goal=g1&tab=forecast')
      const { unmount } = render(<DashboardClient userId="u1" />)
      expect(await screen.findByTestId('goal-forecast')).toBeInTheDocument()
      unmount()
    }
  })

  it('reopens a goal without the sheet that Back closed along with it', async () => {
    mobile()
    render(<DashboardClient userId="u1" />)
    await userEvent.click(await screen.findByText('House'))
    await userEvent.click(await screen.findByTestId('goal-add-recurring'))
    expect(screen.getByTestId('recurring-saving-form')).toBeInTheDocument()
    await browserBack()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'House' })).not.toBeInTheDocument())

    await userEvent.click(screen.getByText('House'))
    expect(await screen.findByRole('dialog', { name: 'House' })).toBeInTheDocument()
    expect(screen.queryByTestId('recurring-saving-form')).not.toBeInTheDocument()
  })

  it('opens an insurance member from its link, and closing it cleans the address', async () => {
    mobile()
    window.history.replaceState(null, '', '/dashboard?insurance=i1')
    render(<DashboardClient userId="u1" />)
    const sheet = await screen.findByRole('dialog', { name: /Minh Tran/ })
    await userEvent.click(within(sheet).getAllByRole('button', { name: /close|back/i })[0])
    await waitFor(() => expect(path()).toBe('/dashboard'))
  })

  it('says a goal is not there, once the server confirms it, and shows the Overview', async () => {
    mobile()
    window.history.replaceState(null, '', '/dashboard?goal=gone')
    render(<DashboardClient userId="u1" />)
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('goalNotFound'))
    expect(overviewLoads).toBe(2)
    expect(path()).toBe('/dashboard')
    expect(screen.getByText('House')).toBeInTheDocument()
  })
})
