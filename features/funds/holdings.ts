// What the user owns of each fund, added up over every goal that holds it.
// The overview lists a fund once per goal; the library lists it once, held or not.

import type { DashboardData } from '@/features/dashboard/contracts'

export interface FundHolding {
  fundId: string
  name: string
  fundType: string
  units: number
  value: number
  /** On paper, on the units held. */
  profitLoss: number
  /** Made by units already sold, whichever goal held them. */
  realized: number
  /** Of every fund held, in percent. */
  share: number
  /** Largest first; `goalId: null` is the part in no goal. */
  goals: { goalId: string | null; goalName: string | null; units: number; value: number }[]
}

export function fundHoldings(data: Pick<DashboardData, 'goals' | 'unallocated' | 'realizedByFund'>): { total: number; holdings: FundHolding[] } {
  const byFund = new Map<string, FundHolding>()
  const places = [
    ...data.goals.map((g) => ({ goalId: g.goalId as string | null, goalName: g.goalName as string | null, funds: g.funds })),
    { goalId: null, goalName: null, funds: data.unallocated.funds },
  ]
  for (const place of places) {
    for (const f of place.funds) {
      if (!(f.quantity > 0)) continue
      const h = byFund.get(f.fundId) ?? { fundId: f.fundId, name: f.fundName, fundType: f.fundType, units: 0, value: 0, profitLoss: 0, realized: data.realizedByFund?.[f.fundId] ?? 0, share: 0, goals: [] }
      h.units += f.quantity
      h.value += f.currentValue
      h.profitLoss += f.profitLoss
      const same = h.goals.find((g) => g.goalId === place.goalId)
      if (same) { same.units += f.quantity; same.value += f.currentValue }
      else h.goals.push({ goalId: place.goalId, goalName: place.goalName, units: f.quantity, value: f.currentValue })
      byFund.set(f.fundId, h)
    }
  }
  const holdings = [...byFund.values()].sort((a, b) => b.value - a.value)
  const total = holdings.reduce((s, h) => s + h.value, 0)
  for (const h of holdings) {
    h.share = total > 0 ? (h.value / total) * 100 : 0
    h.goals.sort((a, b) => b.value - a.value)
  }
  return { total, holdings }
}
