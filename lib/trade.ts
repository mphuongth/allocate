// The figures of a recorded trade, as a confirmation slip lists them. What the
// user entered is kept as it is; only what was left empty is worked out.

import { fundCostBasis, fundSaleTax } from './fundWithdrawal'
import { goldCostBasis } from './goldWithdrawal'

/** Open-ended funds allot units to 2 decimals (lib/depositMove.fundUnitsFor). */
const to2 = (n: number) => Math.round(n * 100) / 100
/** `whole`: a listed ETF, which trades in whole units. */
const allot = (n: number, whole?: boolean) => whole ? Math.floor(n + 1e-9) : to2(n)
/** Clears float dust from a subtraction; no holding is kept finer than this. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6

export interface FundPurchase {
  /** The money in the "amount" field, entered or worked out. */
  amount: number | null
  units: number | null
  /** Everything paid, fee included: what the holding cost. */
  total: number | null
  unitsAreCalculated: boolean
  amountIsCalculated: boolean
}

export function fundPurchase({ amount, nav, units, fee, feeIncluded, whole }: {
  amount: number | null
  nav: number | null
  units: number | null
  fee: number
  /** The amount entered already has the fee in it. */
  feeIncluded: boolean
  whole?: boolean
}): FundPurchase {
  const inside = feeIncluded ? fee : 0
  const amountIsCalculated = amount == null && units != null && nav != null
  const money = amountIsCalculated ? Math.round(units! * nav!) + inside : amount
  const unitsAreCalculated = units == null && money != null && nav != null
  const got = unitsAreCalculated ? allot(Math.max(0, money! - inside) / nav!, whole) : units
  return {
    amount: money, units: got, unitsAreCalculated, amountIsCalculated,
    total: money == null ? null : feeIncluded ? money : money + fee,
  }
}

/**
 * The units this money buys at this NAV, when the units entered are further off
 * than rounding explains. A question for the user, never a correction.
 */
export function unitsMismatch({ money, nav, units }: { money: number; nav: number; units: number }): number | null {
  if (!(money > 0) || !(nav > 0) || !(units > 0)) return null
  const expected = to2(money / nav)
  return Math.abs(expected - units) > 0.011 ? expected : null
}

// What is smaller than a unit's last decimal cannot be traded: such a remainder is
// rounding, whichever side of the holding it falls on.
const isWhole = (held: number, units: number) => units > 0 && (units === held || Math.abs(held - units) < 0.01 - 1e-9)

/** More than is held, by more than rounding. */
export const exceedsUnits = (held: number, units: number) => units > held && !isWhole(held, units)

/** Units that raise this much at this price. As good as everything is everything. */
export function unitsForGross(gross: number, nav: number, held: number, whole?: boolean): number {
  if (!(nav > 0)) return 0
  const units = allot(gross / nav, whole)
  return isWhole(held, units) ? held : units
}

/** A quarter, half… of a holding, at the precision units are traded in. */
export function shareOfUnits(held: number, pct: number, whole?: boolean): number {
  if (pct >= 100) return held
  const units = Math.floor(clean(held * pct)) / 100
  return whole ? Math.floor(units) : units
}

export interface SaleFigures {
  units: number
  /** What arrives, after fee and tax. */
  net: number
  /** Cost of the part sold; null when the holding's cost is unknown. */
  principal: number | null
  gain: number | null
  remainingUnits: number
  /** What stays, at the price it is valued at today — not the sale's price. */
  remainingValue: number | null
  isAll: boolean
}

export function fundSale({ heldUnits, totalBasis, units, nav, gross, fee, tax, valuationNav }: {
  heldUnits: number
  totalBasis: number | null | undefined
  units: number
  nav: number
  /** The value as typed; null works it out from the units. */
  gross: number | null
  fee: number
  /** The tax on the slip; null is the flat 0.1%. */
  tax: number | null
  valuationNav: number | null | undefined
}): SaleFigures & { gross: number; tax: number } {
  const isAll = isWhole(heldUnits, units)
  const sold = isAll ? heldUnits : units
  const value = gross ?? Math.round(sold * nav)
  const taxed = tax ?? fundSaleTax(value)
  const net = value - fee - taxed
  const principal = fundCostBasis({ totalBasis, totalUnits: heldUnits, sellUnits: sold })
  const remainingUnits = isAll ? 0 : clean(heldUnits - sold)
  return {
    units: sold, gross: value, tax: taxed, net, principal, gain: principal == null ? null : net - principal,
    remainingUnits, remainingValue: valuationNav == null ? null : Math.round(remainingUnits * valuationNav), isAll,
  }
}

export function goldSale({ heldUnits, principal, units, price, valuationPrice }: {
  /** All in chỉ. */
  heldUnits: number
  principal: number | null | undefined
  units: number
  price: number
  valuationPrice: number | null | undefined
}): SaleFigures {
  const net = Math.round(units * price)
  const cost = goldCostBasis({ currentPrincipal: principal, units: heldUnits, sellUnits: units })
  const remainingUnits = Math.max(0, clean(heldUnits - units))
  return {
    units, net, principal: cost, gain: cost == null ? null : net - cost, remainingUnits,
    remainingValue: valuationPrice == null ? null : Math.round(remainingUnits * valuationPrice),
    isAll: units > 0 && remainingUnits === 0,
  }
}

/** ISO dates compare as strings. A deposit with no maturity cannot be early. */
export function isEarlyWithdrawal(expiryDate: string | null | undefined, date: string): boolean {
  return !!expiryDate && date < expiryDate
}
