import { useMemo } from 'react'
import { derivePlanning, type PlanningDerivationsInput } from '@/features/planning/derivePlanning'

// The mobile and desktop views share the one derivation, so they can't drift
// (issue #467). Memoized over the inputs themselves: callers build a new object
// on every render.
export function usePlanningDerivations(input: PlanningDerivationsInput) {
  const {
    plan, investments, savings, fixedExpenses, debtInstallments, insuranceMembers, otherExpenses, recurringSavings,
    recurringSavingOverrides, recurringFulfillments, dcaSkips, dcaPlans, funds, goals, isVI, ym, challengeSavedVnd,
  } = input
  return useMemo(() => derivePlanning({
    plan, investments, savings, fixedExpenses, debtInstallments, insuranceMembers, otherExpenses, recurringSavings,
    recurringSavingOverrides, recurringFulfillments, dcaSkips, dcaPlans, funds, goals, isVI, ym, challengeSavedVnd,
  }), [
    plan, investments, savings, fixedExpenses, debtInstallments, insuranceMembers, otherExpenses, recurringSavings,
    recurringSavingOverrides, recurringFulfillments, dcaSkips, dcaPlans, funds, goals, isVI, ym, challengeSavedVnd,
  ])
}
