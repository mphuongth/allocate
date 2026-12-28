import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { LandingAppMockup } from '../LandingAppMockup'
import { LandingPlanMockup } from '../LandingPlanMockup'
import { LandingPhoneMockup } from '../LandingPhoneMockup'
import { fmtCompact } from '@/lib/formatters'
import { GAIN, GOALS, KPI_VALUES, NET_WORTH, PLAN } from '../landingSample'
import viMessages from '../../../messages/vi.json'

// The landing mockups used to be hardcoded English markup ("Overview", "Hi, Minh",
// "Net worth", "Total P/L") drawn against a shell the app never had — a narrow navy
// icon-only rail, where the real app has a light 220px sidebar with text labels. On the
// Vietnamese landing page (the default locale) that rendered a half-English picture of an
// app nobody ships. Both mockups now read their copy from the SAME i18n keys the real
// screens use (nav.*, dashboard.*, planning.*), so they follow the page locale and drift
// with the app instead of away from it.

function renderVi(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      {ui}
    </NextIntlClientProvider>,
  )
}

describe('LandingAppMockup — mirrors the real dashboard shell', () => {
  it('draws the sidebar the app actually has: the labelled nav items', () => {
    renderVi(<LandingAppMockup />)
    // The real Sidebar renders nav.* labels next to icons — not an icon-only rail.
    for (const label of ['Tổng quan', 'Giao dịch', 'Kế hoạch', 'Quỹ đầu tư', 'Cài đặt']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
  })

  it('uses the real Overview copy, in the page locale', () => {
    renderVi(<LandingAppMockup />)
    expect(screen.getByText('Xin chào, Minh')).toBeInTheDocument()
    expect(screen.getByText('Tài sản ròng đang theo dõi')).toBeInTheDocument()
    // What the real net worth panel shows: the profit by its name, the chart's two scopes, the figures.
    for (const text of ['Lãi/lỗ từ trước đến nay:', 'Tài sản ròng', 'Vốn góp thực tế', 'Nợ']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
  })

  it('leaks no hardcoded English into the Vietnamese page', () => {
    renderVi(<LandingAppMockup />)
    for (const stale of ['Overview', 'Hi, Minh', 'Net worth', 'Total P/L', 'Goals']) {
      expect(screen.queryByText(stale)).not.toBeInTheDocument()
    }
  })

  it('shows the real production URL, not a domain we do not own', () => {
    renderVi(<LandingAppMockup />)
    expect(screen.queryByText('cairn.app/dashboard')).not.toBeInTheDocument()
    expect(screen.getByText('cairn-money.vercel.app/dashboard')).toBeInTheDocument()
  })
})

describe('LandingPlanMockup — mirrors the real Monthly plan screen', () => {
  it('uses the real planning copy, in the page locale', () => {
    renderVi(<LandingPlanMockup />)
    expect(screen.getByText('Kế hoạch Tháng')).toBeInTheDocument()
    expect(screen.getByText('Tổng Phân bổ')).toBeInTheDocument()
    expect(screen.getByText('Lương Còn lại')).toBeInTheDocument()
  })

  it('leaks no hardcoded English into the Vietnamese page', () => {
    renderVi(<LandingPlanMockup />)
    for (const stale of ['Monthly plan', 'Invest this month', 'Remaining', 'Contribution by goal']) {
      expect(screen.queryByText(stale)).not.toBeInTheDocument()
    }
  })
})

describe('the sample figures add up', () => {
  const amount = (n: number) => fmtCompact(n, 'vi').replace(/\s/g, ' ')

  it('plan: every đồng of the salary is in a row, and the total is the sum of the rows', () => {
    const { container } = renderVi(<LandingPlanMockup />)
    expect(PLAN.goals.reduce((sum, g) => sum + g.amount, 0) + PLAN.fixedExpenses + PLAN.insurance).toBe(PLAN.allocated - PLAN.other)
    expect(PLAN).toMatchObject({ salary: 58_000_000, allocated: 60_665_512, remaining: -2_665_512 })
    for (const shown of ['Chi phí Cố định', 'Bảo hiểm', 'Chi phí Khác', '58.000.000', amount(60_665_512), amount(-2_665_512), 'Vượt thu nhập', amount(PLAN.fixedExpenses), amount(PLAN.insurance)]) {
      expect(container.textContent!.replace(/\s/g, ' ')).toContain(shown)
    }
    expect(container).toHaveTextContent('Số liệu mẫu')
  })

  it('overview: net worth, gain and goal percentages follow from the parts', () => {
    expect(NET_WORTH).toBe(KPI_VALUES.assets - KPI_VALUES.liabilities)
    // What the demo account opens on: a visitor who tries it next sees the same figures.
    expect([NET_WORTH, GAIN]).toEqual([1_168_276_949, 88_131_123])
    expect(GOALS.reduce((sum, g) => sum + g.value, 0)).toBeLessThanOrEqual(KPI_VALUES.assets)
    for (const mockup of [<LandingAppMockup key="d" />, <LandingPhoneMockup key="m" />]) {
      const { container, unmount } = renderVi(mockup)
      for (const shown of ['Lãi/lỗ từ trước đến nay', '(+6,89%)', '1.168.276.949', amount(88_131_123), amount(1_279_000_000), 'Đang cho vay', '31%', '10%', '83%', 'Số liệu mẫu']) {
        expect(container.textContent!.replace(/\s/g, ' ')).toContain(shown)
      }
      unmount()
    }
  })
})

describe('the mockups on a phone (#910)', () => {
  /** The size of every piece of text, from the element or the closest one that sets it. */
  function textSizes(root: HTMLElement) {
    return [...root.querySelectorAll<HTMLElement>('*')]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()))
      .map((el) => {
        let from: HTMLElement | null = el
        while (from && !from.style.fontSize) from = from.parentElement
        return { text: el.textContent, px: parseFloat(from?.style.fontSize ?? '16') }
      })
  }

  it('landing-mobile-mockup-readable', () => {
    for (const mockup of [<LandingPhoneMockup key="app" />, <LandingPlanMockup key="plan" />]) {
      const { container, unmount } = renderVi(mockup)
      const sizes = textSizes(container)
      expect(sizes.length).toBeGreaterThan(10)
      expect(sizes.filter(({ px }) => px < 11)).toEqual([])
      unmount()
    }

    // The phone's own layout: the same Overview, without the desktop sidebar and frame.
    renderVi(<LandingPhoneMockup />)
    expect(screen.getByText('Tài sản ròng đang theo dõi')).toBeInTheDocument()
    expect(screen.getByText('Hưu trí')).toBeInTheDocument()
    expect(screen.queryByText('Cài đặt')).not.toBeInTheDocument()
    expect(screen.queryByText('cairn-money.vercel.app/dashboard')).not.toBeInTheDocument()
  })
})
