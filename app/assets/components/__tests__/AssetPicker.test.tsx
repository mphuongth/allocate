import { useState } from 'react'
import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AssetPicker from '../AssetPicker'
import { collectHoldings, holdingOption } from '../holdings'
import type { DashboardData } from '@/features/dashboard/contracts'
import viMessages from '../../../../messages/vi.json'

const t = (key: string, values: Record<string, string> = {}) =>
  (viMessages.addTx as Record<string, string>)[key].replace(/\{(\w+)\}/g, (_, k) => values[k])
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => (viMessages.addTx as Record<string, string>)[key] }))

const vesaf = { fundId: 'f1', fundName: 'VinaCapital VESAF', fundCode: 'VESAF', currentNAV: 30_000, costBasis: 1, purchasePrice: 1 }
const overview = {
  goals: [
    { goalId: 'g1', goalName: 'Mua nhà', funds: [{ ...vesaf, quantity: 100, currentValue: 3_000_000 }], nonFunds: [{ transactionId: 't1', type: 'bank', amount: 5_000_000, currentValue: 5_200_000, interestRate: 6, units: null, notes: 'Vietcombank' }] },
    { goalId: 'g2', goalName: 'Nghỉ hưu', funds: [{ ...vesaf, quantity: 40.5, currentValue: 1_215_000 }], nonFunds: [] },
  ],
  unallocated: { funds: [], nonFunds: [{ transactionId: 'g9', type: 'gold', amount: 9_000_000, currentValue: 10_000_000, interestRate: null, units: 1, notes: 'PNJ' }] },
} as unknown as DashboardData

function Picker({ onPick = () => {} }: { onPick?: (key: string) => void }) {
  const [value, setValue] = useState('')
  return <AssetPicker field="holding" label="Chọn" testId="p" value={value} onChange={(k) => { setValue(k); onPick(k) }} options={collectHoldings(overview, true).map((h) => holdingOption(h, t, true))} />
}
const rows = () => screen.getAllByTestId('p-option').map((r) => r.textContent)

it('one fund held for two goals is two rows, told apart by goal, units and value', () => {
  render(<Picker />)
  expect(rows()).toEqual([
    'VESAF — VinaCapital VESAFMua nhà · 100,00 CCQGiá trị 3.000.000 ₫',
    'VietcombankMua nhà · Gốc 5.000.000 ₫ · 6%/nămGiá trị 5.200.000 ₫',
    'VESAF — VinaCapital VESAFNghỉ hưu · 40,50 CCQGiá trị 1.215.000 ₫',
    `PNJ${t('pickNoGoal')} · 1 chỉGiá trị 10.000.000 ₫`,
  ].map((s) => expect.stringMatching(s.replace(/ /g, '\\s').replace(/[.()]/g, '\\$&'))))
  // Nothing is chosen for the user.
  expect(screen.queryByTestId('p-picked')).toBeNull()
})

it('is searched by name, code or goal, without accents', () => {
  render(<Picker />)
  const search = (value: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value } })
  search('vesaf nghi huu')
  expect(rows()).toHaveLength(1)
  search('zzz')
  expect(screen.queryAllByTestId('p-option')).toHaveLength(0)
  expect(screen.getByText(viMessages.addTx.pickNone)).toBeInTheDocument()
})

it('works from the keyboard, and the choice can be changed', () => {
  const onPick = vi.fn()
  render(<Picker onPick={onPick} />)
  const box = screen.getByRole('combobox')
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByTestId('p-option')[2].id)
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onPick).toHaveBeenLastCalledWith('fund-f1-g2')
  expect(screen.getByTestId('p-picked')).toHaveTextContent('Nghỉ hưu')
  fireEvent.click(screen.getByTestId('p-change'))
  expect(screen.getAllByRole('option', { selected: true })).toHaveLength(1)
  fireEvent.click(screen.getAllByTestId('p-option')[0])
  expect(onPick).toHaveBeenLastCalledWith('fund-f1-g1')
})
