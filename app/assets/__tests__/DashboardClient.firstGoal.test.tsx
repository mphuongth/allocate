import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/vi.json'
import DashboardClient from '../DashboardClient'
import { setCachedOverview } from '@/features/dashboard/overviewData'
import type { DashboardData } from '@/features/dashboard/contracts'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/navigation/NavigationContext', () => {
  const nav = { userName: 'An', setMobileTopBar: () => {} }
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
