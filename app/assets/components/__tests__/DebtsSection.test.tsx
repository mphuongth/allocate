import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import DebtsSection from '../DebtsSection'
import type { DebtData } from '@/features/dashboard/contracts'
import { todayIso } from '@/lib/dates'
import viMessages from '../../../../messages/vi.json'

// The debts section on the dashboard: the list, the detail with its payment
// history, recording a payment, and adding / deleting a debt. Rendered with the
// real Vietnamese messages so the copy the user reads is what is asserted.

const phone: DebtData = {
  debtId: 'd-1', debtName: 'iPhone 16', kind: 'installment', lender: 'FE Credit',
  principal: 24_000_000, interestMethod: 'none', annualRatePct: 0, termMonths: 12,
  monthlyPayment: 2_000_000, firstDueDate: '2026-11-05',
  outstanding: 22_000_000, unpaidInterest: 0, principalPaid: 2_000_000, interestPaid: 0, paidCount: 1,
  nextDueDate: '2026-12-05', daysUntilDue: -3, status: 'overdue', progressPct: 8.33,
  payments: [{ paymentId: 'p-1', paidDate: '2026-11-05', amount: 2_000_000, interest: 0, principal: 2_000_000, balanceAfter: 22_000_000 }],
}

const car: DebtData = {
  ...phone, debtId: 'd-2', debtName: 'Vay mua xe', kind: 'loan', lender: null,
  interestMethod: 'reducing', annualRatePct: 9.5, outstanding: 0, status: 'paid_off',
  nextDueDate: null, daysUntilDue: null, progressPct: 100, payments: [],
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
  vi.stubGlobal('fetch', fetchMock)
})

function renderSection(debts: DebtData[], onChanged = vi.fn(), desktop = false) {
  render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      <DebtsSection debts={debts} onChanged={onChanged} desktop={desktop} />
    </NextIntlClientProvider>,
  )
  return { onChanged }
}

describe('DebtsSection — list', () => {
  it('invites adding a debt when there are none', () => {
    renderSection([])
    expect(screen.getByRole('heading', { name: 'Khoản nợ' })).toBeInTheDocument()
    expect(screen.getByText(/Chưa có khoản nợ nào/)).toBeInTheDocument()
  })

  it('shows each debt with what is still owed, its installment count and status', () => {
    renderSection([phone, car])
    const row = screen.getByRole('button', { name: /iPhone 16/ })
    expect(within(row).getByText('22.000.000 ₫')).toBeInTheDocument()
    expect(within(row).getByText('Kỳ 1/12')).toBeInTheDocument()
    expect(within(row).getByText('Quá hạn')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Vay mua xe/ })).getByText('Đã trả xong')).toBeInTheDocument()
  })

  it('totals what is still owed in the header', () => {
    renderSection([phone, car])
    expect(screen.getByTestId('debts-total')).toHaveTextContent('22.000.000 ₫')
  })
})

describe('DebtsSection — detail and payments', () => {
  it('opens a debt to its payment history, split into principal and interest', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    const dialog = screen.getByRole('dialog', { name: 'iPhone 16' })
    expect(within(dialog).getByText('05/11/2026')).toBeInTheDocument()
    expect(within(dialog).getByText('Gốc 2.000.000 ₫ · Lãi 0 ₫')).toBeInTheDocument()
  })

  it('records a payment of the agreed amount, dated today, and refreshes', async () => {
    const { onChanged } = renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả kỳ' }))
    expect(screen.getByLabelText('Số tiền (₫)')).toHaveValue('2.000.000')
    expect(screen.getByText(viMessages.debts.cashNotTracked)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/debts/d-1/payments')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ paid_date: todayIso(), amount_vnd: 2_000_000 })
  })

  it('shows the error and stays open when recording fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'paid_date cannot be in the future' }) })
    const { onChanged } = renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả kỳ' }))
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('paid_date cannot be in the future')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('explains a payment above what is owed in the user\'s words', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'The payment is 8000000 more than is owed.', excess_vnd: 8_000_000 }) })
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả kỳ' }))
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Số tiền vượt số còn nợ 8.000.000 ₫.')
  })

  it('shows what a payment will leave before it is recorded, and refuses one above what is owed', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ghi nhận trả kỳ' }))
    const preview = screen.getByTestId('payment-preview')
    for (const line of ['Tổng tiền trả2.000.000 ₫', 'gốc2.000.000 ₫', 'lãi0 ₫', 'Còn nợ trước đó22.000.000 ₫', 'Còn nợ sau đó20.000.000 ₫', 'Kỳ tới05/01/2027', 'theo dõi+2.000.000 ₫'])
      expect(preview).toHaveTextContent(line)
    expect(preview).toHaveTextContent(/là ước tính/)

    const amount = screen.getByLabelText('Số tiền (₫)')
    await userEvent.clear(amount); await userEvent.type(amount, '500000')
    expect(screen.getByTestId('payment-preview')).toHaveTextContent(/Ít hơn số tiền mỗi kỳ \(2\.000\.000 ₫\)/)
    await userEvent.clear(amount); await userEvent.type(amount, '22000000')
    expect(screen.getByTestId('payment-preview')).toHaveTextContent(/Kỳ tớiHết nợ.*phí trả trước hạn/)
    await userEvent.clear(amount); await userEvent.type(amount, '23000000')
    expect(screen.getByRole('alert')).toHaveTextContent('Vượt số còn nợ 1.000.000 ₫')
    expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeDisabled()
  })

  it('corrects a recorded payment in place', async () => {
    const { onChanged } = renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Sửa lần trả này' }))
    const amount = screen.getByLabelText('Số tiền (₫)')
    expect(amount).toHaveValue('2.000.000')
    await userEvent.clear(amount); await userEvent.type(amount, '3000000')
    expect(screen.getByTestId('payment-preview')).toHaveTextContent('Còn nợ sau khi sửa21.000.000 ₫')
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect([url, (init as RequestInit).method]).toEqual(['/api/v1/debts/d-1/payments/p-1', 'PATCH'])
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ paid_date: '2026-11-05', amount_vnd: 3_000_000 })
  })

  it('deletes a recorded payment', async () => {
    const { onChanged } = renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Xoá lần trả này' }))
    expect(fetchMock).not.toHaveBeenCalled()
    const ask = screen.getByTestId('payment-delete')
    expect(ask).toHaveTextContent('Còn nợ sau đó24.000.000 ₫')
    expect(ask).toHaveTextContent('Tài sản ròng đang theo dõi−2.000.000 ₫')
    await userEvent.click(within(ask).getByRole('button', { name: 'Xoá' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/debts/d-1/payments/p-1', { method: 'DELETE' })
  })

  it('deletes the debt only after a confirmation', async () => {
    const { onChanged } = renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Xoá khoản nợ' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText(/Không thể hoàn tác/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Xoá' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/debts/d-1', { method: 'DELETE' })
  })

  it('calls out interest that fell due and went unpaid, and only then', async () => {
    renderSection([{ ...car, debtId: 'd-3', debtName: 'Vay tiêu dùng', status: 'overdue', outstanding: 120_700_000, unpaidInterest: 700_000 }, phone])
    await userEvent.click(screen.getByRole('button', { name: /Vay tiêu dùng/ }))
    expect(within(screen.getByRole('dialog')).getByText('Lãi chưa trả')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText('700.000 ₫')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    expect(within(screen.getByRole('dialog')).queryByText('Lãi chưa trả')).not.toBeInTheDocument()
  })

  it('does not offer to record a payment on a debt that is paid off', async () => {
    renderSection([car])
    await userEvent.click(screen.getByRole('button', { name: /Vay mua xe/ }))
    expect(screen.queryByRole('button', { name: 'Ghi nhận trả kỳ' })).not.toBeInTheDocument()
  })
})

describe('DebtsSection — adding a debt', () => {
  it('suggests the monthly payment from the terms and creates the debt', async () => {
    const { onChanged } = renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    const dialog = screen.getByRole('dialog', { name: 'Thêm khoản nợ' })

    await userEvent.type(within(dialog).getByLabelText('Tên khoản nợ'), 'Vay mua xe')
    await userEvent.selectOptions(within(dialog).getByLabelText('Loại'), 'loan')
    await userEvent.type(within(dialog).getByLabelText('Số tiền gốc (₫)'), '120000000')
    await userEvent.selectOptions(within(dialog).getByLabelText('Cách tính lãi'), 'reducing')
    await userEvent.type(within(dialog).getByLabelText('Lãi suất (%/năm)'), '12')
    await userEvent.clear(within(dialog).getByLabelText('Kỳ hạn (tháng)'))
    await userEvent.type(within(dialog).getByLabelText('Kỳ hạn (tháng)'), '12')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gợi ý' }))
    expect(within(dialog).getByLabelText('Trả mỗi tháng (₫)')).toHaveValue('10.661.855')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/debts')
    expect((init as RequestInit).method).toBe('POST')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      debt_name: 'Vay mua xe', kind: 'loan', lender: '', principal_vnd: 120_000_000,
      interest_method: 'reducing', annual_rate_pct: 12, term_months: 12,
      monthly_payment_vnd: 10_661_855, first_due_date: todayIso(),
    })
  })

  it('hides the rate for a 0 % debt and keeps save disabled until the form is complete', async () => {
    renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    const dialog = screen.getByRole('dialog', { name: 'Thêm khoản nợ' })
    expect(within(dialog).queryByLabelText('Lãi suất (%/năm)')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Lưu' })).toBeDisabled()
  })

  it('explains new terms that the recorded payments already overpay', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'x', excess_vnd: 1_000_000 }) })
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Sửa' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Sửa khoản nợ' })).getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Các lần đã trả vượt điều khoản mới 1.000.000 ₫.')
  })

  it('edits a debt with its current terms filled in', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Sửa' }))
    const dialog = screen.getByRole('dialog', { name: 'Sửa khoản nợ' })
    expect(within(dialog).getByLabelText('Tên khoản nợ')).toHaveValue('iPhone 16')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/debts/d-1')
    expect((init as RequestInit).method).toBe('PUT')
    expect(JSON.parse((init as RequestInit).body as string)).toMatchObject({ debt_name: 'iPhone 16', lender: 'FE Credit', first_due_date: '2026-11-05' })
  })
})

// The debt dialogs follow the rest of the dashboard's dialogs: a centred modal
// on desktop, a bottom sheet with a drag handle on a phone, an X icon close
// with a 44px touch target, and amounts that never break across lines.
describe('DebtsSection — dialog chrome matches the other dashboard dialogs', () => {
  const overlayOf = () => screen.getByRole('dialog').parentElement as HTMLElement

  it('opens the detail as a bottom sheet with a drag handle on mobile', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    expect(screen.getByTestId('debt-sheet-handle')).toBeInTheDocument()
    expect(overlayOf()).toHaveStyle({ alignItems: 'flex-end' })
    expect(screen.getByRole('dialog')).toHaveStyle({ borderTopLeftRadius: '20px', borderTopRightRadius: '20px' })
  })

  it('opens the add form as a bottom sheet on mobile too', async () => {
    renderSection([])
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    expect(screen.getByRole('dialog', { name: 'Thêm khoản nợ' })).toBeInTheDocument()
    expect(screen.getByTestId('debt-sheet-handle')).toBeInTheDocument()
  })

  it('keeps the centred modal, with no drag handle, on desktop', async () => {
    renderSection([phone], vi.fn(), true)
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    expect(screen.queryByTestId('debt-sheet-handle')).toBeNull()
    expect(overlayOf()).toHaveStyle({ alignItems: 'center' })
    expect(screen.getByRole('dialog').style.borderRadius).toBe('16px')
  })

  it('closes with an icon button that has a 44px touch target, not a "×" glyph', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    const close = screen.getByRole('button', { name: 'Đóng' })
    expect(close).toHaveStyle({ minWidth: '44px', minHeight: '44px' })
    expect(close.querySelector('svg')).not.toBeNull()
    expect(close).not.toHaveTextContent('×')
  })

  it('gives the delete-payment button a 44px touch target', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    expect(screen.getByRole('button', { name: 'Xoá lần trả này' })).toHaveStyle({ minWidth: '44px', minHeight: '44px' })
  })

  it('keeps each amount in the summary on one line so ₫ never drops under the number', async () => {
    renderSection([phone])
    await userEvent.click(screen.getByRole('button', { name: /iPhone 16/ }))
    const dialog = screen.getByRole('dialog')
    // Gốc đã trả, Lãi đã trả, Mỗi tháng.
    for (const value of within(dialog).getAllByTestId('debt-stat-value')) {
      expect(value).toHaveStyle({ whiteSpace: 'nowrap' })
    }
    expect(within(dialog).getAllByTestId('debt-stat-value')).toHaveLength(3)
  })
})
