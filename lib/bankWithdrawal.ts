// Money math for withdrawing from a bank savings book.
//
// The withdrawal sheet used to treat the entered amount as a slice of the
// deposit's *current value* — principal plus projected interest — and then apply
// that fraction to the principal:
//
//   const bankFraction = numAmount / item.currentValue
//   const bankPrincipalPortion = Math.round(principal * bankFraction)
//
// so the principal it previewed and posted was never the number the user typed
// (#578). A user withdrawing 4,365,100 of principal had 4,333,849 recorded, and
// lib/depositValuation subtracted that short figure from the holding, leaving the
// remaining balance overstated for good.
//
// The entered amount IS the principal leaving the book. Interest is whatever the
// bank paid on top of it — which the user reads off their slip, because an early
// withdrawal can forfeit accrued interest entirely.

/**
 * The principal being withdrawn plus its share of the interest accrued so far:
 * an estimate to offer, never the figure recorded. The bank may pay less, and an
 * early withdrawal usually does.
 */
export function estimateReceivedForPrincipal({ currentPrincipal, currentValue, amount }: {
  currentPrincipal: number
  currentValue: number
  amount: number
}): number {
  const principal = Math.round(amount)
  if (currentPrincipal <= 0) return principal
  // A savings book cannot accrue negative interest: a current value below the
  // principal is stale data, and guessing a loss would understate the payout.
  const accrued = Math.max(0, currentValue - currentPrincipal)
  // An amount above the remaining principal is already flagged as invalid; cap
  // the estimate at what the book is worth rather than inventing a bigger payout.
  const capped = Math.min(principal, currentPrincipal)
  return capped + Math.round(accrued * (capped / currentPrincipal))
}
