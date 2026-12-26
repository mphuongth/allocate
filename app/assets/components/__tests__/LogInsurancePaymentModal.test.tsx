import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LogInsurancePaymentModal from '../LogInsurancePaymentModal'
import type { InsuranceData } from '@/features/dashboard/contracts'
import { todayIso, addDaysIso } from '@/lib/dates'
import { currentCycleSavings } from '@/lib/finance'

const ins: InsuranceData = {
  insuranceId: 'ins-1',
  insuranceName: 'John Doe',
  coverageType: 'Self',
  annualPremium: 12_000_000,
  amountSaved: 0,
  savingsProgressPercentage: 0,
  status: 'overdue',
  nextPaymentDate: null,
} as InsuranceData

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 'x' }) }))
  vi.stubGlobal('fetch', fetchMock)
})

describe('LogInsurancePaymentModal (issue #223)', () => {
  // The date defaults to the business day (Asia/Ho_Chi_Minh), not the browser's
  // local one — otherwise a contribution logged abroad, or in a UTC browser
  // between 00:00 and 06:59 Vietnam time, is filed under the wrong day (#591).
  it('posts the amount and the business saved_date', async () => {
    render(<LogInsurancePaymentModal open ins={ins} locale="en" onClose={vi.fn()} onSaved={vi.fn()} />)

    await userEvent.type(screen.getByRole('textbox'), '1500000')
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/insurance-savings')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.amount_saved_vnd).toBe(1_500_000)

    const expected = todayIso()
    expect(body.saved_date).toBe(expected)
  })
})

describe('LogInsurancePaymentModal — iOS zoom guard (issue #265)', () => {
  // iOS Safari zooms when a focused native field is < 16px. The amount input
  // must render at >= 16px on mobile.
  it('renders the amount input at >=16px', () => {
    render(<LogInsurancePaymentModal open ins={ins} locale="en" onClose={vi.fn()} onSaved={vi.fn()} />)
    const input = screen.getByRole('textbox')
    expect(parseFloat(getComputedStyle(input).fontSize)).toBeGreaterThanOrEqual(16)
  })
})

describe('LogInsurancePaymentModal — settle mode', () => {
  // In settle mode the modal confirms a premium payment: it calls mark-paid
  // (which advances the cycle and records the settlement) rather than logging a
  // savings contribution. The chosen date is sent as paid_date.
  it('calls mark-paid with the chosen paid_date instead of logging savings', async () => {
    render(<LogInsurancePaymentModal open settle ins={ins} locale="en" onClose={vi.fn()} onSaved={vi.fn()} />)

    // Settle mode has no amount to enter — confirm directly.
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/insurance-members/ins-1/mark-paid')
    expect((init as RequestInit).method).toBe('POST')
    const body = JSON.parse((init as RequestInit).body as string)
    const expected = todayIso()
    expect(body.paid_date).toBe(expected)
  })
})

describe('LogInsurancePaymentModal — what happens to the money saved (#907)', () => {
  const day = (offset: number) => addDaysIso(todayIso(), offset)
  // Everything was recorded a minute ago: before "paid" is pressed.
  const recordedAt = new Date(Date.now() - 60_000).toISOString()
  const rows = [
    { amount_saved_vnd: 1_000_000, saved_date: day(-10), created_at: recordedAt },
    { amount_saved_vnd: 2_000_000, saved_date: day(-3), created_at: recordedAt },
    { amount_saved_vnd: 500_000, saved_date: day(0), created_at: recordedAt },
  ]
  const contributions = rows.map((r) => ({ amount: r.amount_saved_vnd, date: r.saved_date }))
  // What the card shows once the payment is stored, by the rule its API applies.
  const onCardAfter = (paidDate: string) =>
    currentCycleSavings(rows, { last_payment_date: paidDate, last_payment_marked_at: new Date().toISOString() })
      .reduce((s, r) => s + r.amount_saved_vnd, 0)

  it('insurance-settle-explains-carryover', async () => {
    const { rerender } = render(
      <LogInsurancePaymentModal open settle ins={ins} locale="vi" contributions={contributions} onClose={vi.fn()} />,
    )
    const box = screen.getByTestId('insurance-carryover')

    // Paid today: today's own money was recorded first, so it funds this cycle too.
    expect(box).toHaveTextContent(/Phí cần đóng kỳ này12\.000\.000\s?₫Dự phòng hiện có3\.500\.000\s?₫Dự phòng tính cho kỳ này3\.500\.000\s?₫Chưa dự phòng8\.500\.000\s?₫Chuyển sang kỳ sau0\s?₫$/)
    expect(onCardAfter(day(0))).toBe(0)

    // Paid three days ago: that day's money counts, only today's is left over.
    fireEvent.change(screen.getByDisplayValue(todayIso()), { target: { value: day(-3) } })
    expect(box).toHaveTextContent(/Phí cần đóng kỳ này12\.000\.000\s?₫Dự phòng hiện có3\.500\.000\s?₫Dự phòng tính cho kỳ này3\.000\.000\s?₫Chưa dự phòng9\.000\.000\s?₫Chuyển sang kỳ sau500\.000\s?₫$/)

    rerender(<LogInsurancePaymentModal open settle ins={ins} locale="en" contributions={contributions} onClose={vi.fn()} />)
    expect(box).toHaveTextContent(/Premium due this cycle12\.000\.000\s?₫Reserve available3\.500\.000\s?₫Reserve counted for this cycle3\.000\.000\s?₫Not reserved9\.000\.000\s?₫Carried to the next cycle500\.000\s?₫$/)

    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))
    const { paid_date } = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)
    expect(onCardAfter(paid_date)).toBe(500_000)
  })

  it('says a premium not fully reserved can still be confirmed, and does not say it when it is', () => {
    const { rerender } = render(<LogInsurancePaymentModal open settle ins={{ ...ins, annualPremium: 24_000_000 }} locale="vi" contributions={contributions} onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-not-reserved')).toHaveTextContent(/Bạn mới ghi nhận dự phòng 3\.500\.000\s?₫ cho kỳ này\. Nếu đã thanh toán đủ bằng nguồn tiền khác, bạn vẫn có thể xác nhận đã đóng phí\./)
    expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeEnabled()
    rerender(<LogInsurancePaymentModal open settle ins={{ ...ins, annualPremium: 24_000_000 }} locale="vi" contributions={[]} onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-not-reserved')).toHaveTextContent('Bạn chưa ghi nhận dự phòng cho kỳ này.')
    rerender(<LogInsurancePaymentModal open settle ins={{ ...ins, annualPremium: 3_000_000 }} locale="vi" contributions={contributions} onClose={vi.fn()} />)
    expect(screen.queryByTestId('insurance-not-reserved')).toBeNull()
  })

  it('shows no split while the recorded payments are unknown', () => {
    render(<LogInsurancePaymentModal open settle ins={{ ...ins, amountSaved: 700_000 }} locale="en" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-carryover'))
      .toHaveTextContent(/Premium due this cycle12\.000\.000\s?₫Reserve available700\.000\s?₫Reserve counted for this cycle—Not reserved—Carried to the next cycle—$/)
  })

  it('says nothing about it when setting money aside', () => {
    render(<LogInsurancePaymentModal open ins={ins} locale="en" contributions={contributions} onClose={vi.fn()} />)
    expect(screen.queryByTestId('insurance-carryover')).not.toBeInTheDocument()
  })
})
