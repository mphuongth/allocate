import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { NavigationProvider, useNavigation } from '@/components/navigation/NavigationContext'
import Sidebar from '@/components/navigation/Sidebar'
import MobileBottomTabs from '@/components/navigation/MobileBottomTabs'
import RecentActivityCard from '@/app/assets/components/RecentActivityCard'
import TransactionsOverlay from '../TransactionsOverlay'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ usePathname: () => '/funds' }))

const row = (over: object) => ({
  goal_id: null, unit_price: null, units: null, interest_rate: null, expiry_date: null, fund_id: null, notes: null,
  transaction_type: 'investment', asset_type: 'bank', investment_date: '2026-06-01', amount_vnd: 10_000_000, savings_goals: null, ...over,
})
const deposit = row({ transaction_id: 't1', notes: 'Techcombank', interest_rate: 6, expiry_date: '2026-12-01' })
const withdrawal = row({ transaction_id: 't2', transaction_type: 'withdrawal', parentNotes: 'VPBank', amount_vnd: 3_000_000 })

function Tabs() {
  const { openTransactions } = useNavigation()
  return <MobileBottomTabs onAdd={() => {}} onTransactions={() => openTransactions('mobile')} />
}

it('transactions-reachable', async () => {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => Promise.resolve({
    ok: true, status: 200,
    json: async () => init?.method === 'DELETE' ? {}
      : url.includes('investment-transactions') ? { transactions: [deposit, withdrawal], total: 2 } : {},
  }))
  vi.stubGlobal('fetch', fetchMock)
  const onChanged = vi.fn()
  render(
    <NavigationProvider userName="A">
      <Sidebar email="a@b.com" initials="A" />
      <Tabs />
      <RecentActivityCard locale="en" desktop onChanged={onChanged} />
      <TransactionsOverlay />
    </NavigationProvider>,
  )

  // A row of Recent activity opens that transaction, not the whole list.
  const [depositRow, withdrawalRow] = await screen.findAllByTestId('recent-activity-row')
  fireEvent.click(depositRow)
  let detail = within(await screen.findByRole('dialog', { name: 'detailTitle' }))
  expect(detail.getByText('Techcombank')).toBeInTheDocument()
  expect(detail.getByText('₫ 10.000.000')).toBeInTheDocument()
  expect(detail.getByText('6%')).toBeInTheDocument()
  expect(screen.queryByTestId('tx-ledger')).not.toBeInTheDocument()

  // From there it can be edited...
  fireEvent.click(detail.getByRole('button', { name: 'edit' }))
  const editor = await screen.findByRole('dialog', { name: 'editTitle' })
  await waitFor(() => expect(within(editor).getByLabelText('principal')).toHaveValue('10.000.000'))
  fireEvent.click(within(editor).getByText('cancel'))

  // ...or deleted, after which the stale detail is gone and the page reloads.
  fireEvent.click(detail.getByRole('button', { name: 'delete' }))
  await waitFor(() => expect(screen.getByTestId('tx-ledger-delete-confirm')).toBeEnabled())
  fireEvent.click(screen.getByTestId('tx-ledger-delete-confirm'))
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(fetchMock.mock.calls.some(([u, i]) => i?.method === 'DELETE' && u.endsWith('/t1'))).toBe(true)
  await waitFor(() => expect(screen.queryByTestId('tx-detail')).not.toBeInTheDocument())

  // A withdrawal opens its own editor.
  fireEvent.click(withdrawalRow)
  detail = within(await screen.findByRole('dialog', { name: 'detailTitle' }))
  fireEvent.click(detail.getByRole('button', { name: 'edit' }))
  expect(await screen.findByTestId('withdraw-received-input')).toHaveValue('3.000.000')
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

  // Both menus, the sidebar and the phone's bottom bar, reach the full list from any page.
  for (const entry of screen.getAllByRole('button', { name: 'transactions' })) {
    fireEvent.click(entry)
    expect(await screen.findByTestId('tx-ledger')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('tx-ledger')).not.toBeInTheDocument())
  }
  expect(screen.getAllByRole('button', { name: 'transactions' })).toHaveLength(2)
}, 20_000)
