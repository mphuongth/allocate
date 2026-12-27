import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/vi.json'
import DashboardClient from '../DashboardClient'
import { notifyOverviewChanged, setCachedOverview } from '@/features/dashboard/overviewData'
import type { DashboardData } from '@/features/dashboard/contracts'

const openTransactions = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/navigation/NavigationContext', () => {
  const nav = { userName: 'An', setMobileTopBar: () => {}, openTransactions }
  return { useNavigation: () => nav }
})

const NO_GOALS: DashboardData = {
  netWorth: {
    totalAssets: 5_000_000, totalLiabilities: 0, netWorth: 5_000_000, totalInvested: 5_000_000, currentValue: 5_000_000,
    overallProfitLoss: 0, overallProfitLossPercentage: 0, navStale: false, hasGold: false, navUpdatedAt: null,
  },
  goals: [],
  unallocated: { totalValue: 0, funds: [], nonFunds: [] },
  byType: { bank: 5_000_000, gold: 0, stock: 0 },
  insurance: [{
    insuranceId: 'i1', insuranceName: 'An', coverageType: 'Self', annualPremium: 12_000_000, amountSaved: 0,
    savingsProgressPercentage: 0, status: 'on_track', nextPaymentDate: null, lastPaymentDate: null,
  }],
}

beforeEach(() => {
  localStorage.clear()
  setCachedOverview('u1', NO_GOALS)
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('DashboardClient with assets and no goal', () => {
  it('offers the first goal where the goals would be, and opens the goal form itself', async () => {
    render(<NextIntlClientProvider locale="vi" messages={messages}><DashboardClient userId="u1" /></NextIntlClientProvider>)
    const card = await screen.findByTestId('first-goal')
    expect(card).toHaveTextContent('Mục tiêu')
    await userEvent.click(screen.getByRole('button', { name: 'Tạo mục tiêu đầu tiên' }))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    expect(screen.queryByText(/Gán vào mục tiêu/)).not.toBeInTheDocument()
  })
})

describe('DashboardClient once every asset is sold', () => {
  it('keeps the figures and the history, and offers what to do next', async () => {
    const profit = { realized: -2_000_000, unrealized: 0, total: -2_000_000, contributed: 10_000_000, withdrawn: 8_000_000, costHeld: 0, percentage: -20 }
    setCachedOverview('u1', {
      ...NO_GOALS, insurance: [], byType: { bank: 0, gold: 0, stock: 0 },
      netWorth: { ...NO_GOALS.netWorth, totalAssets: 0, netWorth: 0, currentValue: 0, totalInvested: 0, overallProfitLoss: -2_000_000, overallProfitLossPercentage: -20, profit },
    })
    render(<NextIntlClientProvider locale="vi" messages={messages}><DashboardClient userId="u1" /></NextIntlClientProvider>)
    const card = await screen.findByTestId('sold-everything')
    expect(card).toHaveTextContent('Hiện bạn không còn tài sản đang theo dõi')
    expect(card).toHaveTextContent('Vốn góp thực tế10.000.000 ₫')
    expect(card).toHaveTextContent('Số tiền đã rút khỏi danh mục8.000.000 ₫')
    expect(screen.queryByText('Chưa có tài sản nào')).toBeNull()
    expect(screen.getByTestId('profit-held')).toHaveTextContent('0 ₫')
    expect(screen.getByTestId('profit-lifetime')).toHaveTextContent('-20')
    await userEvent.click(screen.getByRole('button', { name: 'Xem lịch sử giao dịch' }))
    expect(openTransactions).toHaveBeenCalledWith('desktop')
  })
})

describe('DashboardClient the moment the last asset is sold', () => {
  const profit = { realized: -2_000_000, unrealized: 0, total: -2_000_000, contributed: 10_000_000, withdrawn: 8_000_000, costHeld: 0, percentage: -20 }
  const SOLD: DashboardData = {
    ...NO_GOALS, insurance: [], byType: { bank: 0, gold: 0, stock: 0 },
    netWorth: { ...NO_GOALS.netWorth, totalAssets: 0, netWorth: 0, currentValue: 0, totalInvested: 0, overallProfitLoss: -2_000_000, overallProfitLossPercentage: -20, profit },
  }
  const HELD: DashboardData = { ...NO_GOALS, insurance: [], netWorth: { ...NO_GOALS.netWorth, profit: { ...profit, costHeld: 5_000_000 } }, unallocated: { totalValue: 5_000_000, funds: [], nonFunds: [{ transactionId: 'b', type: 'bank', amount: 5_000_000, currentValue: 5_000_000, interestRate: null, units: null, notes: 'Sổ' }] as never } }

  it('brings the explanation into view on a phone, and leaves other saves alone', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    for (const [before, after, moves] of [[HELD, SOLD, 1], [HELD, { ...HELD, netWorth: { ...HELD.netWorth, netWorth: 4_000_000 } }, 0], [SOLD, SOLD, 0]] as const) {
      scroll.mockClear()
      setCachedOverview('u1', before)
      vi.stubGlobal('fetch', vi.fn((url: string) => String(url).includes('/dashboard/overview') ? Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => after }) : new Promise(() => {})))
      const { unmount } = render(<NextIntlClientProvider locale="vi" messages={messages}><DashboardClient userId="u1" /></NextIntlClientProvider>)
      await screen.findAllByText(before === HELD ? /5 triệu|5\.000\.000/ : /còn tài sản đang theo dõi/)
      act(() => notifyOverviewChanged())
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dashboard/overview'), expect.anything()))
      await new Promise((r) => setTimeout(r, 600))
      expect(scroll).toHaveBeenCalledTimes(moves)
      if (moves) expect(screen.getByTestId('sold-everything')).toHaveFocus()
      unmount()
      localStorage.clear()
    }
  })
})
