import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import BonusesSection from '../BonusesSection'
import viMessages from '../../../../messages/vi.json'
import type { Bonus } from '@/lib/bonuses'

// Bonuses are a log beside the money: listed, compared with last year, counted nowhere.

const M = 1_000_000
const b = (id: string, name: string, receivedDate: string, millions: number): Bonus => ({ id, name, receivedDate, amount: millions * M, note: null })
const both = [b('b-1', 'Thưởng Tết', '2027-01-20', 30), b('b-2', 'Thưởng Tết', '2026-02-10', 20), b('b-3', 'Lương tháng 13', '2026-12-25', 12)]

let stored: Bonus[]
let fails: boolean
let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-06-30T12:00:00+07:00') })
  stored = both; fails = false; sent = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) sent.push({ url, method: init.method, body: init.body ? JSON.parse(init.body as string) : null })
    return { ok: !fails, json: async () => ({ bonuses: stored }) }
  }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const show = (desktop = false) => render(
  <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh"><BonusesSection desktop={desktop} /></NextIntlClientProvider>,
)
const text = (id: string) => screen.getByTestId(id).textContent!.replace(/\s/g, ' ')

describe('BonusesSection', () => {
  it('answers whether this year is ahead of last year, in words', async () => {
    show()
    expect(await screen.findByTestId('bonus-compare')).toBeInTheDocument()
    expect(text('bonus-compare')).toBe('Năm 2027 đến nay30.000.000 ₫Nhiều hơn cùng kỳ năm 2026 10.000.000 ₫ (+50,00%)Năm 2026 đến 30/0620.000.000 ₫Cả năm 202632.000.000 ₫')
    expect(screen.getByText('Chỉ để theo dõi, không tính vào tài sản.')).toBeInTheDocument()
  })

  it('says less when it is less', async () => {
    stored = [b('a', 'x', '2027-01-20', 15), both[1]]
    show()
    expect(await screen.findByText(/Ít hơn cùng kỳ năm 2026/)).toHaveTextContent('5.000.000 ₫ (−25,00%)')
  })

  it('does not compare with a year that holds nothing', async () => {
    stored = [both[0]]
    show()
    expect(await screen.findByText(/Chưa có khoản nào của năm 2026/)).toBeInTheDocument()
    expect(screen.queryByText(/hơn cùng kỳ/)).toBeNull()
  })

  it('lists each year with its total', async () => {
    show()
    const y = await screen.findByTestId('bonus-year-2026')
    expect(y.textContent!.replace(/\s/g, ' ')).toContain('2 khoản32.000.000 ₫')
    expect(within(y).getAllByRole('button', { hidden: true })).toHaveLength(2)
  })

  it('invites a first one', async () => {
    stored = []
    show()
    expect(await screen.findByText(/Chưa ghi khoản thưởng nào/)).toBeInTheDocument()
    expect(screen.queryByTestId('bonus-compare')).toBeNull()
  })

  it('a failed load is no empty log, and can be tried again', async () => {
    fails = true
    show()
    const again = await screen.findByRole('button', { name: /Thử lại/ })
    expect(screen.queryByText(/Chưa ghi khoản thưởng nào/)).toBeNull()
    fails = false
    await userEvent.click(again)
    expect(await screen.findByTestId('bonus-compare')).toBeInTheDocument()
  })

  it('records one and shows it', async () => {
    stored = []
    show()
    await screen.findByText(/Chưa ghi khoản thưởng nào/)
    await userEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    const d = within(screen.getByRole('dialog', { name: 'Thêm khoản thưởng' }))
    expect(d.getByRole('button', { name: 'Lưu' })).toBeDisabled()
    await userEvent.type(d.getByLabelText('Tên khoản thưởng'), 'Thưởng dự án')
    await userEvent.type(d.getByLabelText('Số tiền nhận được (₫)'), '5000000')
    stored = [b('n', 'Thưởng dự án', '2027-06-30', 5)]
    await userEvent.click(d.getByRole('button', { name: 'Lưu' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses', method: 'POST', body: { name: 'Thưởng dự án', amount_vnd: 5 * M, received_date: '2027-06-30', note: '' } }])
    expect(await screen.findByText('Thưởng dự án')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('edits one', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: /Thưởng Tết.*20\/01\/2027/ }))
    const d = within(screen.getByRole('dialog', { name: 'Sửa khoản thưởng' }))
    await userEvent.clear(d.getByLabelText('Số tiền nhận được (₫)'))
    await userEvent.type(d.getByLabelText('Số tiền nhận được (₫)'), '31000000')
    await userEvent.click(d.getByRole('button', { name: 'Lưu' }))
    expect(sent[0]).toMatchObject({ url: '/api/v1/bonuses/b-1', method: 'PUT', body: { amount_vnd: 31 * M } })
  })

  it('asks before it deletes one', async () => {
    show(true)
    await userEvent.click(await screen.findByRole('button', { name: /Thưởng Tết.*20\/01\/2027/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Xóa' }))
    expect(screen.getByText('Xóa khoản thưởng này? Không thể hoàn tác.')).toBeInTheDocument()
    expect(sent).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Xóa khoản thưởng' }))
    expect(sent).toEqual([{ url: '/api/v1/bonuses/b-1', method: 'DELETE', body: null }])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('keeps what was typed when the save fails', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: /Thưởng Tết.*20\/01\/2027/ }))
    fails = true
    await userEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa lưu được')
    expect(screen.getByLabelText('Tên khoản thưởng')).toHaveValue('Thưởng Tết')
  })
})
