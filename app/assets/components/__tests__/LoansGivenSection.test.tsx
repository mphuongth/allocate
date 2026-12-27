import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import LoansGivenSection from '../LoansGivenSection'
import type { LoanGivenData } from '@/features/dashboard/contracts'
import { todayIso } from '@/lib/dates'
import viMessages from '../../../../messages/vi.json'

// The "Cho vay" section on the dashboard: the list, a loan's detail with the
// money received back, recording a receipt, extending a late loan, and adding /
// deleting a loan. Rendered with the real Vietnamese messages so the copy the
// user reads is what is asserted.

// 100m to Nam at 10 %/yr for 12 months (110m in total); 55m came back, 50m
// principal still out, and the due date passed 10 days ago.
const nam: LoanGivenData = {
  loanId: 'l-1', borrowerName: 'Nam', note: 'Mua xe', principal: 100_000_000, annualRatePct: 10, termMonths: 12,
  totalDue: 110_000_000, lentDate: '2025-12-03', dueDate: '2026-12-03',
  received: 55_000_000, remaining: 55_000_000, principalRecovered: 50_000_000, interestReceived: 5_000_000,
  principalOutstanding: 50_000_000, daysUntilDue: -10, status: 'overdue', progressPct: 50,
  receipts: [{ receiptId: 'r-1', receivedDate: '2026-06-01', amount: 55_000_000, principal: 50_000_000, interest: 5_000_000, remainingAfter: 55_000_000 }],
}

const an: LoanGivenData = {
  ...nam, loanId: 'l-2', borrowerName: 'An', note: null, principal: 20_000_000, annualRatePct: 0, totalDue: 20_000_000,
  received: 20_000_000, remaining: 0, principalRecovered: 20_000_000, interestReceived: 0, principalOutstanding: 0,
  daysUntilDue: null, status: 'paid_off', progressPct: 100, receipts: [],
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
  vi.stubGlobal('fetch', fetchMock)
})

function renderSection(loans: LoanGivenData[], onChanged = vi.fn(), desktop = false) {
  render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      <LoansGivenSection loans={loans} onChanged={onChanged} desktop={desktop} />
    </NextIntlClientProvider>,
  )
  return { onChanged }
}

const lastBody = () => JSON.parse((fetchMock.mock.calls.at(-1)![1] as RequestInit).body as string)

describe('LoansGivenSection — list', () => {
  it('invites adding a loan when there are none', () => {
    renderSection([])
    expect(screen.getByRole('heading', { name: 'Cho vay' })).toBeInTheDocument()
    expect(screen.getByText(/Chưa có khoản cho vay nào/)).toBeInTheDocument()
  })

  it('shows each loan with what is still to receive and how late it is', () => {
    renderSection([nam, an])
    const row = screen.getByRole('button', { name: /Nam/ })
    expect(within(row).getByText('55.000.000 ₫')).toBeInTheDocument()
    expect(within(row).getByText('Quá hạn 10 ngày')).toBeInTheDocument()
    expect(within(row).getByText('Quá hạn')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /An/ })).getByText('Đã thu đủ')).toBeInTheDocument()
  })

  it('shows the due date for a loan that is not late', () => {
    renderSection([{ ...nam, status: 'on_track', daysUntilDue: 30 }])
    expect(within(screen.getByRole('button', { name: /Nam/ })).getByText('Hạn 03/12/2026')).toBeInTheDocument()
  })

  it('totals the principal still out in the header — the figure net worth counts', () => {
    renderSection([nam, an])
    expect(screen.getByTestId('loans-given-total')).toHaveTextContent('50.000.000 ₫')
  })
})

describe('LoansGivenSection — detail and money received', () => {
  it('opens a loan to the money received, split into principal and interest', async () => {
    renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    const dialog = screen.getByRole('dialog', { name: 'Nam' })
    expect(within(dialog).getByText('01/06/2026')).toBeInTheDocument()
    expect(within(dialog).getByText('Gốc 50.000.000 ₫ · Lãi 5.000.000 ₫')).toBeInTheDocument()
    expect(within(dialog).getByText('Gốc 100.000.000 ₫ · 10%/năm · 12 tháng · Tổng 110.000.000 ₫')).toBeInTheDocument()
    expect(within(dialog).getByText('Mua xe')).toBeInTheDocument()
  })

  it('records an amount received, dated today, and refreshes', async () => {
    const { onChanged } = renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận tiền nhận' }))
    expect(screen.getByText(viMessages.loansGiven.cashNotTrackedReceived)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Số tiền nhận (₫)'), '20000000')
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/loans-given/l-1/receipts')
    expect(lastBody()).toEqual({ received_date: todayIso(), amount_vnd: 20_000_000 })
  })

  it('explains an amount above what is still to receive in the user\'s words', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'x', excess_vnd: 5_000_000 }) })
    renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận tiền nhận' }))
    await userEvent.type(screen.getByLabelText('Số tiền nhận (₫)'), '60000000')
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Số tiền vượt số còn phải thu 5.000.000 ₫.')
  })

  it('explains money dated before the loan in the user\'s words', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'x', code: 'received_before_lent' }) })
    renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận tiền nhận' }))
    await userEvent.type(screen.getByLabelText('Số tiền nhận (₫)'), '1000')
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ngày nhận tiền không thể trước ngày cho vay.')
  })

  it('shows how the money splits into principal and interest before confirming', async () => {
    renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận tiền nhận' }))
    expect(screen.queryByTestId('receipt-split-preview')).toBeNull()
    await userEvent.type(screen.getByLabelText('Số tiền nhận (₫)'), '11000000')
    const preview = screen.getByTestId('receipt-split-preview')
    expect(preview).toHaveTextContent('gốc 10.000.000 ₫ · lãi 1.000.000 ₫')
    expect(preview).toHaveTextContent('còn phải thu 44.000.000 ₫')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes a receipt', async () => {
    const { onChanged } = renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Xoá lần nhận này' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText(/Xoá lần nhận 55.000.000 ₫ ngày 01\/06\/2026/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Xoá' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/loans-given/l-1/receipts/r-1', { method: 'DELETE' })
  })

  it('deletes the loan only after a confirmation', async () => {
    const { onChanged } = renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Xoá khoản cho vay' }))
    expect(fetchMock).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Xoá' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/loans-given/l-1', { method: 'DELETE' })
  })

  it('offers neither recording nor extending on a loan that is fully repaid', async () => {
    renderSection([an])
    await userEvent.click(screen.getByRole('button', { name: /An/ }))
    expect(screen.queryByRole('button', { name: 'Ghi nhận tiền nhận' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gia hạn' })).not.toBeInTheDocument()
  })
})

describe('LoansGivenSection — extending a late loan', () => {
  it('suggests interest on the principal still out and saves the longer term and new total', async () => {
    const { onChanged } = renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Gia hạn' }))
    const months = screen.getByLabelText('Gia hạn thêm (tháng)')
    await userEvent.clear(months)
    await userEvent.type(months, '3')
    // 50m still out × 10 % × 3/12 = 1.25m on top of 110m.
    expect(screen.getByText('Lãi thêm trên gốc còn lại 50.000.000 ₫')).toBeInTheDocument()
    expect(screen.getByText('+1.250.000 ₫')).toBeInTheDocument()
    expect(screen.getByLabelText('Tổng phải trả mới (₫)')).toHaveValue('111.250.000')
    expect(screen.getByText('Hạn mới 03/03/2027')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/loans-given/l-1')
    expect((init as RequestInit).method).toBe('PUT')
    expect(lastBody()).toEqual({
      borrower_name: 'Nam', note: 'Mua xe', principal_vnd: 100_000_000, annual_rate_pct: 10,
      term_months: 15, total_due_vnd: 111_250_000, lent_date: '2025-12-03',
    })
  })

  it('lets the owner type a different new total', async () => {
    renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Gia hạn' }))
    const total = screen.getByLabelText('Tổng phải trả mới (₫)')
    await userEvent.clear(total)
    await userEvent.type(total, '111000000')
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(lastBody()).toMatchObject({ term_months: 13, total_due_vnd: 111_000_000 })
  })
})

describe('LoansGivenSection — adding a loan', () => {
  it('works out the total from principal, rate and term, and creates the loan', async () => {
    const { onChanged } = renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    const dialog = screen.getByRole('dialog', { name: 'Thêm khoản cho vay' })

    expect(within(dialog).getByText(viMessages.loansGiven.cashNotTrackedLent)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Người vay'), 'Nam')
    await userEvent.type(within(dialog).getByLabelText('Số tiền cho vay (₫)'), '100000000')
    await userEvent.type(within(dialog).getByLabelText('Lãi suất (%/năm)'), '10')
    expect(within(dialog).getByLabelText('Tổng phải trả (₫)')).toHaveValue('110.000.000')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/loans-given')
    expect((init as RequestInit).method).toBe('POST')
    expect(lastBody()).toEqual({
      borrower_name: 'Nam', note: '', principal_vnd: 100_000_000, annual_rate_pct: 10,
      term_months: 12, total_due_vnd: 110_000_000, lent_date: todayIso(),
    })
  })

  it('keeps a total the owner typed, until they ask to recalculate', async () => {
    renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    const dialog = screen.getByRole('dialog', { name: 'Thêm khoản cho vay' })
    await userEvent.type(within(dialog).getByLabelText('Số tiền cho vay (₫)'), '100000000')
    await userEvent.type(within(dialog).getByLabelText('Lãi suất (%/năm)'), '10')
    const total = within(dialog).getByLabelText('Tổng phải trả (₫)')
    await userEvent.clear(total)
    await userEvent.type(total, '108000000')
    await userEvent.clear(within(dialog).getByLabelText('Kỳ hạn (tháng)'))
    await userEvent.type(within(dialog).getByLabelText('Kỳ hạn (tháng)'), '6')
    expect(total).toHaveValue('108.000.000')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tính lại' }))
    expect(total).toHaveValue('105.000.000')
  })

  it('warns above the 20 % cap but still lets the owner save', async () => {
    renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    const dialog = screen.getByRole('dialog', { name: 'Thêm khoản cho vay' })
    await userEvent.type(within(dialog).getByLabelText('Lãi suất (%/năm)'), '20')
    expect(within(dialog).queryByText(/Điều 468/)).not.toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Lãi suất (%/năm)'), ',5')
    expect(within(dialog).getByText(/Điều 468/)).toBeInTheDocument()
  })

  it('keeps save disabled until the form is complete', async () => {
    renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    expect(within(screen.getByRole('dialog', { name: 'Thêm khoản cho vay' })).getByRole('button', { name: 'Lưu' })).toBeDisabled()
  })

  it('edits a loan with its current terms, and explains a total below what was received', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'x', excess_vnd: 1_000_000 }) })
    renderSection([nam])
    await userEvent.click(screen.getByRole('button', { name: /Nam/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Sửa' }))
    const dialog = screen.getByRole('dialog', { name: 'Sửa khoản cho vay' })
    expect(within(dialog).getByLabelText('Người vay')).toHaveValue('Nam')
    expect(within(dialog).getByLabelText('Tổng phải trả (₫)')).toHaveValue('110.000.000')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Số tiền đã nhận vượt tổng phải trả mới 1.000.000 ₫.')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/loans-given/l-1')
    expect(lastBody()).toMatchObject({ borrower_name: 'Nam', note: 'Mua xe', lent_date: '2025-12-03' })
  })
})
