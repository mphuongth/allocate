import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { toast } from 'sonner'
import vi_ from '@/messages/vi.json'
import type { LoadedSale } from '../saleFigures'

vi.unmock('next-intl')
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const { default: UndoMoveDialog } = await import('../UndoMoveDialog')

const leg = (name: string, purchaseId: string, amount: number) => ({ withdrawalId: `w-${purchaseId}`, purchaseId, type: 'fund' as const, name, goalId: null, goalName: null, amount, units: 1, unitPrice: 1, fee: 0, price: 1, rate: null, date: '2026-12-01', expiry: null, taken: 0, locked: null })
const loaded = (over: Partial<LoadedSale['sale']> = {}, blocked: LoadedSale['undo']['blocked'] = null, received = 6_200_000): LoadedSale => ({
  sale: {
    type: 'bank', name: 'Sổ gom', goalId: null, goalName: null, held: { units: null, cost: 6_000_000, price: null },
    sale: { id: 'w', date: '2026-12-01', units: null, unitPrice: null, fee: 0, tax: 0, received, principal: 6_000_000, notes: null, affectsProgress: true },
    legs: [leg('QUYA', 'pa', 4_200_000), leg('QUYB', 'pb', 2_000_000)], ...over,
  },
  now: { netWorth: 100_000_000, profit: { total: 5_000_000 } as never, goals: [] },
  undo: { blocked, impact: { source: 6_200_000, destination: -6_150_000, netWorth: 50_000, realized: -200_000, unrealized: 250_000, total: 50_000, contributed: 0, withdrawn: 0, goals: [] } },
})
const onClose = vi.fn(), onDeleted = vi.fn()
let sale: LoadedSale | null
let answer: { ok: boolean; body?: unknown }
const open = async (desktop = false) => {
  render(<NextIntlClientProvider locale="vi" messages={vi_}><UndoMoveDialog txId="pa" desktop={desktop} onClose={onClose} onDeleted={onDeleted} /></NextIntlClientProvider>)
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
}
const plain = (el: HTMLElement) => el.textContent!.replace(/\u00a0/g, ' ')

beforeEach(() => {
  vi.clearAllMocks(); sale = loaded(); answer = { ok: true, body: {} }
  global.fetch = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'DELETE'
    ? { ok: answer.ok, json: async () => answer.body } : { ok: !!sale, json: async () => sale })) as never
})

describe('deleting a move', () => {
  it.each([true, false])('names everything that goes and what is left (desktop: %s)', async (desktop) => {
    await open(desktop)
    expect(screen.getByRole('dialog', { name: 'Xóa lần chuyển tài sản?' })).toBeInTheDocument()
    const parts = plain(screen.getByTestId('undo-move-parts'))
    expect(parts).toContain('Tất toánSổ gom'); expect(parts).toMatch(/Chuyển vào QUYA4\.200\.000 ₫/); expect(parts).toMatch(/Chuyển vào QUYB2\.000\.000 ₫/)
    const effect = plain(screen.getByTestId('undo-move-effect'))
    expect(effect).toContain('Số giao dịch sẽ xóa4'); expect(effect).toMatch(/Khôi phục Sổ gom\+6\.200\.000/); expect(effect).toMatch(/Giảm QUYA, QUYB−6\.150\.000/)
    expect(plain(screen.getByTestId('undo-impactNetWorth'))).toMatch(/100\.000\.000 ₫ → 100\.050\.000 ₫/)
    expect(screen.getByRole('button', { name: 'Hủy' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xóa toàn bộ lần chuyển' }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(global.fetch).toHaveBeenCalledWith('/api/v1/investment-transactions/pa', { method: 'DELETE' })
    expect(toast.success).toHaveBeenCalledWith('Đã xóa toàn bộ lần chuyển (4 giao dịch).')
  })

  it('shows money taken out or added on the way', async () => {
    sale = loaded({}, null, 6_500_000); await open()
    expect(plain(screen.getByTestId('undo-move-parts'))).toMatch(/Rút khỏi danh mục300\.000/)
  })
  it('shows money added, and an unnamed gold source by its kind', async () => {
    sale = loaded({ type: 'gold', name: '' }, null, 6_100_000); await open()
    expect(plain(screen.getByTestId('undo-move-parts'))).toMatch(/Bán vàngVàng.*Thêm từ ngoài danh mục100\.000/)
  })
  it('part of a deposit is a withdrawal, not a closing', async () => {
    sale = loaded({ held: { units: null, cost: 9_000_000, price: null } }); await open()
    expect(plain(screen.getByTestId('undo-move-parts'))).toContain('Rút tiền gửiSổ gom')
  })

  it('is blocked by what was sold since: names it, and offers no delete', async () => {
    sale = loaded({}, { reason: 'sold', name: 'QUYB', type: 'fund', by: [{ date: '2026-12-09', amount: 500_000 }] })
    await open()
    expect(screen.getByRole('dialog', { name: 'Chưa xóa được lần chuyển này' })).toBeInTheDocument()
    const text = plain(screen.getByTestId('undo-move-blocked'))
    expect(text).toContain('Một phần QUYB đã được bán'); expect(text).toContain('09/12/2026500.000 ₫'); expect(text).toContain('Chưa có dữ liệu nào bị thay đổi.')
    expect(screen.queryByTestId('undo-move-confirm')).toBeNull()
  })

  it('a refusal is told and changes nothing here; a move already gone reloads', async () => {
    answer = { ok: false, body: { code: 'withdrawal_invariant' } }; await open()
    fireEvent.click(screen.getByTestId('undo-move-confirm'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toast.error).toHaveBeenCalledWith(vi_.deleteTransaction.withdrawal_invariant); expect(onDeleted).not.toHaveBeenCalled()
    answer = { ok: false, body: { code: 'not_found' } }
    fireEvent.click(screen.getByTestId('undo-move-confirm'))
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
  })

  it('cannot be confirmed before it is known what goes, and can be read again', async () => {
    sale = null; await open()
    expect(screen.queryByTestId('undo-move-confirm')).toBeNull()
    sale = loaded(); fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }))
    expect(await screen.findByTestId('undo-move-confirm')).toBeInTheDocument()
  })
})
