import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { useState } from 'react'
import vi_ from '@/messages/vi.json'
import type { RecordedBalance } from '@/lib/openingBalances'
import { NO_RECORDED_ANSWER, RecordedBalanceDelete, RecordedBalanceEdit, RecordedBalanceNote, recordedAnswerProblem, useRecordedBalance } from '../RecordedBalance'

const M = 1_000_000
const rec = (amount: number, part: number, left: number, over: Partial<RecordedBalance> = {}): RecordedBalance => ({
  balanceId: 'b', month: '2026-11', part, left, deposit: { amount, rate: null, date: '2026-12-01', expiry: null },
  countedYm: '2026-11', contributed: amount, fixed: null, dependents: [], ...over,
})
const to = (r: RecordedBalance, amount: number) => ({ ...r.deposit, amount })
const said = (id: string) => screen.getByTestId(id).textContent!.replace(/\s/g, ' ')
const show = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="vi" messages={vi_}>{ui}</NextIntlClientProvider>)

function Edit({ r, amount, rate = null }: { r: RecordedBalance; amount: number; rate?: number | null }) {
  const [answer, setAnswer] = useState(NO_RECORDED_ANSWER)
  const next = { ...to(r, amount), rate }
  return <><RecordedBalanceEdit recorded={r} next={next} answer={answer} onChange={setAnswer} /><i data-testid="problem">{String(recordedAnswerProblem(r, next, answer))}</i></>
}

describe('editing a deposit recorded over the opening balance', () => {
  it('says so above the form, with the new money apart', () => {
    show(<RecordedBalanceNote recorded={rec(6 * M, 5 * M, 0)} />)
    expect(screen.getByText(/đã được đối chiếu với số dư đầu kỳ\. Thay đổi số tiền/)).toBeInTheDocument()
    expect(said('recorded-balance')).toContain('Số tiền giao dịch hiện tại6.000.000 ₫Đã đối chiếu với số dư đầu kỳ tháng 11/20265.000.000 ₫Phần vốn mới1.000.000 ₫')
  })

  it('previews 5 → 3: the month gets 2 back and nothing is lost; saves after a yes', () => {
    show(<Edit r={rec(5 * M, 5 * M, 0)} amount={3 * M} />)
    expect(said('recorded-impact')).toBe('Giao dịch ghi nhận5.000.000 ₫ → 3.000.000 ₫Số dư đầu kỳ tháng 11/20260 ₫ → 2.000.000 ₫Đã góp tháng 11/20265.000.000 ₫ → 3.000.000 ₫Thay đổi vốn góp thực tế0 ₫Thay đổi tài sản ròng0 ₫')
    expect(said('problem')).toBe('needEditConfirm')
    fireEvent.click(screen.getByTestId('recorded-balance-agree'))
    expect(said('problem')).toBe('null')
  })

  it('6 (5 + 1) → 3 takes the new million away and says why', () => {
    show(<Edit r={rec(6 * M, 5 * M, 0)} amount={3 * M} />)
    expect(said('recorded-impact')).toContain('Thay đổi tài sản ròng−1.000.000 ₫')
    expect(said('recorded-why')).toContain('Giảm 1.000.000 ₫ vì bỏ phần tiền mới')
  })

  it('asks where the increase comes from, with what each answer does to the money', () => {
    show(<Edit r={rec(4 * M, 4 * M, M)} amount={6 * M} />)
    const cards = screen.getAllByRole('radio')
    expect(screen.getByRole('radiogroup', { name: /^2\.000\.000\s₫ tăng thêm đến từ đâu\?$/ })).toBeInTheDocument()
    expect(cards.map((c) => (c as HTMLInputElement).checked)).toEqual([false, false])
    expect(cards[0]).toHaveAccessibleName('Toàn bộ là tiền mới')
    expect(cards[1]).toHaveAccessibleName('Sử dụng số dư đầu kỳ còn lại')
    expect(said('recorded-option-new')).toBe('Toàn bộ là tiền mớiTiền mới bổ sung2.000.000 ₫Số dư đầu kỳ còn lại1.000.000 ₫ (giữ nguyên)Thay đổi vốn góp thực tế+2.000.000 ₫Thay đổi tài sản ròng+2.000.000 ₫')
    expect(said('recorded-option-same')).toBe('Sử dụng số dư đầu kỳ còn lạiTiền đã có1.000.000 ₫Tiền mới bổ sung1.000.000 ₫Số dư đầu kỳ còn lại0 ₫Thay đổi vốn góp thực tế+1.000.000 ₫Thay đổi tài sản ròng+1.000.000 ₫')
    expect(said('problem')).toBe('needMore')
    expect(screen.queryByTestId('recorded-impact')).toBeNull()
    fireEvent.click(cards[0])
    expect(said('recorded-impact')).toContain('Thay đổi tài sản ròng+2.000.000 ₫')
    fireEvent.click(screen.getByTestId('recorded-balance-agree'))
    expect(said('problem')).toBe('null')
    // The other answer is another change: it needs its own yes.
    fireEvent.click(cards[1])
    expect(said('recorded-impact')).toContain('1.000.000 ₫ → 0 ₫')
    expect(said('recorded-impact')).toContain('Thay đổi tài sản ròng+1.000.000 ₫')
    expect(said('problem')).toBe('needEditConfirm')
  })

  it('says that nothing goes up when the opening balance covers all of it', () => {
    show(<Edit r={rec(3 * M, 3 * M, 2 * M)} amount={4 * M} />)
    expect(said('recorded-option-same')).toBe('Sử dụng số dư đầu kỳ còn lạiTiền đã có1.000.000 ₫Tiền mới bổ sung0 ₫Số dư đầu kỳ còn lại1.000.000 ₫Thay đổi vốn góp thực tế0 ₫Thay đổi tài sản ròng0 ₫Vốn góp và tài sản ròng không tăng, vì đây là tiền đã được tính trước đó.')
  })

  it('offers no choice when the opening balance has nothing left', () => {
    show(<Edit r={rec(5 * M, 5 * M, 0)} amount={7 * M} />)
    expect(screen.queryByRole('radio')).toBeNull()
    expect(said('recorded-impact')).toContain('Thay đổi tài sản ròng+2.000.000 ₫')
  })

  it('does not call it an increase when money recorded as new would be matched instead', () => {
    // 6 = 3 already there + 3 new, 2 left in the month, now 7: at most 5 can be the month's.
    show(<Edit r={rec(6 * M, 3 * M, 2 * M)} amount={7 * M} />)
    expect(screen.getByRole('radiogroup')).toHaveAccessibleName(/4\.000\.000\s₫ vượt phần đã đối chiếu là tiền nào\?/)
    expect(said('recorded-option-same')).toContain('Tiền đã có2.000.000 ₫Phần vốn mới2.000.000 ₫Số dư đầu kỳ còn lại0 ₫Thay đổi vốn góp thực tế−1.000.000 ₫')
  })

  it('shows interest apart, and nothing at all while nothing changed', () => {
    const r = rec(5 * M, 5 * M, 0)
    const { unmount } = show(<Edit r={r} amount={5 * M} rate={5} />)
    expect(said('recorded-impact')).toMatch(/Thay đổi lãi tạm tính\+/)
    expect(said('problem')).toBe('null')
    unmount()
    show(<Edit r={r} amount={5 * M} />)
    expect(screen.queryByTestId('recorded-balance-edit')).toBeNull()
  })

  it('names what stands in the way', () => {
    show(<Edit r={rec(5 * M, 5 * M, 0, { dependents: [{ kind: 'withdrawal', date: '2026-12-20', amount: 2 * M }] })} amount={M} />)
    expect(screen.getByRole('alert')).toHaveTextContent('nhỏ hơn phần đã rút')
    expect(said('recorded-dependents')).toBe('Rút tiền · 20/12/20262.000.000 ₫')
    expect(said('problem')).toBe('editWithdrawn')
  })
})

describe('deleting it', () => {
  it('says what comes back', () => {
    show(<RecordedBalanceDelete recorded={rec(3 * M, 3 * M, 2 * M)} />)
    expect(said('recorded-delete')).toContain('trả 3.000.000 ₫ về số dư đầu kỳ')
    expect(said('recorded-delete')).toContain('2.000.000 ₫ → 5.000.000 ₫')
  })

  it('or what has to go first', () => {
    show(<RecordedBalanceDelete recorded={rec(3 * M, 3 * M, 2 * M, { dependents: [{ kind: 'move', date: '2026-12-20', amount: M }] })} />)
    expect(within(screen.getByTestId('recorded-delete-blocked')).getByText(/Chuyển sang tài sản khác/)).toBeInTheDocument()
  })
})

describe('useRecordedBalance', () => {
  let answers: (RecordedBalance | null)[]
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => answers.length ? { ok: true, json: async () => ({ recorded: answers.shift() }) } : { ok: false })) })
  afterEach(() => vi.unstubAllGlobals())

  it('never shows the last answer again while a new one is read', async () => {
    answers = [rec(5 * M, 5 * M, 0), rec(3 * M, 3 * M, 2 * M)]
    const { result, rerender } = renderHook(({ id }: { id: string | null }) => useRecordedBalance(id), { initialProps: { id: 'a' as string | null } })
    await waitFor(() => expect(result.current?.part).toBe(5 * M))
    rerender({ id: null })
    expect(result.current).toBeUndefined()
    rerender({ id: 'a' })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current?.part).toBe(3 * M))
    rerender({ id: 'b' })
    await waitFor(() => expect(result.current).toBeNull())
  })
})
