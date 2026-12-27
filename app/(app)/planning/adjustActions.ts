import type { AdjustChange, AdjustScope } from '@/features/planning/adjustModel'
import type { RecurringSavingOverride } from '@/features/planning/contracts'

// The writes behind the "adjust the allocation" dialog. They touch plan amounts
// only, never a recorded transaction. Each knows how to put back what it changed,
// so a save that fails half way leaves nothing behind, and a finished one can be undone.

type Step = () => Promise<boolean>

async function send(url: string, method: string, body?: object): Promise<Response | null> {
  const res = await fetch(url, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  }).catch(() => null)
  return res?.ok ? res : null
}
const sent = async (url: string, method: string, body?: object) => (await send(url, method, body)) !== null

async function all(steps: Step[]): Promise<boolean> {
  let ok = true
  for (const step of steps) ok = (await step()) && ok
  return ok
}

interface Ctx {
  planId: string
  /** The month of the plan, "YYYY-MM". */
  ym: string
  scope: AdjustScope
  recurringOverrides: RecurringSavingOverride[]
}

function stepsFor({ line, amount }: AdjustChange, ctx: Ctx): { apply: Step; undo: Step } {
  const plan = `/api/v1/monthly-plans/${ctx.planId}`

  if (line.kind === 'other') {
    const url = `${plan}/other-expenses`
    const row = (amount_vnd: number) => ({ description: line.name, amount_vnd })
    // Adding is the one undo that is not harmless when nothing was changed: a
    // refused removal left the expense where it was, so look before adding.
    const addBack: Step = async () => {
      const rows: { id: string }[] | null = await (await send(url, 'GET'))?.json()
      return !!rows && (rows.some((o) => o.id === line.id) || sent(url, 'POST', row(line.amount)))
    }
    return amount > 0
      ? { apply: () => sent(`${url}/${line.id}`, 'PUT', row(amount)), undo: () => sent(`${url}/${line.id}`, 'PUT', row(line.amount)) }
      : { apply: () => sent(`${url}/${line.id}`, 'DELETE'), undo: addBack }
  }

  if (line.kind === 'dca') {
    const url = `${plan}/dca-amounts`
    const own = (amount_vnd: number) => sent(url, 'POST', { fund_id: line.id, amount_vnd })
    const restoreMonth: Step = () => line.amount === line.base ? sent(`${url}/${line.id}`, 'DELETE') : own(line.amount)
    if (ctx.scope === 'from') {
      const everyMonth = (amount_vnd: number) => sent(url, 'POST', { fund_id: line.id, amount_vnd, from_this_month: true })
      return { apply: () => everyMonth(amount), undo: async () => (await everyMonth(line.base)) && (line.amount === line.base || restoreMonth()) }
    }
    return amount > 0
      ? { apply: () => own(amount), undo: restoreMonth }
      : { apply: () => sent(`${plan}/dca-skips`, 'POST', { fund_id: line.id }), undo: () => sent(`${plan}/dca-skips/${line.id}`, 'DELETE') }
  }

  const url = `${plan}/recurring-saving-overrides`
  const had = ctx.recurringOverrides.find((o) => o.recurring_saving_id === line.id)
  const own = (value: number) => sent(url, 'POST', { recurring_saving_id: line.id, monthly_amount_override_vnd: value })
  const restoreMonth: Step = async () => {
    if (had) return own(had.monthly_amount_override_vnd)
    const rows: { id: string; recurring_saving_id: string }[] | null = await (await send(url, 'GET'))?.json()
    const row = rows?.find((o) => o.recurring_saving_id === line.id)
    return !!rows && (!row || sent(`${url}/${row.id}`, 'DELETE'))
  }
  if (ctx.scope === 'month') return { apply: () => own(amount), undo: restoreMonth }
  const everyMonth = (amount_vnd: number) => sent(`/api/v1/recurring-savings/${line.id}`, 'PUT', { amount_vnd, amount_from: ctx.ym })
  // A month with its own amount does not follow the saving, so it is given the new one.
  return {
    apply: async () => (await everyMonth(amount)) && (!had || own(amount)),
    undo: async () => (await everyMonth(line.base)) && (!had || restoreMonth()),
  }
}

/** Saves the changes one by one. `undo` puts every one of them back. */
export async function saveAdjustments(changes: AdjustChange[], ctx: Ctx): Promise<{ ok: true; undo: Step } | { ok: false }> {
  const undo: Step[] = []
  for (const change of changes) {
    const step = stepsFor(change, ctx)
    undo.unshift(step.undo)
    if (!await step.apply()) {
      await all(undo)
      return { ok: false }
    }
  }
  return { ok: true, undo: () => all(undo) }
}
