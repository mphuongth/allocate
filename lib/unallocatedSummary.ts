import type { FundKind } from '@/lib/fundUnits'
import type { DashboardData, FundBreakdownItem, NonFundUnallocatedItem } from '@/features/dashboard/contracts'
import { assetTypeName } from '@/lib/assetTypeName'

/** One unallocated holding, already valued — a fund position or a non-fund tranche. */
export interface UnallocatedHolding {
  id: string
  name: string
  totalInvested: number
  currentValue: number
  profitLoss: number
  profitLossPercentage: number
  /** A fund position's size and price. */
  fund?: { units: number; nav: number } & FundKind
  /** A bank deposit's terms, as far as the user entered them. */
  deposit?: { interestRate: number | null; expiryDate: string | null }
}

export interface UnallocatedSummary {
  /** True when anything is sitting outside a goal — drives whether the section renders at all. */
  hasHoldings: boolean
  items: UnallocatedHolding[]
  totalInvested: number
  currentValue: number
  profitLoss: number
  profitLossPercentage: number
}

export function pct(profitLoss: number, invested: number) {
  return invested > 0 ? (profitLoss / invested) * 100 : 0
}

export function fundHolding(f: FundBreakdownItem): UnallocatedHolding {
  const profitLoss = f.currentValue - f.costBasis
  return {
    id: f.fundId,
    name: f.fundName,
    totalInvested: f.costBasis,
    currentValue: f.currentValue,
    profitLoss,
    profitLossPercentage: pct(profitLoss, f.costBasis),
    fund: { units: f.quantity, nav: f.currentNAV, code: f.fundCode, type: f.fundType },
  }
}

// The rule the transaction list uses: the user's own note if there is one,
// otherwise the app's name for the type.
function nonFundName(it: NonFundUnallocatedItem, isVi: boolean): string {
  return it.notes || assetTypeName(it.type, isVi)
}

/** What the user put into a holding: its principal minus the interest renewed into it. */
export function investedIn(it: { amount: number; rolledInterest?: number }): number {
  return it.amount - (it.rolledInterest ?? 0)
}

/** A holding's gain over what the user put in, or null when nothing was. */
export function nonFundGainPct(it: { amount: number; rolledInterest?: number; currentValue: number }): number | null {
  const invested = investedIn(it)
  return invested > 0 ? pct(it.currentValue - invested, invested) : null
}

export function nonFundHolding(it: NonFundUnallocatedItem, isVi: boolean): UnallocatedHolding {
  const totalInvested = investedIn(it)
  const profitLoss = it.currentValue - totalInvested
  return {
    id: it.transactionId,
    name: nonFundName(it, isVi),
    totalInvested,
    currentValue: it.currentValue,
    profitLoss,
    profitLossPercentage: pct(profitLoss, totalInvested),
    ...(it.type === 'bank' && { deposit: { interestRate: it.interestRate, expiryDate: it.expiryDate } }),
  }
}

/**
 * Everything unassigned to a goal, as one row per holding plus the totals the
 * PDF report prints under them.
 *
 * The totals' P&L is derived from the summed cost basis rather than from the
 * items' own percentages: a holding's percentage is relative to that position,
 * so averaging percentages across positions of different sizes is meaningless.
 */
export function unallocatedSummary(
  unallocated: DashboardData['unallocated'],
  isVi: boolean,
): UnallocatedSummary {
  const items = [
    ...unallocated.funds.map(fundHolding),
    ...unallocated.nonFunds.map((it) => nonFundHolding(it, isVi)),
  ]

  const totalInvested = items.reduce((sum, it) => sum + it.totalInvested, 0)
  const currentValue = items.reduce((sum, it) => sum + it.currentValue, 0)
  const profitLoss = currentValue - totalInvested

  return {
    hasHoldings: items.length > 0,
    items,
    totalInvested,
    currentValue,
    profitLoss,
    profitLossPercentage: pct(profitLoss, totalInvested),
  }
}
