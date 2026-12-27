import { calcProjectedInterest } from './finance'
import { daysUntilIso, todayIso } from './dates'
import { fundUnitRule, roundUnits, type UnitRule } from './fundUnits'

// What a matured term deposit pays out, and the fund units that payout buys
// when it moves to the deposit's target fund instead of being renewed
// (move_deposit_to_fund, 20261001000001).

/**
 * The interest a term deposit pays at maturity: simple interest on the days
 * actually held over a 365-day year — the same accrual the dashboard has been
 * counting in the goal (calcProjectedInterest, capped at maturity), so the
 * payout offered at maturity is the value the goal already shows.
 */
export function interestAtMaturity(dep: {
  principal: number
  rate: number | null
  investmentDate: string
  expiryDate: string | null
}): number {
  if (!dep.expiryDate) return 0
  return Math.round(calcProjectedInterest(dep.principal, dep.rate, dep.investmentDate, dep.expiryDate, Date.parse(dep.expiryDate)))
}

/**
 * The fund units a payout buys at a NAV, as finely as the fund counts them (the
 * add-transaction form's rule). Null when there is nothing to price. units × NAV
 * stays within one last decimal of a unit of the payout, so the goal's value does
 * not move when the money does.
 */
export function fundUnitsFor(receivedVnd: number, nav: number | null, rule: UnitRule = fundUnitRule({})): number | null {
  if (!(receivedVnd > 0) || !nav || !(nav > 0)) return null
  return roundUnits(receivedVnd / nav, rule)
}

/**
 * What a split leaves over: the payout less the parts, in whole đồng (negative
 * when the parts take more than was paid). A move closes the deposit in full
 * whatever its parts add up to, so anything but 0 is money lost from — or
 * invented in — the books (#942).
 */
export function splitRemainder(receivedVnd: number, parts: number[]): number {
  return Math.round(receivedVnd) - parts.reduce((sum, p) => sum + Math.round(p), 0)
}

/** How long a purchase priced at an estimated NAV asks to be corrected. */
const UNIT_ESTIMATE_REMINDER_DAYS = 7

/**
 * Whether a purchase whose units are still an estimate should remind the user
 * to correct them: from the day it was made through the seventh day after —
 * the week an open-ended fund order takes to fill. On the business calendar.
 */
export function isUnitEstimateDue(investmentDate: string, today: string = todayIso()): boolean {
  const since = -daysUntilIso(investmentDate, today)
  return Number.isFinite(since) && since >= 0 && since <= UNIT_ESTIMATE_REMINDER_DAYS
}

/**
 * A payout divided by shares: each part in proportion to its share, rounded
 * down to the đồng, the last part taking what rounding left so the parts sum
 * to the total exactly. With no share known (all zero) the split is even.
 * Used to suggest how a deposit that parked several DCA lines goes back into
 * their funds at maturity (move_deposit_to_funds).
 */
export function splitByShares(total: number, shares: number[]): number[] {
  if (shares.length === 0) return []
  const weights = shares.some((s) => s > 0) ? shares.map((s) => Math.max(0, s)) : shares.map(() => 1)
  const sum = weights.reduce((a, b) => a + b, 0)
  const parts = weights.map((w) => Math.floor((total * w) / sum))
  parts[parts.length - 1] = total - parts.slice(0, -1).reduce((a, b) => a + b, 0)
  return parts
}
