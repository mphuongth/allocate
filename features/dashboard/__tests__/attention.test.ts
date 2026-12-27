import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attentionItems, type MonthStanding } from '../attention'
import type { DashboardData, DebtData, FundBreakdownItem, GoalData, InsuranceData, LoanGivenData, NonFundUnallocatedItem } from '../contracts'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-10T05:00:00Z')) })
afterEach(() => vi.useRealTimers())

const data = (over: Partial<DashboardData> = {}): DashboardData => ({
  netWorth: {} as never, goals: [], unallocated: { totalValue: 0, funds: [], nonFunds: [] },
  byType: { bank: 0, gold: 0, stock: 0 }, insurance: [], ...over,
})
const goal = (over: Partial<GoalData> = {}) => ({
  goalId: 'g', goalName: 'Nhà', targetAmount: 100, targetDate: '2027-04-01', currentValue: 50, funds: [], nonFunds: [],
  plannedLines: [{ name: 'x', amount: 1, kind: 'bank', until: null }], ...over,
}) as unknown as GoalData
const debt = (over: Partial<DebtData>) => ({ debtId: 'd', debtName: 'Xe', monthlyPayment: 5, outstanding: 100, nextDueDate: '2026-06-12', status: 'due_soon', ...over }) as DebtData
const loan = (over: Partial<LoanGivenData>) => ({ loanId: 'l', borrowerName: 'Bình', remaining: 9, dueDate: '2026-06-01', status: 'overdue', ...over }) as LoanGivenData
const insurance = (over: Partial<InsuranceData>) => ({ insuranceId: 'i', insuranceName: 'An', annualPremium: 12, status: 'upcoming', dueDate: '2026-07-01', ...over }) as InsuranceData
const fund = (over: Partial<FundBreakdownItem> = {}) => ({ fundId: 'f', fundName: 'VESAF', currentValue: 7, navUpdatedAt: '2026-05-20T00:00:00Z', ...over }) as FundBreakdownItem
const deposit = (over: Partial<NonFundUnallocatedItem> = {}) => ({ transactionId: 't', type: 'bank', amount: 10, currentValue: 11, interestRate: 6, expiryDate: '2026-06-09', notes: 'Sổ', units: null, investmentDate: '2025-06-09', ...over }) as NonFundUnallocatedItem
const line = (over = {}) => ({ name: 'VESAF', type: 'fund' as const, amount: 3, contributed: 1, ...over })
const month = (remaining: number, items = [line()]): MonthStanding => ({ remaining, byGoal: [{ goalId: 'g', goalName: 'Nhà', totalAllocated: 0, contributed: 0, isUnallocated: false, items }] })
const ids = (d: DashboardData | null, m: MonthStanding | null = null) => attentionItems(d, m, true).map((i) => i.id)

describe('attentionItems', () => {
  it('has nothing for a new account, or before anything is known', () => {
    expect(ids(null)).toEqual([])
    expect(ids(data())).toEqual([])
  })

  it('puts what is missing or late first, then what is coming, then what has no date to meet', () => {
    const d = data({
      goals: [goal({ funds: [fund()] })], debts: [debt({})], loansGiven: [loan({})], insurance: [insurance({})],
      unallocated: { totalValue: 0, funds: [], nonFunds: [deposit()] },
    })
    const items = attentionItems(d, month(-3), true)
    expect(items.map((i) => [i.id, i.level])).toEqual([
      ['plan', 'now'], ['loan:l', 'now'], ['deposit:t', 'now'], ['debt:d', 'soon'], ['insurance:i', 'soon'],
      ['fund-prices', 'watch'], ['goal:g', 'watch'],
    ])
    expect(items[0].amount).toBe(3)
  })

  it('drops each alert once its condition is gone', () => {
    expect(ids(data({
      goals: [goal({ currentValue: 100 })], debts: [debt({ status: 'on_track' })], loansGiven: [loan({ status: 'paid_off' })],
      insurance: [insurance({ dueDate: '2027-07-01' }), insurance({ status: 'completed' })],
      unallocated: { totalValue: 0, funds: [fund({ navUpdatedAt: '2026-06-08T00:00:00Z' })], nonFunds: [deposit({ expiryDate: '2026-12-01' })] },
    }), month(0))).toEqual([])
  })

  it('asks for contributions only in the last week of the month, and only for what is still open', () => {
    const m = month(5, [line(), line({ name: 'TCB', amount: 4, contributed: 0 }), line({ recorded: true }), line({ skipped: true }), line({ amount: 1 })])
    expect(ids(data(), m)).toEqual([])
    vi.setSystemTime(new Date('2026-06-24T05:00:00Z'))
    expect(attentionItems(data(), m, true)).toEqual([expect.objectContaining({ id: 'contributions', level: 'soon', date: '2026-06-30', count: 2, amount: 6 })])
    vi.setSystemTime(new Date('2026-12-31T05:00:00Z'))
    expect(attentionItems(data(), m, true)[0].date).toBe('2026-12-31')
  })

  it('says a goal without a deadline is never late, and one past its deadline still misses its money', () => {
    expect(ids(data({ goals: [goal({ targetDate: null })] }))).toEqual([])
    expect(attentionItems(data({ goals: [goal({ targetDate: '2026-01-01' })] }), null, true)).toEqual([
      expect.objectContaining({ kind: 'goal', deadlinePassed: true, amount: 50 }),
    ])
  })

  it('gives one alert for all old fund prices, naming a fund held in two goals once', () => {
    expect(attentionItems(data({ unallocated: { totalValue: 0, funds: [fund(), fund({ navUpdatedAt: '2026-05-01T00:00:00Z' }), fund({ fundName: 'Đã bán', currentValue: 0 })], nonFunds: [] } }), null, true))
      .toEqual([expect.objectContaining({ id: 'fund-prices', names: ['VESAF'], date: '2026-05-01', amount: 14 })])
  })

  it('asks for a gold price when there is none or it is old', () => {
    const gold = (at: string | null | undefined) => attentionItems(data({ byType: { bank: 0, gold: 5, stock: 0 }, goldPriceUpdatedAt: at }), null, true).map((i) => i.date)
    expect(gold(null)).toEqual([null])
    expect(gold('2026-05-01T00:00:00Z')).toEqual(['2026-05-01'])
    expect(gold('2026-06-09T00:00:00Z')).toEqual([])
    expect(gold(undefined)).toEqual([])
  })

  it('asks for the units of a purchase still at an estimate', () => {
    expect(ids(data({ estimatedPurchases: [{ transactionId: 'e', amount: 1 } as never] }))).toEqual(['estimate:e'])
  })
})
