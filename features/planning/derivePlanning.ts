import {
  skippedDcaLines, buildByGoal, resolveRecurringSavings, DEPOSIT_BACKED_FULFILLMENT_SOURCES,
  type DcaPlanLine, type GoalRow,
} from '@/lib/planning'
import type {
  MonthlyPlan, FundInvestment, DirectSaving, FixedExpense, InsuranceMember,
  OtherExpense, RecurringSaving, RecurringSavingOverride, RecurringFulfillment, DcaSkip, Fund, Goal, DebtInstallment,
} from './contracts'
import { planIncome, planRemaining } from './planModel'

// Effective monthly totals. A `override === 0` fixed expense is skipped for the
// month; an `excluded` insurance member is skipped; otherwise the override (if
// any) wins over the base amount. Shared verbatim by both planning views.
function getFixedTotal(fixedExpenses: FixedExpense[]) {
  return fixedExpenses.reduce((s, e) => {
    if (e.override === 0) return s
    return s + (e.override ?? e.amount_vnd)
  }, 0)
}

function getInsTotal(insuranceMembers: InsuranceMember[]) {
  return insuranceMembers.reduce((s, m) => {
    if (m.excluded) return s
    return s + (m.monthlyOverride ?? Math.round(m.annual_payment_vnd / 12))
  }, 0)
}

export interface PlanningDerivationsInput {
  plan: MonthlyPlan | null
  investments: FundInvestment[]
  savings: DirectSaving[]
  fixedExpenses: FixedExpense[]
  // Open debts' installments due this month (lib/debts debtInstallmentsForMonth).
  // Read-only, never skipped: they count in full toward the fixed total.
  debtInstallments?: DebtInstallment[]
  insuranceMembers: InsuranceMember[]
  otherExpenses: OtherExpense[]
  recurringSavings: RecurringSaving[]
  recurringSavingOverrides: RecurringSavingOverride[]
  recurringFulfillments: RecurringFulfillment[]
  dcaSkips: DcaSkip[]
  dcaPlans?: DcaPlanLine[]
  funds: Fund[]
  goals: Goal[]
  isVI: boolean
  // The month on screen, "YYYY-MM". The plan pages backwards, and a link lost in
  // August was still intact in July — the warning must not reach months that
  // predate it (#655).
  ym?: string
  // What this month's savings challenge has set aside so far; it comes off
  // "Còn lại" (planRemaining).
  challengeSavedVnd?: number
}

/**
 * The planning page's derived model: the by-goal allocation rows and the
 * salary-vs-outflow totals. Pure, so the dashboard reads a month exactly as the
 * plan page shows it.
 */
export function derivePlanning(input: PlanningDerivationsInput) {
  const {
    plan, investments, savings, fixedExpenses, insuranceMembers, otherExpenses,
    recurringSavings, recurringSavingOverrides, recurringFulfillments, dcaSkips, dcaPlans, funds, goals, isVI, ym,
  } = input

  const goalsById = new Map(goals.map(g => [g.goal_id, g.goal_name]))
  const resolvedRecurring = resolveRecurringSavings(recurringSavings, recurringSavingOverrides, ym)

  // Skipped DCA funds are no longer seeded as rows, so synthesize struck-through
  // lines from the fund config + the plan's skip list.
  // …and a skip that parked the DCA in a deposit carries it (lib/planning).
  const skippedDcaInvestments = skippedDcaLines(funds, dcaSkips, dcaPlans)

  const fulfillments = new Map(recurringFulfillments.map(f => [f.recurring_saving_id, {
    amount: f.amount_vnd,
    countedAsDeposit: DEPOSIT_BACKED_FULFILLMENT_SOURCES.has(f.source),
    depositTxId: f.deposit_tx_id,
  }]))

  // A plan that has ended, or not started, is not in this month at all; a paused one
  // is shown as such. Money recorded for one keeps its line (it is not skipped then).
  const off = new Map([...recurringSavings.map((s) => [s.saving_id, s.off] as const), ...funds.map((f) => [f.id, f.dca_off] as const)])
  const byGoal: GoalRow[] = buildByGoal([...investments, ...skippedDcaInvestments], savings, resolvedRecurring, goalsById, {
    unallocated: isVI ? 'Chưa phân bổ' : 'Unallocated',
  }, fulfillments, (dcaPlans ?? []).filter((p) => !dcaSkips.some((s) => s.fund_id === p.fund_id)))
    .map((g) => ({
      ...g,
      items: g.items.flatMap((i) => {
        const kind = i.skipped ? off.get((i.recurringId ?? i.fundId)!) : null
        return !kind ? [i] : kind === 'paused' ? [{ ...i, off: kind }] : []
      }),
    }))
    .filter((g) => g.items.length > 0 || g.contributed > 0)

  const totalGoals = byGoal.reduce((s, g) => s + g.totalAllocated, 0)
  const contributedTotal = byGoal.reduce((s, g) => s + g.contributed, 0)
  const totalDebt = (input.debtInstallments ?? []).reduce((s, d) => s + d.amount_vnd, 0)
  // A debt's installment is a fixed cost of the month like rent: it sits in the
  // fixed total, so it comes off Còn lại and shows in the allocation card.
  const totalFixed = getFixedTotal(fixedExpenses) + totalDebt
  const totalInsurance = getInsTotal(insuranceMembers)
  const totalOther = otherExpenses.reduce((s, e) => s + e.amount_vnd, 0)
  const totalOutflow = totalGoals + totalFixed + totalInsurance + totalOther
  const challengeSaved = input.challengeSavedVnd ?? 0
  const remaining = plan ? planRemaining(planIncome(plan).available, totalOutflow, challengeSaved) : 0

  return {
    goalsById, resolvedRecurring, skippedDcaInvestments, fulfillments, byGoal,
    totalGoals, contributedTotal, totalFixed, totalDebt, totalInsurance, totalOther, totalOutflow, remaining, challengeSaved,
  }
}
