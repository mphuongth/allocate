// The monthly plan's contracts (#603).
//
// These are the shapes `/api/v1/monthly-plans?full=true` returns and the two
// planning views render. They were declared inside `PlanningClient.tsx` — a
// `'use client'` component — which meant the shared derivations, actions and
// row model all had to import a type out of `app/`, the wrong direction under
// docs/architecture.md. `PlanningClient` re-exports them, so existing imports
// keep working.

import type { OffKind } from '@/lib/recurringPeriods'
import type { TaxSettlement } from '@/lib/taxSettlements'

export type { DcaPlanLine } from '@/lib/planning'

export interface MonthlyPlan {
  id: string
  month: number
  year: number
  /** What the user typed. What the month really has is `planIncome` (planModel). */
  salary_vnd: number
  /** The yearly tax settlements that come through this month's pay. */
  tax_settlements?: TaxSettlement[]
}

export interface FundInvestment {
  transaction_id: string
  plan_id: string
  fund_id: string
  goal_id: string | null
  amount_vnd: number
  units: number | null
  unit_price: number | null
  investment_date: string | null
  is_dca_seeded: boolean
  funds: { name: string; nav: number } | null
  savings_goals: { goal_name: string } | null
}

export interface DirectSaving {
  transaction_id: string
  plan_id: string
  goal_id: string | null
  amount_vnd: number
  interest_rate: number | null
  expiry_date: string | null
  investment_date: string
  recurring_saving_id?: string | null
  savings_goals: { goal_name: string } | null
}

export interface FixedExpense {
  expense_id: string
  expense_name: string
  amount_vnd: number
  category?: string
  override?: number // overridden monthly amount if set
}

// A debt's monthly installment as a line of the plan (lib/debts
// debtInstallmentsForMonth). Read-only here: the debt is edited from the
// dashboard's Debts section.
export interface DebtInstallment {
  debt_id: string
  debt_name: string
  amount_vnd: number
  /** This month's installment has been recorded as paid. */
  paid?: boolean
}

export interface InsuranceMember {
  member_id: string
  member_name: string
  relationship: string
  annual_payment_vnd: number
  payment_date: string | null
  last_payment_date?: string | null
  /** The due date the last payment settled. */
  prev_payment_date?: string | null
  // Recorded toward the premium cycle still open, and the part of it recorded for
  // the current month. Absent in a cached plan predating them.
  cycle_saved_vnd?: number
  cycle_saved_this_month_vnd?: number
  excluded?: boolean
  monthlyOverride?: number
}

export interface OtherExpense {
  id: string
  plan_id: string
  description: string
  amount_vnd: number
  created_at: string
}

export interface RecurringSaving {
  saving_id: string
  name: string
  goal_id: string | null
  amount_vnd: number
  effective_from: string | null
  effective_to: string | null
  linked_deposit_tx_id?: string | null
  // When the linked deposit was deleted out from under this saving (#655).
  unlinked_at?: string | null
  // Whether that deposit was an accumulating book anchor rather than a single
  // term deposit — it decides which consequence the warning may claim.
  unlinked_from_book?: boolean | null
  savings_goals: { goal_name: string } | null
  /** Why it is not planned in this month, when it is not. */
  off?: OffKind | null
}

export interface RecurringSavingOverride {
  recurring_saving_id: string
  monthly_amount_override_vnd: number
}

// A recurring recorded this month via maturity-combine / book top-up. amount_vnd
// is what was fulfilled; source distinguishes whether a plan-scoped deposit was
// also logged (book top-up) so contributed isn't double-counted.
export interface RecurringFulfillment {
  recurring_saving_id: string
  amount_vnd: number
  source: string
  /** The deposit that settled the month, when one is named. */
  deposit_tx_id?: string | null
}

export interface Fund {
  id: string; name: string; nav: number
  is_dca?: boolean
  dca_monthly_amount_vnd?: number | null
  dca_goal_id?: string | null
  /** Why its DCA is not planned in this month, when it is not. */
  dca_off?: OffKind | null
}

export interface DcaSkip {
  fund_id: string
  // The term deposit this month's DCA was parked in instead (20261002000002).
  parked_in_tx_id?: string | null
  parked?: { transaction_id: string; notes: string | null; amount_vnd: number } | { transaction_id: string; notes: string | null; amount_vnd: number }[] | null
}
export interface Goal { goal_id: string; goal_name: string }
