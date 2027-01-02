import type {
  MonthlyPlan, FundInvestment, DirectSaving, FixedExpense, InsuranceMember, OtherExpense, RecurringSaving,
  RecurringSavingOverride, RecurringFulfillment, DcaSkip, DcaPlanLine, Fund, Goal, DebtInstallment,
} from './contracts'

export type PlanData = {
  plan: MonthlyPlan | null
  investments: FundInvestment[]
  savings: DirectSaving[]
  fixedExpenses: FixedExpense[]
  debtInstallments: DebtInstallment[]
  insuranceMembers: InsuranceMember[]
  otherExpenses: OtherExpense[]
  goals: Goal[]
  funds: Fund[]
  recurringSavings: RecurringSaving[]
  recurringSavingOverrides: RecurringSavingOverride[]
  dcaSkips: DcaSkip[]
  dcaPlans: DcaPlanLine[]
  recurringFulfillments: RecurringFulfillment[]
}

/** What `/api/v1/monthly-plans?full=true` answers, in the shape the plan is worked out from. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the parsed body of our own route
export function planDataFrom(p: any): PlanData & { plan: MonthlyPlan } {
  const overrideMap = new Map(
    (p.fixed_expense_overrides as Array<{ fixed_expense_id: string; monthly_amount_override_vnd: number }>)
      .map((o) => [o.fixed_expense_id, o.monthly_amount_override_vnd])
  )
  const fixedExpenses = (p.fixed_expenses as Array<{ expense_id: string; expense_name: string; amount_vnd: number }>).map((e) => ({
    ...e,
    override: overrideMap.get(e.expense_id),
  }))

  const excludedSet = new Set(
    (p.excluded_insurance as Array<{ member_id: string }>).map((e) => e.member_id)
  )
  const insOverrideMap = new Map(
    (p.insurance_overrides as Array<{ member_id: string; monthly_amount_override_vnd: number }>)
      .map((o) => [o.member_id, o.monthly_amount_override_vnd])
  )
  const insuranceMembers = (p.insurance_members as InsuranceMember[]).map((m) => ({
    ...m,
    excluded: excludedSet.has(m.member_id),
    monthlyOverride: insOverrideMap.get(m.member_id),
  }))

  const plan = { id: p.id, month: p.month, year: p.year, salary_vnd: p.salary_vnd, tax_settlements: p.tax_settlements ?? [] }
  return {
    plan,
    investments: p.fund_investments ?? [],
    savings: p.direct_savings ?? [],
    fixedExpenses,
    debtInstallments: (p.debt_installments ?? []) as DebtInstallment[],
    insuranceMembers,
    otherExpenses: p.other_expenses ?? [],
    goals: p.goals ?? [],
    funds: p.funds ?? [],
    recurringSavings: p.recurring_savings ?? [],
    recurringSavingOverrides: p.recurring_saving_overrides ?? [],
    dcaSkips: p.dca_skips ?? [],
    dcaPlans: p.dca_amounts ?? [],
    recurringFulfillments: p.recurring_fulfillments ?? [],
  }
}
