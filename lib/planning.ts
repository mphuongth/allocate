// Pure planning helpers for the Monthly Plan "By goal" section.
//
// The plan groups recurring contributions by goal: fund investments (incl. DCA),
// one-off direct savings, and recurring bank savings — the new named rules that
// auto-recur each month within an effective period, with per-month skip/override
// layered on top (mirrors fixed expenses). Server-side filters recurring savings
// to those active in the selected month; this module resolves overrides, groups
// by goal, and keeps the Unallocated group (null goal) last.

import { businessYearMonth } from './dates'
import type { OffKind } from './recurringPeriods'

const UNALLOCATED = '__unallocated__'

// A recurring recorded this month via a fulfillment row, and whether that path
// ALSO logged a plan-scoped bank deposit. Book top-up writes a tranche with a
// plan_id (so it's already in directSavings → contributed counts it); maturity-
// combine's re-deposit isn't plan-scoped, so its fulfillment is the only record.
export interface MonthFulfillment {
  amount: number
  countedAsDeposit: boolean
  // The deposit that settled the month, when the fulfillment names one. If it is
  // among the plan's own deposits its money is counted there, not again here.
  depositTxId?: string | null
}

// Fulfillment `source` values whose path also logs a plan-scoped deposit — used
// to set MonthFulfillment.countedAsDeposit so contributed isn't double-counted.
export const DEPOSIT_BACKED_FULFILLMENT_SOURCES = new Set(['recurring-topup'])

// ─── Recurring savings ─────────────────────────────────────────────────────────

export interface RecurringSaving {
  saving_id: string
  name: string
  goal_id: string | null
  amount_vnd: number
  linked_deposit_tx_id?: string | null
  // Stamped when the linked deposit was deleted out from under this saving
  // (#655). Not the same as "unlinked": most savings never had a link.
  unlinked_at?: string | null
  // Whether that deposit was an accumulating book's anchor. A book really was
  // taking the monthly contribution; a plain term deposit never was, so the two
  // losses cannot be described by the same sentence.
  unlinked_from_book?: boolean | null
  // Why the link went: 'deleted' (#655) or 'closed' (#650). A deposit that was
  // fully withdrawn is still on the ledger, so the plan must not call it deleted.
  // Absent on rows stamped before the column existed — all of which were
  // deletions, the only thing that wrote a stamp then.
  unlinked_reason?: string | null
  savings_goals?: { goal_name: string } | null
}

export interface RecurringSavingOverride {
  recurring_saving_id: string
  monthly_amount_override_vnd: number
}

export interface ResolvedSaving {
  id: string
  name: string
  goalId: string | null
  goalName: string | null
  baseAmount: number
  amount: number // effective amount this month (0 when skipped)
  skipped: boolean
  overridden: boolean
  linkedDepositTxId: string | null // an explicitly linked deposit/book, if any
  // The deposit this saving fed was deleted and nothing replaced it (#655), so
  // the monthly contribution no longer reaches the book the user aimed it at.
  // Both halves matter: a stamp on a saving that is linked again is answered.
  linkLost: boolean
  // …and it was a book taking the contribution, not a term deposit the link
  // merely identified. Decides which consequence the warning may claim.
  linkLostFromBook: boolean | undefined
  linkLostReason: 'deleted' | 'closed'
}

// Was the link already gone by the month being viewed? The plan pages back
// through past months, and a deposit deleted in August was still linked all
// through July — showing July the badge describes a state that month never had.
// The stamp is an instant, so the month it belongs to is the BUSINESS month:
// 18:00 UTC on 31 July is already August in Ho Chi Minh City.
function lostByMonth(unlinkedAt: string | null | undefined, ym?: string): boolean {
  if (unlinkedAt == null) return false
  if (!ym) return true
  const { year, month } = businessYearMonth(new Date(unlinkedAt))
  return `${year}-${String(month).padStart(2, '0')}` <= ym
}

// Apply per-month overrides to the active recurring savings. An override of 0
// means "skip this month"; any other positive value replaces the base amount.
// `ym` ("YYYY-MM") is the month being viewed — omit it and a lost link is
// reported regardless of when it was lost.
export function resolveRecurringSavings(
  savings: RecurringSaving[],
  overrides: RecurringSavingOverride[],
  ym?: string,
): ResolvedSaving[] {
  const ovMap = new Map(overrides.map(o => [o.recurring_saving_id, o.monthly_amount_override_vnd]))
  return savings.map(s => {
    const ov = ovMap.get(s.saving_id)
    const hasOv = ov !== undefined
    const skipped = ov === 0
    return {
      id: s.saving_id,
      name: s.name,
      goalId: s.goal_id,
      goalName: s.savings_goals?.goal_name ?? null,
      baseAmount: s.amount_vnd,
      amount: skipped ? 0 : hasOv ? ov! : s.amount_vnd,
      skipped,
      overridden: hasOv && ov! > 0 && ov !== s.amount_vnd,
      linkedDepositTxId: s.linked_deposit_tx_id ?? null,
      linkLost: s.linked_deposit_tx_id == null && lostByMonth(s.unlinked_at, ym),
      // undefined, not false: the repair of a legacy closed book cannot recover
      // whether the target was a book (the group was cleared before it ran), and
      // "not a book" is a claim, not an absence of one.
      linkLostFromBook: s.unlinked_from_book ?? undefined,
      linkLostReason: s.unlinked_reason === 'closed' ? 'closed' : 'deleted',
    }
  })
}

export function recurringSavingsTotal(resolved: ResolvedSaving[]): number {
  return resolved.reduce((s, r) => s + r.amount, 0)
}

// ─── By-goal grouping ───────────────────────────────────────────────────────────

/** A plan's DCA skip, with the deposit it was parked in when it was. */
export interface PlanDcaSkip {
  fund_id: string
  parked_in_tx_id?: string | null
  // PostgREST returns a to-one embed as an object, older clients as an array.
  parked?: ParkedDeposit | ParkedDeposit[] | null
}
interface ParkedDeposit { transaction_id: string; notes: string | null; amount_vnd: number }

/**
 * The lines of a month's skipped DCA funds. They are not seeded as rows, so
 * they are built from the fund config and the plan's skips — and a skip that
 * parked the DCA in a term deposit carries that deposit, so buildByGoal keeps
 * the line planned and says where the money went.
 */
export function skippedDcaLines(
  funds: { id: string; name: string; is_dca?: boolean | null; dca_monthly_amount_vnd?: number | null; dca_goal_id?: string | null }[],
  skips: PlanDcaSkip[],
  dcaPlans: DcaPlanLine[] = [],
): GoalInvestment[] {
  const byFund = new Map(skips.map((s) => [s.fund_id, s]))
  const planned = new Map(dcaPlans.map((p) => [p.fund_id, p.amount_vnd]))
  return funds
    .filter((f) => f.is_dca && f.dca_monthly_amount_vnd && byFund.has(f.id))
    .map((f) => {
      const skip = byFund.get(f.id)!
      const dep = Array.isArray(skip.parked) ? skip.parked[0] : skip.parked
      return {
        goal_id: f.dca_goal_id ?? null,
        amount_vnd: planned.get(f.id) ?? (f.dca_monthly_amount_vnd as number),
        is_dca_seeded: true,
        skipped: true,
        fund_id: f.id,
        funds: { name: f.name },
        ...(skip.parked_in_tx_id && dep
          ? { parked: { transactionId: dep.transaction_id, name: dep.notes ?? null, amount: dep.amount_vnd } }
          : {}),
      }
    })
}

export interface GoalInvestment {
  goal_id: string | null
  amount_vnd: number
  units?: number | null // a recorded buy when non-null; pending DCA row when null
  is_dca_seeded?: boolean
  skipped?: boolean // synthesized: a DCA fund skipped this month
  // …into this term deposit instead (park_dca_in_deposit): the line stays
  // planned and the deposit is what went in.
  parked?: ParkedIn
  fund_id?: string | null
  transaction_id?: string
  funds?: { name: string } | null
  savings_goals?: { goal_name: string } | null
}

/** The term deposit a month's DCA was parked in. */
interface ParkedIn { transactionId: string; name: string | null; amount: number }

export interface GoalDirectSaving {
  goal_id: string | null
  amount_vnd: number
  transaction_id?: string
  // Set on a renewal snapshot: the live deposit it was the first cycle of.
  renewed_from_transaction_id?: string | null
  /** The recurring saving it was recorded for. */
  recurring_saving_id?: string | null
  savings_goals?: { goal_name: string } | null
}

/** What a month plans to put into one DCA fund (plan_dca_amounts). */
export interface DcaPlanLine {
  fund_id: string
  goal_id: string | null
  amount_vnd: number
  /** The month's own amount, not the fund's. */
  is_override?: boolean
  funds?: { name: string; dca_monthly_amount_vnd?: number | null } | null
  savings_goals?: { goal_name: string } | null
}

export interface GoalItem {
  name: string
  type: 'fund' | 'bank'
  /** Planned for the month; recording money never changes it. */
  amount: number
  /** What went in this month, over every deposit or purchase of this line. */
  contributed?: number
  /** The deposits and purchases that make it up. */
  txIds?: string[]
  baseAmount?: number
  isDCA?: boolean
  isFundDca?: boolean // a fund DCA plan line (gets Buy / skip actions)
  fundId?: string | null
  transactionId?: string
  recorded?: boolean // the month is met: as much went in as was planned, or more
  isRecurring?: boolean
  recurringId?: string
  skipped?: boolean
  // A DCA line whose money was parked in a term deposit this month.
  parkedIn?: ParkedIn
  overridden?: boolean
  // An accumulating book this recurring is linked to (its anchor id), if any —
  // the "Saved" pill tops up that book instead of logging a standalone deposit.
  linkedDepositTxId?: string | null
  // That book was deleted and this saving now feeds nothing in particular (#655).
  linkLost?: boolean
  // …and it was a book, so the contribution really has stopped going somewhere.
  // Undefined when that cannot be known (see resolveRecurringSavings).
  linkLostFromBook?: boolean
  // Deleted out from under the saving (#655), or closed by a full withdrawal
  // (#650). Two different things to be told.
  linkLostReason?: 'deleted' | 'closed'
  /** Out of this month because the recurring plan is, not because the month was skipped. */
  off?: OffKind
}

export interface GoalRow {
  goalId: string
  goalName: string
  totalAllocated: number // planned this month (DCA + recurring savings)
  contributed: number // actually logged this month (recorded buys + bank deposits)
  isUnallocated: boolean
  items: GoalItem[]
}

// Merge fund DCA plans, recorded contributions and recurring savings into goal
// groups. PLANNED (totalAllocated) = fund DCA + recurring savings line items.
// CONTRIBUTED = money actually logged this month: recorded fund buys (units set)
// and bank deposits. `goalsById` resolves a goal id to its display name when the
// row doesn't carry one. The Unallocated group (null goal) is sorted last.
/** How far a line's money has come: the plan stays, what went in is measured against it. */
export type ContributionStatus = 'none' | 'partial' | 'full' | 'over'

export function contributionProgress(planned: number, contributed: number): {
  status: ContributionStatus
  /** Still to put in; 0 once the plan is met. */
  remaining: number
  /** Put in beyond the plan. */
  over: number
  /** Share of the plan met, capped at 100. */
  pct: number
} {
  return {
    status: contributed <= 0 ? 'none' : contributed < planned ? 'partial' : contributed === planned ? 'full' : 'over',
    remaining: Math.max(0, planned - contributed),
    over: contributed > 0 ? Math.max(0, contributed - planned) : 0,
    pct: planned > 0 ? Math.min(100, (contributed / planned) * 100) : contributed > 0 ? 100 : 0,
  }
}

export function buildByGoal(
  investments: GoalInvestment[],
  directSavings: GoalDirectSaving[],
  recurring: ResolvedSaving[],
  goalsById: Map<string, string>,
  labels?: { unallocated?: string },
  // Recurring-saving ids → this month's fulfillment. These were recorded via a
  // path the goal+amount deposit match can't see (maturity-combine, book top-up),
  // so we mark the line recorded. We add the amount to contributed ONLY when the
  // path didn't also log a plan-scoped deposit (countedAsDeposit=false) — else
  // the deposit already counts it in the directSavings loop and we'd double-count.
  fulfillments?: Map<string, MonthFulfillment>,
  // What the month plans for each DCA fund (plan_dca_amounts). A fund without one
  // is read off its seeded row, planned at whatever that row holds.
  dcaPlans: DcaPlanLine[] = [],
): GoalRow[] {
  const unallocatedLabel = labels?.unallocated ?? 'Unallocated'
  const map = new Map<string, GoalRow>()

  const ensure = (goalId: string | null, name?: string | null): GoalRow => {
    const key = goalId ?? UNALLOCATED
    if (!map.has(key)) {
      const isUnallocated = goalId == null
      map.set(key, {
        goalId: key,
        goalName: isUnallocated ? unallocatedLabel : name || goalsById.get(goalId!) || 'Unassigned',
        totalAllocated: 0,
        contributed: 0,
        isUnallocated,
        items: [],
      })
    }
    return map.get(key)!
  }

  const plannedFunds = new Set(dcaPlans.map((p) => p.fund_id))
  for (const p of dcaPlans) {
    const rows = investments.filter((i) => i.fund_id === p.fund_id && !i.skipped)
    // The holding may have moved to another goal since, plan line and all.
    const first = rows.find((i) => i.is_dca_seeded && i.units != null)
    const goalId = first ? first.goal_id : p.goal_id
    // Only this fund for this goal: a purchase turned to another is not this line's.
    const bought = rows.filter((i) => i.units != null && (i.is_dca_seeded || i.goal_id === goalId))
    const contributed = bought.reduce((s, i) => s + i.amount_vnd, 0)
    const row = ensure(goalId, first?.savings_goals?.goal_name ?? p.savings_goals?.goal_name)
    row.totalAllocated += p.amount_vnd
    row.items.push({
      name: p.funds?.name ?? first?.funds?.name ?? 'Unknown fund',
      type: 'fund', amount: p.amount_vnd, baseAmount: p.funds?.dca_monthly_amount_vnd ?? p.amount_vnd, contributed,
      txIds: bought.flatMap((i) => i.transaction_id ?? []),
      isDCA: true, isFundDca: true, fundId: p.fund_id,
      transactionId: rows.find((i) => i.is_dca_seeded && i.units == null)?.transaction_id,
      recorded: contributed > 0 && contributed >= p.amount_vnd,
      // A month pinned at the fund's own amount has nothing of its own to announce.
      overridden: !!p.is_override && p.amount_vnd !== p.funds?.dca_monthly_amount_vnd,
    })
  }

  for (const inv of investments) {
    const row = ensure(inv.goal_id, inv.savings_goals?.goal_name)
    const recorded = inv.units != null

    if (inv.skipped && inv.parked) {
      // Parked in a deposit: still this month's plan for the goal. The deposit
      // itself counts toward contributed with the other bank deposits below.
      row.totalAllocated += inv.amount_vnd
      row.items.push({
        name: inv.funds?.name ?? 'Unknown fund',
        type: 'fund', amount: inv.amount_vnd, baseAmount: inv.amount_vnd,
        isDCA: true, isFundDca: true, fundId: inv.fund_id, skipped: false,
        parkedIn: inv.parked, txIds: [inv.parked.transactionId],
      })
      continue
    }

    if (inv.skipped) {
      // A DCA fund skipped this month — show it struck through, 0 planned.
      row.items.push({
        name: inv.funds?.name ?? 'Unknown fund',
        type: 'fund', amount: 0, baseAmount: inv.amount_vnd,
        isDCA: true, isFundDca: true, fundId: inv.fund_id, skipped: true,
      })
      continue
    }

    if (inv.is_dca_seeded && !plannedFunds.has(inv.fund_id ?? '')) {
      // A planned DCA line. Counts toward planned; toward contributed once logged.
      row.totalAllocated += inv.amount_vnd
      row.items.push({
        name: inv.funds?.name ?? 'Unknown fund',
        type: 'fund', amount: inv.amount_vnd, contributed: recorded ? inv.amount_vnd : 0,
        isDCA: true, isFundDca: true, fundId: inv.fund_id,
        transactionId: inv.transaction_id, recorded,
      })
    }
    // Any recorded buy (DCA or ad-hoc) is money that actually went in.
    if (recorded) row.contributed += inv.amount_vnd
  }

  // Logged bank deposits, pooled per goal by amount. They count as contributed
  // and also let us mark the matching recurring-saving line as recorded this
  // month (the deposit isn't linked to a specific saving, so we match greedily
  // on goal + amount — one deposit completes one planned line).
  const depositPool = new Map<string, { amount: number; id?: string }[]>()
  // A deposit a DCA was parked in belongs to that DCA line, never to a
  // recurring saving that happens to share its amount — matched by the live
  // id, or, after a renewal, by the first cycle that now carries the month.
  const parkedIds = new Set(investments.flatMap((inv) => (inv.parked ? [inv.parked.transactionId] : [])))
  // Likewise a deposit a fulfillment names: it settled that saving, even if the
  // saving's amount or goal was edited since (#899).
  const settlingIds = new Set([...(fulfillments?.values() ?? [])].flatMap((f) => f.depositTxId ?? []))
  const settledHere = new Map<string, number>()
  // Deposits recorded for a saving, at any amount, and as many as it took.
  const linked = new Map<string, { ids: Set<string>; txIds: string[]; total: number }>()
  for (const sav of directSavings) {
    const row = ensure(sav.goal_id, sav.savings_goals?.goal_name)
    row.contributed += sav.amount_vnd
    const ids = [sav.transaction_id, sav.renewed_from_transaction_id].filter((id): id is string => !!id)
    const settling = ids.find((id) => settlingIds.has(id))
    if (settling) settledHere.set(settling, sav.amount_vnd)
    if (sav.recurring_saving_id) {
      const l = linked.get(sav.recurring_saving_id) ?? { ids: new Set<string>(), txIds: [], total: 0 }
      ids.forEach((id) => l.ids.add(id))
      if (sav.transaction_id) l.txIds.push(sav.transaction_id)
      l.total += sav.amount_vnd
      linked.set(sav.recurring_saving_id, l)
      continue
    }
    if (settling || ids.some((id) => parkedIds.has(id))) continue
    const key = sav.goal_id ?? UNALLOCATED
    const pool = depositPool.get(key)
    const entry = { amount: sav.amount_vnd, id: sav.transaction_id }
    if (pool) pool.push(entry)
    else depositPool.set(key, [entry])
  }

  for (const r of recurring) {
    const row = ensure(r.goalId, r.goalName)
    const fulfilled = r.skipped ? undefined : fulfillments?.get(r.id)
    const own = linked.get(r.id)
    // A deposit named without being linked was matched at the planned amount of
    // the time, so that is what the month was planned at, even if the saving has
    // been edited since (#899). A linked one pins the month's amount itself.
    const planned = fulfilled?.depositTxId && !own && !r.overridden ? fulfilled.amount : r.amount
    row.totalAllocated += planned
    // A non-skipped recurring line is "recorded" if it has a fulfillment row for
    // the month (maturity-combine / book top-up), or — failing that — once a
    // deposit of the same amount toward the same goal has been logged. We check
    // the fulfillment first and don't touch the pool when it hits, so a fulfilled
    // line never eats a deposit that a sibling line should match. A combine
    // fulfillment also counts toward contributed (its re-deposit isn't plan-scoped,
    // so this is the only place its money lands → drives the progress bar); a
    // top-up fulfillment does NOT, since its tranche already counts in directSavings.
    let contributed = own?.total ?? 0
    const txIds = [...(own?.txIds ?? [])]
    if (!r.skipped) {
      if (fulfilled && !(fulfilled.depositTxId && own?.ids.has(fulfilled.depositTxId))) {
        // The deposit it names may have been edited since: what it holds now counts.
        if (fulfilled.depositTxId) txIds.push(fulfilled.depositTxId)
        contributed += (fulfilled.depositTxId && settledHere.get(fulfilled.depositTxId)) || fulfilled.amount
        const counted = fulfilled.countedAsDeposit || (!!fulfilled.depositTxId && settledHere.has(fulfilled.depositTxId))
        if (!counted) row.contributed += fulfilled.amount
      } else if (!own) {
        const pool = depositPool.get(r.goalId ?? UNALLOCATED)
        const i = pool ? pool.findIndex((d) => d.amount === r.amount) : -1
        if (pool && i !== -1) {
          const [{ id }] = pool.splice(i, 1)
          if (id) txIds.push(id)
          contributed = r.amount
        }
      }
    }
    row.items.push({
      name: r.name,
      type: 'bank',
      amount: planned,
      contributed,
      txIds,
      baseAmount: r.baseAmount,
      isRecurring: true,
      recurringId: r.id,
      skipped: r.skipped,
      overridden: r.overridden,
      recorded: !r.skipped && contributed > 0 && contributed >= planned,
      linkedDepositTxId: r.linkedDepositTxId,
      linkLost: r.linkLost,
      linkLostFromBook: r.linkLostFromBook,
      linkLostReason: r.linkLostReason,
    })
  }

  return [...map.values()].sort((a, b) => {
    if (a.isUnallocated) return 1
    if (b.isUnallocated) return -1
    return a.goalName.localeCompare(b.goalName)
  })
}
