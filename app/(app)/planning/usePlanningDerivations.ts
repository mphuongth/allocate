import { useMemo } from 'react'
import {
  skippedDcaLines,
  buildByGoal,
  resolveRecurringSavings,
  DEPOSIT_BACKED_FULFILLMENT_SOURCES,
  type DcaPlanLine,
  type GoalRow,
} from '@/lib/planning'
import type {
  MonthlyPlan, FundInvestment, DirectSaving, FixedExpense, InsuranceMember,
  OtherExpense, RecurringSaving, RecurringSavingOverride, RecurringFulfillment, DcaSkip, Fund, Goal, DebtInstallment,
} from '@/features/planning/contracts'
import { planRemaining } from '@/features/planning/planModel'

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

// The single source of truth for the planning page's derived model: the by-goal
// allocation rows and the salary-vs-outflow totals. Extracted so the mobile and
// desktop views can't drift (issue #467); the block was previously copy-pasted
// into both, modulo local variable names.
export function usePlanningDerivations(input: PlanningDerivationsInput) {
  const {
    plan, investments, savings, fixedExpenses, insuranceMembers, otherExpenses,
    recurringSavings, recurringSavingOverrides, recurringFulfillments, dcaSkips, funds, goals, isVI, ym,
  } = input
  const dcaPlans = input.dcaPlans

  const goalsById = useMemo(() => new Map(goals.map(g => [g.goal_id, g.goal_name])), [goals])

  const resolvedRecurring = useMemo(
    () => resolveRecurringSavings(recurringSavings, recurringSavingOverrides, ym),
    [recurringSavings, recurringSavingOverrides, ym],
  )

  // Skipped DCA funds are no longer seeded as rows, so synthesize struck-through
  // lines from the fund config + the plan's skip list.
  // …and a skip that parked the DCA in a deposit carries it (lib/planning).
  const skippedDcaInvestments = useMemo(() => skippedDcaLines(funds, dcaSkips, dcaPlans), [funds, dcaSkips, dcaPlans])

  const fulfillments = useMemo(
    () => new Map(recurringFulfillments.map(f => [f.recurring_saving_id, {
      amount: f.amount_vnd,
      countedAsDeposit: DEPOSIT_BACKED_FULFILLMENT_SOURCES.has(f.source),
      depositTxId: f.deposit_tx_id,
    }])),
    [recurringFulfillments],
  )

  const byGoal: GoalRow[] = useMemo(
    () => buildByGoal([...investments, ...skippedDcaInvestments], savings, resolvedRecurring, goalsById, {
      unallocated: isVI ? 'Chưa phân bổ' : 'Unallocated',
    }, fulfillments, (dcaPlans ?? []).filter((p) => !dcaSkips.some((s) => s.fund_id === p.fund_id))),
    [investments, skippedDcaInvestments, savings, resolvedRecurring, goalsById, isVI, fulfillments, dcaPlans, dcaSkips],
  )

  const totalGoals = useMemo(() => byGoal.reduce((s, g) => s + g.totalAllocated, 0), [byGoal])
  const contributedTotal = useMemo(() => byGoal.reduce((s, g) => s + g.contributed, 0), [byGoal])
  const debtInstallments = input.debtInstallments
  const totalDebt = useMemo(() => (debtInstallments ?? []).reduce((s, d) => s + d.amount_vnd, 0), [debtInstallments])
  // A debt's installment is a fixed cost of the month like rent: it sits in the
  // fixed total, so it comes off Còn lại and shows in the allocation card.
  const totalFixed = useMemo(() => getFixedTotal(fixedExpenses), [fixedExpenses]) + totalDebt
  const totalInsurance = useMemo(() => getInsTotal(insuranceMembers), [insuranceMembers])
  const totalOther = useMemo(() => otherExpenses.reduce((s, e) => s + e.amount_vnd, 0), [otherExpenses])
  const totalOutflow = totalGoals + totalFixed + totalInsurance + totalOther
  const challengeSaved = input.challengeSavedVnd ?? 0
  const remaining = plan ? planRemaining(plan.salary_vnd, totalOutflow, challengeSaved) : 0

  return {
    goalsById, resolvedRecurring, skippedDcaInvestments, fulfillments, byGoal,
    totalGoals, contributedTotal, totalFixed, totalDebt, totalInsurance, totalOther, totalOutflow, remaining, challengeSaved,
  }
}
