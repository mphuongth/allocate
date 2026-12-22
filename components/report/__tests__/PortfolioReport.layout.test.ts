// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cloneElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { PortfolioReport } from '../PortfolioReport'
import type { DashboardData, FundBreakdownItem, GoalData } from '@/features/dashboard/contracts'

// What lands on which page. These run the real PDF layout: page breaks and page
// numbers do not exist in the mocked renderer the other report tests use.

type LayoutNode = { type: string; value?: string; children?: LayoutNode[] }

const textOf = (node: LayoutNode): string =>
  node.type === 'TEXT_INSTANCE' ? node.value ?? '' : (node.children ?? []).map(textOf).join(node.type === 'TEXT' ? '' : '\n')

/** The text of each page of the finished PDF. */
async function pagesOf(props: Parameters<typeof PortfolioReport>[0]): Promise<string[]> {
  let layout: LayoutNode = { type: 'DOCUMENT', children: [] }
  const document = cloneElement(PortfolioReport(props), {
    onRender: (params: { _INTERNAL__LAYOUT__DATA_?: LayoutNode }) => { layout = params._INTERNAL__LAYOUT__DATA_! },
  } as object)
  await renderToBuffer(document)
  return layout.children!.map(textOf)
}

const fund = (name: string): FundBreakdownItem => ({
  fundId: name, fundName: name, fundType: 'equity', quantity: 10, currentNAV: 12_000, currentValue: 120_000,
  purchasePrice: 10_000, costBasis: 100_000, profitLoss: 20_000, profitLossPercentage: 20, goalId: null,
})

const goal = (name: string, holdings: number): GoalData => ({
  goalId: name, goalName: name, targetAmount: 1_000_000_000, targetDate: null,
  currentValue: holdings * 120_000, totalInvested: holdings * 100_000, profitLoss: holdings * 20_000,
  profitLossPercentage: 20, progressPercentage: 1, transactionCount: holdings,
  funds: Array.from({ length: holdings }, (_, i) => fund(`${name}-khoản-${i + 1}.`)),
})

const dataWith = (goals: GoalData[], unallocated: FundBreakdownItem[] = []): DashboardData => ({
  netWorth: {
    totalAssets: 1_000_000, totalLiabilities: 0, netWorth: 1_000_000, totalInvested: 1_000_000, currentValue: 1_000_000,
    overallProfitLoss: 0, overallProfitLossPercentage: 0, navStale: false, hasGold: false, navUpdatedAt: null,
  },
  goals,
  unallocated: { totalValue: 0, funds: unallocated, nonFunds: [] },
  byType: { bank: 0, gold: 0, stock: 0 },
  insurance: [],
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // 00:30 on 23 December in Vietnam, still the 22nd in UTC.
  vi.setSystemTime(new Date('2026-12-22T17:30:00Z'))
})
afterEach(() => { vi.useRealTimers() })

// Laying out a real PDF takes seconds on a busy machine.
describe('PortfolioReport — pages', { timeout: 60_000 }, () => {
  it('pdf-owner-time-pages', async () => {
    const data = dataWith(Array.from({ length: 8 }, (_, i) => goal(`Mục tiêu ${i + 1}`, 4)))
    const pages = await pagesOf({ data, locale: 'vi', ownerName: 'Nguyễn Văn A' })

    expect(pages.length).toBeGreaterThan(1)
    pages.forEach((text, i) => expect(text).toContain(`Trang ${i + 1}/${pages.length}`))
    expect(pages[0]).toContain('Chủ tài khoản: Nguyễn Văn A')
    expect(pages[0]).toContain('Xuất lúc: 00:30 23/12/2026 (giờ Việt Nam)')

    const en = await pagesOf({ data: dataWith([]), locale: 'en', ownerName: 'Nguyễn Văn A' })
    expect(en[0]).toContain('Account holder: Nguyễn Văn A')
    expect(en[0]).toContain('Exported at: 23/12/2026, 00:30 (Vietnam time)')
    expect(en[0]).toContain('Page 1/1')
  })
})
