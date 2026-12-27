import { describe, expect, it } from 'vitest'
import { findDuplicates } from '../importDuplicates'

const recorded = [{ investment_date: '2026-12-05', amount_vnd: 5_000_000, units: 54.0833, unit_price: 92_450 }]
const row = (p: object) => ({ investment_date: '2026-12-05', amount_vnd: 5_000_000, units: 54.0833, unit_price: 92_450, ...p })
const one = (p: object, step = 0.01) => findDuplicates([row(p)], recorded, step)[0]

describe('findDuplicates', () => {
  it('knows the same purchase, whatever is recorded beside it', () => {
    expect(one({})).toBe('ledger')
    expect(one({ units: 54.08331 })).toBe('ledger')
    expect(findDuplicates([row({}), row({})], [], 0.01)).toEqual([undefined, 'paste'])
  })

  it('takes units worked out by the app as possibly the same (5,000,000 / 92,450 → 54.08)', () => {
    expect(one({ units: 54.08 })).toBe('maybe')
    // The amount left out: 54.08 × 92,450.
    expect(one({ units: 54.08, amount_vnd: 4_999_696 })).toBe('maybe')
    // The NAV left out: 5,000,000 / 54.08.
    expect(one({ units: 54.08, unit_price: 92_455.62 })).toBe('maybe')
    // The units after a fee, at the same NAV and for the same money.
    expect(one({ units: 53.95 })).toBe('maybe')
    expect(findDuplicates([row({}), row({ units: 54.08 })], [], 0.01)).toEqual([undefined, 'maybe'])
  })

  it('leaves another purchase alone', () => {
    expect(one({ investment_date: '2026-12-06' })).toBeUndefined()
    expect(one({ units: 60, unit_price: 83_333 })).toBeUndefined()
    expect(one({ amount_vnd: 6_000_000, units: 64.9 })).toBeUndefined()
    expect(one({ units: null, unit_price: null })).toBeUndefined()
    expect(findDuplicates([{ ...row({}), error: 'badDate' }], recorded, 0.01)).toEqual([undefined])
  })

  it('compares deposits, which have neither units nor a price, by day and amount', () => {
    const d = { investment_date: '2026-12-05', amount_vnd: 7_000_000, units: null, unit_price: null }
    expect(findDuplicates([d, { ...d, amount_vnd: 7_000_100 }], [d], 0.01)).toEqual(['ledger', undefined])
  })
})
