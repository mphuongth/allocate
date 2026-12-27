import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Toaster } from 'sonner'
import vi_ from '../../../../messages/vi.json'
import { OpeningBalanceNotice, RemoveOpeningBalance } from '../OpeningBalance'

const wrap = (node: React.ReactNode) => <NextIntlClientProvider locale="vi" messages={vi_}><Toaster />{node}</NextIntlClientProvider>
afterEach(() => vi.unstubAllGlobals())

describe('OpeningBalanceNotice', () => {
  it('says what the month already counts for, for this saving only', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ balances: [{ saving_id: 's1', amount_vnd: 5_000_000 }, { saving_id: 's2', amount_vnd: 9_000_000 }] }) }))
    vi.stubGlobal('fetch', fetch)
    const { rerender } = render(wrap(<OpeningBalanceNotice savingId="s1" ym="2026-11" />))
    expect(await screen.findByTestId('opening-balance-notice')).toHaveTextContent(/Tháng 11\/2026 đã có 5\.000\.000.*được cộng thêm/)
    expect(fetch).toHaveBeenCalledWith('/api/v1/recurring-opening-balances?month=2026-11', { cache: 'no-store' })
    rerender(wrap(<OpeningBalanceNotice savingId="s3" ym="2026-11" />))
    await waitFor(() => expect(screen.queryByTestId('opening-balance-notice')).not.toBeInTheDocument())
  })
})

describe('RemoveOpeningBalance', () => {
  it('takes the month out, and undo puts it back', async () => {
    const sent: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { sent.push([url, JSON.parse(init.body as string)]); return { ok: true } }))
    const onChanged = vi.fn()
    render(wrap(<RemoveOpeningBalance id="b1" amount={5_000_000} onChanged={onChanged} />))
    fireEvent.click(screen.getByTestId('remove-opening-balance'))
    expect(await screen.findByText(/Đã bỏ 5\.000\.000.*khỏi số dư đầu kỳ/)).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
    expect(sent).toEqual([['/api/v1/recurring-opening-balances/b1', { removed: true }], ['/api/v1/recurring-opening-balances/b1', { removed: false }]])
  })

  it('says when it could not', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const onChanged = vi.fn()
    render(wrap(<RemoveOpeningBalance id="b1" amount={1} onChanged={onChanged} />))
    fireEvent.click(screen.getByTestId('remove-opening-balance'))
    expect(await screen.findByText(/Chưa thay đổi được/)).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
  })
})
