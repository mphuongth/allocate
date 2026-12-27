import { addMonths, businessTodayDate, businessYearMonth, todayIso } from './dates'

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
// Where the settled period is known (`settledDue`), `paymentDate` was rolled
// forward from it and is the next due date, however late the payment came.
function nextDueDate(paymentDate: string | null, lastPaymentDate: string | null, settledDue?: string | null): Date | null {
  if (!paymentDate) return null
  const due = parseLocalDate(paymentDate)
  if (!due) return null
  if (settledDue && settledDue.slice(0, 10) < paymentDate.slice(0, 10)) return due
  const last = lastPaymentDate ? parseLocalDate(lastPaymentDate) : null
  if (!last || last < due) return due
  const next = new Date(last.getFullYear(), due.getMonth(), due.getDate())
  if (next <= last) next.setFullYear(next.getFullYear() + 1)
  return next
}

// The next due date as YYYY-MM-DD, for display ("Hạn đóng 01/12/2026").
export function insuranceNextDueDate(
  paymentDate: string | null,
  lastPaymentDate: string | null = null,
  settledDue: string | null = null,
): string | null {
  const due = nextDueDate(paymentDate, lastPaymentDate, settledDue)
  return due ? toIsoDate(due) : null
}

export function insuranceStatus(
  paymentDate: string | null,
  lastPaymentDate: string | null = null,
  settledDue: string | null = null,
): 'on_track' | 'upcoming' | 'overdue' | 'completed' {
  const nextDue = nextDueDate(paymentDate, lastPaymentDate, settledDue)
  if (!nextDue) return 'on_track'

  const today = businessTodayDate()
  // Overdue only once the due date has actually passed without being settled.
  if (nextDue < today) return 'overdue'

  const thirtyDaysLater = new Date(today)
  thirtyDaysLater.setDate(today.getDate() + 30)
  if (nextDue <= thirtyDaysLater) return 'upcoming'
  return 'on_track'
}

// The premium period the last payment settled, named by that period's due date —
// not by the day it was paid: a premium due 15/04/2027 may be paid in 2026.
// mark-paid keeps the due date it settled (prev_payment_date); a member saved
// as already paid has none, and its period is a year before the next due date.
export function insurancePaidPeriod(member: {
  payment_date: string | null
  last_payment_date: string | null
  prev_payment_date?: string | null
}): string | null {
  if (!member.last_payment_date) return null
  if (member.prev_payment_date) return member.prev_payment_date.slice(0, 10)
  const due = insuranceNextDueDate(member.payment_date, member.last_payment_date)
  return due ? addMonths(due, -12) : null
}

/**
 * Whether a payment is still the news about a member: made this business year, or
 * for a period whose due date is yet to come.
 */
export function isPremiumPaid(lastPaymentDate: string | null, paidPeriod: string | null): boolean {
  if (!lastPaymentDate) return false
  return lastPaymentDate.slice(0, 4) === String(businessYearMonth().year) || (!!paidPeriod && paidPeriod >= todayIso())
}

// Has the month arrived — the current month or any past one? A monthly plan
// exists only once income is set for it.
export function isPlanMonthRealized(year: number, month: number): boolean {
  const { year: nowYear, month: nowMonth } = businessYearMonth()
  return year < nowYear || (year === nowYear && month <= nowMonth)
}

// ─── Recurring savings — realized-saved expansion ──────────────────────────────
// Recurring savings are plan definitions, not logged transactions. A month counts
// only once the user records it — as a real deposit, which the holdings already
// carry, so nothing is synthesized here for it. The exception is what was counted
// before that rule existed (auto_counted_through): dropping it would lower the
// net worth of accounts that relied on it. Those months are rows of their own now
// (recurring_opening_balances, lib/openingBalances), so the plan no longer moves
// them. What follows is how they were worked out, used only until that table is
// there: a release is live a few minutes before its migration. This
// expands those into one contribution per (realized plan-month × active
// saving), so the same result feeds both the goal progress (dashboard) and the
// goal history (synthesized read-only rows). A month qualifies only when a monthly
// plan exists for it AND the month is realized.

export interface RecurringSavingDef {
  saving_id: string
  goal_id: string | null
  name: string
  amount_vnd: number
  effective_from: string | null // 'YYYY-MM-DD' (stored as first-of-month) or null = open
  effective_to: string | null
  /** Months up to this one count without having been recorded (accounts from before the rule below). */
  auto_counted_through: string | null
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
  /** The recurring_opening_balances row it is; none from a release still waiting for that table. */
  balanceId?: string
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
      // Planned, not recorded: an intention adds nothing.
      if (!s.auto_counted_through || s.auto_counted_through.slice(0, 7) < ym) continue
      contributions.push({
        savingId: s.saving_id,
        goalId: s.goal_id,
        name: s.name,
        amount,
        date: `${ym}-01`,
      })
    }
  }
  return { contributions, matched }
}

// A contribution counts toward the CURRENT premium cycle when it was made after
// the last settlement: earlier savings funded that (now-settled) cycle. On the
// settlement day itself the date can't tell which came first, so the moment the
// contribution was recorded is compared with the moment the premium was marked
// paid (#907): recorded before → it funded the cycle just paid; after → the next.
// When either moment is unknown (a payment marked before it was stored), same-day
// money counts toward the next cycle, as it always did. With no recorded payment
// yet, every contribution counts.
// Dates are compared as YYYY-MM-DD strings (lexicographic order = chronological).
export function isInCurrentCycle(
  contribDateISO: string,
  lastPaymentDate: string | null,
  recordedAt: string | null = null,
  paymentMarkedAt: string | null = null,
): boolean {
  if (!lastPaymentDate) return true
  const day = contribDateISO.slice(0, 10)
  const paidDay = lastPaymentDate.slice(0, 10)
  if (day !== paidDay || !recordedAt || !paymentMarkedAt) return day >= paidDay
  return Date.parse(recordedAt) > Date.parse(paymentMarkedAt)
}

interface InsuranceSavingRow {
  amount_saved_vnd: number
  saved_date: string | null
  created_at: string | null
}

/** The day a recorded contribution counts for (saved_date, else when it was recorded). */
export function insuranceSavingDate(row: Pick<InsuranceSavingRow, 'saved_date' | 'created_at'>): string {
  return String(row.saved_date ?? row.created_at ?? '').slice(0, 10)
}

/** A member's recorded contributions that count toward the cycle still open. */
export function currentCycleSavings<T extends InsuranceSavingRow>(
  rows: readonly T[],
  member: { last_payment_date: string | null; last_payment_marked_at?: string | null },
): T[] {
  return rows.filter((r) =>
    isInCurrentCycle(insuranceSavingDate(r), member.last_payment_date, r.created_at, member.last_payment_marked_at))
}

export interface InsurancePendingMonth {
  month: string         // YYYY-MM
  amount: number
  /** The premium paid since then has closed the cycle this month belongs to. */
  closed: boolean
}

/** When #917 went live. Before it the plan counted by itself, so logged payments were extra. */
const PLAN_NEEDS_CONFIRMING_SINCE = Date.parse('2026-12-22T10:33:15Z')

/**
 * Months the plan set money aside for that the user has not confirmed. Planned
 * money is not saved money until they do (#845). A month partly recorded asks only
 * for the rest; within 1% counts as all of it, since people round by hand.
 * Payments logged before confirming existed came on top of the plan, so they
 * leave their month to be confirmed in full.
 */
export function insurancePendingMonths({ plans, excludedPlanIds, overrides, recorded, member }: {
  plans: readonly { id: string; year: number; month: number }[]
  excludedPlanIds: readonly string[]
  overrides: readonly { plan_id: string; monthly_amount_override_vnd: number }[]
  recorded: readonly InsuranceSavingRow[]
  member: { annual_payment_vnd: number; last_payment_date: string | null }
}): InsurancePendingMonth[] {
  const pending: InsurancePendingMonth[] = []
  const towardPlan = recorded.filter((r) =>
    !r.created_at || Date.parse(r.created_at) >= PLAN_NEEDS_CONFIRMING_SINCE)
  for (const plan of plans) {
    const month = `${plan.year}-${String(plan.month).padStart(2, '0')}`
    if (!isPlanMonthRealized(plan.year, plan.month) || excludedPlanIds.includes(plan.id)) continue
    const planned = overrides.find((o) => o.plan_id === plan.id)?.monthly_amount_override_vnd
      ?? Math.round(member.annual_payment_vnd / 12)
    const missing = towardPlan.reduce((left, r) =>
      insuranceSavingDate(r).startsWith(month) ? left - Number(r.amount_saved_vnd) : left, planned)
    if (missing <= planned * 0.01) continue
    pending.push({ month, amount: missing, closed: !isInCurrentCycle(`${month}-01`, member.last_payment_date) })
  }
  return pending.sort((x, y) => y.month.localeCompare(x.month))
}

/** How much is recorded toward the open cycle, in all and for the current business month. */
export function insuranceCycleTotals(
  rows: readonly InsuranceSavingRow[],
  member: Parameters<typeof currentCycleSavings>[1],
): { cycle_saved_vnd: number; cycle_saved_this_month_vnd: number } {
  const thisMonth = todayIso().slice(0, 7)
  const totals = { cycle_saved_vnd: 0, cycle_saved_this_month_vnd: 0 }
  for (const r of currentCycleSavings(rows, member)) {
    totals.cycle_saved_vnd += r.amount_saved_vnd
    if (insuranceSavingDate(r).startsWith(thisMonth)) totals.cycle_saved_this_month_vnd += r.amount_saved_vnd
  }
  return totals
}

/**
 * What marking the premium paid on `paidDate` would do to the money already
 * recorded: everything up to and including that day funds the cycle being paid,
 * and only money dated later carries over. Same outcome as currentCycleSavings
 * afterwards, since all of it was recorded before "paid" is pressed.
 */
export function splitAtPayment(
  contributions: readonly { amount: number; date: string }[],
  paidDate: string,
): { settled: number; carried: number } {
  const split = { settled: 0, carried: 0 }
  for (const c of contributions) split[c.date > paidDate ? 'carried' : 'settled'] += c.amount
  return split
}
