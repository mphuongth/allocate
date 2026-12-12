// Folding a month's recurring saving into a new deposit.
//
// A recurring saving is a plan rule, not a row: once its month arrives the
// overview synthesizes the contribution (lib/finance realizedRecurringContributions)
// unless something says the month is already in a real deposit. A deposit of
// exactly the planned amount says so by matching month + goal + amount. A deposit
// that holds the month's saving ON TOP of other money — a deposit split out of a
// settled one, plus this month's 3.5M — cannot match, so the 3.5M was counted
// twice: inside the deposit and again as the synthesized contribution.
//
// The fold records an explicit fulfillment for the month, tied to that deposit
// (create_deposit_folding_recurring). This decides whether the fold is allowed
// and for how much; the route asks it before calling the RPC.

export interface FoldSaving {
  goal_id: string | null
  amount_vnd: number
  effective_from: string | null
  effective_to: string | null
}

type FoldRefusal = 'other_goal' | 'not_active' | 'skipped' | 'exceeds_deposit'

export type FoldCheck = { ok: true; amount: number } | { ok: false; reason: FoldRefusal }

export function recurringFoldAmount({ saving, depositGoalId, ym, overrideAmount, depositAmount }: {
  saving: FoldSaving
  depositGoalId: string | null
  /** 'YYYY-MM' — the business month of the deposit's date. */
  ym: string
  /** This month's plan override for the saving: null = none, 0 = skipped. */
  overrideAmount: number | null
  depositAmount: number
}): FoldCheck {
  // The saving feeds one goal; folding it into another would leave its own goal
  // short by the month and credit a goal the plan never pointed at.
  if (!saving.goal_id || saving.goal_id !== depositGoalId) return { ok: false, reason: 'other_goal' }
  // Same month-granular, inclusive window realizedRecurringContributions uses.
  if (saving.effective_from && saving.effective_from.slice(0, 7) > ym) return { ok: false, reason: 'not_active' }
  if (saving.effective_to && saving.effective_to.slice(0, 7) < ym) return { ok: false, reason: 'not_active' }
  if (overrideAmount === 0) return { ok: false, reason: 'skipped' }
  const amount = overrideAmount ?? saving.amount_vnd
  if (amount > depositAmount) return { ok: false, reason: 'exceeds_deposit' }
  return { ok: true, amount }
}
