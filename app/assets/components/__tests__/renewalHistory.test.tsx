import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fmt } from '@/lib/formatters'
import RecentActivityCard from '../RecentActivityCard'
import TransactionLedgerSheet from '../TransactionLedgerSheet'
import { describeHistoryRow } from '../goalDetailModel'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'vi' }))

// 7,000,000 renewed with its 122,548 of interest: one new event, no new money.
const deposit = {
  goal_id: 'g', asset_type: 'bank', transaction_type: 'investment', unit_price: null, units: null,
  fund_id: null, notes: 'Sổ gom tiền DCA 2 quỹ', savings_goals: { goal_name: 'Hưu trí' },
}
const renewed = {
  ...deposit, transaction_id: 'live', amount_vnd: 7_122_548, investment_date: '2026-12-26', interest_rate: 5, expiry_date: '2027-06-26',
  renewal: { fromTransactionId: 'old', fromExpiryDate: '2026-12-25', carried: 7_000_000, interestAdded: 122_548, interestPaidOut: 0, takenOut: 0, added: 0 },
}
const closed = {
  ...deposit, transaction_id: 'old', amount_vnd: 7_000_000, investment_date: '2026-06-25', interest_rate: 3.5, expiry_date: '2026-12-25',
  renewed_from_transaction_id: 'live', interest_earned_vnd: 122_548,
}

const money = (n: number) => fmt(n).replace(/\s/g, ' ')

let urls: string[]
beforeEach(() => {
  urls = []
  global.fetch = vi.fn((url: string) => {
    urls.push(url)
    return Promise.resolve({ ok: true, json: async () => ({ transactions: [renewed, closed], total: 64, goals: [], funds: [], savings: [] }) })
  }) as unknown as typeof fetch
})

describe('a renewal in the lists', () => {
  it('reads as a renewal in recent activity, not as new money', async () => {
    render(<RecentActivityCard locale="vi" />)
    const rows = await screen.findAllByTestId('recent-activity-row')
    expect(rows[0]).toHaveTextContent('Tái tục tiết kiệm')
    expect(rows[0]).not.toHaveTextContent('+')
    expect(rows[0]).toHaveTextContent(`Lãi nhập gốc: ${money(122_548)}`)
    expect(rows[1]).toHaveTextContent('Gửi tiết kiệm')
    expect(rows[1]).toHaveTextContent('Đã tái tục')
    // The closed cycle is counted here as it is in the goal.
    expect(urls[0]).toContain('include_history=true')
  })

  it('shows in the ledger how the new principal came about, and leaves a closed cycle alone', async () => {
    render(<TransactionLedgerSheet open locale="vi" onClose={() => {}} />)
    const rows = await screen.findAllByTestId('tx-ledger-row')
    expect(urls.find((u) => u.includes('investment-transactions'))).toContain('include_history=true')
    expect(rows[0]).toHaveTextContent('Tái tục tiết kiệm')
    await userEvent.click(rows[0])
    const detail = await screen.findByTestId('tx-detail')
    expect(detail).toHaveTextContent(`Gốc chuyển tiếp${money(7_000_000)}`)
    expect(detail).toHaveTextContent(`Lãi nhập gốc${money(122_548)}`)
    expect(detail).toHaveTextContent(`Gốc kỳ mới${money(7_122_548)}`)
    expect(within(detail).getByRole('button', { name: 'edit' })).toBeInTheDocument()
  })

  it('keeps the closed cycle readable but not editable', async () => {
    render(<TransactionLedgerSheet open locale="vi" onClose={() => {}} />)
    await userEvent.click((await screen.findAllByTestId('tx-ledger-row'))[1])
    const detail = await screen.findByTestId('tx-detail')
    expect(detail).toHaveTextContent('Đã tái tục')
    expect(detail).toHaveTextContent(money(122_548))
    expect(within(detail).queryByRole('button', { name: 'edit' })).toBeNull()
    expect(within(detail).queryByRole('button', { name: 'delete' })).toBeNull()
  })

  it('can only be read, not edited or deleted, for a closed cycle in the desktop table', async () => {
    render(<TransactionLedgerSheet open desktop locale="vi" onClose={() => {}} />)
    const rows = await screen.findAllByTestId('tx-ledger-row')
    expect(within(rows[0]).getAllByRole('button')).toHaveLength(3)
    expect(within(rows[1]).getAllByRole('button')).toEqual([within(rows[1]).getByTestId('tx-ledger-open')])
  })

  it('has the same words and no plus sign in the goal history', () => {
    expect(describeHistoryRow(renewed, false, true)).toMatchObject({ label: 'Tái tục tiết kiệm', sign: '' })
    expect(describeHistoryRow(closed, true, true)).toMatchObject({ label: 'Gửi tiết kiệm' })
  })
})
