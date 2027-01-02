import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { todayIso } from '@/lib/dates'
import DesktopNetWorthPanel from '../DesktopNetWorthPanel'
import NetWorthCard from '../NetWorthCard'
import viMessages from '../../../../messages/vi.json'
import type { DashboardData } from '@/features/dashboard/contracts'
import type { AllocationTotals } from '@/features/dashboard/overviewData'

// DesktopNetWorthPanel takes data/allocationTotals/locale as props (no next-intl),
// so it renders in isolation. These cover the desktop-overview E2E presence checks
// (net-worth label, allocation bar, download-report button) that don't need a browser.

const data = {
  netWorth: {
    netWorth: 100_000_000,
    overallProfitLoss: 5_000_000,
    overallProfitLossPercentage: 5,
    totalInvested: 95_000_000,
    currentValue: 100_000_000,
    totalAssets: 100_000_000,
    totalLiabilities: 0,
  },
} as unknown as DashboardData

const allocationTotals = {
  fundTotal: 60_000_000,
  bankTotal: 40_000_000,
  goldTotal: 0,
  stockTotal: 0,
} as unknown as AllocationTotals

function renderPanel(over: Partial<React.ComponentProps<typeof DesktopNetWorthPanel>> = {}) {
  return render(
    <DesktopNetWorthPanel
      data={data}
      allocationTotals={allocationTotals}
      locale="en"
      onDownloadReport={vi.fn()}
      {...over}
    />,
  )
}

describe('DesktopNetWorthPanel — zero-percent-has-no-sign (#833)', () => {
  it('shows a return that rounds to zero in a neutral chip', () => {
    const flat = { netWorth: { ...data.netWorth, overallProfitLoss: -90, overallProfitLossPercentage: -0.001 } } as unknown as DashboardData
    renderPanel({ data: flat })
    expect(screen.getByText(/0\.00%/)).toHaveStyle({ color: 'var(--c-muted)' })
  })
})

describe('DesktopNetWorthPanel', () => {
  it('renders the Net worth label', () => {
    renderPanel()
    expect(screen.getByText('Tracked net worth')).toBeInTheDocument()
  })

  it('renders the allocation bar when there are positive allocation totals', () => {
    renderPanel()
    expect(screen.getByTestId('allocation-bar')).toBeInTheDocument()
  })

  it('omits the allocation bar when every allocation total is zero', () => {
    renderPanel({ allocationTotals: { fundTotal: 0, bankTotal: 0, goldTotal: 0, stockTotal: 0 } as unknown as AllocationTotals })
    expect(screen.queryByTestId('allocation-bar')).not.toBeInTheDocument()
  })

  it('gives ETFs their own slice', () => {
    // Same rule as the mobile card: an ETF is stored as a fund so it can reuse
    // the ledger, but on the bar it is the listed thing the user bought — its
    // own line, and never merged with the retired `stock` bucket.
    renderPanel({ allocationTotals: {
      fundTotal: 60_000_000, bankTotal: 0, goldTotal: 0, stockTotal: 0, etfTotal: 20_000_000,
    } as unknown as AllocationTotals })

    expect(screen.getByText('ETF')).toBeInTheDocument()
    expect(screen.getByText('25%')).toBeInTheDocument()
  })

  it('renders the download report button and fires onDownloadReport when clicked', () => {
    const onDownloadReport = vi.fn()
    renderPanel({ onDownloadReport })
    const btn = screen.getByTestId('generate-report-btn')
    expect(btn).toBeInTheDocument()
    fireEvent.click(btn)
    expect(onDownloadReport).toHaveBeenCalled()
  })

  // English copy parity with the mobile NetWorthCard (which reads en.json). The
  // desktop panel hardcodes its KPI labels and had drifted from the mobile ones:
  // "Current" vs "Current value", "Total assets" vs "Total Assets".
  it('uses the canonical English KPI labels (matches the mobile card)', () => {
    renderPanel({ locale: 'en', data: { netWorth: { ...data.netWorth, currentValue: 90_000_000 } } as unknown as DashboardData })
    expect(screen.getByText('Current value')).toBeInTheDocument()
    expect(screen.getByText('Total Assets')).toBeInTheDocument()
  })

  // Desktop/mobile copy parity: the panel hardcodes its Vietnamese labels while
  // the mobile NetWorthCard pulls the same strings from messages/vi.json. They
  // used to drift. Pin the desktop side to the canonical
  // wording so the two viewports read identically.
  it('shows what is held now and everything since the start, as the mobile card does', () => {
    renderPanel({ locale: 'vi', data: { netWorth: { ...data.netWorth, overallProfitLoss: 8_138_296, overallProfitLossPercentage: 0.53, profit: { contributed: 1_548_137_956, withdrawn: 710_150_210, costHeld: 854_500_695, realized: 16_512_949, unrealized: -8_374_653, total: 8_138_296, percentage: 0.53 } } } as unknown as DashboardData })
    expect(screen.getByTestId('profit-held')).toHaveTextContent('-8,4 triệu ₫')
    expect(screen.getByTestId('profit-lifetime')).toHaveTextContent('(+0,53%)')
  })

  it('uses the canonical Vietnamese labels (matches the mobile card)', () => {
    renderPanel({ locale: 'vi' })
    // total-assets KPI label — correct Vietnamese casing
    expect(screen.getByText('Tổng tài sản')).toBeInTheDocument()
  })

  // Same rule as the mobile card: the value column is VND on every row (#763).
  it('shows gold in VND in the value column, with its chỉ underneath', () => {
    renderPanel({
      locale: 'vi',
      allocationTotals: { ...allocationTotals, goldTotal: 9_200_000 } as unknown as AllocationTotals,
      goldUnits: 9.2,
    })
    expect(screen.getByTestId('allocation-value-gold')).toHaveTextContent('9,2 triệu ₫')
    expect(screen.getByTestId('allocation-units-gold')).toHaveTextContent('9,2 chỉ')
  })
})

describe('DesktopNetWorthPanel — money lent out', () => {
  it('shows what is lent out, in the panel\'s language, when there is any', () => {
    const lent = { netWorth: { ...data.netWorth, totalLent: 90_000_000 } } as unknown as DashboardData
    const { unmount } = renderPanel({ data: lent })
    expect(screen.getByText('Lent out').parentElement).toHaveTextContent('90.0M')
    unmount()
    renderPanel({ data: lent, locale: 'vi' })
    expect(screen.getByText('Đang cho vay')).toBeInTheDocument()
  })

  it('leaves the line out when nothing is lent', () => {
    renderPanel()
    expect(screen.queryByText('Lent out')).not.toBeInTheDocument()
  })
})

// The panel was drawn for a 300px column, so every amount is compact (945.4M ₫).
// Below xl the column stacks full width (#806) and the compact figures sat in a
// mostly empty card, each up to ±50,000 ₫ off. The panel is now a size
// container: narrower than @md (28rem) it stays compact, wider it shows the
// exact amount the goal cards use (945.412.345 ₫). jsdom has no layout, so both
// forms are in the DOM — this pins which one each width shows.
describe('DesktopNetWorthPanel — exact amounts when the panel is wide', () => {
  const exact = {
    netWorth: {
      netWorth: 945_412_345,
      overallProfitLoss: -8_412_345,
      overallProfitLossPercentage: -0.86,
      totalInvested: 968_600_123,
      currentValue: 960_212_345,
      totalAssets: 960_212_345,
      totalLiabilities: 14_800_000,
    },
  } as unknown as DashboardData

  function pair(compact: string, full: string) {
    const c = screen.getAllByText(compact)[0]
    expect(c).toHaveClass('@md:hidden')
    const f = screen.getAllByText(full)[0]
    expect(f).toHaveClass('hidden', '@md:inline')
  }

  it('makes the card a size container', () => {
    renderPanel({ data: exact })
    expect(screen.getByTestId('desktop-net-worth-panel').querySelector('.cn-card')).toHaveClass('@container')
  })

  it('always shows the net worth whole', () => {
    renderPanel({ data: exact })
    expect(screen.getByText('945.412.345 ₫')).not.toHaveClass('hidden')
    expect(screen.queryByText('945.4M ₫')).not.toBeInTheDocument()
  })

  it('pairs the overall profit or loss, sign first', () => {
    renderPanel({ data: exact })
    pair('-8.4M ₫', '-8.412.345 ₫')
  })

  it('pairs every KPI', () => {
    renderPanel({ data: exact })
    pair('968.6M ₫', '968.600.123 ₫')
    pair('14.8M ₫', '14.800.000 ₫')
  })

  it('pairs every allocation row', () => {
    renderPanel({ data: exact, allocationTotals: { fundTotal: 409_700_456, bankTotal: 487_600_789, goldTotal: 0, stockTotal: 0 } as unknown as AllocationTotals })
    pair('409.7M ₫', '409.700.456 ₫')
    expect(screen.getByTestId('allocation-value-bank')).toHaveTextContent('487.600.789 ₫')
  })
})

describe('DesktopNetWorthPanel — chart states', () => {
  const POINTS = [{ date: todayIso(), value: 2 }, { date: '2026-01-02', value: 1 }]

  // "No data" used to show while the history was still on its way (#832).
  it('net-worth-chart-loading-state', () => {
    const { unmount } = renderPanel({ locale: 'vi', history: [], historyLoading: true })
    expect(screen.getByText('Đang tải biểu đồ…')).toBeInTheDocument()
    expect(screen.queryByText('Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên.')).not.toBeInTheDocument()
    unmount()

    const loaded = renderPanel({ locale: 'vi', history: POINTS.slice(0, 1), historyLoading: false })
    expect(screen.getByText('Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên.')).toBeInTheDocument()
    expect(screen.queryByText('Đang tải biểu đồ…')).not.toBeInTheDocument()
    loaded.unmount()

    // A refetch over a drawn line keeps the line.
    renderPanel({ locale: 'vi', history: POINTS, historyLoading: true })
    expect(screen.queryByText('Đang tải biểu đồ…')).not.toBeInTheDocument()
    expect(screen.queryByText('Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên.')).not.toBeInTheDocument()
  })
})

describe('Net worth KPIs — one figure under two names (#852)', () => {
  it('current-value-vs-total-assets', () => {
    const mobile = (nw: DashboardData['netWorth']) => (
      <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
        <NetWorthCard {...nw} />
      </NextIntlClientProvider>
    )
    const check = (nw: DashboardData['netWorth'], both: boolean) => {
      const desktop = renderPanel({ locale: 'vi', data: { netWorth: nw } as unknown as DashboardData })
      for (const view of [desktop, null]) {
        const { unmount } = view ?? render(mobile(nw))
        if (!view) fireEvent.click(screen.getByTestId('net-worth-details-toggle'))
        expect(screen.getByText('Tổng tài sản')).toBeInTheDocument()
        expect(screen.getByText('Nợ')).toBeInTheDocument()
        expect(screen.queryAllByText('Giá trị hiện tại')).toHaveLength(both ? 1 : 0)
        unmount()
      }
    }
    check(data.netWorth, false)
    check({ ...data.netWorth, currentValue: 90_000_000 }, true)
  })
})
