import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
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

const OVERVIEW: DashboardData = {
  netWorth: {
    totalAssets: 5_000_000, totalLiabilities: 0, netWorth: 5_000_000, totalInvested: 5_000_000, currentValue: 5_000_000,
    overallProfitLoss: 0, overallProfitLossPercentage: 0, navStale: false, hasGold: false, navUpdatedAt: null,
  },
  goals: [],
  unallocated: { totalValue: 0, funds: [], nonFunds: [] },
  byType: { bank: 0, gold: 0, stock: 0 },
  insurance: [{
    insuranceId: 'i1', insuranceName: 'An', coverageType: 'Self', annualPremium: 12_000_000, amountSaved: 0,
    savingsProgressPercentage: 0, status: 'on_track', nextPaymentDate: null, lastPaymentDate: null,
  }],
}

// Mid-month, with day 1 saved: on the 1st that is today, and a card whose day is
// already saved has no save button. The clock is pinned so the 1st is never today.
const NOW = new Date('2026-12-15T05:00:00Z')
const CHALLENGE = { challenge_id: 'c-1', year: 2026, month: 12, unit_vnd: 2000 }

let answerChallenge: (body: unknown) => Promise<void>

/** Opens the Overview from its snapshot, with the challenge still on its way. */
async function open() {
  let resolve!: (r: unknown) => void
  const pending = new Promise((r) => { resolve = r })
  answerChallenge = async (body) => {
    await act(async () => { resolve({ ok: true, status: 200, json: async () => body }) })
  }
  vi.stubGlobal('fetch', vi.fn((url: string) =>
    String(url).includes('savings-challenges') ? pending : new Promise(() => {})))
  const view = render(
    <NextIntlClientProvider locale="vi" messages={messages}><DashboardClient userId="u1" /></NextIntlClientProvider>,
  )
  await waitFor(() => expect(screen.queryByTestId('dashboard-skeleton')).not.toBeInTheDocument())
  return view
}

beforeEach(() => {
  vi.setSystemTime(NOW)
  localStorage.clear()
  setCachedOverview('u1', OVERVIEW)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('DashboardClient', () => {
  it('no-layout-shift-on-load: the challenge card has its space, and a desktop never gets the phone layout', async () => {
    // A small browser font moves the CSS breakpoint under 768px: what decides is
    // the media query the stylesheet uses, not a pixel count.
    vi.stubGlobal('innerWidth', 700)
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('48rem'), media: q, addEventListener() {}, removeEventListener() {},
    }))
    const reservedText = () => screen.queryByTestId('challenge-reserved')?.textContent

    // First visit of the month: a card's worth of space before anything is known.
    await open()
    expect(screen.getByTestId('desktop-overview')).toBeInTheDocument()
    expect(reservedText()).toContain('Để dành')
    expect(screen.queryByRole('button', { name: 'Để dành' })).not.toBeInTheDocument()
    await answerChallenge({ challenge: CHALLENGE, days: [1] })
    const button = await screen.findByRole('button', { name: /^[Đđ]ể dành/ })
    const card = button.closest('section')!
    expect(reservedText()).toBeUndefined()
    const cardText = card.textContent
    cleanup()

    // Next visit: the space is that very card, so nothing below it can move.
    await open()
    expect(reservedText()).toBe(cardText)
    await answerChallenge({ challenge: CHALLENGE, days: [1] })
    cleanup()

    // Cancelled elsewhere since: the space stays for this visit...
    await open()
    await answerChallenge({ challenge: null, days: [] })
    await waitFor(() => expect(document.querySelector('.sk.card')).not.toBeInTheDocument())
    expect(reservedText()).toBe(cardText)
    cleanup()

    // ...and from then on nothing is set aside for a challenge that is not there.
    await open()
    expect(reservedText()).toBeUndefined()
  })
})
