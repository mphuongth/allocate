import { describe, it, expect } from 'vitest'
import { estimateReceivedForPrincipal } from '../bankWithdrawal'

// The projected interest is offered to the user and never recorded by itself:
// what the bank paid is on the slip.
describe('estimateReceivedForPrincipal', () => {
  const BOOK = { currentPrincipal: 20_239_452, currentValue: 20_385_398 }

  it('adds the accrued interest in proportion to the principal withdrawn', () => {
    // 145,946 accrued × 4,365,100/20,239,452 = 31,477.
    expect(estimateReceivedForPrincipal({ ...BOOK, amount: 4_365_100 })).toBe(4_396_577)
  })

  it('estimates the whole current value for a full withdrawal', () => {
    // This is what "All" fills in, and it keeps the pre-#578 behaviour of the
    // received field for a full close: principal + all accrued interest.
    expect(estimateReceivedForPrincipal({ ...BOOK, amount: BOOK.currentPrincipal })).toBe(20_385_398)
  })

  it('never estimates above the current value', () => {
    expect(estimateReceivedForPrincipal({ ...BOOK, amount: 30_000_000 })).toBe(20_385_398)
  })

  it('estimates nothing extra when the deposit has accrued nothing', () => {
    expect(estimateReceivedForPrincipal({ currentPrincipal: 10_000_000, currentValue: 10_000_000, amount: 4_000_000 })).toBe(4_000_000)
  })

  it('ignores a current value below the principal instead of estimating a loss', () => {
    // Stale valuation, not a real loss — a savings book cannot accrue negative
    // interest, and guessing one would understate what the user receives.
    expect(estimateReceivedForPrincipal({ currentPrincipal: 10_000_000, currentValue: 9_500_000, amount: 4_000_000 })).toBe(4_000_000)
  })

  it('falls back to the entered amount when the book has no principal', () => {
    expect(estimateReceivedForPrincipal({ currentPrincipal: 0, currentValue: 0, amount: 1_000 })).toBe(1_000)
  })
})
