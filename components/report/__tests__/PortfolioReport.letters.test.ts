// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { cloneElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { PortfolioReport, loadReportFonts } from '../PortfolioReport'
import type { DashboardData } from '@/features/dashboard/contracts'

type LayoutNode = {
  lines?: { runs: { glyphs?: { codePoints: number[] }[] }[] }[]
  children?: LayoutNode[]
}

/** The letters that are drawn, which is not always the text that was asked for. */
const drawn = (node: LayoutNode): string => [
  ...(node.lines ?? []).map((line) => line.runs
    .flatMap((run) => run.glyphs ?? []).map((g) => String.fromCodePoint(...g.codePoints)).join('')),
  ...(node.children ?? []).map(drawn),
].join('\n')

const DATA: DashboardData = {
  netWorth: {
    totalAssets: 1_000_000, totalLiabilities: 0, netWorth: 1_000_000, totalInvested: 1_000_000, currentValue: 1_000_000,
    overallProfitLoss: 0, overallProfitLossPercentage: 0, navStale: false, hasGold: false, navUpdatedAt: null,
  },
  goals: [], unallocated: { totalValue: 0, funds: [], nonFunds: [] },
  byType: { bank: 0, gold: 0, stock: 0 }, insurance: [],
}

async function draw(locale: 'vi' | 'en'): Promise<string> {
  let layout: LayoutNode = {}
  await loadReportFonts()
  await renderToBuffer(cloneElement(PortfolioReport({ data: DATA, locale }), {
    onRender: (params: { _INTERNAL__LAYOUT__DATA_?: LayoutNode }) => { layout = params._INTERNAL__LAYOUT__DATA_! },
  } as object))
  return drawn(layout)
}

describe('PortfolioReport — letters', { timeout: 60_000 }, () => {
  // One server process prints many reports. ₫ is built from the letter d, and a
  // letter first met that way used to vanish from every later report.
  it('second-report-keeps-every-letter', async () => {
    expect(await draw('en')).toContain('Cairn — Portfolio Report')
    expect(await draw('vi')).toContain('Cairn — Báo cáo danh mục')
  })
})
