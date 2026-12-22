import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import RecentActivityCard from '../RecentActivityCard'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }))
vi.mock('../AddTransactionSheet', () => ({ default: () => null }))

const row = (id: string) => ({
  transaction_id: id, transaction_type: 'investment', asset_type: 'fund', funds: { id, name: `Fund ${id}`, nav: 1 },
  investment_date: '2026-06-01', amount_vnd: 1_000_000, savings_goals: null,
})
const names = () => screen.getAllByTestId('tx-ledger-row').map((r) => /Fund [a-c]/.exec(r.textContent ?? '')?.[0])

it('ledger-first-load-speed', async () => {
  const answers: ((r: unknown) => void)[] = []
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url.includes('limit=5')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [row('a'), row('b')], total: 3 }) })
    if (url.includes('investment-transactions')) return new Promise((r) => { answers.push(r) })
    return Promise.resolve({ ok: true, json: async () => ({}) })
  }))
  render(<RecentActivityCard locale="en" desktop />)
  await screen.findAllByTestId('recent-activity-row')

  // The full list has not answered: the rows Overview has are there at once.
  fireEvent.click(screen.getByTestId('recent-activity-view-all'))
  expect(names()).toEqual(['Fund a', 'Fund b'])
  expect(screen.getByText('loadingMore')).toBeInTheDocument()

  // The real list takes their place, it is not added under them.
  await act(async () => answers[0]({ ok: true, json: async () => ({ transactions: ['a', 'b', 'c'].map(row), total: 3 }) }))
  expect(names()).toEqual(['Fund a', 'Fund b', 'Fund c'])
  expect(screen.queryByText('loadingMore')).not.toBeInTheDocument()

  // Rows that vanish into "no transactions" would be a lie: a failed load says so.
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.click(screen.getByTestId('recent-activity-view-all'))
  expect(names()).toEqual(['Fund a', 'Fund b'])
  await act(async () => answers[1]({ ok: false }))
  expect(screen.getByTestId('load-error')).toBeInTheDocument()
  expect(screen.queryByText('empty')).not.toBeInTheDocument()
})
