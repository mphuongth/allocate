// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cloneElement } from 'react'
import { inflateSync } from 'node:zlib'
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

/** Every fill colour the finished PDF paints with, as #rrggbb. */
async function inksOf(props: Parameters<typeof PortfolioReport>[0]): Promise<Set<string>> {
  const pdf = (await renderToBuffer(PortfolioReport(props))).toString('latin1')
  const inks = new Set<string>()
  for (const [, body] of pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let text: string
    try { text = inflateSync(Buffer.from(body, 'latin1')).toString('latin1') } catch { continue }
    for (const [, r, g, b] of text.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) (?:scn|rg)\b/g))
      inks.add('#' + [r, g, b].map(v => Math.round(Number(v) * 255).toString(16).padStart(2, '0')).join(''))
  }
  return inks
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

  it('pdf-loss-is-red: a loss prints in the loss colour, a gain in the gain colour', async () => {
    const withGain = (overallProfitLoss: number) => {
      const data = dataWith([])
      return { ...data, netWorth: { ...data.netWorth, overallProfitLoss, overallProfitLossPercentage: Math.sign(overallProfitLoss) * 5 } }
    }
    const loss = await inksOf({ data: withGain(-50_000), locale: 'vi' })
    expect(loss).toContain('#b42332')
    expect(await inksOf({ data: withGain(50_000), locale: 'vi' })).toContain('#08795b')
  })

  /** The pages that carry any of a holding's or goal's text. */
  const pagesWith = (pages: string[], text: string) => pages.flatMap((page, i) => (page.includes(text) ? [i] : []))

  it('pdf-no-split-cards', async () => {
    // Different sizes, so a page end falls inside a card unless something stops it.
    const goals = Array.from({ length: 9 }, (_, i) => goal(`Goal${i + 1}`, 1 + (i % 4)))
    const loose = Array.from({ length: 30 }, (_, i) => fund(`Lẻ${i + 1}.`))
    // Fills most of a page on its own; long names take more than one line each.
    const tall = goal('Cao', 12)
    const wordy = goal('Dài', 6)
    wordy.funds.forEach((f) => { f.fundName += ' tên rất dài'.repeat(20) })
    const pages = await pagesOf({ data: dataWith([...goals, tall, wordy], loose), locale: 'vi' })

    expect(pages.length).toBeGreaterThan(3)
    for (const g of [...goals, tall, wordy]) {
      const at = pagesWith(pages, `${g.goalName}\n`)
      expect(at, g.goalName).toHaveLength(1)
      for (const f of g.funds) expect(pagesWith(pages, f.fundName), f.fundName).toEqual(at)
    }
    // A loose holding is one card: name, units and NAV, value, profit/loss.
    for (const f of loose) {
      const [at] = pagesWith(pages, f.fundName)
      const card = pages[at].split(f.fundName)[1]
      expect(card, f.fundName).toMatch(/^\s*10,00 CCQ · NAV 12\.000,00\s₫\s+Giá trị hiện tại\s+120\.000\s₫\s+Lãi\/lỗ đang giữ \(chưa thực hiện\)\s+\+20\.000\s₫/)
    }
    // No heading is left alone at the foot of a page.
    for (const title of ['Mục tiêu tiết kiệm', 'Đầu tư chưa phân bổ']) {
      const [at] = pagesWith(pages, title)
      expect(pages[at].split(title)[1], title).toContain('Giá trị hiện tại')
    }
  })

  it('still prints every holding of a goal taller than a page', async () => {
    const big = goal('Lớn', 45)
    const pages = await pagesOf({ data: dataWith([goal('Trước', 3), big]), locale: 'vi' })
    for (const f of big.funds) {
      const at = pagesWith(pages, f.fundName)
      expect(at, f.fundName).toHaveLength(1)
      // The name and its figures stay together even here.
      expect(pages[at[0]].split(f.fundName)[1], f.fundName).toMatch(/^\s*120\.000\s₫\s+10,00 CCQ · NAV 12\.000,00\s₫\s+\+20\.000\s₫/)
    }
  })

  it('repeats the column titles on every page of a long history, and loses no row', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({
      id: `${i}`, date: '2026-12-01', kind: 'investment' as const, sign: '+' as const, assetType: 'bank', label: { vi: 'Gửi tiết kiệm', en: 'Savings deposit' }, name: `Sổ ${i + 1}.`, amount: 1_000_000,
    }))
    const pages = await pagesOf({ data: dataWith([]), locale: 'vi', transactions: { rows, total: 120 } })
    expect(pages.length).toBeGreaterThan(2)
    for (const page of pages) expect(page).toContain('Tên khoản')
    for (const row of rows) expect(pagesWith(pages, row.name), row.name).toHaveLength(1)
  })

  it('prints a profit of nothing without a sign', async () => {
    const profit = { contributed: 100_000, withdrawn: 0, costHeld: 100_000, realized: 0, unrealized: 20_000, total: 20_000, percentage: 20 }
    const text = (await pagesOf({ data: dataWith([{ ...goal('Nhà', 1), profit }]), locale: 'vi' })).join('\n')
    expect(text).toMatch(/Trong đó, lãi\/lỗ đã thực hiện\s+0\s₫/)
  })

  it('prints a name with line breaks on one line', async () => {
    const broken = { ...goal('Nhà\n\n\nmới', 0), funds: [fund('Quỹ\n\nA.')] }
    const rows = [{ id: '1', date: '2026-12-01', kind: 'investment' as const, sign: '+' as const, assetType: 'bank', label: { vi: 'Gửi tiết kiệm', en: 'Savings deposit' }, name: 'Sổ\n\nB.', amount: 1 }]
    const text = (await pagesOf({ data: dataWith([broken], [fund('Quỹ\n\nC.')]), locale: 'vi', transactions: { rows, total: 1 } })).join('\n')
    for (const name of ['Nhà mới', 'Quỹ A.', 'Quỹ C.', 'Sổ B.']) expect(text).toContain(name)
  })
})
