import { describe, it, expect } from 'vitest'
import {
  monthLabel,
  fixedExpenseRow,
  insuranceRow,
  insuranceShortfall,
  insuranceOutlook,
  monthInText,
  savedPercentNote,
  savedPercent,
  planRemaining,
  planIncome,
} from '../planModel'
import type { FixedExpense, InsuranceMember } from '../contracts'
import type { GoalItem, GoalRow } from '@/lib/planning'

const goalRow = (over: Partial<GoalRow> = {}): GoalRow => ({
  goalId: 'g1', goalName: 'Emergency', totalAllocated: 0, contributed: 0,
  isUnallocated: false, items: [], ...over,
})

const item = (over: Partial<GoalItem> = {}): GoalItem => ({
  name: 'VESAF', type: 'fund', amount: 1_000_000, ...over,
})

const expense = (over: Partial<FixedExpense> = {}): FixedExpense => ({
  expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 5_000_000, ...over,
})

const member = (over: Partial<InsuranceMember> = {}): InsuranceMember => ({
  member_id: 'm1', member_name: 'Minh', relationship: 'self',
  annual_payment_vnd: 12_000_000, payment_date: null, ...over,
})

describe('monthLabel', () => {
  it('renders the long month in each locale', () => {
    expect(monthLabel(6, 2026, false)).toBe('June 2026')
    expect(monthLabel(6, 2026, true)).toBe('Tháng 6 2026')
  })

  it('renders the short month in each locale', () => {
    expect(monthLabel(6, 2026, false, { short: true })).toBe('Jun 2026')
    expect(monthLabel(6, 2026, true, { short: true })).toBe('Th6 2026')
  })

  // The mobile view carried an English-only copy of the month names, so a
  // Vietnamese user saw "January 2026" in the delete-plan sheet and the empty
  // state while the desktop said "Tháng 1 2026". One table, both surfaces.
  it('covers all twelve months in both locales', () => {
    for (let m = 1; m <= 12; m++) {
      expect(monthLabel(m, 2026, false)).not.toMatch(/undefined/)
      expect(monthLabel(m, 2026, true)).toMatch(/^Tháng \d{1,2} 2026$/)
      expect(monthLabel(m, 2026, true, { short: true })).toMatch(/^Th\d{1,2} 2026$/)
    }
  })
})

describe('fixedExpenseRow', () => {
  it('uses the base amount when there is no override', () => {
    expect(fixedExpenseRow(expense())).toEqual({
      skipped: false, overridden: false, amount: 5_000_000,
      hasStoredOverride: false, overrideDefault: 5_000_000,
    })
  })

  it('treats a zero override as skipped for the month', () => {
    expect(fixedExpenseRow(expense({ override: 0 }))).toMatchObject({
      skipped: true, overridden: false, amount: 0,
    })
  })

  // Desktop pre-filled the override input from `override ?? amount_vnd`, so
  // opening "Override amount" on a *skipped* expense offered 0 — a value the
  // sheet refuses to save. Both surfaces now offer the base amount.
  it('offers the base amount as the override default on a skipped expense', () => {
    expect(fixedExpenseRow(expense({ override: 0 })).overrideDefault).toBe(5_000_000)
  })

  it('uses the override when it differs from the base amount', () => {
    expect(fixedExpenseRow(expense({ override: 6_000_000 }))).toEqual({
      skipped: false, overridden: true, amount: 6_000_000,
      hasStoredOverride: true, overrideDefault: 6_000_000,
    })
  })

  // An override stored at exactly the base amount changes nothing the user can
  // see, so it isn't announced — but it is still restorable.
  it('does not announce an override equal to the base amount', () => {
    expect(fixedExpenseRow(expense({ override: 5_000_000 }))).toMatchObject({
      overridden: false, hasStoredOverride: true, amount: 5_000_000,
    })
  })
})

describe('insuranceRow', () => {
  it('spreads the annual payment over twelve months', () => {
    expect(insuranceRow(member())).toEqual({
      excluded: false, overridden: false, hasStoredOverride: false,
      defaultMonthly: 1_000_000, amount: 1_000_000, overrideDefault: 1_000_000,
    })
  })

  it('rounds the monthly default', () => {
    expect(insuranceRow(member({ annual_payment_vnd: 10_000_000 })).defaultMonthly).toBe(833_333)
  })

  it('zeroes an excluded member but keeps the default visible', () => {
    expect(insuranceRow(member({ excluded: true }))).toMatchObject({
      excluded: true, amount: 0, defaultMonthly: 1_000_000, overrideDefault: 1_000_000,
    })
  })

  it('uses the override when set', () => {
    expect(insuranceRow(member({ monthlyOverride: 1_500_000 }))).toMatchObject({
      overridden: true, hasStoredOverride: true, amount: 1_500_000, overrideDefault: 1_500_000,
    })
  })

  // Desktop announced "(overridden)" for any stored override, mobile only when
  // it differed from the default — the same member read differently on the two
  // surfaces. Announce it only when the amount actually changed, matching how
  // fixed expenses already behaved on both.
  it('does not announce an override equal to the monthly default', () => {
    expect(insuranceRow(member({ monthlyOverride: 1_000_000 }))).toMatchObject({
      overridden: false, hasStoredOverride: true, amount: 1_000_000,
    })
  })

  it('never announces an override on an excluded member', () => {
    expect(insuranceRow(member({ excluded: true, monthlyOverride: 1_500_000 }))).toMatchObject({
      excluded: true, overridden: false, hasStoredOverride: true, amount: 0,
    })
  })
})

describe('savedPercent', () => {
  it('is the planned-goal share of income', () => {
    expect(savedPercent({ goals: 9_000_000, insurance: 0, challenge: 0 }, 30_000_000)).toBe(30)
  })

  // Insurance premiums are a saving/investment to this user, not spending: the
  // "% Tiết kiệm" tile counts them alongside DCA and recurring savings.
  it('counts insurance as saved', () => {
    expect(savedPercent({ goals: 9_000_000, insurance: 3_000_000, challenge: 0 }, 30_000_000)).toBe(40)
  })

  // What the savings challenge has set aside so far — the days ticked, not the
  // month's target — is money saved, and the same money "Còn lại" takes off.
  it("counts what this month's savings challenge has set aside", () => {
    expect(savedPercent({ goals: 9_000_000, insurance: 3_000_000, challenge: 3_000_000 }, 30_000_000)).toBe(50)
  })

  it('rounds to a whole percent', () => {
    expect(savedPercent({ goals: 1_000_000, insurance: 0, challenge: 0 }, 3_000_000)).toBe(33)
  })

  it('is null without income to divide by', () => {
    expect(savedPercent({ goals: 1_000_000, insurance: 500_000, challenge: 100_000 }, 0)).toBeNull()
  })
})

// "Còn lại" is income not yet spoken for. Money the user already set aside in
// this month's savings challenge is spoken for, so it comes off as well.
describe('planRemaining', () => {
  it('is income minus what is allocated', () => {
    expect(planRemaining(20_000_000, 3_000_000, 0)).toBe(17_000_000)
  })

  it("also takes off what this month's savings challenge has set aside", () => {
    expect(planRemaining(20_000_000, 3_000_000, 1_180_000)).toBe(15_820_000)
  })

  it('goes negative when the month is over-committed', () => {
    expect(planRemaining(5_000_000, 4_500_000, 1_000_000)).toBe(-500_000)
  })
})

describe('insuranceShortfall (#846)', () => {
  const now = { year: 2026, month: 12 }
  const member = (over: Partial<InsuranceMember> = {}): InsuranceMember => ({
    member_id: 'i1', member_name: 'Minh', relationship: 'Self', annual_payment_vnd: 12_000_000,
    payment_date: '2026-12-22', last_payment_date: null,
    cycle_saved_vnd: 0, cycle_saved_this_month_vnd: 0, ...over,
  })

  it('takes this month and every month up to the due one off the fee', () => {
    expect(insuranceShortfall(member(), now)).toEqual({ missing: 11_000_000, planned: 1_000_000, due: '2026-12-22' })
    expect(insuranceShortfall(member({ payment_date: '2027-03-01', cycle_saved_vnd: 5_000_000 }), now))
      .toEqual({ missing: 3_000_000, planned: 4_000_000, due: '2027-03-01' })
  })

  it('does not count this month twice once it is recorded', () => {
    expect(insuranceShortfall(member({ cycle_saved_vnd: 1_000_000, cycle_saved_this_month_vnd: 1_000_000 }), now))
      .toMatchObject({ missing: 11_000_000, planned: 0 })
    expect(insuranceShortfall(member({ cycle_saved_vnd: 3_000_000, cycle_saved_this_month_vnd: 3_000_000 }), now))
      .toMatchObject({ missing: 9_000_000, planned: 0 })
  })

  it('follows a skip or an override of this month', () => {
    expect(insuranceShortfall(member({ excluded: true }), now)).toMatchObject({ missing: 12_000_000 })
    expect(insuranceShortfall(member({ monthlyOverride: 4_000_000 }), now)).toMatchObject({ missing: 8_000_000 })
  })

  it('plans nothing before a due date in a month already gone', () => {
    expect(insuranceShortfall(member({ payment_date: '2026-11-30' }), now)).toMatchObject({ missing: 12_000_000, planned: 0 })
  })

  it('judges the next due date once the premium is paid', () => {
    expect(insuranceShortfall(member({ last_payment_date: '2026-12-22', payment_date: '2027-12-22' }), now)).toBeNull()
  })

  it('is quiet when covered, give or take the rounding of a twelfth', () => {
    expect(insuranceShortfall(member({ cycle_saved_vnd: 11_000_000 }), now)).toBeNull()
    expect(insuranceShortfall(member({ annual_payment_vnd: 12_345_678, cycle_saved_vnd: 11 * 1_028_806 }), now)).toBeNull()
  })

  it('is quiet without a due date, or without a saved amount to judge by', () => {
    expect(insuranceShortfall(member({ payment_date: null }), now)).toBeNull()
    expect(insuranceShortfall(member({ cycle_saved_vnd: undefined }), now)).toBeNull()
  })
})

describe('insuranceOutlook', () => {
  const now = { year: 2026, month: 12 }
  it('keeps what is missing today apart from what will be missing on the due date', () => {
    // 3m short today, but the four monthly set-asides up to March cover it.
    const fine = insuranceOutlook(member({ payment_date: '2027-03-01', cycle_saved_vnd: 9_000_000, cycle_saved_this_month_vnd: 0 }), now)
    expect(fine).toMatchObject({ fee: 12_000_000, due: '2027-03-01', saved: 9_000_000, missingNow: 3_000_000, shortAtDue: 0, perMonth: 0 })
    // 3m will be short, spread over December to March.
    const short = insuranceOutlook(member({ payment_date: '2027-03-01', cycle_saved_vnd: 5_000_000, cycle_saved_this_month_vnd: 0 }), now)
    expect(short).toMatchObject({ missingNow: 7_000_000, shortAtDue: 3_000_000, perMonth: 750_000 })
  })
  it('claims nothing about a member whose savings are not known', () => {
    expect(insuranceOutlook(member({ payment_date: null }), now)).toMatchObject({ due: null, saved: null, missingNow: null, shortAtDue: 0 })
  })
})

describe('words for the month and the savings share', () => {
  it('names the month on screen, whichever it is', () => {
    expect(monthInText(1, 2027, true)).toBe('tháng 1/2027')
    expect(monthInText(1, 2027, false)).toBe('Jan 2027')
  })
  it('says that the insurance set-aside is part of the savings share', () => {
    expect(savedPercentNote({ goals: 18_000_000, insurance: 4_500_000, challenge: 0 }, true)).toMatch(/^\(mục tiêu .+ \+ bảo hiểm .+\) ÷ thu nhập$/)
    expect(savedPercentNote({ goals: 0, insurance: 0, challenge: 0 }, true)).toBe('(mục tiêu + bảo hiểm + thử thách tiết kiệm) ÷ thu nhập')
  })
})

describe('planIncome', () => {
  it('is what was typed, less a tax settlement it does not hold yet', () => {
    const s = (incomeStatus: 'adjusted' | 'included' | 'pending') => ({ id: incomeStatus, taxYear: 2026, kind: 'deduction' as const, amount: 8_000_000, payYm: '2027-03', incomeStatus, bonusId: null, note: null })
    expect(planIncome({ salary_vnd: 50_000_000 }).available).toBe(50_000_000)
    expect(planIncome({ salary_vnd: 50_000_000, tax_settlements: [s('adjusted'), s('pending')] }).available).toBe(42_000_000)
    expect(planIncome({ salary_vnd: 42_000_000, tax_settlements: [s('included')] }).available).toBe(42_000_000)
  })
})
