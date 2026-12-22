// Value a single non-fund holding (bank / stock / gold) the way the dashboard
// overview does, after applying any partial withdrawals parented to it. This is
// the money-critical core of the overview route's non-fund loop, lifted into a
// pure function so it can be unit-tested in CI — the full route flow is only
// covered by the local-only E2E suite.
//
// Renewal note: a renewed deposit's closed-cycle withdrawals are re-parented
// onto the (excluded) history snapshot, so `parentWdMap` ends up keyed by the
// snapshot's id, not the active row's. The active row therefore finds no
// withdrawal here and keeps its full rolled-forward principal — the withdrawn
// amount is NOT subtracted a second time (see lib/__tests__/depositValuation
// and e2e/goal-detail-desktop.spec.ts).

import { calcProjectedInterest } from './finance'
import type { ParentWdMap } from './withdrawalProgress'

export interface NonFundHoldingRow {
  transaction_id: string
  asset_type: string | null
  amount_vnd: number
  units: number | null
  interest_rate: number | null
  investment_date: string
  expiry_date: string | null
}

export interface NonFundValuation {
  effectiveAmount: number
  currentValue: number
  effectiveUnits: number | null
}

// Returns the holding's effective (post-withdrawal) principal, current value and
// remaining units, or `null` when it is fully withdrawn/sold and the caller
// should skip it. `asOf` defaults to now; pass it for deterministic tests.
export function valueNonFundHolding(
  tx: NonFundHoldingRow,
  parentWdMap: ParentWdMap,
  goldPricePerChi: number | null,
  asOf: number = Date.now(),
): NonFundValuation | null {
  const wd = parentWdMap.get(tx.transaction_id)
  const withdrawnPrincipal = wd?.principal ?? 0
  const withdrawnUnits = wd?.units ?? 0

  const effectiveAmount = tx.amount_vnd - withdrawnPrincipal
  // What is left after sales, whether or not there is a price to value it at (#902).
  const effectiveUnits = tx.units == null ? null : tx.units - withdrawnUnits

  if (tx.asset_type === 'gold' && tx.units && effectiveUnits != null) {
    if (effectiveUnits <= 0) return null // fully sold
    if (goldPricePerChi) {
      return { effectiveAmount, currentValue: effectiveUnits * goldPricePerChi, effectiveUnits }
    }
  }

  if (effectiveAmount <= 0) return null // fully withdrawn
  const interest = calcProjectedInterest(effectiveAmount, tx.interest_rate, tx.investment_date, tx.expiry_date, asOf)
  return { effectiveAmount, currentValue: effectiveAmount + interest, effectiveUnits }
}

/** A closed cycle of a renewed deposit: the snapshot row the renewal leaves behind. */
export interface ClosedCycleRow {
  transaction_id: string
  renewed_from_transaction_id: string | null
  amount_vnd: number
  interest_earned_vnd: number | null
  created_at: string
}

/**
 * How much of each renewed deposit's principal is interest it earned in earlier
 * cycles, keyed by the live row's id. A renewal that rolls the interest in grows
 * amount_vnd, but nobody put that money in: counted as invested, it would erase
 * the profit it came from (#855).
 *
 * What was put in is followed cycle by cycle. A withdrawal, or a renewal for
 * less, takes it out in proportion; a renewal for more adds only the part the
 * cycle's own interest does not cover. A cycle with no recorded interest adds
 * none. Several snapshots written at once are an accumulating book collapsed
 * into one deposit, whose whole amount counts as put in.
 */
export function rolledInterestByDeposit(
  cycles: ClosedCycleRow[],
  live: { transaction_id: string; amount_vnd: number }[],
  parentWdMap: ParentWdMap,
): Map<string, number> {
  const byDeposit = new Map<string, ClosedCycleRow[]>()
  for (const c of cycles) {
    if (!c.renewed_from_transaction_id) continue
    byDeposit.set(c.renewed_from_transaction_id, [...(byDeposit.get(c.renewed_from_transaction_id) ?? []), c])
  }

  const rolled = new Map<string, number>()
  for (const tx of live) {
    const own = byDeposit.get(tx.transaction_id)
    if (!own) continue
    own.sort((a, b) => a.created_at.localeCompare(b.created_at))
    let putIn = own[0].amount_vnd
    own.forEach((c, i) => {
      const renewedTo = own[i + 1]?.amount_vnd ?? tx.amount_vnd
      const left = c.amount_vnd - (parentWdMap.get(c.transaction_id)?.principal ?? 0)
      const collapsed = own.some((o) => o !== c && o.created_at === c.created_at)
      if (collapsed || left <= 0) {
        putIn = renewedTo
        return
      }
      const kept = Math.min(1, renewedTo / left)
      const added = Math.max(0, renewedTo - left - (c.interest_earned_vnd ?? 0))
      putIn = putIn * (left / c.amount_vnd) * kept + added
    })
    const amount = Math.round(tx.amount_vnd - putIn)
    if (amount > 0) rolled.set(tx.transaction_id, amount)
  }
  return rolled
}
