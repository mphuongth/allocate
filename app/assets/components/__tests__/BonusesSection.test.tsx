import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import user from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import BonusesSection from '../BonusesSection'
import { useBonusFunding } from '../BonusFunding'
import viMessages from '../../../../messages/vi.json'
import type { DebtData } from '@/features/dashboard/contracts'
import type { Bonus, BonusData, BonusUse } from '@/lib/bonuses'
import { withNet, type TaxSettlement } from '@/lib/taxSettlements'

// Bonus money beside the assets: what came in, what it was used for, and the tax
// settled through a salary, which is neither.

const toasts = vi.hoisted(() => [] as string[])
vi.mock('sonner', () => ({ toast: { success: (m: string) => toasts.push(m), error: (m: string) => toasts.push(m) } }))
const bust = vi.hoisted(() => vi.fn())
vi.mock('@/features/planning/planCache', async (original) => ({ ...(await original<object>()), bustPlanCaches: bust }))

const M = 1_000_000
type Loaded = BonusData & { settlements: TaxSettlement[] }
const bonus = (id: string, name: string, receivedDate: string, millions: number, more: Partial<Bonus> = {}): Bonus => ({ id, name, receivedDate, amount: millions * M, note: null, year: Number(receivedDate.slice(0, 4)), taxDone: true, inYearTotal: false, net: millions * M, ...more })
const own = (id: string, millions: number, date = '2027-03-01', label = 'Du lịch'): BonusUse => ({ id, date, amount: millions * M, category: 'spending', label, note: null, source: null })
const linked = (id: string, millions: number, paid = millions): BonusUse => ({ id, date: '2027-03-02', amount: millions * M, category: 'savings', label: null, note: null, source: { kind: 'transaction', id: 'tx-1', debtId: null, name: 'Vietcombank', amount: paid * M } })
const settlement = (id: string, millions: number, more: Partial<TaxSettlement> = {}): TaxSettlement => ({ id, taxYear: 2026, kind: 'deduction', amount: millions * M, payYm: '2027-03', incomeStatus: 'adjusted', bonusId: null, note: null, ...more })
const none: Loaded = { bonuses: [], yearTotals: [], tracking: null, uses: [], settlements: [] }
const tet = bonus('b-1', 'Thưởng Tết', '2027-01-20', 100)
const tracked: Loaded = { ...none, bonuses: [tet], tracking: { startYear: 2027, opening: 0 } }
const debt: DebtData = {
  debtId: 'd-1', debtName: 'Vay mua xe', kind: 'loan', lender: null, principal: 100 * M, interestMethod: 'none', annualRatePct: 0, termMonths: 10, monthlyPayment: 10 * M, firstDueDate: '2027-06-05',
  outstanding: 90 * M, unpaidInterest: 0, principalPaid: 10 * M, interestPaid: 0, paidCount: 1, nextDueDate: '2027-07-05', daysUntilDue: 5, status: 'on_track', progressPct: 10,
  payments: [{ paymentId: 'p-1', paidDate: '2027-06-05', amount: 10 * M, interest: 0, principal: 10 * M, balanceAfter: 90 * M }],
}

let stored: Loaded
let plans: Record<string, { salary_vnd: number; tax_settlements?: TaxSettlement[] }>
let sources: object[]
let answer: { status: number; code?: string }
/** What the next read of the list waits for, and whether the service worker answers it from its copy. */
let reading: Promise<void> | null
let copied: boolean
let sent: { url: string; method: string; body: Record<string, unknown> | null }[]
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-06-30T12:00:00+07:00') })
  plans = {}; sources = []; sent = []; answer = { status: 200 }; reading = null; copied = false; toasts.length = 0; bust.mockClear(); changed.mockClear(); incomeChanged.mockClear()
  const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers(copied ? { 'sw-cached-at': '1' } : {}), json: async () => body })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { sent.push({ url, method: init.method, body: init.body ? JSON.parse(init.body as string) : null }); return reply({ code: answer.code }, answer.status) }
    if (url === '/api/v1/bonuses') await reading
    if (url === '/api/v1/bonuses') return answer.status === 500 ? reply(null, 500) : reply({ ...stored, bonuses: withNet(stored.bonuses, stored.settlements, '2027-06-30') })
    if (url === '/api/v1/bonuses/uses') return reply({ sources })
    const month = url.match(/monthly-plans\?month=(\d+)&year=(\d+)/)
    if (month) { const plan = plans[`${month[2]}-${month[1].padStart(2, '0')}`]; return reply(plan ?? null, plan ? 200 : 404) }
    return reply([])
  }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const words = (e: HTMLElement) => e.textContent!.replace(/\s+/g, ' ')
const section = () => screen.getByTestId('bonuses-section')
const dialog = () => screen.getAllByRole('dialog').at(-1)!
const press = (name: string | RegExp, within_: HTMLElement = dialog()) => user.click(within(within_).getByRole('button', { name }))
const fill = async (label: string | RegExp, value: string) => { const f = within(dialog()).getByLabelText(label); await user.clear(f); await user.type(f, value) }
const changed = vi.fn(), incomeChanged = vi.fn(), openDebt = vi.fn()
async function show(data: Loaded, desktop = false) {
  stored = data
  render(<NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh"><BonusesSection desktop={desktop} debts={[debt]} onChanged={changed} onIncomeChanged={incomeChanged} onOpenDebt={openDebt} /></NextIntlClientProvider>)
  await waitFor(() => expect(section().children.length).toBeGreaterThan(1))
}
const openDetail = async (tab: string) => { await press('Xem chi tiết và lịch sử', section()); await user.click(screen.getByRole('tab', { name: tab })) }

describe('the card, by state', () => {
  it('A: nothing yet: says what it is for, one way to add, no zeros', async () => {
    await show(none)
    expect(words(section())).toBe('Tiền thưởngGhi lại tiền thưởng, theo dõi cách sử dụng và so sánh qua từng năm.Ghi nhận tiền thưởngNhập lịch sử những năm trướcQuyết toán thuế qua lương ')
  })

  it('a settlement needs no bonus: recorded from the empty card, which then shows it and no zeros', async () => {
    await show(none)
    await user.click(screen.getByTestId('bonus-tax'))
    expect(words(dialog())).toContain('Chưa có khoản quyết toán thuếGhi lại số tiền công ty khấu trừ hoặc hoàn qua lương khi quyết toán thuế.')
    await press('Ghi nhận quyết toán')
    await fill('Số tiền', '6000000')
    await press('Tiếp tục')
    await within(dialog()).findByText('Chờ đối chiếu với thu nhập tháng 06/2027.')
    stored = { ...none, settlements: [settlement('s-1', 6, { payYm: '2027-06', incomeStatus: 'pending' })] }
    await press('Lưu quyết toán')
    expect(sent).toEqual([expect.objectContaining({ url: '/api/v1/tax-settlements', body: expect.objectContaining({ income_status: 'pending', bonus_id: null }) })])
    expect(await screen.findByTestId('bonus-tax-waiting')).toBeInTheDocument()
  })

  it.each([['no start', null], ['a start with nothing in it, its last bonus deleted', { startYear: 2027, opening: 0 }]])('only settlements, %s: both ways to add a bonus, the tax, and no balance', async (_, tracking) => {
    await show({ ...none, tracking, settlements: [settlement('s-1', 6)] })
    expect(words(section())).toBe('Tiền thưởngGhi lại tiền thưởng, theo dõi cách sử dụng và so sánh qua từng năm.Ghi nhận tiền thưởngNhập lịch sử những năm trướcQuyết toán thuế qua lương Năm 2026 · Đã trừ 6 triệu')
    await user.click(screen.getByTestId('bonus-tax'))
    expect(within(dialog()).getByLabelText('Quyết toán thuế')).toHaveValue('2026')
  })

  it('B: history only: the years, never as money to use', async () => {
    await show({ ...none, yearTotals: [{ year: 2026, amount: 200 * M, note: null }] })
    expect(words(screen.getByTestId('bonus-history'))).toMatch(/^Tổng thưởng năm 2026200\.000\.000 ₫Bạn đang lưu lịch sử tiền thưởng/)
    expect(screen.queryByText('Tiền thưởng còn lại')).toBeNull()
    await press('Bắt đầu theo dõi', section())
    expect(within(dialog()).getByLabelText('Bắt đầu theo dõi dòng tiền thưởng từ năm')).toHaveValue('2027')
  })

  it('C: received, not used: all of it is left', async () => {
    await show(tracked)
    expect(words(screen.getByTestId('bonus-balance'))).toBe('Tiền thưởng còn lại100.000.000 ₫Dòng tiền 2027Đã nhận100.000.000 ₫Đã dùng0 ₫Ghi nhận sử dụng')
  })

  it('shows what is used out of everything that came in, with the year and the tax beside it', async () => {
    await show({ ...tracked, bonuses: [tet, bonus('b-2', 'Cũ', '2026-02-01', 80)], uses: [own('u-1', 75)], settlements: [settlement('s-1', 8)] })
    expect(words(screen.getByTestId('bonus-balance'))).toContain('25.000.000 ₫Dòng tiền 2027Đã nhận100.000.000 ₫Đã dùng75.000.000 ₫Đã sử dụng từ khi theo dõi75%75 triệu / 100 triệu ₫')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
    expect(words(screen.getByTestId('bonus-year'))).toBe('Tổng thưởng năm 2027100 triệu ₫Tăng ↑ 25% so với cùng kỳ năm trước')
    expect(words(screen.getByTestId('bonus-tax'))).toBe('Quyết toán thuế qua lương Năm 2026 · Đã trừ 8 triệu')
  })

  it('D: all used: the history stays', async () => {
    await show({ ...tracked, uses: [own('u-1', 100)] })
    expect(words(screen.getByTestId('bonus-balance'))).toContain('Đã sử dụng từ khi theo dõi100%')
    expect(screen.getByText('Bạn đã sử dụng hết tiền thưởng hiện có.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ghi nhận sử dụng' })).toBeNull()
  })

  it('E: a new year with nothing received: last year\'s money is still there', async () => {
    await show({ ...tracked, bonuses: [bonus('b-1', 'Tết', '2026-02-01', 40)], tracking: { startYear: 2026, opening: 0 }, uses: [own('u-1', 15, '2026-03-01')] })
    expect(words(screen.getByTestId('bonus-balance'))).toContain('25.000.000 ₫')
    expect(screen.getByText('Chưa phát sinh dòng tiền thưởng trong năm 2027.')).toBeInTheDocument()
    expect(words(screen.getByTestId('bonus-year'))).toMatch(/^Tổng thưởng năm 2026/)
  })

  it('gives no same-period change against a year known only as a total', async () => {
    await show({ ...tracked, yearTotals: [{ year: 2026, amount: 200 * M, note: null }] })
    expect(words(screen.getByTestId('bonus-year'))).toContain('Cả năm 2026: 200.000.000 ₫. Không so cùng kỳ')
  })

  it('offers to try again when it cannot be read', async () => {
    answer = { status: 500 }
    await show(none)
    expect(within(section()).getByRole('button', { name: /Thử lại|Tải lại/ })).toBeInTheDocument()
  })
})

describe('a bonus', () => {
  it('says what is missing under each field, and sends nothing', async () => {
    await show(tracked)
    await press('Thêm', section())
    await press('Lưu khoản thưởng')
    expect(within(dialog()).getByText('Vui lòng nhập tên khoản thưởng.')).toBeInTheDocument()
    expect(within(dialog()).getByText('Số tiền phải lớn hơn 0.')).toBeInTheDocument()
    expect(sent).toEqual([])
  })

  it('is saved for the year it belongs to, which is not the year it came in', async () => {
    await show(tracked)
    await press('Thêm', section())
    await press('Tháng 13')
    await fill('Số tiền nhận', '40000000')
    expect(within(dialog()).getByRole('radio', { name: 'Chưa xong thuế' })).toBeChecked()
    await user.selectOptions(within(dialog()).getByLabelText('Năm thưởng'), '2026')
    await press('Lưu khoản thưởng')
    expect(sent[0]).toEqual({ url: '/api/v1/bonuses', method: 'POST', body: { name: 'Tháng 13', amount_vnd: 40 * M, received_date: '2027-06-30', note: null, bonus_year: 2026, tax_done: false, in_year_total: false } })
    expect(toasts).toEqual(['Đã lưu thưởng năm 2026, nhận ngày 30/06/2027.'])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('asks whether a typed year total already holds it', async () => {
    await show({ ...tracked, yearTotals: [{ year: 2026, amount: 200 * M, note: null }] })
    await press('Thêm', section())
    await press('Tháng 13')
    await fill('Số tiền nhận', '40000000')
    await user.selectOptions(within(dialog()).getByLabelText('Năm thưởng'), '2026')
    await press('Lưu khoản thưởng')
    expect(sent).toEqual([])
    await user.click(within(dialog()).getByRole('radio', { name: 'Đã bao gồm, tổng năm giữ nguyên' }))
    await press('Lưu khoản thưởng')
    expect(sent[0].body).toMatchObject({ bonus_year: 2026, in_year_total: true })
  })

  it('offers to start following the money after the first one of this year', async () => {
    await show(none)
    await press('Ghi nhận tiền thưởng', section())
    await press('Thưởng Tết')
    await fill('Số tiền nhận', '100000000')
    stored = { ...none, bonuses: [bonus('n', 'Thưởng Tết', '2027-06-30', 100)] }
    await press('Lưu khoản thưởng')
    await screen.findByRole('dialog', { name: 'Bắt đầu theo dõi dòng tiền' })
    expect(words(screen.getByTestId('tracking-effect'))).toContain('Số dư còn lại100.000.000 ₫')
    await press('Bắt đầu theo dõi')
    expect(sent[1]).toEqual({ url: '/api/v1/bonuses/tracking', method: 'PUT', body: { start_year: 2027, opening_balance_vnd: 0 } })
  })

  it('previews an edit of used money and stops one the balance cannot take', async () => {
    await show({ ...tracked, uses: [own('u-1', 75)] })
    await openDetail('Tổng quan')
    await press(/^Thưởng Tết/)
    await fill('Số tiền nhận', '80000000')
    expect(words(screen.getByTestId('bonus-effect'))).toBe('Số tiền100.000.000 ₫ → 80.000.000 ₫Số dư còn lại25.000.000 ₫ → 5.000.000 ₫')
    await fill('Số tiền nhận', '60000000')
    await press('Lưu thay đổi')
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(/Số dư sẽ bị âm 15\.000\.000/)
    expect(sent).toEqual([])
  })

  it('cannot be deleted once used: says why, and leads to the uses', async () => {
    await show({ ...tracked, uses: [own('u-1', 75)] })
    await openDetail('Tổng quan')
    await press(/^Thưởng Tết/)
    await press('Xóa')
    expect(words(screen.getByTestId('delete-ask'))).toMatch(/Chưa thể xóa.*75\.000\.000 ₫.*Du lịch/)
    expect(within(dialog()).queryByRole('button', { name: 'Xóa khoản thưởng' })).toBeNull()
    await press('Xem các khoản sử dụng')
    expect(screen.getByRole('tab', { name: 'Dòng tiền' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('the year the money is followed from, on 02/01/2027', () => {
  beforeEach(() => { vi.setSystemTime(new Date('2027-01-02T12:00:00+07:00')) })
  // For 2027, received two days before it: the year received is what counts, not the year it is for.
  const december = bonus('b-12', 'Thưởng cuối năm', '2026-12-30', 50, { year: 2027 })
  const january = bonus('b-1', 'Thưởng Tết', '2027-01-01', 20)
  const year = () => within(dialog()).getByLabelText('Bắt đầu theo dõi dòng tiền thưởng từ năm')
  const left = () => words(screen.getByTestId('tracking-effect'))
  const begin = async (data: Partial<Loaded>) => { await show({ ...none, ...data }); await press('Bắt đầu theo dõi', section()) }

  it('starts from the year the only bonus was received in, and leaves nothing out', async () => {
    await begin({ bonuses: [december] })
    expect(year()).toHaveValue('2026')
    expect(screen.queryByTestId('tracking-left-out')).toBeNull()
    expect(left()).toContain('Số dư còn lại50.000.000 ₫')
  })

  it('starts from the latest one received, names the earlier one it leaves out, and how to count it', async () => {
    await begin({ bonuses: [december, january] })
    expect(year()).toHaveValue('2027')
    expect(words(screen.getByTestId('tracking-left-out'))).toBe('Không tính vào số dưThưởng cuối năm · 30/12/202650.000.000 ₫Chọn năm 2026 để tính cả khoản này.')
    expect(left()).toContain('Số dư còn lại20.000.000 ₫')
    await user.selectOptions(year(), '2026')
    expect(screen.queryByTestId('tracking-left-out')).toBeNull()
    expect(left()).toContain('Số dư còn lại70.000.000 ₫')
  })

  it('names the year that counts all of them when several are left out', async () => {
    await begin({ bonuses: [january, december, bonus('b-0', 'Dự án', '2025-06-01', 10)] })
    expect(words(screen.getByTestId('tracking-left-out'))).toBe('Không tính vào số dưThưởng cuối năm · 30/12/202650.000.000 ₫Dự án · 01/06/202510.000.000 ₫Chọn năm 2025 để tính cả các khoản này.')
  })

  it('starts from this year when no bonus was received', async () => {
    await begin({ yearTotals: [{ year: 2026, amount: 200 * M, note: null }] })
    expect(year()).toHaveValue('2027')
  })

  it('keeps the year already stored', async () => {
    await show({ ...none, bonuses: [december, january], tracking: { startYear: 2025, opening: 0 } })
    await openDetail('Dòng tiền')
    await press('Theo dõi dòng tiền từ năm 2025. Thay đổi')
    expect(year()).toHaveValue('2025')
  })
})

describe('using the money', () => {
  const start = async (kind: string, data = tracked) => { await show(data); await press('Ghi nhận sử dụng', section()); await press(new RegExp(`^${kind}`)) }

  it('spending is a use and nothing else, sent once however often it is pressed', async () => {
    await start('Chi tiêu cá nhân')
    await fill('Nội dung sử dụng', 'Du lịch')
    await fill('Số tiền', '15000000')
    await user.dblClick(within(dialog()).getByRole('button', { name: 'Lưu khoản sử dụng' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses/uses', method: 'POST', body: { label: 'Du lịch', category: 'spending', amount_vnd: 15 * M, used_date: '2027-06-30', note: null } }])
    expect(changed).not.toHaveBeenCalled()
  })

  it('cannot take more than what is left, and says what to do', async () => {
    await start('Biếu tặng', { ...tracked, uses: [own('u-1', 90)] })
    await fill('Nội dung sử dụng', 'Bố mẹ')
    await fill('Số tiền', '15000000')
    await press('Lưu khoản sử dụng')
    expect(within(dialog()).getByText(/Bạn còn 10\.000\.000\s₫ tiền thưởng khả dụng\. Hãy giảm số tiền hoặc sử dụng thêm nguồn tiền khác\./)).toBeInTheDocument()
    expect(sent).toEqual([])
  })

  it('links a deposit already recorded, for the part not linked yet', async () => {
    sources = [{ id: 'tx-9', kind: 'transaction', date: '2027-03-05', amount: 20 * M, free: 20 * M, category: 'savings', name: 'Techcombank' }, { id: 'tx-8', kind: 'transaction', date: '2027-03-05', amount: 5 * M, free: 5 * M, category: 'fund', name: 'VESAF' }]
    await start('Gửi tiết kiệm')
    await press(/^Liên kết giao dịch đã có/)
    await within(dialog()).findByRole('button', { name: /^Techcombank/ })
    expect(within(dialog()).queryByText('VESAF')).toBeNull()
    await press(/^Techcombank/)
    await press('Liên kết')
    expect(sent).toEqual([{ url: '/api/v1/bonuses/uses', method: 'POST', body: { source_id: 'tx-9', amount_vnd: 20 * M } }])
  })

  it('opens the normal form for a new deposit, with the bonus as the source', async () => {
    await start('Gửi tiết kiệm')
    await press(/^Tạo giao dịch mới/)
    await waitFor(() => expect(words(screen.getByTestId('bonus-funding'))).toMatch(/^Nguồn tiềnToàn bộ từ tiền thưởngKết hợp với nguồn tiền khácTiền thưởng khả dụng100\.000\.000 ₫/))
    const form = dialog()
    await user.click(within(form).getByRole('button', { name: 'Không kỳ hạn' }))
    await user.type(within(form).getByLabelText(/^Số tiền/), '30000000')
    await user.click(screen.getByTestId('addtx-submit'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ url: '/api/v1/investment-transactions', method: 'POST', body: { asset_type: 'bank', amount_vnd: 30 * M, bonus_vnd: 30 * M } })
  })

  it('takes the user to what is wrong from the end of the form, and sends nothing', async () => {
    await start('Gửi tiết kiệm')
    await press(/^Tạo giao dịch mới/)
    const form = dialog()
    await user.click(within(form).getByRole('button', { name: 'Không kỳ hạn' }))
    await user.type(within(form).getByLabelText(/^Số tiền/), '30000000')
    await user.click(within(form).getByLabelText('Kết hợp với nguồn tiền khác'))
    await user.click(screen.getByTestId('addtx-submit'))
    const part = within(form).getByLabelText('Số tiền từ tiền thưởng')
    expect(part).toHaveFocus()
    expect(part).toHaveAccessibleDescription('Hãy nhập số tiền từ tiền thưởng.')
    await user.type(part, '40000000')
    within(form).getByLabelText(/^Số tiền \(/).focus()
    await user.click(within(form).getByTestId('funding-missing'))
    expect(part).toHaveFocus()
    expect(sent).toEqual([])
  })

  it('opens the payment form of the chosen debt, and records one payment', async () => {
    await start('Trả nợ')
    await press(/^Tạo giao dịch mới/)
    expect(words(dialog())).toContain('Vay mua xe Còn nợ 90.000.000 ₫')
    await press(/^Vay mua xe/)
    expect(screen.queryByText('Lịch sử trả')).toBeNull()
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: viMessages.debts.confirm })).toBeEnabled())
    await press(viMessages.debts.confirm)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent).toEqual([expect.objectContaining({ url: '/api/v1/debts/d-1/payments', method: 'POST', body: expect.objectContaining({ amount_vnd: 10 * M, bonus_vnd: 10 * M }) })])
  })

  it('a debt payment larger than the balance says why at its button, and is paid from two sources', async () => {
    await start('Trả nợ', { ...tracked, uses: [own('u-1', 96)] })
    await press(/^Tạo giao dịch mới/)
    await press(/^Vay mua xe/)
    await user.click(await within(dialog()).findByTestId('funding-missing'))
    await press(viMessages.debts.confirm)
    expect(sent).toEqual([])
    await press(/^Dùng tối đa 4\.000\.000/)
    await press(viMessages.debts.confirm)
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ body: { amount_vnd: 10 * M, bonus_vnd: 4 * M } })
  })

  it('unlinking keeps the transaction and says so', async () => {
    await show({ ...tracked, uses: [linked('u-2', 20)] })
    await openDetail('Dòng tiền')
    await press(/^Gửi tiết kiệm/)
    await press('Gỡ liên kết tiền thưởng')
    expect(words(screen.getByTestId('delete-ask'))).toBe('Gỡ liên kết tiền thưởng khỏi “Vietcombank”?Giao dịch và tài sản giữ nguyên, được hiểu là mua bằng nguồn tiền khác. 20.000.000 ₫ trở lại số dư tiền thưởng.')
    await press('Gỡ liên kết tiền thưởng')
    expect(sent).toEqual([{ url: '/api/v1/bonuses/uses/u-2', method: 'DELETE', body: null }])
  })

  it('says a refusal of the server in plain words', async () => {
    answer = { status: 409, code: 'bonus_balance' }
    await start('Khác')
    await fill('Nội dung sử dụng', 'Học phí')
    await fill('Số tiền', '1000000')
    await press('Lưu khoản sử dụng')
    expect(await within(dialog()).findByText(/Số dư tiền thưởng không đủ vào ngày đó/)).toBeInTheDocument()
  })
})

describe('the detail', () => {
  it('compares whole years apart from the one still running', async () => {
    await show({ ...tracked, yearTotals: [{ year: 2026, amount: 200 * M, note: null }, { year: 2025, amount: 50 * M, note: null }] })
    await openDetail('Tổng quan')
    expect(words(screen.getByTestId('bonus-bars'))).toBe('So sánh các nămĐến hiện tại2027100 triệu ₫Cả năm2026200 triệu ₫202550 triệu ₫')
    expect(screen.getAllByTestId('bonus-bar').map((b) => b.style.width)).toEqual(['50%', '100%', '25%'])
  })

  it('carries the balance over the year, and adds up', async () => {
    await show({ ...tracked, bonuses: [bonus('b-1', 'Tết', '2026-02-01', 40), bonus('b-2', 'Dự án', '2027-02-01', 40)], tracking: { startYear: 2026, opening: 0 }, uses: [own('u-1', 15, '2026-03-01')] })
    await openDetail('Dòng tiền')
    expect(words(screen.getByTestId('bonus-flow'))).toBe('Số dư đầu năm25.000.000 ₫Nhận trong năm+40.000.000 ₫Đã sử dụng0 ₫Còn lại65.000.000 ₫')
    await user.selectOptions(within(dialog()).getByLabelText('Dòng tiền thưởng'), '2026')
    expect(words(screen.getByTestId('bonus-flow'))).toBe('Số dư đầu năm0 ₫Nhận trong năm+40.000.000 ₫Đã sử dụng−15.000.000 ₫Còn lại cuối năm25.000.000 ₫')
  })

  it('moves between its tabs with the arrow keys', async () => {
    await show(tracked)
    await press('Xem chi tiết và lịch sử', section())
    screen.getByRole('tab', { name: 'Tổng quan' }).focus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Thuế' })).toHaveFocus()
    expect(screen.getByText('Chưa có khoản quyết toán thuế')).toBeInTheDocument()
  })

  it('turns a year total into its single bonuses only after showing both figures', async () => {
    await show({ ...tracked, bonuses: [tet, bonus('b-3', 'Tháng 13', '2026-12-25', 60, { inYearTotal: true })], yearTotals: [{ year: 2026, amount: 200 * M, note: null }] })
    await openDetail('Tổng quan')
    await user.selectOptions(within(dialog()).getByLabelText('Năm thưởng'), '2026')
    expect(screen.getByTestId('bonus-year-total')).toHaveTextContent('200.000.000')
    await press(/^Tổng cả năm đã nhập/)
    await press('Chuyển sang tính theo từng khoản')
    expect(words(screen.getByTestId('delete-ask'))).toContain('Tổng năm hiện tại200.000.000 ₫Tổng từ 1 khoản60.000.000 ₫')
    await press('Chuyển sang từng khoản')
    expect(sent).toEqual([{ url: '/api/v1/bonuses/year-totals/2026', method: 'DELETE', body: null }])
  })
})

describe('what a bonus came to after tax', () => {
  const of = (id: string, millions: number, more: Partial<TaxSettlement> = {}) => settlement(id, millions, { bonusId: 'b-1', incomeStatus: 'history', ...more })
  const sixty = bonus('b-1', 'Thưởng Tết', '2027-01-20', 60, { taxDone: false })
  const taxed: Loaded = { ...tracked, bonuses: [sixty], settlements: [of('s-1', 15), of('s-2', 10, { payYm: '2027-04' }), of('s-3', 10, { kind: 'refund', payYm: '2027-05' })] }

  it('the balance keeps all 60, the year counts 45, and both say the tax is open', async () => {
    await show(taxed)
    expect(words(screen.getByTestId('bonus-balance'))).toMatch(/^Tiền thưởng còn lại60\.000\.000 ₫Có thể gồm tiền cần giữ cho thuế/)
    expect(words(screen.getByTestId('bonus-year'))).toContain('Tổng thưởng năm 2027 Chưa xong thuế45 triệu ₫')
    await openDetail('Tổng quan')
    expect(words(screen.getByTestId('bonus-year-total'))).toBe('45.000.000 ₫')
    expect(words(within(dialog()).getByRole('button', { name: /^Thưởng Tết/ }))).toBe('Thưởng Tết Chưa xong thuế Nhận 20/01/2027 · Số tiền nhận 60.000.000 ₫45.000.000 ₫')
  })

  it('lists each settlement in the bonus, one still to come apart, and is marked done by hand', async () => {
    await show({ ...taxed, settlements: [...taxed.settlements, of('s-4', 5, { payYm: '2027-07' })] })
    await openDetail('Tổng quan')
    await press(/^Thưởng Tết/)
    expect(words(screen.getByTestId('bonus-net'))).toMatch(/^Chưa xong thuếSố tiền nhận60\.000\.000 ₫Trừ thuế · Tháng 03\/2027−15\.000\.000 ₫Trừ thuế · Tháng 04\/2027−10\.000\.000 ₫Hoàn thuế · Tháng 05\/2027\+10\.000\.000 ₫Trừ thuế · Tháng 07\/2027 \(chưa tính\)−5\.000\.000 ₫Thực nhận sau thuế45\.000\.000 ₫/)
    await fill('Số tiền nhận', '19000000')
    await press('Lưu thay đổi')
    expect(screen.getByRole('alert')).toHaveTextContent('thực nhận sẽ nhỏ hơn 0')
    expect(sent).toEqual([])
    await fill('Số tiền nhận', '60000000')
    await user.click(within(dialog()).getByLabelText('Đã xong'))
    await press('Lưu thay đổi')
    expect(sent[0].body).toMatchObject({ tax_done: true, amount_vnd: 60 * M })
    expect(sent[0].body).not.toHaveProperty('tax_at_receipt')
  })

  it('says nothing about tax once every bonus is done', async () => {
    await show({ ...taxed, bonuses: [{ ...sixty, taxDone: true }] })
    await openDetail('Tổng quan')
    expect(screen.queryByTestId('tax-open')).toBeNull()
    expect(screen.queryByTestId('keep-for-tax')).toBeNull()
  })

  it('leaves a typed year total alone', async () => {
    await show({ ...taxed, bonuses: [{ ...sixty, inYearTotal: true }], yearTotals: [{ year: 2027, amount: 80 * M, note: null }] })
    expect(words(screen.getByTestId('bonus-year'))).toContain('80 triệu ₫')
  })

  it('files a settlement under a bonus, showing what that bonus comes to, and refuses less than nothing', async () => {
    await show({ ...taxed, settlements: [] })
    await openDetail('Thuế')
    await press('Ghi nhận quyết toán')
    await user.selectOptions(within(dialog()).getByLabelText('Kỳ lương thực tế'), '')
    await fill('Số tiền', '61000000')
    await user.selectOptions(within(dialog()).getByLabelText(/^Thuộc khoản thưởng nào/), 'b-1')
    await press('Lưu quyết toán')
    expect(screen.getByRole('alert')).toHaveTextContent('thực nhận sẽ nhỏ hơn 0')
    await fill('Số tiền', '15000000')
    expect(words(screen.getByTestId('tax-net'))).toMatch(/Thưởng Tết60\.000\.000 ₫ → 45\.000\.000 ₫/)
    await press('Lưu quyết toán')
    expect(sent).toEqual([expect.objectContaining({ method: 'POST', body: expect.objectContaining({ bonus_id: 'b-1', amount_vnd: 15 * M, income_status: 'history' }) })])
  })

  it('takes a settlement out of its bonus, or deletes it, and says what the bonus is then', async () => {
    await show(taxed)
    await openDetail('Thuế')
    await press(/^Tháng 04\/2027/)
    await user.selectOptions(within(dialog()).getByLabelText(/^Thuộc khoản thưởng nào/), '')
    expect(words(screen.getByTestId('tax-net'))).toMatch(/45\.000\.000 ₫ → 55\.000\.000 ₫/)
    await press('Xóa')
    expect(words(screen.getByTestId('delete-ask'))).toMatch(/Thưởng Tết45\.000\.000 ₫ → 55\.000\.000 ₫/)
  })

  it('deleting a bonus says its settlements stay', async () => {
    await show(taxed)
    await openDetail('Tổng quan')
    await press(/^Thưởng Tết/)
    await press('Xóa')
    expect(words(screen.getByTestId('delete-ask'))).toContain('3 khoản thuế đã gắn vẫn được giữ')
  })
})

describe('what waits on the card', () => {
  const done = settlement('s-1', 8), refund = (id: string, taxYear: number, millions: number) => settlement(id, millions, { taxYear, kind: 'refund', payYm: '2027-07', incomeStatus: 'pending' })

  it('keeps one waiting refund of another year apart from the year already settled, and opens it', async () => {
    await show({ ...tracked, settlements: [done, refund('s-2', 2025, 2)] })
    expect(words(screen.getByTestId('bonus-tax'))).toBe('Quyết toán thuế qua lương Năm 2026 · Đã trừ 8 triệu')
    expect(words(screen.getByTestId('bonus-tax-waiting'))).toBe('Chờ đối chiếu Hoàn 2 triệu vào T7/2027 · Quyết toán 2025'.replace('Quyết toán 2025', 'Quyết toán năm 2025'))
    await user.click(screen.getByTestId('bonus-tax-waiting'))
    expect(within(dialog()).getByLabelText('Năm quyết toán')).toHaveValue('2025')
    expect(within(dialog()).getByLabelText('Số tiền')).toHaveValue('2.000.000')
  })

  it('opens the year it names', async () => {
    await show({ ...tracked, settlements: [done, settlement('s-3', 1, { taxYear: 2025 })] })
    expect(screen.queryByTestId('bonus-tax-waiting')).toBeNull()
    await user.click(screen.getByTestId('bonus-tax'))
    expect(within(dialog()).getByLabelText('Quyết toán thuế')).toHaveValue('2026')
  })

  it('counts several and lists only those, whatever their year', async () => {
    await show({ ...tracked, settlements: [done, refund('s-2', 2025, 2), refund('s-4', 2024, 3)] })
    expect(words(screen.getByTestId('bonus-tax-waiting'))).toBe('2 khoản chờ đối chiếu ')
    await user.click(screen.getByTestId('bonus-tax-waiting'))
    expect(within(screen.getByTestId('tax-waiting')).getAllByRole('button', { name: /^Tháng/ })).toHaveLength(2)
    await press('Xem quyết toán theo năm')
    expect(within(dialog()).getByLabelText('Quyết toán thuế')).toHaveValue('2026')
  })
})

it('says what was used this year although nothing came in', async () => {
  await show({ ...none, tracking: { startYear: 2026, opening: 70 * M }, uses: [own('u-1', 10)] })
  expect(words(screen.getByTestId('bonus-balance'))).toMatch(/^Tiền thưởng còn lại60\.000\.000 ₫Dòng tiền 2027Đã nhận0 ₫Đã dùng10.000.000 ₫/)
})

describe('the yearly tax settlement', () => {
  const pick = async (amount: string, month: string, kind?: string) => {
    await openDetail('Thuế')
    await press('Ghi nhận quyết toán')
    if (kind) await user.click(within(dialog()).getByRole('radio', { name: kind }))
    await fill('Số tiền', amount)
    await user.selectOptions(within(dialog()).getByLabelText('Kỳ lương thực tế'), month)
    await press('Tiếp tục')
  }
  const choice = (name: RegExp) => within(dialog()).findByRole('radio', { name })

  it('never decides by itself whether the income holds the tax', async () => {
    plans['2027-03'] = { salary_vnd: 50 * M }
    await show(tracked)
    await pick('8000000', '2027-03')
    const apply = await choice(/^Chưa, hãy cập nhật thu nhập/)
    expect(apply).not.toBeChecked()
    expect(words(apply.closest('label')!)).toContain('Thu nhập hiện tại50.000.000 ₫Thu nhập sau khi lưu42.000.000 ₫Thay đổi−8.000.000 ₫')
    await press('Lưu quyết toán')
    expect(within(dialog()).getByText('Hãy chọn một cách để khoản thuế không bị tính hai lần.')).toBeInTheDocument()
    expect(sent).toEqual([])
    await user.click(apply)
    await press('Lưu quyết toán')
    expect(sent).toEqual([{ url: '/api/v1/tax-settlements', method: 'POST', body: { tax_year: 2026, kind: 'deduction', amount_vnd: 8 * M, pay_ym: '2027-03', income_status: 'adjusted', bonus_id: null, note: null } }])
    await waitFor(() => expect(bust).toHaveBeenCalled())
    expect(incomeChanged).toHaveBeenCalled()
    // The page must not fall back to its loading state under the open detail.
    expect(changed).not.toHaveBeenCalled()
  })

  it('leaves an income that holds it already as it is', async () => {
    plans['2027-03'] = { salary_vnd: 42 * M }
    await show(tracked)
    await pick('8000000', '2027-03')
    const included = await choice(/^Đã bao gồm, chỉ lưu thông tin/)
    expect(words(included.closest('label')!)).toContain('Thu nhập hiện tại42.000.000 ₫Thu nhập sau khi lưu42.000.000 ₫Thay đổi0 ₫Khoản quyết toán này đã được phản ánh trong thu nhập bạn nhập.')
    await user.click(included)
    await press('Lưu quyết toán')
    expect(sent[0].body).toMatchObject({ income_status: 'included' })
  })

  it('adds a refund', async () => {
    plans['2027-03'] = { salary_vnd: 50 * M }
    await show(tracked)
    await pick('3000000', '2027-03', 'Hoàn qua lương')
    expect(words((await choice(/^Chưa, hãy/)).closest('label')!)).toContain('Thu nhập sau khi lưu53.000.000 ₫Thay đổi+3.000.000 ₫')
  })

  it('waits for a month that has no plan yet', async () => {
    await show(tracked)
    await pick('8000000', '2027-07')
    await within(dialog()).findByText('Chờ đối chiếu với thu nhập tháng 07/2027.')
    await press('Lưu quyết toán')
    expect(sent[0].body).toMatchObject({ pay_ym: '2027-07', income_status: 'pending' })
  })

  it('asks whether a past month without a plan is history', async () => {
    await show(tracked)
    await pick('8000000', '2026-04')
    await user.click(await choice(/^Chỉ lưu lịch sử/))
    await press('Lưu quyết toán')
    expect(sent[0].body).toMatchObject({ pay_ym: '2026-04', income_status: 'history' })
  })

  // Typed 58, 8 taken off: the plan lives on 50.
  const openApplied = async (more: TaxSettlement[] = []) => {
    const s = settlement('s-1', 8)
    plans['2027-03'] = { salary_vnd: 58 * M, tax_settlements: [s, ...more] }
    await show({ ...tracked, settlements: [s, ...more] })
    await user.click(screen.getByTestId('bonus-tax'))
    await press(/^Tháng 03\/2027.*8\.000\.000/)
    await screen.findByTestId('tax-impact')
  }

  it('compares an edit with the income the plan uses now', async () => {
    await openApplied()
    await fill('Số tiền', '6000000')
    expect(words(screen.getByTestId('tax-impact'))).toBe('Tác động đến thu nhập tháng 03/2027Thu nhập hiện tại50.000.000 ₫Thu nhập sau khi lưu52.000.000 ₫Thay đổi+2.000.000 ₫')
    await user.click(within(dialog()).getByRole('radio', { name: 'Hoàn qua lương' }))
    expect(words(screen.getByTestId('tax-impact'))).toContain('Thu nhập sau khi lưu64.000.000 ₫Thay đổi+14.000.000 ₫')
    await user.click(within(dialog()).getByRole('radio', { name: 'Trừ vào lương' }))
    await press('Tiếp tục')
    const apply = await choice(/^Chưa, hãy/)
    expect(apply).toBeChecked()
    expect(words(apply.closest('label')!)).toContain('Thu nhập hiện tại50.000.000 ₫Quyết toán hiện tại−8.000.000 ₫Quyết toán sau chỉnh sửa−6.000.000 ₫Thu nhập sau khi lưu52.000.000 ₫Thay đổi+2.000.000 ₫')
    expect(sent).toEqual([])
    await press('Lưu thay đổi')
    expect(sent[0]).toMatchObject({ url: '/api/v1/tax-settlements/s-1', method: 'PUT', body: { amount_vnd: 6 * M, income_status: 'adjusted' } })
    expect(sent[0].body).not.toHaveProperty('plan_income_vnd')
  })

  it('keeps the other settlements of the month in every figure', async () => {
    await openApplied([settlement('s-2', 3, { kind: 'refund' })])
    await fill('Số tiền', '6000000')
    expect(words(screen.getByTestId('tax-impact'))).toContain('Thu nhập hiện tại53.000.000 ₫Thu nhập sau khi lưu55.000.000 ₫Thay đổi+2.000.000 ₫')
  })

  it('lets the income be checked when an applied settlement turns out to be in it already', async () => {
    await openApplied()
    await press('Tiếp tục')
    await user.click(await choice(/^Đã bao gồm/))
    const actual = within(dialog()).getByLabelText('Thu nhập thực nhận tháng 03/2027')
    expect(actual).toHaveValue('50.000.000')
    expect(words((await choice(/^Đã bao gồm/)).closest('label')!)).toContain('Thu nhập sau khi lưu50.000.000 ₫Thay đổi0 ₫')
    await user.clear(actual)
    await press('Lưu thay đổi')
    expect(sent).toEqual([])
    await user.type(actual, '51000000')
    expect(words((await choice(/^Đã bao gồm/)).closest('label')!)).toContain('Thu nhập sau khi lưu51.000.000 ₫Thay đổi+1.000.000 ₫')
    await press('Lưu thay đổi')
    expect(sent[0].body).toMatchObject({ income_status: 'included', plan_income_vnd: 51 * M })
  })

  // The month lives on 52, which holds the 6 already.
  const openHeld = async (more: Partial<TaxSettlement>, others: TaxSettlement[] = [], salary = 52) => {
    const s = settlement('s-1', 6, { incomeStatus: 'included', ...more })
    plans['2027-03'] = { salary_vnd: salary * M, tax_settlements: [s, ...others] }
    await show({ ...tracked, settlements: [s, ...others] })
    await user.click(screen.getByTestId('bonus-tax'))
    await press(s.kind === 'refund' ? /^Tháng 03\/2027.*\+/ : /^Tháng 03\/2027.*−/)
    await press('Tiếp tục')
    await user.click(await choice(/^Chưa, hãy/))
    return within(dialog()).getByLabelText('Thu nhập trước quyết toán')
  }
  const rebase = () => words(screen.getByTestId('tax-rebase'))

  it('goes back to taking it off without taking it twice, from the income it was first taken off', async () => {
    expect(await openHeld({ baseBefore: 58 * M })).toHaveValue('58.000.000')
    expect(rebase()).toContain('Thu nhập hiện tại52.000.000 ₫Quyết toán thuế−6.000.000 ₫Thu nhập sau khi lưu52.000.000 ₫Thay đổi0 ₫')
    await press('Lưu thay đổi')
    expect(sent[0].body).toMatchObject({ income_status: 'adjusted', plan_income_vnd: 52 * M })
  })

  it('does the same for a refund', async () => {
    expect(await openHeld({ kind: 'refund', amount: 2 * M, baseBefore: 58 * M }, [], 60)).toHaveValue('58.000.000')
    expect(rebase()).toContain('Thu nhập sau khi lưu60.000.000 ₫Thay đổi0 ₫')
  })

  it.each([['nothing was written down', {}, 52, '58'], ['the income was typed anew since', { baseBefore: 58 * M }, 55, '61']])('asks for the income before the tax when %s', async (_, more, salary, hint) => {
    const field = await openHeld(more, [], salary)
    expect(field).toHaveValue('')
    await press('Lưu thay đổi')
    expect(sent).toEqual([])
    expect(screen.getByRole('alert')).toHaveTextContent('Hãy nhập thu nhập trước quyết toán.')
    await press(new RegExp(`^Dùng ${hint}\\.000\\.000`))
    expect(rebase()).toContain(`Thu nhập sau khi lưu${salary}.000.000 ₫Thay đổi0 ₫`)
    // Really another tax on top of that income: possible, once typed.
    await fill('Thu nhập trước quyết toán', String(salary * M))
    expect(rebase()).toContain('Thay đổi−6.000.000 ₫')
    await press('Lưu thay đổi')
    expect(sent[0].body).toMatchObject({ income_status: 'adjusted', plan_income_vnd: (salary - 6) * M })
  })

  it('keeps the other settlements of the month out of it', async () => {
    // 58 typed, 6 held, 2 refunded on top: 54.
    expect(await openHeld({ baseBefore: 58 * M }, [settlement('s-2', 2, { kind: 'refund' })])).toHaveValue('60.000.000')
    expect(rebase()).toContain('Thu nhập hiện tại54.000.000 ₫Quyết toán thuế−6.000.000 ₫Thu nhập sau khi lưu54.000.000 ₫Thay đổi0 ₫')
  })

  describe('the year shown after a save', () => {
    const y25 = settlement('s-1', 8, { taxYear: 2025, payYm: null, incomeStatus: 'history' })
    const shown = () => within(dialog()).getByLabelText('Quyết toán thuế')
    const open2025 = async () => {
      await show({ ...tracked, settlements: [y25] })
      await user.click(screen.getByTestId('bonus-tax'))
      expect(shown()).toHaveValue('2025')
    }
    const pickYear = (y: string) => user.selectOptions(within(dialog()).getByLabelText('Năm quyết toán'), y)

    it('is that of a new one, and stays when it is not saved', async () => {
      await open2025()
      await press('Ghi nhận quyết toán')
      await pickYear('2026')
      await press('Hủy')
      expect(shown()).toHaveValue('2025')
      await press('Ghi nhận quyết toán')
      await pickYear('2026')
      await fill('Số tiền', '6000000')
      await user.selectOptions(within(dialog()).getByLabelText('Kỳ lương thực tế'), '')
      stored = { ...tracked, settlements: [y25, settlement('s-2', 6, { payYm: null, incomeStatus: 'history' })] }
      await press('Lưu quyết toán')
      await waitFor(() => expect(shown()).toHaveValue('2026'))
      expect(words(screen.getByTestId('tax-figures'))).toContain('Đã bị trừ qua lương6.000.000 ₫')
      expect(toasts).toContain('Đã ghi nhận quyết toán năm 2026.')
      expect(screen.getByTestId('row-saved')).toHaveTextContent('6.000.000')
    })

    it('follows one moved to another year', async () => {
      await open2025()
      await press(/^Không nhớ/)
      await pickYear('2026')
      stored = { ...tracked, settlements: [{ ...y25, taxYear: 2026 }] }
      await press('Lưu thay đổi')
      await waitFor(() => expect(shown()).toHaveValue('2026'))
      expect(toasts).toContain('Đã cập nhật quyết toán năm 2026.')
      await user.selectOptions(shown(), '2025')
      expect(screen.queryByTestId('tax-figures')).toBeNull()
    })
  })

  it('shows what a delete gives back', async () => {
    await openApplied()
    await press('Xóa')
    expect(words(screen.getByTestId('delete-ask'))).toContain('Thu nhập hiện tại50.000.000 ₫Thu nhập sau khi xóa58.000.000 ₫Thay đổi+8.000.000 ₫')
  })

  it('shows the month given back when it keeps no month at all', async () => {
    await openApplied()
    await user.selectOptions(within(dialog()).getByLabelText('Kỳ lương thực tế'), '')
    expect(screen.queryByTestId('tax-impact')).toBeNull()
    expect(words(screen.getByTestId('tax-undo'))).toContain('Thu nhập tháng 03/202750.000.000 ₫ → 58.000.000 ₫ (+8.000.000 ₫)')
  })

  describe('a refund the month needs to cover its tax', () => {
    const refund = settlement('s-1', 8, { kind: 'refund' }), deduction = settlement('s-2', 12)
    const open = async (id: string, salary: number) => {
      plans['2027-03'] = { salary_vnd: salary * M, tax_settlements: [refund, deduction] }
      await show({ ...tracked, settlements: [refund, deduction] })
      await user.click(screen.getByTestId('bonus-tax'))
      await press(id === 's-1' ? /^Tháng 03\/2027.*8\.000\.000/ : /^Tháng 03\/2027.*12\.000\.000/)
      await screen.findByTestId('tax-impact')
    }
    const why = /Tháng 03\/2027 sẽ không đủ/
    it('is not deleted or moved away while the month would fall below zero, and says why', async () => {
      await open('s-1', 5)
      await user.selectOptions(screen.getByLabelText('Kỳ lương thực tế'), '2027-04')
      expect(screen.getByRole('alert')).toHaveTextContent(why)
      await user.click(screen.getByRole('button', { name: 'Tiếp tục' }))
      expect(sent).toEqual([])
      await user.click(screen.getByRole('button', { name: 'Xóa' }))
      expect(screen.getByTestId('delete-ask')).toHaveTextContent(why)
      expect(screen.queryByRole('button', { name: 'Xóa quyết toán' })).toBeNull()
    })
    it('goes when the income covers the tax without it', async () => {
      await open('s-1', 20)
      await user.click(screen.getByRole('button', { name: 'Xóa' }))
      expect(screen.getByTestId('delete-ask')).not.toHaveTextContent(why)
    })
    it('never stops the tax itself from going, which only leaves more', async () => {
      await open('s-2', 5)
      await user.click(screen.getByRole('button', { name: 'Xóa' }))
      expect(screen.getByTestId('delete-ask')).not.toHaveTextContent(why)
    })
  })
  it('moved to another month, undoes the old one and asks again', async () => {
    const s = settlement('s-1', 8)
    plans['2027-03'] = { salary_vnd: 50 * M, tax_settlements: [s] }
    plans['2027-04'] = { salary_vnd: 60 * M }
    await show({ ...tracked, settlements: [s] })
    await user.click(screen.getByTestId('bonus-tax'))
    await press(/^Tháng 03\/2027/)
    await user.selectOptions(within(dialog()).getByLabelText('Kỳ lương thực tế'), '2027-04')
    await waitFor(() => expect(words(screen.getByTestId('tax-there'))).toContain('Thu nhập tháng 04/202760.000.000 ₫ → 52.000.000 ₫ (−8.000.000 ₫)'))
    await press('Tiếp tục')
    expect(await choice(/^Chưa, hãy/)).not.toBeChecked()
    expect(words(screen.getByTestId('tax-undo'))).toContain('Thu nhập tháng 03/202742.000.000 ₫ → 50.000.000 ₫ (+8.000.000 ₫)')
  })
})

describe('useBonusFunding', () => {
  function Probe(props: Parameters<typeof useBonusFunding>[0]) {
    const f = useBonusFunding(props)
    return <div>{f.view}<output>{JSON.stringify([f.problem, f.part ?? null])}</output></div>
  }
  const probe = (data: Loaded, props: Parameters<typeof useBonusFunding>[0]) => { stored = data; render(<NextIntlClientProvider locale="vi" messages={viMessages}><Probe {...props} /></NextIntlClientProvider>) }
  const state = () => JSON.parse(screen.getByRole('status').textContent!)
  const at = { date: '2027-06-30' }

  const figures = () => words(screen.getByTestId('bonus-funding'))

  it('pays a whole purchase, and says what is left', async () => {
    probe({ ...none, tracking: { startYear: 2027, opening: 70 * M } }, { ...at, fromBonus: true, amount: 10 * M })
    await waitFor(() => expect(state()).toEqual([null, 10 * M]))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(figures()).toContain('Từ tiền thưởng10.000.000 ₫Tiền thưởng còn lại60.000.000 ₫')
  })

  it('takes one choice and one number to mix two sources', async () => {
    probe({ ...none, tracking: { startYear: 2027, opening: 70 * M } }, { ...at, fromBonus: true, amount: 10 * M })
    await waitFor(() => expect(state()).toEqual([null, 10 * M]))
    await user.click(screen.getByLabelText('Kết hợp với nguồn tiền khác'))
    expect(screen.queryByRole('alert')).toBeNull()
    const field = screen.getByLabelText('Số tiền từ tiền thưởng')
    await user.type(field, '6000000')
    expect(state()).toEqual([null, 6 * M])
    expect(figures()).toContain('Tổng giá trị giao dịch10.000.000 ₫Từ tiền thưởng6.000.000 ₫Từ nguồn khác4.000.000 ₫Tiền thưởng còn lại64.000.000 ₫')
    await user.type(field, '0')
    expect(state()[0]).toMatch(/không được vượt quá giá trị giao dịch 10\.000\.000/)
    expect(field).toHaveAccessibleDescription(/không được vượt quá/)
    await user.click(screen.getByRole('button', { name: /^Điều chỉnh về 10\.000\.000/ }))
    expect(state()).toEqual([null, 10 * M])
  })

  it('offers the most there is for a purchase the balance cannot cover, and changes nothing by itself', async () => {
    probe({ ...tracked, uses: [own('u-1', 96)] }, { ...at, fromBonus: true, amount: 15 * M })
    await waitFor(() => expect(state()[0]).toMatch(/khả dụng chỉ còn 4\.000\.000/))
    await user.click(screen.getByRole('button', { name: /^Dùng tối đa 4\.000\.000/ }))
    expect(state()).toEqual([null, 4 * M])
    expect(figures()).toContain('Từ nguồn khác11.000.000 ₫Tiền thưởng còn lại0 ₫')
  })

  it('gives back what a smaller purchase no longer takes', async () => {
    probe({ ...tracked, uses: [linked('u-1', 20)] }, { ...at, sourceId: 'tx-1', amount: 15 * M })
    await waitFor(() => expect(state()).toEqual([null, 15 * M]))
    expect(screen.getByText(/^5\.000\.000\s₫ trở lại số dư tiền thưởng\.$/)).toBeInTheDocument()
  })

  it('asks how a purchase paid from two sources is split once it is smaller than the bonus part', async () => {
    probe({ ...none, tracking: { startYear: 2027, opening: 70 * M }, uses: [linked('u-1', 6, 10)] }, { ...at, sourceId: 'tx-1', amount: 5 * M })
    await waitFor(() => expect(state()[0]).toMatch(/không được vượt quá giá trị giao dịch 5\.000\.000/))
    expect(screen.getByLabelText('Số tiền từ tiền thưởng')).toHaveValue('6.000.000')
    expect(figures()).toContain('Khả dụng cho giao dịch này70.000.000 ₫')
    await user.click(screen.getByRole('button', { name: /^Điều chỉnh về 5\.000\.000/ }))
    expect(state()).toEqual([null, 5 * M])
    expect(figures()).toContain('Tiền thưởng còn lại65.000.000 ₫')
  })

  it('says nothing about a purchase no bonus paid for', async () => {
    probe(tracked, { ...at, sourceId: 'tx-7', amount: 15 * M })
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(screen.queryByTestId('bonus-funding')).toBeNull()
    expect(state()).toEqual([null, null])
  })
})

describe('after a save, while the list is read again', () => {
  const addBonus = async () => {
    await press('Thêm', section())
    await press('Thưởng Tết')
    await fill('Số tiền nhận', '20000000')
    await press('Lưu khoản thưởng')
  }

  it('closes the form with its message, and says the figures behind it are on their way', async () => {
    await show(tracked)
    let arrive = () => {}
    reading = new Promise((r) => { arrive = r })
    await addBonus()
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(section()).toHaveTextContent('Đang cập nhật số liệu…')

    stored = { ...tracked, bonuses: [tet, bonus('b-2', 'Thưởng Tết', '2027-06-30', 20)] }
    arrive()
    await waitFor(() => expect(words(screen.getByTestId('bonus-balance'))).toContain('120.000.000 ₫'))
    expect(section()).not.toHaveTextContent('Đang cập nhật')
  })

  it('closes a delete too', async () => {
    await show(tracked)
    await openDetail('Tổng quan')
    await press(/^Thưởng Tết/)
    reading = new Promise(() => {})
    await press('Xóa')
    await press('Xóa khoản thưởng')
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(screen.queryByTestId('delete-ask')).toBeNull()
    expect(screen.getByTestId('bonus-detail')).toHaveTextContent('Đang cập nhật số liệu…')
  })

  it.each([['the read fails', async () => { answer = { status: 500 } }], ['an old copy comes back', async () => { copied = true }]])('says the figures are old when %s, and reads them again when asked', async (_, breakIt) => {
    await show(tracked)
    let arrive = () => {}
    reading = new Promise((r) => { arrive = r })
    await addBonus()
    await waitFor(() => expect(toasts).toHaveLength(1))
    await breakIt()
    arrive()
    expect(await screen.findByText('Đã lưu, nhưng chưa tải được số liệu mới.')).toBeInTheDocument()

    answer = { status: 200 }; copied = false
    stored = { ...tracked, bonuses: [tet, bonus('b-2', 'Thưởng Tết', '2027-06-30', 20)] }
    await press('Tải lại', section())
    await waitFor(() => expect(words(screen.getByTestId('bonus-balance'))).toContain('120.000.000 ₫'))
    expect(screen.queryByText('Đã lưu, nhưng chưa tải được số liệu mới.')).toBeNull()
  })
})
