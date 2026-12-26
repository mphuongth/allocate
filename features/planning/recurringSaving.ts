import { todayIso } from '@/lib/dates'
import { bustPlanCaches } from './planCache'

// The one way to create a recurring saving, whether it starts in Planning, in a
// goal, or together with a new goal (#842, #913).

/** The form as typed: '' for anything left open. */
export interface RecurringSavingForm {
  name: string
  /** The bank or product it is saved in, when given. */
  product: string
  goal_id: string
  amount_vnd: string
  /** First and last month it applies to, YYYY-MM. */
  effective_from: string
  effective_to: string
  linked_deposit_tx_id: string
}

// Starts in the current month: an open start also counts every month already gone.
export function newRecurringSaving(goal?: { goal_id: string; goal_name: string }): RecurringSavingForm {
  return {
    name: goal?.goal_name ?? '',
    product: '',
    goal_id: goal?.goal_id ?? '',
    amount_vnd: '',
    effective_from: todayIso().slice(0, 7),
    effective_to: '',
    linked_deposit_tx_id: '',
  }
}

export function recurringSavingBody(form: RecurringSavingForm) {
  return {
    name: form.name.trim(),
    product: form.product.trim() || null,
    goal_id: form.goal_id || null,
    amount_vnd: Number(form.amount_vnd),
    effective_from: form.effective_from || null,
    effective_to: form.effective_to || null,
    linked_deposit_tx_id: form.linked_deposit_tx_id || null,
  }
}

export async function postRecurringSaving(form: RecurringSavingForm): Promise<Response> {
  const res = await fetch('/api/v1/recurring-savings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(recurringSavingBody(form)),
  })
  if (res.ok) bustPlanCaches()
  return res
}
