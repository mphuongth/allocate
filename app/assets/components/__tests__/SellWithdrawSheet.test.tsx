import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { SellWithdrawSheet } from '../SellWithdrawSheet'
import type { SellItem } from '@/features/dashboard/contracts'
import viMessages from '../../../../messages/vi.json'
import enMessages from '../../../../messages/en.json'

let mockLocale: 'vi' | 'en' = 'vi'
vi.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: (ns: string) => (key: string, values: Record<string, string> = {}) => {
    const table = (mockLocale === 'vi' ? viMessages : enMessages) as unknown as Record<string, Record<string, string>>
    return (table[ns]?.[key] ?? `${ns}.${key}`).replace(/\{(\w+)\}/g, (_, k) => String(values[k]))
  },
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const fetchMock = vi.fn()
const answer = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) })

beforeEach(() => {
  mockLocale = 'vi'
  document.body.style.overflow = ''
  toast.success.mockClear()
  fetchMock.mockReset().mockImplementation(() => answer({ transaction_id: 'new-1' }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.useRealTimers())

const show = (item: SellItem, props: Partial<React.ComponentProps<typeof SellWithdrawSheet>> = {}) =>
  render(<SellWithdrawSheet item={item} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} {...props} />)
const value = (id: string) => (screen.getByTestId(id) as HTMLInputElement).value
const type = (id: string, v: string) => fireEvent.change(screen.getByTestId(id), { target: { value: v } })
const click = (id: string) => fireEvent.click(screen.getByTestId(id))
const save = () => click('sell-confirm-btn')
const details = () => { click('trade-summary-toggle'); return screen.getByTestId('trade-summary-rows') }
const blocked = () => screen.getByTestId('sell-confirm-btn').getAttribute('aria-disabled') === 'true'
const posted = async () => {
  await waitFor(() => expect(fetchMock.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(true))
  const call = fetchMock.mock.calls.find((c) => c[1]?.method === 'POST')!
  return { url: call[0] as string, body: JSON.parse(call[1].body) }
}

const vesaf: SellItem = {
  type: 'fund', name: 'VinaCapital VESAF', fundCode: 'VESAF', source: 'Mua nhà', fundId: 'f1',
  currentValue: 55_572_920, units: 1778.9, navPerUnit: 31_240, costBasis: 50_000_000, purchasePrice: 28_107, navUpdatedAt: '2026-06-10T03:00:00Z',
}
const book: SellItem = { type: 'bank', name: 'PVcombank', currentValue: 20_385_398, interestRate: 5.5, transactionId: 't1', purchasePrice: 20_239_452 }
const gold: SellItem = { type: 'gold', name: 'PNJ', currentValue: 50_000_000, units: 5, navPerUnit: 10_000_000, transactionId: 'g1', purchasePrice: 45_000_000 }

describe('selling a fund', () => {
  it('names what is sold, its goal and how much of it is there', () => {
    show(vesaf)
    expect(screen.getByRole('dialog', { name: 'Ghi nhận bán quỹ' })).toBeInTheDocument()
    const card = screen.getByTestId('sell-item')
    for (const text of ['VESAF — VinaCapital VESAF', 'Mua nhà', '1.778,90 CCQ', '55.572.920']) expect(card).toHaveTextContent(text)
    expect(screen.getByTestId('sell-confirm-btn')).toHaveTextContent('Lưu giao dịch bán')
  })

  it('10tr before 0.1% tax and no fee brings in 9.990.000', async () => {
    show(vesaf)
    type('sell-amount-input', '10000000')
    expect(value('sell-tax-input')).toBe('10.000')
    expect(screen.getByTestId('trade-summary-value')).toHaveTextContent('9.990.000')
    save()
    expect((await posted()).body).toMatchObject({ amount_vnd: 9_990_000, tax_vnd: 10_000, fee_vnd: 0, units_withdrawn: 320.1, unit_price: 31_240, units_estimated: true })
  })

  it('keeps the units chosen when the NAV, the fee or the tax change', async () => {
    show(vesaf)
    type('sell-units-input', '100')
    expect(value('sell-amount-input')).toBe('3.124.000')
    type('sell-nav-input', '32000')
    type('sell-fee-input', '5000')
    type('sell-tax-input', '3000')
    expect(value('sell-units-input')).toBe('100')
    expect(value('sell-amount-input')).toBe('3.200.000')
    expect(screen.getByTestId('trade-summary-value')).toHaveTextContent('3.192.000')
    const rows = details()
    expect(rows).toHaveTextContent('Giá vốn phần đã bán2.810.726')
    expect(rows).toHaveTextContent('+381.274')
    // What stays is worth its valuation NAV, not the sale's.
    expect(rows).toHaveTextContent('Giá trị còn lại (theo NAV định giá)52.448.836')
    save()
    expect((await posted()).body).toMatchObject({ units_withdrawn: 100, unit_price: 32_000, fee_vnd: 5000, tax_vnd: 3000, amount_vnd: 3_192_000, units_estimated: false })
  })

  it('calls the figures an estimate until the matched NAV is in', () => {
    show(vesaf)
    type('sell-units-input', '100')
    expect(screen.getByText(/NAV tham chiếu, Cairn ghi nhận 10\/06\/2026/)).toBeInTheDocument()
    expect(screen.getByTestId('trade-summary')).toHaveTextContent('tạm tính')
    // The very same figure can be the matched one: saying so is enough.
    click('sell-nav-input-confirmed')
    expect(screen.getByTestId('trade-summary')).not.toHaveTextContent('tạm tính')
  })

  it('an emptied tax means none, and the 0.1% can be put back', () => {
    show(vesaf)
    type('sell-units-input', '100')
    type('sell-tax-input', '')
    expect(screen.getByTestId('trade-summary-value')).toHaveTextContent('3.124.000')
    click('sell-tax-auto')
    expect(value('sell-tax-input')).toBe('3.124')
  })

  it('a field being emptied stays empty until left', () => {
    show(vesaf)
    type('sell-nav-input', '')
    expect(value('sell-nav-input')).toBe('')
    fireEvent.blur(screen.getByTestId('sell-nav-input'))
    expect(value('sell-nav-input')).toBe('31.240')
  })

  it('sells a share, or all without a remainder after asking once more', async () => {
    const dcds: SellItem = { ...vesaf, units: 517.331, currentValue: 44_644_087.556573965, navPerUnit: 44_644_087.556573965 / 517.331, costBasis: 44_187_928 }
    const onClose = vi.fn()
    show(dcds, { onClose })
    click('sell-share-50')
    expect(value('sell-units-input')).toBe('258,66')
    click('sell-all-btn')
    expect(value('sell-amount-input')).toBe('44.644.088')
    save()
    const ask = screen.getByRole('alertdialog')
    expect(ask).toHaveTextContent('Bán hết VinaCapital VESAF · Mua nhà?')
    expect(fetchMock).not.toHaveBeenCalled()
    // Going back is not saving, and neither is changing the form.
    fireEvent.click(within(ask).getByText('Xem lại'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    save()
    save()
    expect((await posted()).body).toMatchObject({ amount_vnd: 44_599_444, units_withdrawn: 517.331, principal_withdrawn: 44_187_928 })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('refuses more than is held, at the field and at once', () => {
    show(vesaf)
    type('sell-units-input', '1780')
    expect(screen.getByTestId('field-error-sellUnits')).toHaveTextContent('Tối đa 1.778,90 CCQ')
    // There is no such sale, so nothing is said of what it would bring.
    expect(screen.queryByTestId('trade-summary')).toBeNull()
    expect(blocked()).toBe(true)
    save()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByTestId('sell-units-input')).toHaveFocus()
  })

  it('says what is missing, and points at it when pressed', () => {
    show(vesaf)
    expect(screen.getByTestId('trade-missing')).toHaveTextContent('Vui lòng nhập số CCQ.')
    expect(screen.queryByTestId('field-error-sellUnits')).toBeNull()
    save()
    expect(screen.getByTestId('field-error-sellUnits')).toBeInTheDocument()
  })

  it('costs that eat the whole sale are refused', () => {
    show(vesaf)
    type('sell-units-input', '1')
    type('sell-fee-input', '50000')
    expect(screen.getByTestId('field-error-fee')).toBeInTheDocument()
  })
})

describe('withdrawing a deposit', () => {
  it('takes principal and interest apart, as the bank paid them (#578)', async () => {
    show(book)
    type('sell-amount-input', '4365100')
    type('sell-received-input', '4366416')
    expect(value('sell-interest-input')).toBe('1.316')
    expect(screen.getByTestId('trade-summary')).toHaveTextContent('Gốc 4.365.100')
    details()
    const row = (id: string) => screen.getByTestId(id)
    expect(row('sell-bank-principal')).toHaveTextContent('4.365.100')
    expect(row('sell-bank-gain')).toHaveTextContent('+1.316')
    expect(row('sell-bank-remaining')).toHaveTextContent('15.874.352')
    save()
    expect((await posted()).body).toMatchObject({ asset_type: 'bank', parent_transaction_id: 't1', principal_withdrawn: 4_365_100, amount_vnd: 4_366_416 })
  })

  it('offers the projected interest and never fills it in by itself', async () => {
    show(book)
    click('sell-all-btn')
    expect(value('sell-amount-input')).toBe('20.239.452')
    expect(value('sell-interest-input')).toBe('')
    save()
    expect(screen.getByTestId('field-error-interest')).toBeInTheDocument()
    expect(screen.getByTestId('sell-interest-projected')).toHaveTextContent('145.946')
    click('sell-interest-use')
    expect(value('sell-received-input')).toBe('20.385.398')
    save()
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Rút hết PVcombank?')
    save()
    expect((await posted()).body).toMatchObject({ amount_vnd: 20_385_398, principal_withdrawn: 20_239_452 })
  })

  it('no interest is an answer, and the bank may even take some back', () => {
    show(book)
    type('sell-amount-input', '1000000')
    type('sell-interest-input', '0')
    expect(blocked()).toBe(false)
    type('sell-received-input', '990000')
    expect(value('sell-interest-input')).toBe('-10.000')
    expect(blocked()).toBe(false)
  })

  it('caps the withdrawal at the principal, not at the value', () => {
    show(book)
    type('sell-amount-input', '20300000')
    expect(screen.getByTestId('field-error-sellAmount')).toHaveTextContent('20.239.452')
    expect(blocked()).toBe(true)
  })

  it('warns of an early withdrawal only when it is one', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T03:00:00Z') })
    const { unmount } = show({ ...book, expiryDate: '2026-12-01' })
    expect(screen.getByTestId('sell-bank-warning')).toHaveTextContent('01/12/2026')
    unmount()
    show({ ...book, expiryDate: '2026-06-01' })
    expect(screen.queryByTestId('sell-bank-warning')).toBeNull()
  })

  it('opens on the payout the maturity sheet was told (#705), else blank', () => {
    const vikki = { ...book, currentValue: 54_890_294, purchasePrice: 52_400_000 }
    const { unmount } = show(vikki, { receivedPrefill: 54_500_000 })
    expect([value('sell-amount-input'), value('sell-received-input')]).toEqual(['52.400.000', '54.500.000'])
    unmount()
    show(vikki)
    expect([value('sell-amount-input'), value('sell-received-input')]).toEqual(['', ''])
  })

  it('a book is closed through its own route, and cannot be moved straight on', async () => {
    show({ ...book, depositGroupId: 't1' })
    expect(screen.getByTestId('sale-destIn')).toBeDisabled()
    expect(screen.queryByTestId('note-open')).toBeNull()
    type('sell-amount-input', '5000000')
    type('sell-interest-input', '0')
    save()
    expect(await posted()).toMatchObject({ url: '/api/v1/investment-transactions/t1/withdraw-book', body: { withdraw_principal: 5_000_000, total_received: 5_000_000 } })
  })

  it.each([['vi', '6%/năm'], ['en', '6%/yr']] as const)('writes the rate in the language (%s, #834)', (locale, text) => {
    mockLocale = locale
    show({ ...book, interestRate: 6 })
    expect(screen.getByTestId('sell-item')).toHaveTextContent(text)
  })
})

describe('selling gold', () => {
  it('one chỉ of five leaves exactly four, at the price it was sold for', async () => {
    show(gold)
    expect(value('sell-gold-price-input')).toBe('10.000.000')
    type('sell-gold-qty-input', '1')
    type('sell-gold-price-input', '10500000')
    expect(screen.getByTestId('trade-summary')).toHaveTextContent('Lãi/lỗ +1.500.000')
    expect(screen.getByTestId('trade-summary')).toHaveTextContent('Còn 4 chỉ')
    save()
    expect((await posted()).body).toMatchObject({ asset_type: 'gold', parent_transaction_id: 'g1', units_withdrawn: 1, unit_price: 10_500_000, amount_vnd: 10_500_000, principal_withdrawn: 9_000_000 })
  })

  it('in lượng the total stays and chỉ is what is saved', async () => {
    show(gold)
    type('sell-gold-qty-input', '2')
    fireEvent.click(screen.getByRole('button', { name: viMessages.addTx.unitLuong }))
    expect([value('sell-gold-qty-input'), value('sell-gold-price-input')]).toEqual(['0,2', '100.000.000'])
    expect(screen.getByTestId('trade-summary-value')).toHaveTextContent('20.000.000')
    save()
    expect((await posted()).body).toMatchObject({ units_withdrawn: 2, unit_price: 10_000_000 })
  })

  it('a price that arrives late fills in, unless one was typed', () => {
    const { rerender } = show({ ...gold, navPerUnit: undefined })
    const again = (navPerUnit: number) => rerender(<SellWithdrawSheet item={{ ...gold, navPerUnit }} open context="unallocated" onClose={vi.fn()} onSuccess={vi.fn()} />)
    again(9_000_000)
    expect(value('sell-gold-price-input')).toBe('9.000.000')
    type('sell-gold-price-input', '9500000')
    again(9_100_000)
    expect(value('sell-gold-price-input')).toBe('9.500.000')
  })
})

describe('where the money goes', () => {
  const lists = (url: string) => url === '/api/funds' ? { funds: [{ id: 'f1', name: 'VESAF', code: 'VESAF', nav: 31_240, fund_type: 'equity' }, { id: 'f2', name: 'Quỹ trái phiếu TCBF', code: 'TCBF', nav: 20_000, fund_type: 'bond' }, { id: 'f3', name: 'E1VFVN30', code: 'E1VFVN30', nav: 25_300, fund_type: 'etf' }] }
    : url === '/api/v1/savings-goals' ? { goals: [{ goal_id: 'g1', goal_name: 'Mua nhà' }] }
      : url === '/api/v1/banks' ? [{ code: 'VCB', name: 'Vietcombank' }] : { transaction_id: 'w1', purchase_id: 'p1' }
  beforeEach(() => { fetchMock.mockImplementation((url: string) => answer(lists(url))) })
  const sell100 = async (goalId = 'g1') => {
    show(vesaf, { context: 'goal', goalId, goalProgressValue: 10_000_000, goalTargetAmount: 100_000_000 })
    type('sell-units-input', '100')
    click('sale-destIn')
    fireEvent.click(await screen.findByRole('button', { name: 'Quỹ' }))
  }

  it('leaves the portfolio unless said otherwise, and says so (#818)', () => {
    show(vesaf)
    expect(screen.getByTestId('sale-destOut')).toBeChecked()
    expect(screen.getByText(viMessages.addTx.cashNotTracked)).toBeInTheDocument()
    const says = (copy: string, ...parts: RegExp[]) => parts.forEach((p) => expect(copy).toMatch(p))
    says(viMessages.addTx.cashNotTracked, /không theo dõi tiền mặt/, /tài sản ròng sẽ giảm/)
    says(enMessages.addTx.cashNotTracked, /doesn't track cash/, /net worth will go down/)
    says(viMessages.debts.cashNotTracked, /không theo dõi tiền mặt/, /tài sản ròng sẽ tăng/)
    says(enMessages.debts.cashNotTracked, /doesn't track cash/, /net worth will go up/)
    says(viMessages.loansGiven.cashNotTrackedLent, /tài sản ròng sẽ tăng/)
    says(enMessages.loansGiven.cashNotTrackedLent, /net worth will go up/)
    says(viMessages.loansGiven.cashNotTrackedReceived, /tài sản ròng sẽ giảm/)
    says(enMessages.loansGiven.cashNotTrackedReceived, /net worth will go down/)
  })

  it('another fund needs its NAV and units before the move can be saved', async () => {
    await sell100()
    await screen.findAllByTestId('dest-fund-option')
    // Not the fund the money comes from.
    expect(screen.getAllByTestId('dest-fund-option').map((o) => o.textContent)).toEqual([expect.stringContaining('TCBF'), expect.stringContaining('E1VFVN30')])
    fireEvent.change(screen.getByTestId('dest-fund-search'), { target: { value: 'trai phieu' } })
    fireEvent.click(screen.getByTestId('dest-fund-option'))
    expect(value('dest-amount-input')).toBe('3.120.876')
    expect(value('dest-nav-input')).toBe('')
    save()
    expect(screen.getByTestId('field-error-nav')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false)

    type('dest-nav-input', '20000')
    expect(value('dest-units-input')).toBe('156,04')
    // Not capital taken out, so it is not asked whether it counts.
    expect(screen.queryByTestId('affects-progress-control')).toBeNull()
    save()
    expect((await posted()).body).toMatchObject({
      amount_vnd: 3_120_876, affects_progress: true,
      move_into: { asset_type: 'fund', fund_id: 'f2', goal_id: 'g1', amount_vnd: 3_120_876, units: 156.04, unit_price: 20_000 },
    })
  })

  it('part of it may go in; more than was received may not', async () => {
    await sell100()
    fireEvent.click((await screen.findAllByTestId('dest-fund-option'))[1])
    type('dest-nav-input', '25300')
    // A listed ETF is bought in whole units.
    expect(value('dest-units-input')).toBe('123')
    type('dest-amount-input', '3000000')
    expect(screen.getByTestId('dest-left')).toHaveTextContent('120.876')
    type('dest-amount-input', '4000000')
    expect(screen.getByTestId('field-error-amount')).toHaveTextContent(viMessages.addTx.moreThanReceived)
  })

  it('into gold: brand and kind are asked apart', async () => {
    show({ ...gold, units: 5 })
    type('sell-gold-qty-input', '2')
    click('sale-destIn')
    const box = within(await screen.findByTestId('move-into'))
    fireEvent.click(box.getByRole('button', { name: 'Vàng' }))
    fireEvent.click(box.getByRole('button', { name: 'SJC' }))
    type('dest-gold-qty-input', '1')
    type('dest-gold-price-input', '12000000')
    save()
    expect(screen.getByTestId('field-error-goldKind')).toBeInTheDocument()
    fireEvent.click(box.getByRole('button', { name: 'Vàng nhẫn' }))
    save()
    expect((await posted()).body.move_into).toMatchObject({ asset_type: 'gold', notes: 'SJC', gold_kind: 'ring', units: 1, unit_price: 12_000_000, amount_vnd: 12_000_000, goal_id: null })
  })

  it('into a term deposit', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T03:00:00Z') })
    show(vesaf)
    type('sell-units-input', '100')
    click('sale-destIn')
    const box = within(await screen.findByTestId('move-into'))
    fireEvent.click(box.getByRole('button', { name: 'Ngân hàng' }))
    await box.findByRole('option', { name: 'Vietcombank' })
    type('dest-bank-select', 'VCB')
    type('dest-rate-input', '5,5')
    fireEvent.change(box.getByLabelText(viMessages.addTx.maturity), { target: { value: '2026-12-15' } })
    save()
    expect((await posted()).body.move_into).toMatchObject({ asset_type: 'bank', bank_code: 'VCB', notes: 'Vietcombank', interest_rate: 5.5, expiry_date: '2026-12-15', amount_vnd: 3_120_876 })
  })

  it('undoing a move deletes the purchase, which takes the sale along', async () => {
    await sell100()
    fireEvent.click((await screen.findAllByTestId('dest-fund-option'))[0])
    type('dest-nav-input', '20000')
    save()
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    await toast.success.mock.calls[0][1].action.onClick()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/investment-transactions/p1', { method: 'DELETE' })
  })
})

describe('saving', () => {
  it('closes, tells the page and offers the way back', async () => {
    const onClose = vi.fn(), onSuccess = vi.fn()
    show(vesaf, { onClose, onSuccess })
    type('sell-units-input', '100')
    save()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Đã lưu giao dịch', expect.anything()))
    expect([onClose.mock.calls.length, onSuccess.mock.calls.length]).toEqual([1, 1])
    await toast.success.mock.calls[0][1].action.onClick()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/investment-transactions/new-1', { method: 'DELETE' })
    expect(toast.success).toHaveBeenLastCalledWith('Đã hoàn tác giao dịch')
    expect(onSuccess).toHaveBeenCalledTimes(2)
  })

  it('on a wide screen the message keeps off the add button', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    show(vesaf)
    type('sell-units-input', '100')
    save()
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(toast.success.mock.calls[0][1].position).toBe('bottom-right')
    vi.stubGlobal('matchMedia', undefined)
  })

  it('files the sale under its goal, or under none (#261)', async () => {
    const { unmount } = show(vesaf, { context: 'goal', goalId: 'goal-1' })
    type('sell-units-input', '100')
    save()
    expect((await posted()).body.goal_id).toBe('goal-1')
    unmount()
    fetchMock.mockClear()
    show(vesaf)
    type('sell-units-input', '100')
    save()
    expect((await posted()).body.goal_id).toBeNull()
  })

  it('takes the day and the note, but not a day still to come', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T03:00:00Z') })
    show(vesaf)
    type('sell-units-input', '100')
    const day = screen.getByLabelText(viMessages.addTx.date)
    expect(day).toHaveValue('2026-06-15')
    fireEvent.change(day, { target: { value: '2026-06-16' } })
    expect(screen.getByTestId('field-error-date')).toBeInTheDocument()
    fireEvent.change(day, { target: { value: '2026-06-12' } })
    click('note-open')
    fireEvent.change(screen.getByLabelText(viMessages.addTx.note), { target: { value: 'Chốt lời' } })
    save()
    expect((await posted()).body).toMatchObject({ investment_date: '2026-06-12', notes: 'Chốt lời' })
  })

  it('a refusal stays on screen in words', async () => {
    fetchMock.mockImplementation(() => answer({}, false))
    show(vesaf)
    type('sell-units-input', '100')
    save()
    expect(await screen.findByTestId('form-error')).toHaveTextContent(viMessages.common.error)
    fetchMock.mockImplementation(() => answer({ code: 'transfer_refused', error: 'x' }, false))
    save()
    await waitFor(() => expect(screen.getByTestId('form-error')).toHaveTextContent(viMessages.addTx.transferRefused))
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')))
    save()
    await waitFor(() => expect(screen.getByTestId('form-error')).toHaveTextContent(viMessages.common.error))
  })
})

// The preview subtracts what the goal really loses: the principal plus the
// interest it was valued with, whatever the bank paid out.
describe('counting toward the goal', () => {
  const deposit: SellItem = { type: 'bank', name: 'PVcombank', currentValue: 24_000_000, interestRate: 6, transactionId: 't1', purchasePrice: 20_000_000 }
  const goal = { context: 'goal' as const, goalId: 'g1', goalProgressValue: 24_000_000, goalTargetAmount: 24_000_000 }

  it('previews the value released, not the payout', () => {
    show(deposit, goal)
    type('sell-amount-input', '10000000')
    type('sell-interest-input', '0')
    expect(screen.getByTestId('affects-progress-control')).toHaveTextContent('50%')
  })

  it('can be turned off; outside a goal it is not asked', async () => {
    const { unmount } = show(deposit, goal)
    click('affects-progress-switch')
    type('sell-amount-input', '10000000')
    type('sell-interest-input', '0')
    save()
    expect((await posted()).body.affects_progress).toBe(false)
    unmount()
    show(deposit)
    expect(screen.queryByTestId('affects-progress-control')).toBeNull()
  })
})

describe('the sheet itself', () => {
  it('docks to the bottom on a phone and centres on a desktop, clear of the header (#248, #256)', () => {
    const { unmount } = show(vesaf)
    expect(screen.getByTestId('sell-sheet').style.alignItems).toBe('flex-end')
    unmount()
    show(vesaf, { desktop: true })
    expect(screen.getByTestId('sell-sheet').style.alignItems).toBe('center')
    expect(screen.getByTestId('sell-body').style.paddingTop).toBe('16px')
  })

  it('fields are 16px, so iOS does not zoom (#265), and the footer is outside the scroll', () => {
    show(vesaf)
    for (const id of ['sell-amount-input', 'sell-units-input', 'sell-nav-input']) expect(parseFloat(getComputedStyle(screen.getByTestId(id)).fontSize)).toBeGreaterThanOrEqual(16)
    expect(screen.getByTestId('sell-body')).not.toContainElement(screen.getByTestId('sell-footer'))
  })

  it('fund-unit-one-name (#860)', () => {
    show({ ...vesaf, name: 'DCDS', fundCode: null })
    expect(document.body.textContent).not.toMatch(/phần đơn vị|\bđơn vị quỹ/i)
    expect(screen.getByTestId('sell-item')).toHaveTextContent('CCQ')
    const { addTx, transactions, goals, terms, ...rest } = viMessages
    for (const label of [addTx.sellUnits, addTx.unitsReceived, transactions.unitsFund, transactions.unitsDefault, goals.unitsShort, goals.unitsDefaultLabel, goals.unitsToSellFund, terms.ccq,
      rest.dashboard.unitsHeld, rest.funds.colPricePerUnit, rest.planning.unitsLabel]) expect(label).toContain('CCQ')
  })
})

describe('the units of a fund (2 decimals)', () => {
  const held = (units: number): SellItem => ({ ...vesaf, units, currentValue: Math.round(units * 31_240) })

  it('leaves 329,04 after 500,12 of 829,16, and 0,00 after all of it', async () => {
    show(held(829.16))
    type('sell-units-input', '500,12')
    expect(details()).toHaveTextContent('Còn lại329,04 CCQ')
    click('sell-all-btn')
    expect(value('sell-units-input')).toBe('829,16')
    expect(screen.getByTestId('trade-summary-rows')).toHaveTextContent('Còn lại0,00 CCQ')
    expect(screen.queryByTestId('units-check')).toBeNull()
    save()
    save()
    expect((await posted()).body.units_withdrawn).toBe(829.16)
  })

  it('sells an older, finer balance to its last digit and asks to check it', async () => {
    show(held(995.7266))
    expect(screen.getByTestId('sell-item')).toHaveTextContent('995,7266 CCQ')
    expect(screen.getByTestId('units-check')).toHaveTextContent('Cần đối chiếu')
    click('sell-share-50')
    expect(value('sell-units-input')).toBe('497,86')
    click('sell-all-btn')
    expect(value('sell-units-input')).toBe('995,7266')
    save()
    save()
    expect((await posted()).body.units_withdrawn).toBe(995.7266)
  })

  it('leaves NAV, fee and tax as they are', async () => {
    show(held(829.16))
    type('sell-units-input', '500,12')
    type('sell-nav-input', '31240,4567')
    type('sell-fee-input', '12345')
    save()
    const gross = Math.round(500.12 * 31_240.4567)
    const tax = Math.round(gross * 0.001)
    expect((await posted()).body).toMatchObject({ unit_price: 31_240.4567, fee_vnd: 12_345, tax_vnd: tax, amount_vnd: gross - 12_345 - tax })
  })
})
