// Everything held, as one list to pick from: each fund per goal, each deposit,
// each piece of gold. Read from the dashboard overview.

import type { DashboardData, SellItem } from '@/features/dashboard/contracts'
import { nonFundToSellItem, sellItemForFund } from '@/features/dashboard/dashboardModel'
import { collapseUnallocatedBooks } from '@/features/dashboard/unallocatedBooks'
import { fmt, fmtHoldingUnits, fmtRate } from '@/lib/formatters'
import type { AssetOption } from './AssetPicker'
import { isBankLike, principalOf } from './saleModel'

export interface Holding extends SellItem {
  key: string
  /** The goal it sits in, null when in none: a fund's balance is per goal (#587). */
  goalId: string | null
  /** That goal is finished, so it takes no new money (#650). */
  goalDone: boolean
}

export function collectHoldings(d: Partial<Pick<DashboardData, 'goals' | 'unallocated'>>, isVi: boolean): Holding[] {
  const places = [
    ...(d.goals ?? []).map((g) => ({ goalId: g.goalId ?? null, source: g.goalName as string | undefined, goalDone: !!g.completedAt, funds: g.funds, nonFunds: g.nonFunds })),
    { goalId: null, source: undefined, goalDone: false, funds: d.unallocated?.funds, nonFunds: d.unallocated?.nonFunds },
  ]
  return places.flatMap(({ goalId, source, goalDone, funds, nonFunds }) => [
    ...(funds ?? []).map((f) => ({ ...sellItemForFund(f), source, goalId, goalDone, key: `fund-${f.fundId}-${goalId ?? ''}` })),
    // A book is one deposit however many times it was paid into.
    ...collapseUnallocatedBooks(nonFunds ?? [])
      .filter((it) => it.type === 'bank' || it.type === 'gold')
      .map((it) => ({ ...nonFundToSellItem(it, isVi), source, goalId, goalDone, key: `nf-${it.transactionId}` })),
  ])
}

/** A fund's code and name, without saying the same thing twice. */
export const fundTitle = (code: string | null | undefined, name: string) => (!code || name.startsWith(code) ? name : `${code} — ${name}`)

type T = (key: string, values?: Record<string, string>) => string

/** What the picker writes about a holding. */
export function holdingOption(h: Holding, t: T, isVi: boolean): AssetOption {
  return {
    key: h.key,
    name: h.type === 'fund' ? fundTitle(h.fundCode, h.name) : h.name,
    goal: h.source ?? t('pickNoGoal'),
    held: isBankLike(h) ? [t('pickPrincipal', { amount: fmt(principalOf(h)) }), h.interestRate != null && fmtRate(h.interestRate, isVi)].filter(Boolean).join(' · ') : fmtHoldingUnits(h.units ?? 0, h.type, isVi, { code: h.fundCode, type: h.fundType }),
    value: t('pickValue', { amount: fmt(h.currentValue) }),
  }
}
