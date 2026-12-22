import { useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import UnallocatedSection from '../UnallocatedSection'
import EditHoldingSheet, { editTargetFor, type EditHoldingTarget } from '../EditHoldingSheet'
import type { FundBreakdownItem, InvRow } from '@/features/dashboard/contracts'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

const tx = (over: Record<string, unknown>) => ({
  transaction_id: 'acb', transaction_type: 'investment', asset_type: 'bank', investment_date: '2026-01-05',
  amount_vnd: 50_000_000, unit_price: null, units: null, interest_rate: 6, expiry_date: '2027-01-05',
  notes: 'ACB', fund_id: null, goal_id: null, ...over,
})
const ROWS = [
  tx({}),
  tx({ transaction_id: 'buy-1', asset_type: 'fund', fund_id: 'f1', amount_vnd: 1_000_000, units: 50, unit_price: 20_000, investment_date: '2026-02-01' }),
  tx({ transaction_id: 'buy-2', asset_type: 'fund', fund_id: 'f1', amount_vnd: 2_000_000, units: 100, unit_price: 20_000, investment_date: '2026-03-01' }),
  tx({ transaction_id: 'sale', transaction_type: 'withdrawal', asset_type: 'fund', fund_id: 'f1', amount_vnd: 3_000_000 }),
]

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const ids = new URL(url, 'http://x').searchParams.get('ids')?.split(',')
    if (ids) return { ok: true, json: async () => ({ transactions: ROWS.filter((r) => ids.includes(r.transaction_id)) }) }
    if (url.includes('/fund-investments')) {
      return { ok: true, json: async () => [{ id: 'buy-1', goal_id: null }, { id: 'buy-2', goal_id: null }, { id: 'sale', goal_id: null }, { id: 'elsewhere', goal_id: 'g9' }] }
    }
    return { ok: true, json: async () => [] }
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

const noop = () => {}
const deposit = { transactionId: 'acb', type: 'bank', amount: 50_000_000, currentValue: 51_000_000, interestRate: 6, expiryDate: '2027-01-05', investmentDate: '2026-01-05', notes: 'ACB', units: null }
const fund = { fundId: 'f1', fundName: 'VESAF', fundType: 'equity', quantity: 150, currentNAV: 20_000, currentValue: 3_000_000, purchasePrice: 20_000, costBasis: 3_000_000, profitLoss: 0, profitLossPercentage: 0, goalId: null } as unknown as FundBreakdownItem

function Dashboard() {
  const [target, setTarget] = useState<EditHoldingTarget | null>(null)
  return (
    <>
      <UnallocatedSection unallocatedAmount={1} funds={[fund]} nonFunds={[deposit]} onFundClick={noop} onAssignToGoal={noop}
        onSellFund={noop} onAssignNonFundToGoal={noop} onSellNonFund={noop} onEdit={setTarget} />
      <EditHoldingSheet target={target} onClose={() => setTarget(null)} onSaved={noop} desktop={false} />
    </>
  )
}

const editHolding = (name: string) => {
  fireEvent.click(screen.getByText(name))
  fireEvent.click(screen.getByTestId('action-edit'))
}

describe('Edit in a holding’s menu', () => {
  it('edit-in-holding-menu: opens the edit form of the holding’s own transaction', async () => {
    render(<Dashboard />)
    editHolding('ACB')
    expect(await screen.findByDisplayValue('50.000.000')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2026-01-05')).toBeInTheDocument()
  })

  it('asks which purchase first when the holding has several', async () => {
    render(<Dashboard />)
    editHolding('VESAF')
    // Newest first; the sale and another goal's purchase are not offered.
    await waitFor(() => expect(screen.getAllByTestId('edit-holding-choice')).toHaveLength(2))
    fireEvent.click(screen.getAllByTestId('edit-holding-choice')[0])
    expect(await screen.findByDisplayValue('2.000.000')).toBeInTheDocument()
  })

  it('names every deposit of a goal’s accumulating book, and offers no form for a stock', () => {
    const inv = (over: Partial<InvRow>) => ({ id: 'b1', type: 'bank', fund: null, ...over }) as InvRow
    expect(editTargetFor(inv({ tranches: [{ id: 'b2' }, { id: 'b1' }] as InvRow['tranches'] }), 'g1')).toEqual({ transactionIds: ['b2', 'b1'] })
    expect(editTargetFor(inv({ type: 'fund', fund }), 'g1')).toEqual({ fundId: 'f1', goalId: 'g1' })
    expect(editTargetFor(inv({ type: 'stock' }), 'g1')).toBeNull()
  })
})
