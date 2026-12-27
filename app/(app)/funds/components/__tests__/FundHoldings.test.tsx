import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/vi.json'
import type { Fund } from '@/features/funds/contracts'
import FundHoldings from '../FundHoldings'
import type { HoldingsState } from '../useFundHoldings'

const show = (state: HoldingsState) => render(
  <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
    <FundHoldings state={state} funds={[{ id: 'v', code: 'VESAF' } as Fund]} />
  </NextIntlClientProvider>,
)
const held = (fundId: string, value: number) => ({ fundId, name: `Quỹ ${fundId}`, fundType: 'equity', units: 10, value, profitLoss: -5, realized: 0, share: 50, goals: [
  { goalId: 'a', goalName: 'Mua nhà', units: 6, value: value * 0.6 }, { goalId: null, goalName: null, units: 4, value: value * 0.4 },
] })

describe('FundHoldings', () => {
  it('shows a fund once with its total, its share and the part each goal holds', async () => {
    show({ total: 2000, holdings: [held('v', 1000), held('x', 1000)] })
    expect(screen.getByTestId('fund-holdings-total')).toHaveTextContent('2.000')
    const row = screen.getByTestId('fund-holding-v')
    expect(row).toHaveTextContent(/VESAF.*1\.000.*10,00 CCQ.*2 nơi giữ.*50%/)
    await userEvent.click(within(row).getByText('VESAF'))
    expect(row).toHaveAttribute('open')
    const parts = within(row).getAllByRole('listitem').map((l) => l.textContent)
    expect(parts[0]).toMatch(/Mua nhà600.*6,00 CCQ/)
    expect(parts[1]).toMatch(/Chưa phân bổ400.*4,00 CCQ/)
    expect(parts[2]).toMatch(/−5/)
    expect(screen.getByTestId('fund-holding-x')).toHaveTextContent('Quỹ x')
  })

  it('adds what sales of the fund have made, when there were any', () => {
    show({ total: 1000, holdings: [{ ...held('v', 1000), realized: 1_450_000 }] })
    expect(screen.getByTestId('fund-realized')).toHaveTextContent('Lãi/lỗ đã thực hiện+1.450.000 ₫')
  })

  it('keeps a long list short until asked', async () => {
    show({ total: 6, holdings: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => held(id, 1)) })
    expect(screen.queryByTestId('fund-holding-f')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Xem thêm 2 quỹ' }))
    expect(screen.getByTestId('fund-holding-f')).toBeInTheDocument()
  })

  it.each([[{ total: 0, holdings: [] }, /chưa nắm giữ quỹ nào/], ['error', /Chưa tải được danh mục/], ['loading', /Đang tải/]] as [HoldingsState, RegExp][])('says so when there is nothing to list', (state, text) => {
    show(state)
    expect(screen.getByText(text)).toBeInTheDocument()
  })
})
