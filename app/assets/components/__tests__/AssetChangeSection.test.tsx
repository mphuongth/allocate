import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import AssetChangeSection from '../AssetChangeSection'

const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
const show = (over: Partial<React.ComponentProps<typeof AssetChangeSection>> = {}) =>
  render(<AssetChangeSection range="1Y" refreshKey={1} totalAssets={150} liabilities={0} isVi {...over} />)
const base = { opening: { date: '2026-01-02', totalAssets: 100 }, moneyIn: 40, countIn: 2, moneyOut: 10, countOut: 1, lent: 0, interest: 5, lateEntries: 0, pricedHoldings: true, debts: { owed: 0, borrowed: 0, repaid: 0 }, countedMonths: { count: 0, amount: 0 } }
const text = async (id: string) => (await screen.findByTestId(`asset-change-${id}`)).textContent
afterEach(() => vi.unstubAllGlobals())

describe('AssetChangeSection', () => {
  it('adds up from the opening total to the one on screen', async () => {
    answer(base); show()
    expect(await text('opening')).toMatch(/02\/01\/2026.*100/)
    expect(await text('net')).toMatch(/\+30/)
    expect(await text('in')).toMatch(/2 giao dịch.*\+40/)
    expect(await text('out')).toMatch(/1 giao dịch.*−10/)
    expect(await text('interest')).toMatch(/\+5/)
    expect(await text('rest')).toMatch(/Lãi\/lỗ đầu tư.*\+15/)
    expect(await text('closing')).toMatch(/150/)
    expect(screen.queryByTestId('asset-change-lent')).not.toBeInTheDocument()
    expect(screen.queryByTestId('asset-change-late')).not.toBeInTheDocument()
  })

  it('does not call it market prices when nothing held has one', async () => {
    answer({ ...base, lent: 8, lateEntries: -3, pricedHoldings: false }); show()
    expect(await text('rest')).toMatch(/^Điều chỉnh khác\+10/)
    expect(await text('lent')).toMatch(/\+8/)
    expect(await text('late')).toMatch(/−3/)
  })

  it('keeps months counted without a deposit out of the investment gain', async () => {
    answer({ ...base, countedMonths: { count: 2, amount: 10 } }); show()
    expect(await text('counted-months')).toMatch(/Số dư đầu kỳ.*2 khoản.*\+10/)
    expect(await text('rest')).toMatch(/\+5/)
  })

  it('goes from net worth to net worth, with borrowing and repaying apart from income', async () => {
    // 100 − 20 owed = 80. Since: +30 in, +5 interest, borrowed 25, repaid 7, 2 of interest unpaid → owes 40.
    answer({ ...base, debts: { owed: 20, borrowed: 25, repaid: 7 } }); show({ liabilities: 40 })
    expect(await text('opening')).toMatch(/Tài sản ròng đầu kỳ.*80/)
    expect(await text('start-split')).toMatch(/Tài sản 100.*trừ nợ 20/)
    expect(await text('debts')).toMatch(/−20/)
    expect(await text('borrowed')).toMatch(/−25/)
    expect(await text('repaid')).toMatch(/\+7/)
    expect(await text('debt-interest')).toMatch(/−2/)
    expect(await text('net')).toMatch(/\+30/)
    expect(await text('rest')).toMatch(/\+15/)
    expect(await text('closing')).toMatch(/Tài sản ròng hiện tại.*110/)
    expect(screen.getByText(/Tiền vay không phải thu nhập/)).toBeInTheDocument()
  })

  it('explains total assets when the chart shows them: what is owed plays no part', async () => {
    answer({ ...base, realized: 4, debts: { owed: 20, borrowed: 25, repaid: 7 } }); show({ liabilities: 40, scope: 'assets' })
    expect(await text('opening')).toMatch(/Tổng tài sản đầu kỳ.*100/)
    expect(await text('closing')).toMatch(/Tổng tài sản hiện tại.*150/)
    expect(await text('rest')).toMatch(/\+15/)
    expect(screen.queryByTestId('asset-change-debts')).not.toBeInTheDocument()
    expect(screen.getByText('Vì sao tổng tài sản thay đổi?')).toBeInTheDocument()
    expect(screen.getByText(/Trong kỳ, bạn đã chốt lãi 4 ₫/)).toBeInTheDocument()
  })

  it('says when there is not enough history, or it could not be loaded', async () => {
    answer({ opening: null })
    const { unmount } = show()
    expect(await screen.findByText(/Chưa đủ dữ liệu/)).toBeInTheDocument()
    unmount()
    answer(null, false); show()
    expect(await screen.findByText(/Chưa tải được/)).toBeInTheDocument()
  })
})
