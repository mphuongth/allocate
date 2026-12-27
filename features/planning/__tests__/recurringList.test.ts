import { describe, it, expect } from 'vitest'
import { dcaEntries, earliestStop, recurringTotals, savingEntries, type DcaRow, type SavingRow } from '../recurringList'
import type { GoalItem } from '@/lib/planning'

const saving = (over: Partial<SavingRow> = {}): SavingRow => ({
  saving_id: 's1', name: 'Gửi tiết kiệm Techcombank', goal_id: 'g1', amount_vnd: 5_000_000, effective_from: null, effective_to: null, linked_deposit_tx_id: null, ...over,
})
const line = (over: Partial<GoalItem>): GoalItem => ({ name: 'x', type: 'bank', amount: 0, ...over })
const one = (over: Partial<SavingRow>, ym = '2026-12', lines: GoalItem[] | null = null) => savingEntries([saving(over)], ym, lines)[0]

describe('savingEntries', () => {
  it('keeps the default apart from what the month on screen plans', () => {
    const e = one({}, '2026-12', [line({ recurringId: 's1', amount: 2_334_488, contributed: 1_000_000 })])
    expect(e).toMatchObject({ base: 5_000_000, planned: 2_334_488, contributed: 1_000_000, state: 'active', until: null, stops: null })
  })
  it('plans nothing for a skipped item, or for one the month does not hold', () => {
    expect(one({}, '2026-12', [line({ recurringId: 's1', amount: 5_000_000, skipped: true })]).planned).toBe(0)
    expect(one({}, '2026-12', []).planned).toBe(0)
  })
  it('expects the default in a month with no plan yet, and nothing while it is off', () => {
    expect(one({}).planned).toBe(5_000_000)
    expect(one({ off_periods: [{ kind: 'paused', from_month: '2026-12-01', to_month: null }] })).toMatchObject({ planned: 0, state: 'paused', until: '2026-11' })
  })
  it('reads the amount of the month on screen, and says what it becomes', () => {
    const history = [{ until_month: '2026-12-01', amount_vnd: 5_000_000 }]
    expect(one({ amount_vnd: 6_000_000, history }, '2026-11')).toMatchObject({ base: 5_000_000, coming: { from: '2026-12', amount: 6_000_000 } })
    expect(one({ amount_vnd: 6_000_000, history }, '2027-01')).toMatchObject({ base: 6_000_000, coming: null })
  })
  it('says when it has not started, has ended, or will stop', () => {
    expect(one({ effective_from: '2027-02-01' }).state).toBe('upcoming')
    expect(one({ effective_to: '2026-10-01' })).toMatchObject({ state: 'ended', until: '2026-10', stops: null })
    expect(one({ effective_to: '2027-03-01' })).toMatchObject({ state: 'active', until: '2027-03', stops: { kind: 'ended', from: '2027-04' } })
    expect(one({ effective_to: '2027-03-01', off_periods: [{ kind: 'paused', from_month: '2027-02-01', to_month: null }] }))
      .toMatchObject({ state: 'active', until: '2027-01', stops: { kind: 'paused', from: '2027-02' } })
  })
})

describe('dcaEntries', () => {
  const fund = (over: Partial<DcaRow> = {}): DcaRow => ({
    id: 'f1', name: 'VESAF', code: 'VESAF', is_dca: true, dca_monthly_amount_vnd: 3_000_000, dca_goal_id: 'g1', history: [], off_periods: [], last_recorded_month: null, ...over,
  })
  it('lists only funds with a DCA, with their own first month', () => {
    const list = dcaEntries([fund(), fund({ id: 'f2', is_dca: false }), fund({ id: 'f3', off_periods: [{ kind: 'not_started', from_month: null, to_month: '2027-01-01' }] })], '2026-12', null)
    expect(list.map((e) => [e.id, e.state, e.from])).toEqual([['f1', 'active', null], ['f3', 'upcoming', '2027-01']])
  })
  it('does not take a recurring saving line for its own', () => {
    expect(dcaEntries([fund()], '2026-12', [line({ fundId: 'f1', isFundDca: true, amount: 2_000_000 })])[0].planned).toBe(2_000_000)
    expect(dcaEntries([fund()], '2026-12', [line({ recurringId: 'f1', amount: 1 })])[0].planned).toBe(0)
  })
})

it('totals: defaults of what runs, against the month’s real plan', () => {
  const list = savingEntries([saving(), saving({ saving_id: 's2', amount_vnd: 1_000_000, effective_to: '2026-10-01' })], '2026-12', [line({ recurringId: 's1', amount: 2_334_488 })])
  expect(recurringTotals(list)).toEqual({ base: 5_000_000, planned: 2_334_488 })
})

it('a stop never reaches back over recorded money', () => {
  expect(earliestStop({ lastRecorded: '2026-12' }, '2026-12')).toBe('2027-01')
  expect(earliestStop({ lastRecorded: '2026-09' }, '2026-12')).toBe('2026-12')
  expect(earliestStop({ lastRecorded: null }, '2026-12')).toBe('2026-12')
})
