import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import BonusesSection from '../BonusesSection'
import viMessages from '../../../../messages/vi.json'
import type { Bonus, BonusTaxLine } from '@/lib/bonuses'

// Bonuses are a log beside the money: listed, compared with last year, counted nowhere.

const toasts = vi.hoisted(() => [] as string[])
vi.mock('sonner', () => ({ toast: { success: (m: string) => toasts.push(m) } }))

const M = 1_000_000
const b = (id: string, name: string, receivedDate: string, millions: number): Bonus => ({ id, name, receivedDate, amount: millions * M, note: null, year: Number(receivedDate.slice(0, 4)), taxAtReceipt: 'withheld', taxSettled: true, taxLines: [] })
const line = (id: string, kind: BonusTaxLine['kind'], date: string, millions: number): BonusTaxLine => ({ id, kind, date, amount: millions * M, note: null })
// 60 came in, 15 and 10 went to tax, 10 came back the next year: 45 kept.
const taxed: Bonus = { ...b('b-9', 'Thưởng năm', '2026-02-10', 60), taxAtReceipt: 'not_withheld', taxSettled: false, taxLines: [line('l-3', 'refund', '2027-04-15', 10), line('l-1', 'deduction', '2026-03-05', 15), line('l-2', 'deduction', '2026-04-05', 10)] }
const tet27 = b('b-1', 'Thưởng Tết', '2027-01-20', 30)
const both = [tet27, b('b-2', 'Thưởng Tết', '2026-02-10', 20), b('b-3', 'Tháng 13', '2026-12-25', 12)]

let stored: Bonus[]
let fails: boolean
let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-06-30T12:00:00+07:00') })
  stored = both; fails = false; sent = []; toasts.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) sent.push({ url, method: init.method, body: init.body ? JSON.parse(init.body as string) : null })
    return { ok: !fails, json: async () => ({ bonuses: stored }) }
  }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const user = userEvent
async function show(rows: Bonus[] = both, desktop = false) {
  stored = rows
  render(<NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh"><BonusesSection desktop={desktop} /></NextIntlClientProvider>)
  await screen.findByTestId(rows.length ? 'bonus-summary' : 'bonus-empty')
}
const text = (id: string) => screen.getByTestId(id).textContent!.replace(/\s/g, ' ')
const barWidths = () => screen.getAllByTestId('bonus-bar').map((e) => e.style.width)
const openDetails = () => user.click(screen.getByRole('button', { name: 'Xem chi tiết so sánh' }))

describe('BonusesSection — comparing with last year', () => {
  it('leads with this year, then the change, then two bars on one scale', async () => {
    await show()
    expect(screen.getByRole('heading', { name: 'Tiền thưởng' })).toBeInTheDocument()
    expect(screen.getByText('Chỉ để thống kê, không tính vào tài sản hay kế hoạch.')).toBeInTheDocument()
    expect(text('bonus-summary')).toMatch(/^Thực nhận năm 2027 đến nay30\.000\.000 ₫/)
    expect(text('bonus-change')).toBe('Tăng ↑ 50%(+10.000.000 ₫)So với cùng kỳ năm 2026')
    expect(text('bonus-bars')).toBe('Từ 01/01 đến 30/06202730 triệu ₫202620 triệu ₫')
    expect(barWidths()[0]).toBe('100%')
    expect(parseFloat(barWidths()[1])).toBeCloseTo(66.67, 1)
  })

  it('says a fall as a fall', async () => {
    await show([b('a', 'x', '2027-01-20', 15), both[1]])
    expect(text('bonus-change')).toBe('Giảm ↓ 25%(−5.000.000 ₫)So với cùng kỳ năm 2026')
    expect(barWidths()).toEqual(['75%', '100%'])
  })

  it('says when nothing changed', async () => {
    await show([b('a', 'x', '2027-01-20', 20), both[1]])
    expect(text('bonus-change')).toBe('Không thay đổi so với cùng kỳ năm 2026.')
  })

  it('has no bars or percentage without last year, and offers to add an older one', async () => {
    await show([tet27])
    expect(text('bonus-change')).toContain('Chưa có dữ liệu năm 2026 để so sánh.')
    expect(screen.queryByTestId('bonus-bars')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Xem chi tiết so sánh' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Ghi nhận khoản thưởng cũ' }))
    expect(screen.getByRole('dialog', { name: 'Thêm khoản thưởng' })).toBeInTheDocument()
  })

  it('gives an amount but no percentage when last year had none by this day', async () => {
    await show([tet27, both[2]])
    expect(text('bonus-change')).toBe('Tăng ↑ +30.000.000 ₫Đến 30/06 năm 2026 chưa ghi nhận khoản nào.')
    expect(screen.queryByTestId('bonus-bars')).toBeNull()
    expect(text('bonus-summary')).not.toMatch(/NaN|Infinity|%/)
  })

  it('does not read an unrecorded year as a fall of 100%', async () => {
    await show([both[1], both[2]])
    expect(text('bonus-summary')).toContain('Bạn chưa ghi nhận khoản thưởng nào trong năm nay.')
    expect(text('bonus-summary')).not.toMatch(/%|Giảm|−/)
    await openDetails()
    expect(text('bonus-details')).toBe('Năm 2026 đến 30/0620.000.000 ₫Thực nhận cả năm 202632.000.000 ₫')
  })

  it('keeps the exact figures one tap away', async () => {
    await show()
    const button = screen.getByRole('button', { name: 'Xem chi tiết so sánh' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('bonus-details')).toBeNull()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(text('bonus-details')).toBe('Năm 2027 đến 30/0630.000.000 ₫Năm 2026 đến 30/0620.000.000 ₫Chênh lệch+10.000.000 ₫Thực nhận cả năm 202632.000.000 ₫')
  })
})

describe('BonusesSection — tax', () => {
  it('compares what was kept, and says which year can still move', async () => {
    await show([tet27, taxed])
    expect(text('bonus-change')).toContain('(−15.000.000 ₫)')
    expect(text('bonus-provisional')).toBe('Số tạm tính: còn khoản chưa xong thuế của năm 2026.')
    expect(screen.getByRole('button', { name: /^2026 · / }).textContent!.replace(/\s/g, ' ')).toBe('2026 · 1 khoảnTạm tính 45.000.000 ₫')
  })

  it('marks each bonus that is not final, and only those', async () => {
    await show([tet27, { ...taxed, id: 'b-8', year: 2027 }])
    expect(screen.getByRole('button', { name: /Thưởng năm/ }).textContent!.replace(/\s/g, ' ')).toBe('Thưởng năm 10/02/202645.000.000 ₫ Chưa xong thuế')
    expect(screen.getByRole('button', { name: /Thưởng Tết/ }).textContent).toContain('Đã xong')
  })

  it('says nothing of it once every bonus is done', async () => {
    await show()
    expect(screen.queryByTestId('bonus-provisional')).toBeNull()
    expect(screen.queryByText('Chưa xong thuế')).toBeNull()
  })
})

describe('BonusDetailDialog', () => {
  const dialog = () => within(screen.getByRole('dialog'))
  const flow = () => [...screen.getByTestId('bonus-cash-flow').children].map((e) => e.textContent!.replace(/\s/g, ' '))
  const open = async (bonus: Bonus = taxed) => {
    await show([bonus])
    await user.click(screen.getByRole('button', { name: new RegExp(`^${bonus.year} · `) }))
    await user.click(screen.getByRole('button', { name: new RegExp(bonus.name) }))
  }

  it('shows the money by date and what was kept', async () => {
    await open()
    expect(text('bonus-net')).toBe('Thực nhận tạm tính45.000.000 ₫Chưa xong thuế')
    expect(flow()).toEqual(['Nhận thưởng 10/02/2026+60.000.000 ₫', 'Trừ thuế 05/03/2026−15.000.000 ₫', 'Trừ thuế 05/04/2026−10.000.000 ₫', 'Hoàn thuế 15/04/2027+10.000.000 ₫'])
  })

  it('an old year needs no line: what came in is what was kept', async () => {
    await open(both[1])
    expect(text('bonus-net')).toBe('Thực nhận20.000.000 ₫Đã xong')
    expect(flow()).toHaveLength(1)
    expect(dialog().getByText(/không có số trước thuế/)).toBeInTheDocument()
  })

  it('warns when more tax was taken than came in', async () => {
    await open({ ...taxed, taxLines: [line('l-1', 'deduction', '2026-03-05', 70)] })
    expect(text('bonus-net')).toContain('−10.000.000 ₫')
    expect(dialog().getByText(/Tổng trừ thuế lớn hơn/)).toBeInTheDocument()
  })

  it('the user closes the tax by hand', async () => {
    await open()
    stored = [{ ...taxed, taxSettled: true }]
    await user.click(dialog().getByRole('button', { name: 'Đánh dấu đã xong thuế' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses/b-9', method: 'PUT', body: { name: 'Thưởng năm', amount_vnd: 60 * M, received_date: '2026-02-10', note: null, bonus_year: 2026, tax_at_receipt: 'not_withheld', tax_settled: true } }])
    expect(text('bonus-net')).toBe('Thực nhận45.000.000 ₫Đã xong')
  })

  it('adds a line, and comes back to the new figure', async () => {
    await open()
    await user.click(dialog().getByRole('button', { name: 'Thêm dòng thuế' }))
    await user.click(dialog().getByRole('radio', { name: 'Hoàn thuế' }))
    await user.type(dialog().getByLabelText('Số tiền (₫)'), '2000000')
    expect(dialog().getByText(/luôn tính vào bonus năm 2026/)).toBeInTheDocument()
    stored = [{ ...taxed, taxLines: [...taxed.taxLines, line('l-4', 'refund', '2027-06-30', 2)] }]
    await user.click(dialog().getByRole('button', { name: 'Lưu dòng thuế' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses/b-9/tax-lines', method: 'POST', body: { line_date: '2027-06-30', kind: 'refund', amount_vnd: 2 * M, note: '' } }])
    expect(text('bonus-net')).toContain('47.000.000 ₫')
  })

  it.each(['', '0'])('refuses a line with the amount %j', async (typed) => {
    await open()
    await user.click(dialog().getByRole('button', { name: 'Thêm dòng thuế' }))
    if (typed) await user.type(dialog().getByLabelText('Số tiền (₫)'), typed)
    await user.click(dialog().getByRole('button', { name: 'Lưu dòng thuế' }))
    expect(dialog().getByLabelText('Số tiền (₫)')).toHaveAccessibleDescription('Số tiền phải lớn hơn 0.')
    expect(sent).toEqual([])
  })

  it('edits and deletes a line, and the figure follows', async () => {
    await open()
    await user.click(dialog().getByRole('button', { name: /Trừ thuế 05\/03\/2026/ }))
    await user.clear(dialog().getByLabelText('Số tiền (₫)'))
    await user.type(dialog().getByLabelText('Số tiền (₫)'), '20000000')
    stored = [{ ...taxed, taxLines: taxed.taxLines.map((l) => (l.id === 'l-1' ? { ...l, amount: 20 * M } : l)) }]
    await user.click(dialog().getByRole('button', { name: 'Lưu thay đổi' }))
    expect(sent[0]).toMatchObject({ url: '/api/v1/bonuses/b-9/tax-lines/l-1', method: 'PUT', body: { kind: 'deduction', amount_vnd: 20 * M } })
    expect(text('bonus-net')).toContain('40.000.000 ₫')

    await user.click(dialog().getByRole('button', { name: /Trừ thuế 05\/04\/2026/ }))
    await user.click(dialog().getByRole('button', { name: 'Xóa' }))
    expect(dialog().getByRole('status').textContent!.replace(/\s/g, ' ')).toBe('Xóa dòng Trừ thuế 10.000.000 ₫? Không thể hoàn tác.')
    stored = [{ ...stored[0], taxLines: stored[0].taxLines.filter((l) => l.id !== 'l-2') }]
    await user.click(dialog().getByRole('button', { name: 'Xóa dòng thuế' }))
    expect(sent[1]).toMatchObject({ url: '/api/v1/bonuses/b-9/tax-lines/l-2', method: 'DELETE' })
    expect(text('bonus-net')).toContain('50.000.000 ₫')
  })

  it('says how many lines go with a deleted bonus', async () => {
    await open()
    await user.click(dialog().getByRole('button', { name: 'Sửa khoản thưởng' }))
    await user.click(dialog().getByRole('button', { name: 'Xóa' }))
    expect(dialog().getByRole('status').textContent!.replace(/\s/g, ' ')).toBe('Xóa “Thưởng năm” 60.000.000 ₫ và 3 dòng thuế? Không thể hoàn tác.')
  })
})

describe('BonusesSection — history', () => {
  const year = (y: number) => screen.getByRole('button', { name: new RegExp(`^${y} · `) })

  it('opens this year and folds the ones before, each with its whole total', async () => {
    await show()
    expect(year(2027)).toHaveAttribute('aria-expanded', 'true')
    expect(year(2027).textContent).not.toContain('₫') // said just above
    expect(year(2026)).toHaveAttribute('aria-expanded', 'false')
    expect(year(2026).textContent!.replace(/\s/g, ' ')).toBe('2026 · 2 khoảnCả năm 32.000.000 ₫')
    expect(screen.queryByText('Tháng 13')).toBeNull()
    await user.click(year(2026))
    expect(screen.getByText('Tháng 13')).toBeInTheDocument()
    await user.click(year(2027))
    expect(year(2027).textContent!.replace(/\s/g, ' ')).toBe('2027 · 1 khoản30.000.000 ₫')
  })

  it('shows the three newest of a long year until asked for the rest', async () => {
    await show([1, 2, 3, 4, 5].map((m) => b(`m${m}`, `Khoản ${m}`, `2027-0${m}-10`, 1)))
    const names = () => screen.getAllByText(/^Khoản \d$/).map((e) => e.textContent)
    expect(names()).toEqual(['Khoản 5', 'Khoản 4', 'Khoản 3'])
    await user.click(screen.getByRole('button', { name: 'Xem thêm 2 khoản' }))
    expect(names()).toHaveLength(5)
    await user.click(screen.getByRole('button', { name: 'Thu gọn' }))
    expect(names()).toHaveLength(3)
  })
})

describe('BonusesSection — empty, loading, failed', () => {
  it('an empty log has one way to add', async () => {
    await show([])
    expect(screen.getByText('Chưa có khoản thưởng nào')).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(text('bonuses-section')).not.toMatch(/\d ₫|%/)
    await user.click(screen.getByRole('button', { name: 'Ghi nhận tiền thưởng' }))
    expect(screen.getByRole('dialog', { name: 'Thêm khoản thưởng' })).toBeInTheDocument()
  })

  it('a failed load is no empty log, and can be tried again', async () => {
    fails = true
    render(<NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh"><BonusesSection desktop /></NextIntlClientProvider>)
    const again = await screen.findByRole('button', { name: /Thử lại/ })
    expect(screen.queryByTestId('bonus-empty')).toBeNull()
    fails = false
    await user.click(again)
    expect(await screen.findByTestId('bonus-summary')).toBeInTheDocument()
  })
})

describe('BonusFormDialog', () => {
  const name = () => screen.getByLabelText('Tên khoản thưởng')
  const amount = () => screen.getByLabelText('Số tiền nhận được (₫)')
  const date = () => screen.getByLabelText('Ngày nhận')
  const add = async () => { await show([]); await user.click(screen.getByRole('button', { name: 'Ghi nhận tiền thưởng' })) }
  const edit = async () => { await show(both, true); await user.click(screen.getByRole('button', { name: /Thưởng Tết.*20\/01\/2027/ })); await user.click(screen.getByRole('button', { name: 'Sửa khoản thưởng' })) }

  it('records one, named by a suggestion that can still be changed', async () => {
    await add()
    await user.click(screen.getByRole('button', { name: 'Thưởng dự án' }))
    await user.type(name(), ' A')
    await user.type(amount(), '5000000')
    stored = [b('n', 'Thưởng dự án A', '2027-06-30', 5)]
    await user.click(screen.getByRole('button', { name: 'Lưu khoản thưởng' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses', method: 'POST', body: { name: 'Thưởng dự án A', amount_vnd: 5 * M, received_date: '2027-06-30', note: '', bonus_year: 2027, tax_at_receipt: 'unknown', tax_settled: false } }])
    expect(await screen.findByText('Thưởng dự án A')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(toasts).toEqual(['Đã lưu khoản thưởng.'])
  })

  it('says nothing is wrong until a field is changed or the save is pressed', async () => {
    await add()
    expect(screen.queryAllByRole('alert')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Lưu khoản thưởng' }))
    expect(name()).toHaveAccessibleDescription('Vui lòng nhập tên khoản thưởng.')
    expect(name()).toHaveFocus()
    expect(amount()).toHaveAccessibleDescription('Số tiền phải lớn hơn 0.')
    expect(sent).toEqual([])
    await user.type(name(), 'x')
    expect(name()).not.toHaveAttribute('aria-invalid')
    expect(amount()).toHaveAttribute('aria-invalid', 'true')
  })

  it('explains a date it cannot take, at the date', async () => {
    await add()
    await user.clear(date())
    expect(date()).toHaveAccessibleDescription('Vui lòng chọn ngày nhận.')
    await user.type(date(), '2027-07-01')
    expect(date()).toHaveAccessibleDescription('Ngày nhận không được sau ngày hôm nay.')
    expect(name()).not.toHaveAttribute('aria-invalid')
  })

  it('records a whole old year as one figure', async () => {
    await add()
    await user.type(name(), 'Tổng 2023')
    await user.type(amount(), '45000000')
    await user.clear(date())
    await user.type(date(), '2024-01-15')
    expect(screen.getByLabelText('Tính cho năm')).toHaveValue('2024') // follows the date until told otherwise
    await user.clear(screen.getByLabelText('Tính cho năm'))
    await user.type(screen.getByLabelText('Tính cho năm'), '2023')
    await user.click(screen.getByRole('radio', { name: 'Đã trừ' }))
    await user.click(screen.getByRole('radio', { name: 'Đã xong' }))
    await user.click(screen.getByRole('button', { name: 'Lưu khoản thưởng' }))
    expect(sent[0].body).toMatchObject({ amount_vnd: 45 * M, received_date: '2024-01-15', bonus_year: 2023, tax_at_receipt: 'withheld', tax_settled: true })
  })

  it('refuses a year it cannot take', async () => {
    await add()
    await user.clear(screen.getByLabelText('Tính cho năm'))
    await user.type(screen.getByLabelText('Tính cho năm'), '2029')
    expect(screen.getByLabelText('Tính cho năm')).toHaveAccessibleDescription('Nhập năm từ 1900 đến 2028.')
  })

  it('edits one, without suggesting another name', async () => {
    await edit()
    expect(screen.queryByRole('group', { name: 'Gợi ý tên' })).toBeNull()
    await user.clear(amount())
    await user.type(amount(), '31000000')
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    expect(sent[0]).toMatchObject({ url: '/api/v1/bonuses/b-1', method: 'PUT', body: { amount_vnd: 31 * M } })
    expect(toasts).toEqual(['Đã lưu thay đổi.'])
  })

  it('names what it is about to delete, and the last one leaves an empty log', async () => {
    await show([tet27])
    await user.click(screen.getByRole('button', { name: /Thưởng Tết.*20\/01\/2027/ }))
    await user.click(screen.getByRole('button', { name: 'Sửa khoản thưởng' }))
    await user.click(screen.getByRole('button', { name: 'Xóa' }))
    expect(within(screen.getByRole('dialog')).getByRole('status').textContent!.replace(/\s/g, ' ')).toBe('Xóa “Thưởng Tết” 30.000.000 ₫? Không thể hoàn tác.')
    expect(sent).toEqual([])
    stored = []
    await user.click(screen.getByRole('button', { name: 'Xóa khoản thưởng' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses/b-1', method: 'DELETE', body: null }])
    expect(await screen.findByTestId('bonus-empty')).toBeInTheDocument()
    await waitFor(() => expect(toasts).toEqual(['Đã xóa khoản thưởng.']))
  })

  it('keeps what was typed when the save fails', async () => {
    await edit()
    fails = true
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa lưu được')
    expect(name()).toHaveValue('Thưởng Tết')
    expect(toasts).toEqual([])
  })
})
