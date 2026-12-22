import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { insurancePendingMonths } from '../finance'

// The monthly plan spreads a premium over the year, but planned money counts as
// saved only once the user confirms it (#845). These are the months to ask about.

const plans = [
  { id: 'jan', year: 2026, month: 1 },
  { id: 'feb', year: 2026, month: 2 },
  { id: 'mar', year: 2026, month: 3 },
]
const member = { annual_payment_vnd: 12_000_000, last_payment_date: null, created_at: '2025-06-01T00:00:00Z' }
const row = (saved_date: string, amount_saved_vnd: number) => ({ saved_date, amount_saved_vnd, created_at: null })
type Input = Parameters<typeof insurancePendingMonths>[0]
const pending = (over: Partial<Input> = {}) =>
  insurancePendingMonths({ plans, excludedPlanIds: [], overrides: [], recorded: [], member, ...over })
const open = (month: string, amount = 1_000_000) => ({ month, amount, closed: false })

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-03-10T05:00:00Z')) })
afterEach(() => { vi.useRealTimers() })

describe('insurancePendingMonths', () => {
  it('asks about each planned month that has arrived, newest first', () => {
    const future = { id: 'apr', year: 2026, month: 4 }
    expect(pending({ plans: [...plans, future] })).toEqual([open('2026-03'), open('2026-02'), open('2026-01')])
  })

  it('goes by the Vietnam month', () => {
    vi.setSystemTime(new Date('2026-02-28T18:00:00Z')) // 1 March in Vietnam
    expect(pending()[0].month).toBe('2026-03')
  })

  it('leaves out a skipped month and uses the amount changed for a month', () => {
    expect(pending({ excludedPlanIds: ['feb'], overrides: [{ plan_id: 'jan', monthly_amount_override_vnd: 700_000 }] }))
      .toEqual([open('2026-03'), open('2026-01', 700_000)])
  })

  it('asks only for what a month still lacks, so no money is recorded twice', () => {
    expect(pending({ recorded: [row('2026-03-05', 1_000_000), row('2026-02-10', 200_000), row('2026-02-20', 200_000)] }))
      .toEqual([open('2026-02', 600_000), open('2026-01')])
  })

  it('takes an amount rounded by hand as the whole month', () => {
    const uneven = { ...member, annual_payment_vnd: 10_000_000 } // 833.333 a month
    expect(pending({ member: uneven, recorded: [row('2026-03-05', 833_000)] }).map((m) => m.month)).toEqual(['2026-02', '2026-01'])
  })

  it('marks the months a paid premium has closed', () => {
    expect(pending({ member: { ...member, last_payment_date: '2026-02-15' } }).map((m) => m.closed)).toEqual([false, true, true])
  })

  // These counted as saved before money had to be confirmed (#845). Leaving them
  // out gave their owner no way back to the total they had.
  it('asks about months planned before the member was added to the app', () => {
    const addedLate = { ...member, created_at: '2026-03-01T00:00:00Z' }
    expect(pending({ member: addedLate }).map((m) => m.month)).toEqual(['2026-03', '2026-02', '2026-01'])
  })

  // Until #917 the app counted the plan by itself, so a payment logged back then
  // came on top of it. Confirming every month has to bring back that same total.
  it('keeps a payment logged before the change on top of the planned month', () => {
    const extra = { saved_date: '2026-02-10', amount_saved_vnd: 400_000, created_at: '2026-02-10T03:00:00Z' }
    const months = pending({ recorded: [extra] })
    const totalBefore = 3 * 1_000_000 + extra.amount_saved_vnd // plan months + logged
    expect(months).toEqual([open('2026-03'), open('2026-02'), open('2026-01')])
    expect(months.reduce((sum, m) => sum + m.amount, extra.amount_saved_vnd)).toBe(totalBefore)
  })

  it('stops asking once such a month is confirmed', () => {
    const extra = { saved_date: '2026-02-10', amount_saved_vnd: 400_000, created_at: '2026-02-10T03:00:00Z' }
    const confirmed = { saved_date: '2026-02-01', amount_saved_vnd: 1_000_000, created_at: '2026-12-23T03:00:00Z' }
    expect(pending({ recorded: [extra, confirmed] }).map((m) => m.month)).toEqual(['2026-03', '2026-01'])
  })
})
