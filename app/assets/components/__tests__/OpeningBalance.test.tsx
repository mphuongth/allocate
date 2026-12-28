import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Toaster } from 'sonner'
import vi_ from '../../../../messages/vi.json'
import { useState } from 'react'
import { NO_ANSWER, OpeningBalanceChoice, openingBalanceProblem, RemoveOpeningBalance, useOpeningBalance } from '../OpeningBalance'

const wrap = (node: React.ReactNode) => <NextIntlClientProvider locale="vi" messages={vi_}><Toaster />{node}</NextIntlClientProvider>
afterEach(() => vi.unstubAllGlobals())

const row = (over = {}) => ({ id: 'b1', saving_id: 's1', goal_id: 'g1', name: 'TCB', month: '2026-11-01', amount_vnd: 5_000_000, ...over })
function Form({ savingId = 's1', ym = '2026-11', amount = 5_000_000 }) {
  const balance = useOpeningBalance(savingId, ym)
  const [answer, setAnswer] = useState(NO_ANSWER)
  return balance && <OpeningBalanceChoice balance={balance} ym={ym} countedYm={ym} amount={amount} contributed={0} answer={answer} onChange={setAnswer} />
}

describe('OpeningBalanceChoice', () => {
  const serve = () => { const f = vi.fn(async () => ({ ok: true, json: async () => ({ balances: [row(), row({ id: 'b2', saving_id: 's2', amount_vnd: 9_000_000 })] }) })); vi.stubGlobal('fetch', f); return f }

  it('asks which money it is, for this saving and month only, and explains the three terms', async () => {
    const f = serve()
    const { rerender } = render(wrap(<Form />))
    const box = await screen.findByTestId('opening-balance-choice')
    expect(box).toHaveTextContent(/Tháng 11\/2026 đã có 5\.000\.000/)
    expect(f).toHaveBeenCalledWith('/api/v1/recurring-opening-balances?month=2026-11', { cache: 'no-store' })
    for (const term of ['Số dư đầu kỳ: ', 'Đã góp trong tháng: ', 'Khoản góp mới: ']) expect(box).toHaveTextContent(term)
    expect(screen.getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true)
    expect(screen.getByTestId('opening-balance-check')).toHaveAttribute('href', '/dashboard?goal=g1&tab=history')
    rerender(wrap(<Form savingId="s3" />))
    await waitFor(() => expect(screen.queryByTestId('opening-balance-choice')).not.toBeInTheDocument())
  })

  it('new money raises assets; money already there does not, and needs a yes', async () => {
    serve()
    render(wrap(<Form />))
    fireEvent.click(await screen.findByRole('radio', { name: /khoản tiền mới/ }))
    const effect = () => screen.getByTestId('opening-balance-effect').textContent!.replace(/\s/g, ' ')
    expect(effect()).toContain('Số dư đầu kỳ tháng 11/20265.000.000 ₫')
    expect(effect()).toContain('Đã góp tháng 11/20260 ₫ → 5.000.000 ₫')
    expect(effect()).toContain('Tổng tài sản tăng thêm+5.000.000 ₫')
    expect(screen.queryByTestId('opening-balance-agree')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /đã có trong số dư đầu kỳ/ }))
    expect(effect()).toContain('5.000.000 ₫ → 0 ₫')
    expect(effect()).toContain('Tổng tài sản tăng thêm0 ₫, vì tiền này đã được tính')
    expect(screen.getByTestId('opening-balance-agree')).not.toBeChecked()
  })

  it('less than the month holds takes only that much, and more adds the rest as new money', async () => {
    serve()
    const { rerender } = render(wrap(<Form amount={3_000_000} />))
    fireEvent.click(await screen.findByRole('radio', { name: /đã có trong số dư đầu kỳ/ }))
    const effect = () => screen.getByTestId('opening-balance-effect').textContent!.replace(/\s/g, ' ')
    expect(effect()).toContain('5.000.000 ₫ → 2.000.000 ₫')
    expect(effect()).toContain('Tổng tài sản tăng thêm0 ₫')
    expect(screen.getByText(/đồng ý bỏ 3\.000\.000/)).toBeInTheDocument()
    rerender(wrap(<Form amount={6_000_000} />))
    expect(effect()).toContain('5.000.000 ₫ → 0 ₫')
    expect(effect()).toContain('Tổng tài sản tăng thêm+1.000.000 ₫')
  })

  it('names what still stops the save', () => {
    expect(openingBalanceProblem(NO_ANSWER)).toBe('needChoice')
    expect(openingBalanceProblem({ same: false, agreed: false })).toBeNull()
    expect(openingBalanceProblem({ same: true, agreed: false })).toBe('needConfirm')
    expect(openingBalanceProblem({ same: true, agreed: true })).toBeNull()
  })

  it('stays away when the balance cannot be read', async () => {
    const f = vi.fn(async () => { throw new Error('offline') }); vi.stubGlobal('fetch', f)
    render(wrap(<Form />))
    await waitFor(() => expect(f).toHaveBeenCalled())
    expect(screen.queryByTestId('opening-balance-choice')).toBeNull()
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
