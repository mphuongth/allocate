// The planning page's per-row derivations (#603).
//
// The desktop table and the mobile card stack each carried their own copy of
// these: the month-name tables, the by-goal progress bar, an allocation line's
// sublabel (byte-identical in both row files), and the skipped/overridden/amount
// arithmetic for a fixed expense and an insurance member. Same rules, written
// twice, and three of them had already drifted — see the tests.
//
// Deliberately NOT shared: the table rows and the card rows themselves. A phone
// has no room for the Relationship and Default columns, so the two layouts
// genuinely differ; what they must agree on is the *state* each row is in, not
// the markup that shows it.

import type { ContributionStatus, GoalItem, GoalRow } from '@/lib/planning'
import { fmtCompact } from '@/lib/formatters'
import { insuranceNextDueDate } from '@/lib/finance'
import type { FixedExpense, InsuranceMember } from './contracts'

// ─── Month labels ────────────────────────────────────────────────────────────

const SHORT_MONTHS_EN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const SHORT_MONTHS_VI = ['Th1','Th2','Th3','Th4','Th5','Th6','Th7','Th8','Th9','Th10','Th11','Th12']
const LONG_MONTHS_EN  = ['January','February','March','April','May','June','July','August','September','October','November','December']
const LONG_MONTHS_VI  = ['Tháng 1','Tháng 2','Tháng 3','Tháng 4','Tháng 5','Tháng 6','Tháng 7','Tháng 8','Tháng 9','Tháng 10','Tháng 11','Tháng 12']

/**
 * The month a plan is for, as the user reads it. `short` is the compact form
 * the month pickers use.
 */
export function monthLabel(month: number, year: number, isVI: boolean, opts?: { short?: boolean }): string {
  const names = opts?.short
    ? (isVI ? SHORT_MONTHS_VI : SHORT_MONTHS_EN)
    : (isVI ? LONG_MONTHS_VI : LONG_MONTHS_EN)
  return `${names[month - 1]} ${year}`
}

// ─── By-goal rows ────────────────────────────────────────────────────────────

/** The line under an allocation: what happened to it this month, or what it is. */
export function goalItemSublabel(item: GoalItem, isVI: boolean): string {
  if (item.parkedIn) {
    const label = isVI ? 'Gửi tiết kiệm thay' : 'Parked in a deposit'
    return item.parkedIn.name ? `${label} · ${item.parkedIn.name}` : label
  }
  if (item.skipped) return isVI ? 'Bỏ qua tháng này' : 'Skipped this month'
  if (item.overridden) return isVI ? 'Đã ghi đè tháng này' : 'Overridden this month'
  if (item.recorded) {
    return item.type === 'bank'
      ? (isVI ? 'Đã gửi tháng này' : 'Deposited this month')
      : (isVI ? 'Đã mua' : 'Recorded')
  }
  if (item.type === 'fund') return isVI ? 'Quỹ đầu tư' : 'Fund'
  return item.isRecurring
    ? (isVI ? 'Tiết kiệm định kỳ' : 'Recurring saving')
    : (isVI ? 'Tiết kiệm' : 'Direct saving')
}

/** Where a line stands against its plan, in the words the plan uses. */
export function contributionLabel(status: ContributionStatus, isVI: boolean): string {
  switch (status) {
    case 'none': return isVI ? 'Chưa góp' : 'Nothing yet'
    case 'partial': return isVI ? 'Đã góp một phần' : 'Partly in'
    case 'full': return isVI ? 'Đã góp đủ' : 'Fully in'
    case 'over': return isVI ? 'Đã góp vượt kế hoạch' : 'Beyond the plan'
  }
}

/**
 * A goal's progress bar: how much of what was planned has actually been logged.
 * The bar caps at 100%, and a goal with nothing planned but money in reads as
 * full — there is no shortfall to show — without being "met", since it had no
 * target to meet.
 */
export function goalProgress(entry: Pick<GoalRow, 'totalAllocated' | 'contributed'>): { pct: number; met: boolean } {
  const { totalAllocated, contributed } = entry
  if (totalAllocated > 0) {
    return {
      pct: Math.min(100, Math.round((contributed / totalAllocated) * 100)),
      met: contributed >= totalAllocated,
    }
  }
  return { pct: contributed > 0 ? 100 : 0, met: false }
}

// ─── Fixed expense / insurance rows ──────────────────────────────────────────

interface PlanLineState {
  /** An override is stored *and* it changes the amount, so it's worth announcing. */
  overridden: boolean
  /** An override row exists at all — what "Restore default" is offered for. */
  hasStoredOverride: boolean
  /** What this month costs. */
  amount: number
  /** What the override input opens on. */
  overrideDefault: number
}

/** A fixed expense line. A skip is stored as `override === 0`. */
export interface FixedExpenseLine extends PlanLineState {
  skipped: boolean
}

/** An insurance line. A skip is stored as its own exclusion row. */
export interface InsuranceLine extends PlanLineState {
  excluded: boolean
  /** The annual premium's monthly share — shown even when overridden. */
  defaultMonthly: number
}

/**
 * A fixed expense this month. `override === 0` is how a skip is stored; any
 * other override wins over the base amount.
 *
 * `overrideDefault` is deliberately never 0: opening "Override amount" on a
 * skipped expense used to offer 0 on desktop, which the sheet refuses to save.
 */
export function fixedExpenseRow(expense: FixedExpense): FixedExpenseLine {
  const { override, amount_vnd } = expense
  const skipped = override === 0
  const hasStoredOverride = override != null
  const amount = skipped ? 0 : (override ?? amount_vnd)
  return {
    skipped,
    overridden: !skipped && hasStoredOverride && override !== amount_vnd,
    hasStoredOverride,
    amount,
    overrideDefault: skipped ? amount_vnd : (override ?? amount_vnd),
  }
}

/**
 * An insurance member this month. The plan spreads the annual premium over
 * twelve months; `excluded` skips the member, and an override replaces the
 * monthly share.
 */
export function insuranceRow(member: InsuranceMember): InsuranceLine {
  const { excluded, monthlyOverride, annual_payment_vnd } = member
  const defaultMonthly = Math.round(annual_payment_vnd / 12)
  const hasStoredOverride = monthlyOverride != null
  return {
    excluded: !!excluded,
    overridden: !excluded && hasStoredOverride && monthlyOverride !== defaultMonthly,
    hasStoredOverride,
    defaultMonthly,
    amount: excluded ? 0 : (monthlyOverride ?? defaultMonthly),
    overrideDefault: monthlyOverride ?? defaultMonthly,
  }
}

/**
 * What a premium will still be missing on its due date (#846): the fee, minus
 * what is recorded toward it, minus what the plan sets aside from this month up
 * to and including the due month. This month counts what its row says (override or
 * skip) less what was already recorded for it, so the same money isn't counted
 * twice; later months count a twelfth of the fee. Null when it is covered, or
 * when there is no due date or no saved amount to judge by.
 */
export function insuranceShortfall(
  member: InsuranceMember,
  now: { year: number; month: number },
): { missing: number; planned: number; due: string } | null {
  const due = insuranceNextDueDate(member.payment_date, member.last_payment_date ?? null, member.prev_payment_date ?? null)
  if (!due || member.cycle_saved_vnd === undefined) return null
  const [dueYear, dueMonth] = due.split('-').map(Number)
  const monthsLeft = (dueYear - now.year) * 12 + (dueMonth - now.month)

  const fee = member.annual_payment_vnd
  const thisMonth = Math.max(0, insuranceRow(member).amount - (member.cycle_saved_this_month_vnd ?? 0))
  const planned = monthsLeft < 0 ? 0 : thisMonth + monthsLeft * (fee / 12)
  const missing = Math.round(fee - member.cycle_saved_vnd - planned)
  // Twelve monthly shares rounded to the đồng can miss the fee by a few đồng.
  return missing < 12 ? null : { missing, planned: Math.round(planned), due }
}

/**
 * The note under a debt's installment line. The plan only shows the debt — its
 * amount and schedule are edited from the dashboard's Debts section — so the
 * line says where to go instead of offering skip/override.
 */
export function debtInstallmentNote(isVI: boolean): string {
  return isVI ? 'Trả góp · sửa ở Tổng quan' : 'Installment · edit on the Dashboard'
}

// ─── Summary ─────────────────────────────────────────────────────────────────

/**
 * What is left of the month's income: income minus what the plan allocates,
 * minus what this month's savings challenge has already set aside. The
 * challenge is a tracker, not a transaction (lib/savingsChallenge), so nothing
 * else counts that money — this is the one place it comes off.
 */
export function planRemaining(salaryVnd: number, allocatedVnd: number, challengeSavedVnd: number): number {
  return salaryVnd - allocatedVnd - challengeSavedVnd
}

/**
 * The share of income the month saves: its goal allocations (fund DCA,
 * recurring savings) and insurance premiums as planned — this app treats
 * insurance as a saving/investment, not spending — plus what the savings
 * challenge has set aside so far (the days ticked, the same money planRemaining
 * takes off). Null when there is no income to divide by — the views show a
 * dash rather than a misleading 0%.
 */
export function savedPercent(saved: { goals: number; insurance: number; challenge: number }, salaryVnd: number): number | null {
  if (salaryVnd <= 0) return null
  return Math.round(((saved.goals + saved.insurance + saved.challenge) / salaryVnd) * 100)
}

/**
 * What the saved share counts, in words, beside the figure itself. Insurance
 * raising "% saved" is a choice of this app, not something a reader can guess
 * (#844), so the parts are named with their amounts.
 */
export function savedPercentNote(saved: { goals: number; insurance: number; challenge: number }, isVI: boolean): string {
  const locale = isVI ? 'vi' : 'en'
  const parts = [
    { l: isVI ? 'mục tiêu' : 'goals', v: saved.goals },
    { l: isVI ? 'bảo hiểm' : 'insurance', v: saved.insurance },
    { l: isVI ? 'thử thách tiết kiệm' : 'savings challenge', v: saved.challenge },
  ]
  const counted = parts.filter((p) => p.v > 0)
  const list = (counted.length ? counted.map((p) => `${p.l} ${fmtCompact(p.v, locale)}`) : parts.map((p) => p.l)).join(' + ')
  return isVI ? `Tỷ lệ tiết kiệm = (${list}) ÷ thu nhập` : `Savings rate = (${list}) ÷ income`
}
