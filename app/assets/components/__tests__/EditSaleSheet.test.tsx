import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import vi_ from '@/messages/vi.json'
import type { SaleContext } from '@/lib/saleEdit'

vi.unmock('next-intl')
const { default: EditSaleSheet } = await import('../EditSaleSheet')

// 1 chỉ sold at 9,850,000 (cost 8,400,000), all of it into Agribank, put right to
// 10,000,000: every figure must follow, or the user must say where money went.
const leg = { withdrawalId: 'w', purchaseId: 'p', type: 'bank' as const, name: 'Agribank', goalId: 'g', goalName: 'Hưu trí', amount: 9_850_000, units: null, unitPrice: null, fee: 0, price: null, rate: null, date: '2026-01-05', expiry: null, taken: 0, locked: null }
const gold: SaleContext = {
  type: 'gold', name: 'SJC', goalId: 'g', goalName: 'Hưu trí', held: { units: 5, cost: 42_000_000, price: 9_850_000 },
  sale: { id: 'w', date: '2026-01-05', units: 1, unitPrice: 9_850_000, fee: 0, tax: 0, received: 9_850_000, principal: 8_400_000, notes: null, affectsProgress: true },
  legs: [leg],
}
const now = { netWorth: 100_000_000, profit: { total: 5_000_000, realized: 1_450_000, unrealized: 3_550_000, contributed: 95_000_000, withdrawn: 0, costHeld: 96_450_000, percentage: 5 }, goals: [{ goalId: 'g', name: 'Hưu trí', value: 50_000_000, target: 100_000_000 }] }
let sent: Record<string, unknown> | null
let answer: { ok: boolean; body: unknown }
const show = async (sale: SaleContext = gold) => {
  global.fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { sent = JSON.parse(String(init.body)); return { ok: answer.ok, json: async () => answer.body } }
    return { ok: true, json: async () => ({ sale, now }) }
  }) as never
  const props = { onClose: vi.fn(), onSaved: vi.fn() }
  render(<NextIntlClientProvider locale="vi" messages={vi_}><EditSaleSheet saleId="w" desktop {...props} /></NextIntlClientProvider>)
  await screen.findByTestId('sale-received')
  return props
}
const type = (id: string, value: string, i = 0) => fireEvent.change(screen.getAllByTestId(id)[i], { target: { value } })
const save = () => fireEvent.click(screen.getByTestId('sale-save'))
beforeEach(() => { sent = null; answer = { ok: true, body: {} } })

describe('EditSaleSheet', () => {
  it('names both sides, and never talks of a bank withdrawal for gold', async () => {
    await show()
    const dialog = screen.getByRole('dialog', { name: 'Sửa lần chuyển tài sản' })
    expect(dialog).toHaveTextContent('Tài sản nguồn: SJC')
    expect(dialog).toHaveTextContent('Tài sản nhận: Agribank')
    expect(dialog).toHaveTextContent('Mục tiêu nguồn: Hưu trí')
    expect(dialog).not.toHaveTextContent('ngân hàng thực trả')
  })

  it('A: the whole move follows, price and all, with what it changes shown first', async () => {
    const { onSaved } = await show()
    type('sale-received', '10.000.000')
    expect(screen.getByTestId('sale-price')).toHaveValue('10.000.000')
    expect(screen.queryByTestId('sale-impact')).toBeNull()
    save()
    expect(screen.getByRole('alert')).toHaveTextContent('Hãy chọn cách xử lý')
    expect(sent).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Cập nhật toàn bộ/ }))
    expect(screen.getByTestId('leg-amount')).toHaveValue('10.000.000')
    expect(screen.getByTestId('impact-realized')).toHaveTextContent('+1.450.000 ₫ → +1.600.000 ₫')
    expect(screen.getByTestId('impact-unrealized')).toHaveTextContent('Không đổi')
    expect(screen.getByTestId('impact-netWorth')).toHaveTextContent('100.000.000 ₫ → 100.150.000 ₫')
    expect(screen.getByTestId('impact-contributed')).toHaveTextContent('Không đổi')
    expect(screen.getByTestId('impact-goal')).toHaveTextContent('+150.000')
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(sent).toMatchObject({ received_vnd: 10_000_000, unit_price: 10_000_000, units: 1, difference: null, legs: [{ purchase_id: 'p', amount_vnd: 10_000_000 }] })
  })

  it('B: the amount moved stays, once the user says where the rest went', async () => {
    const { onSaved } = await show()
    type('sale-price', '10.000.000')
    fireEvent.click(screen.getByRole('radio', { name: /Giữ nguyên số tiền đã chuyển/ }))
    save()
    expect(sent).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('chưa rõ đi đâu')
    fireEvent.click(screen.getByRole('checkbox', { name: /150\.000\s₫ đã rút khỏi danh mục/ }))
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(sent).toMatchObject({ difference: 'withdrawn', received_vnd: 10_000_000, legs: [{ amount_vnd: 9_850_000 }] })
  })

  it('more moved than received needs a source, or the sale is put right to match', async () => {
    await show()
    type('leg-amount', '10.000.000')
    expect(screen.getByTestId('sale-problem')).toHaveTextContent('nhiều hơn số nhận được')
    fireEvent.click(screen.getByTestId('sale-explain'))
    expect(screen.getByTestId('impact-contributed')).toHaveTextContent('+150.000')
    // Another amount is another difference: the old answer is not carried over.
    type('leg-amount', '11.000.000')
    expect(screen.getByTestId('sale-explain')).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: /Đổi số tiền bán vàng/ }))
    expect(screen.getByTestId('sale-price')).toHaveValue('11.000.000')
    expect(screen.getByTestId('sale-impact')).toBeInTheDocument()
  })

  it('shares a new payout over several funds, and buys units with each part', async () => {
    const fund = (id: string, name: string, amount: number) => ({ ...leg, withdrawalId: `w${id}`, purchaseId: id, type: 'fund' as const, name, amount, units: amount / 20_000, unitPrice: 20_000, price: 20_000 })
    const { onSaved } = await show({ ...gold, type: 'bank', name: 'VCB', held: { units: null, cost: 9_000_000, price: null }, sale: { ...gold.sale, units: null, unitPrice: null, received: 9_000_000, principal: 8_500_000 }, legs: [fund('a', 'VESAF', 3_000_000), fund('b', 'DCDS', 6_000_000)] })
    expect(screen.queryByTestId('sale-price')).toBeNull()
    type('sale-received', '9.300.000')
    fireEvent.click(screen.getByRole('radio', { name: /Cập nhật toàn bộ/ }))
    expect(screen.getAllByTestId('leg-amount').map((e) => (e as HTMLInputElement).value)).toEqual(['3.100.000', '6.200.000'])
    expect(screen.getAllByTestId('leg-units')[0]).toHaveValue('155')
    type('leg-price', '25.000')
    expect(screen.getAllByTestId('leg-units')[0]).toHaveValue('124')
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(sent).toMatchObject({ units: null, legs: [{ purchase_id: 'a', amount_vnd: 3_100_000, units: 124 }, { purchase_id: 'b', amount_vnd: 6_200_000 }] })
  })

  it('a sale with no move: quantity, price, fee and total stay in step', async () => {
    await show({ ...gold, legs: [] })
    type('sale-units', '2')
    expect(screen.getByTestId('sale-received')).toHaveValue('19.700.000')
    type('sale-fee', '100.000')
    expect(screen.getByTestId('sale-received')).toHaveValue('19.600.000')
    expect(screen.queryByTestId('sale-difference')).toBeNull()
    type('sale-units', '6')
    expect(screen.getByTestId('sale-problem')).toHaveTextContent('không quá số đang có')
  })

  it('a receiving deposit that was renewed keeps its amount and says why', async () => {
    await show({ ...gold, legs: [{ ...leg, locked: 'renewed' }] })
    expect(screen.getByTestId('leg-amount')).toBeDisabled()
    expect(screen.getByTestId('sale-leg')).toHaveTextContent('đã tái tục')
    type('sale-received', '10.000.000')
    expect(screen.getByRole('radio', { name: /Cập nhật toàn bộ/ })).toBeDisabled()
  })

  it('says why a save was refused and keeps what was typed', async () => {
    const { onSaved } = await show({ ...gold, legs: [] })
    for (const [body, words] of [[{ code: 'holding_busy' }, 'đang được sửa ở nơi khác'], [{}, 'Không lưu được']] as const) {
      answer = { ok: false, body }
      type('sale-price', '9.900.000')
      save()
      expect(await screen.findByText(new RegExp(words))).toBeInTheDocument()
    }
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByTestId('sale-price')).toHaveValue('9.900.000')
  })

  it('asks before typed figures are thrown away', async () => {
    const { onClose } = await show()
    type('sale-received', '10.000.000')
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    expect(onClose).not.toHaveBeenCalled()
    const asked = within(screen.getByTestId('sale-discard'))
    fireEvent.click(asked.getByRole('button', { name: 'Nhập tiếp' }))
    expect(screen.getByTestId('sale-received')).toHaveValue('10.000.000')
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.click(within(screen.getByTestId('sale-discard')).getByRole('button', { name: 'Bỏ' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('offers another try when it could not be opened', async () => {
    global.fetch = vi.fn(async () => ({ ok: false })) as never
    render(<NextIntlClientProvider locale="vi" messages={vi_}><EditSaleSheet saleId="w" desktop={false} onClose={vi.fn()} onSaved={vi.fn()} /></NextIntlClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /Thử lại/ }))
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2))
  })
})
