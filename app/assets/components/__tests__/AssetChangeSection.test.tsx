import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import AssetChangeSection from '../AssetChangeSection'
import type { DebtData } from '@/features/dashboard/contracts'

const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
const show = (over: Partial<React.ComponentProps<typeof AssetChangeSection>> = {}) =>
  render(<AssetChangeSection range="1Y" refreshKey={1} totalAssets={150} debts={[]} isVi {...over} />)
const base = { opening: { date: '2026-01-02', totalAssets: 100 }, moneyIn: 40, countIn: 2, moneyOut: 10, countOut: 1, lent: 0, interest: 5, lateEntries: 0, pricedHoldings: true }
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
    expect(await text('rest')).toMatch(/Giá thị trường.*\+15/)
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

  it('states debt principal repaid apart, as no profit', async () => {
    answer(base)
    show({ debts: [{ payments: [{ paidDate: '2026-02-01', principal: 7 }, { paidDate: '2026-01-02', principal: 100 }] } as unknown as DebtData] })
    expect(await screen.findByText(/Bạn đã trả 7.*gốc nợ.*không phải lợi nhuận/)).toBeInTheDocument()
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
