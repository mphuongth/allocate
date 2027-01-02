// Everything the dashboard's "Cần xử lý" card asks the user to act on, worked out
// from the overview and this month's plan. Nothing is stored: an alert is there
// exactly as long as its condition is, and one problem gives one alert.

import { goalOutlook } from '@/lib/goalForecast'
import { addDaysIso, daysUntilIso, todayIso } from '@/lib/dates'
import type { GoalRow } from '@/lib/planning'
import type { DashboardData } from './contracts'
import { maturingDeposits, tagNonFunds, type MaturingDep } from './dashboardModel'

/** now: missing money or past its date. soon: has a date coming up. watch: no date. */
export type AttentionLevel = 'now' | 'soon' | 'watch'

export type AttentionItem = { id: string; level: AttentionLevel; date: string | null; amount: number } & (
  | { kind: 'plan_deficit' }
  | { kind: 'contribution'; count: number; names: string[]; partly: boolean }
  | { kind: 'deposit'; dep: MaturingDep }
  | { kind: 'debt' | 'loan' | 'insurance'; targetId: string; name: string }
  | { kind: 'goal'; targetId: string; name: string; status: 'at_risk' | 'behind'; deadlinePassed: boolean; needed: number }
  | { kind: 'fund_price'; names: string[] }
  | { kind: 'gold_price' }
  | { kind: 'estimate'; purchase: NonNullable<DashboardData['estimatedPurchases']>[number] }
)

export interface MonthStanding { remaining: number; byGoal: GoalRow[] }

/** Contributions carry no day, only a month: they are due at its end, and asked for in its last week. */
const CONTRIBUTION_WINDOW_DAYS = 7
const INSURANCE_WINDOW_DAYS = 30
/** A price older than this no longer says much about today. Wide enough for a long weekend. */
const PRICE_OLD_DAYS = 7

const isPriceOld = (at: string, now = Date.now()): boolean => now - new Date(at).getTime() > PRICE_OLD_DAYS * 86_400_000

function endOfMonth(today: string): string {
  const [y, m] = today.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  return addDaysIso(next, -1)
}

const RANK: Record<AttentionLevel, number> = { now: 0, soon: 1, watch: 2 }

/** Most pressing first: by level, then by date, then by amount. */
export function attentionItems(data: DashboardData | null, month: MonthStanding | null, isVi: boolean): AttentionItem[] {
  if (!data) return []
  const today = todayIso()
  const byDate = (date: string | null): AttentionLevel => (date && daysUntilIso(date, today) <= 0 ? 'now' : 'soon')
  const items: AttentionItem[] = []

  if (month && month.remaining < 0) {
    items.push({ id: 'plan', kind: 'plan_deficit', level: 'now', date: null, amount: -month.remaining })
  }
  const monthEnd = endOfMonth(today)
  if (month && daysUntilIso(monthEnd, today) < CONTRIBUTION_WINDOW_DAYS) {
    const open = month.byGoal.flatMap((g) => g.items)
      .filter((i) => !i.skipped && !i.parkedIn && !i.recorded && i.amount > (i.contributed ?? 0))
    if (open.length > 0) {
      items.push({
        id: 'contributions', kind: 'contribution', level: 'soon', date: monthEnd, count: open.length,
        partly: open.some((i) => (i.contributed ?? 0) > 0),
        names: open.map((i) => i.name), amount: open.reduce((s, i) => s + i.amount - (i.contributed ?? 0), 0),
      })
    }
  }

  for (const dep of maturingDeposits(tagNonFunds(data), isVi)) {
    const date = dep.inv.expiryDate ?? null
    items.push({ id: `deposit:${dep.inv.id}`, kind: 'deposit', level: byDate(date), date, amount: dep.inv.principal ?? dep.inv.value, dep })
  }
  for (const d of data.debts ?? []) {
    if (d.status !== 'overdue' && d.status !== 'due_soon') continue
    items.push({ id: `debt:${d.debtId}`, kind: 'debt', level: byDate(d.nextDueDate), date: d.nextDueDate, amount: d.periodShort ?? Math.min(d.monthlyPayment, d.outstanding), targetId: d.debtId, name: d.debtName })
  }
  for (const l of data.loansGiven ?? []) {
    if (l.status !== 'overdue' && l.status !== 'due_soon') continue
    items.push({ id: `loan:${l.loanId}`, kind: 'loan', level: byDate(l.dueDate), date: l.dueDate, amount: l.remaining, targetId: l.loanId, name: l.borrowerName })
  }
  for (const i of data.insurance) {
    const due = i.dueDate ?? null
    if (!due || i.status === 'completed' || daysUntilIso(due, today) > INSURANCE_WINDOW_DAYS) continue
    items.push({ id: `insurance:${i.insuranceId}`, kind: 'insurance', level: byDate(due), date: due, amount: i.annualPremium, targetId: i.insuranceId, name: i.insuranceName })
  }
  for (const purchase of data.estimatedPurchases ?? []) {
    items.push({ id: `estimate:${purchase.transactionId}`, kind: 'estimate', level: 'soon', date: null, amount: purchase.amount, purchase })
  }
  for (const g of data.goals) {
    const o = goalOutlook(g)
    if (!o || (o.status !== 'at_risk' && o.status !== 'behind')) continue
    items.push({
      id: `goal:${g.goalId}`, kind: 'goal', level: 'watch', date: g.targetDate, amount: -o.difference, targetId: g.goalId,
      name: g.goalName, status: o.status, deadlinePassed: o.monthsLeft === 0, needed: o.neededPerMonth,
    })
  }

  const held = [...data.goals.flatMap((g) => g.funds), ...data.unallocated.funds]
    .filter((f) => f.currentValue > 0 && f.navUpdatedAt && isPriceOld(f.navUpdatedAt))
  if (held.length > 0) {
    items.push({
      id: 'fund-prices', kind: 'fund_price', level: 'watch', date: held.map((f) => f.navUpdatedAt!).sort()[0].slice(0, 10),
      names: [...new Set(held.map((f) => f.fundName))], amount: held.reduce((s, f) => s + f.currentValue, 0),
    })
  }
  if (data.byType.gold > 0 && data.goldPriceUpdatedAt !== undefined && (!data.goldPriceUpdatedAt || isPriceOld(data.goldPriceUpdatedAt))) {
    items.push({ id: 'gold-price', kind: 'gold_price', level: 'watch', date: data.goldPriceUpdatedAt?.slice(0, 10) ?? null, amount: data.byType.gold })
  }

  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => RANK[a.item.level] - RANK[b.item.level]
      || (a.item.kind === 'plan_deficit' ? -1 : b.item.kind === 'plan_deficit' ? 1 : 0)
      || (a.item.date ?? '9').localeCompare(b.item.date ?? '9')
      || b.item.amount - a.item.amount
      || a.i - b.i)
    .map(({ item }) => item)
}
