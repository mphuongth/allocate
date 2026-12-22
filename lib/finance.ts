import { businessTodayDate, businessYearMonth } from './dates'

// The single source of truth for a bank term deposit's accrued interest, used by
// the dashboard/net-worth, the goals list and the goal-detail holding rows so
// the same deposit never shows a different value across screens.
//
// Simple (linear) interest pro-rated over the year — `principal × rate × days/365`
// — matching how a held-to-maturity Vietnamese term deposit pays and the
// add-transaction preview. Accrual is capped at maturity (`min(asOf, expiry)`),
// so an unrenewed overdue deposit stops earning at its maturity date rather than
// running forever. A flexible deposit has no expiry: with a rate it accrues to `asOf`,
// without one it stays at its principal. `asOf` defaults to now; pass it to value a
// deposit as of a fixed instant (and for deterministic tests).
export function calcProjectedInterest(
  amount: number,
  rate: number | null,
  investmentDate: string,
  expiryDate?: string | null,
  asOf: number = Date.now()
): number {
  if (!rate || amount <= 0) return 0
  const endMs = expiryDate ? Math.min(asOf, new Date(expiryDate).getTime()) : asOf
  const days = Math.max(0, (endMs - new Date(investmentDate).getTime()) / (1000 * 60 * 60 * 24))
  return amount * (rate / 100) * (days / 365)
}

export function isNavStale(updatedAt: string): boolean {
  const diffMs = Date.now() - new Date(updatedAt).getTime()
  return diffMs / (1000 * 60 * 60 * 24) > 1
}

// Parse a YYYY-MM-DD (or timestamptz) string as a LOCAL midnight date so a plain
// date never slips across a timezone boundary. Only the date portion is used.
function parseLocalDate(value: string): Date | null {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return null
  const dt = new Date(y, m - 1, d)
  return isNaN(dt.getTime()) ? null : dt
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// `paymentDate` is the premium's DUE date: mark-paid rolls it forward a year
// each time a premium is settled. So the next due date is `paymentDate` itself —
// past or future — unless a payment was recorded on/after it (an older row whose
// due date was never rolled forward); then that payment covered the cycle and
// the next due is the first anniversary after it. A due date that has passed
// with no payment is a missed premium, never "covered at signup" (it used to be
// pushed a year out, so a missed premium read as "Chưa đến hạn").
function nextDueDate(paymentDate: string | null, lastPaymentDate: string | null): Date | null {
  if (!paymentDate) return null
  const due = parseLocalDate(paymentDate)
  if (!due) return null
  const last = lastPaymentDate ? parseLocalDate(lastPaymentDate) : null
  if (!last || last < due) return due
  const next = new Date(last.getFullYear(), due.getMonth(), due.getDate())
  if (next <= last) next.setFullYear(next.getFullYear() + 1)
  return next
}

// The next due date as YYYY-MM-DD, for display ("Hạn đóng 01/12/2026").
export function insuranceNextDueDate(
  paymentDate: string | null,
  lastPaymentDate: string | null = null
): string | null {
  const due = nextDueDate(paymentDate, lastPaymentDate)
  return due ? toIsoDate(due) : null
}

export function insuranceStatus(
  paymentDate: string | null,
  lastPaymentDate: string | null = null
): 'on_track' | 'upcoming' | 'overdue' | 'completed' {
  const nextDue = nextDueDate(paymentDate, lastPaymentDate)
  if (!nextDue) return 'on_track'

  const today = businessTodayDate()
  // Overdue only once the due date has actually passed without being settled.
  if (nextDue < today) return 'overdue'

  const thirtyDaysLater = new Date(today)
  thirtyDaysLater.setDate(today.getDate() + 30)
  if (nextDue <= thirtyDaysLater) return 'upcoming'
  return 'on_track'
}

// Returns the calendar year a member's premium was last settled for, but only
// when that payment happened in the current business year — i.e. the current
// cycle is paid. Returns null otherwise. The date is parsed from its parts so a
// plain YYYY-MM-DD string never shifts across a timezone boundary.
export function insurancePaidYear(lastPaymentDate: string | null): number | null {
  if (!lastPaymentDate) return null
  // last_payment_date is a timestamptz, so trim any time part to the date first.
  const [y, m, d] = lastPaymentDate.slice(0, 10).split('-').map(Number)
  const paid = new Date(y, (m ?? 1) - 1, d ?? 1)
  if (isNaN(paid.getTime())) return null
  return paid.getFullYear() === businessYearMonth().year ? paid.getFullYear() : null
}

// A monthly plan exists only once income is set for that month, and its
// insurance allocation counts as saved once the month has arrived — the current
// month or any past month. A future month's allocation is not saved yet.
export function isPlanMonthRealized(year: number, month: number): boolean {
  const { year: nowYear, month: nowMonth } = businessYearMonth()
  return year < nowYear || (year === nowYear && month <= nowMonth)
}

// ─── Recurring savings — realized-saved expansion ──────────────────────────────
// Recurring savings are plan definitions, not logged transactions. Mirroring the
// insurance real-saved model, a recurring saving counts toward its goal once the
// month it applies to has arrived. This expands the definitions into one
// contribution per (realized plan-month × active saving), so the same result
// feeds both the goal progress (dashboard) and the goal history (synthesized
// read-only rows). A month qualifies only when a monthly plan exists for it AND
// the month is realized — matching how insurance allocations are counted.

export interface RecurringSavingDef {
  saving_id: string
  goal_id: string | null
  name: string
  amount_vnd: number
  effective_from: string | null // 'YYYY-MM-DD' (stored as first-of-month) or null = open
  effective_to: string | null
}

export interface RecurringPlanMonth {
  id: string
  year: number
  month: number
}

export interface RecurringSavingOverrideRow {
  plan_id: string
  recurring_saving_id: string
  monthly_amount_override_vnd: number
}

export interface RealizedRecurringContribution {
  savingId: string
  goalId: string | null
  name: string
  amount: number
  date: string // 'YYYY-MM-01' — the realized month
  planId: string
}

// A real bank deposit logged toward a goal for a given month (from the Plan
// page's "Saved" action). When one matches a recurring saving's month + goal +
// amount, it *is* that contribution — so the synthesized row is suppressed to
// avoid double-counting it against the goal and net worth.
export interface LoggedRecurringDeposit {
  id?: string
  month: string // 'YYYY-MM'
  goalId: string | null
  amount: number
}

// A recurring saving explicitly marked as fulfilled for a given month — recorded
// when a maturing term deposit is renewed by folding this month's recurring
// saving into the (now larger) re-deposit. Unlike a logged deposit it is matched
// by saving id + month, not amount, because the combined re-deposit's amount no
// longer equals the recurring amount. Suppresses the synthesized contribution so
// the folded-in amount is not counted twice (once in the deposit, once here).
export interface RecurringFulfillmentRow {
  recurring_saving_id: string
  ym: string // 'YYYY-MM'
  /** What was actually paid; the saving's own amount may have been edited since. */
  amount_vnd?: number
  /** The deposit that settled the month, when one is named. */
  deposit_tx_id?: string | null
}

/** A month a logged deposit settles for a recurring saving. */
interface RecurringDepositMatch<D extends LoggedRecurringDeposit = LoggedRecurringDeposit> {
  savingId: string
  ym: string
  deposit: D
}

export function realizedRecurringContributions(
  savings: RecurringSavingDef[],
  plans: RecurringPlanMonth[],
  overrides: RecurringSavingOverrideRow[],
  loggedDeposits: LoggedRecurringDeposit[] = [],
  fulfillments: RecurringFulfillmentRow[] = [],
  /**
   * Goals already finished. A saving pointed at one of them stops contributing
   * (#722): the finish froze what the goal achieved — these months included —
   * into its completion snapshot, and there is no transaction row for the finish
   * to liquidate, so continuing to synthesize them would count the same money
   * twice, once in the archived result and once in net worth, forever.
   */
  completedGoalIds: ReadonlySet<string> = new Set(),
): RealizedRecurringContribution[] {
  const arrived = plans.filter((p) => isPlanMonthRealized(p.year, p.month))
  return matchRecurringDeposits(savings, arrived, overrides, loggedDeposits, fulfillments, completedGoalIds).contributions
}

/**
 * Settle each recurring saving's month against the deposits logged for it. What a
 * deposit covers comes back in `matched`; what nothing covers, in `contributions`.
 *
 * The match is by month + goal + amount, so it only holds until one of those is
 * edited. Whoever edits them reads `matched` first and pins it as a fulfillment
 * (pinRecordedMonths), or the month is counted twice (#899).
 */
export function matchRecurringDeposits<D extends LoggedRecurringDeposit>(
  savings: RecurringSavingDef[],
  plans: RecurringPlanMonth[],
  overrides: RecurringSavingOverrideRow[],
  deposits: D[],
  fulfillments: RecurringFulfillmentRow[] = [],
  completedGoalIds: ReadonlySet<string> = new Set(),
): { contributions: RealizedRecurringContribution[]; matched: RecurringDepositMatch<D>[] } {
  const fulfilled = new Map(fulfillments.map((f) => [`${f.recurring_saving_id}::${f.ym}`, f]))
  const overrideOf = new Map(overrides.map((o) => [`${o.plan_id}::${o.recurring_saving_id}`, o.monthly_amount_override_vnd]))
  // A deposit named by a fulfillment is spoken for, whatever its amount.
  const named = new Set(fulfillments.map((f) => f.deposit_tx_id).filter(Boolean))

  // Consumable pool of logged deposits keyed by month::goal::amount. Each logged
  // deposit settles one saving (greedy, one-for-one).
  const pool = new Map<string, D[]>()
  const poolKey = (ym: string, goalId: string | null, amount: number) => `${ym}::${goalId ?? ''}::${amount}`
  for (const d of deposits) {
    if (d.id && named.has(d.id)) continue
    const k = poolKey(d.month, d.goalId, d.amount)
    pool.set(k, [...(pool.get(k) ?? []), d])
  }

  const contributions: RealizedRecurringContribution[] = []
  const matched: RecurringDepositMatch<D>[] = []
  for (const p of plans) {
    const ym = `${p.year}-${String(p.month).padStart(2, '0')}`
    const open: { saving: RecurringSavingDef; amount: number }[] = []
    for (const s of savings) {
      // The goal this feeds is finished and archived — see completedGoalIds.
      if (s.goal_id && completedGoalIds.has(s.goal_id)) continue
      // Effective window is inclusive and compared at month (YYYY-MM) granularity.
      if (s.effective_from && s.effective_from.slice(0, 7) > ym) continue
      if (s.effective_to && s.effective_to.slice(0, 7) < ym) continue
      // override 0 = skip this month; any other positive override replaces the base.
      const amount = overrideOf.get(`${p.id}::${s.saving_id}`) ?? s.amount_vnd
      if (amount <= 0) continue
      const f = fulfilled.get(`${s.saving_id}::${ym}`)
      if (!f) { open.push({ saving: s, amount }); continue }
      // Explicitly fulfilled this month — the money already lives in a deposit, so
      // nothing is synthesized. A book top-up is a real bank row that also lands in
      // the pool, unnamed: take it out before any other saving can match it. A
      // combine's re-deposit has another amount, so this is a no-op for it.
      if (!f.deposit_tx_id) pool.get(poolKey(ym, s.goal_id, f.amount_vnd ?? amount))?.shift()
    }
    for (const { saving: s, amount } of open) {
      // A logged deposit for the same month + goal + amount already represents
      // this contribution — consume it and skip the synthesized duplicate.
      const deposit = pool.get(poolKey(ym, s.goal_id, amount))?.shift()
      if (deposit) { matched.push({ savingId: s.saving_id, ym, deposit }); continue }
      contributions.push({
        savingId: s.saving_id,
        goalId: s.goal_id,
        name: s.name,
        amount,
        date: `${ym}-01`,
        planId: p.id,
      })
    }
  }
  return { contributions, matched }
}

// A contribution counts toward the CURRENT premium cycle when it was made on or
// after the last settlement. Once a premium is marked paid, earlier savings
// funded that (now-settled) cycle; contributions from the settlement day onward
// accrue toward the next one — so paying and then logging toward next year on the
// same day still counts. With no recorded payment yet, every contribution counts.
// Dates are compared as YYYY-MM-DD strings (lexicographic order = chronological).
export function isInCurrentCycle(contribDateISO: string, lastPaymentDate: string | null): boolean {
  if (!lastPaymentDate) return true
  return contribDateISO.slice(0, 10) >= lastPaymentDate.slice(0, 10)
}
