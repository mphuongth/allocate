import { describe, it, expect } from 'vitest'
import { renewalsByCycle, type CycleRow } from '../renewals'

const cycle = (o: Partial<CycleRow>): CycleRow => ({
  transaction_id: 'c1', renewed_from_transaction_id: 'live', amount_vnd: 7_000_000,
  interest_earned_vnd: 122_548, expiry_date: '2026-12-25', created_at: '2026-12-26T01:00:00Z', ...o,
})
const live = (amount_vnd: number) => [{ transaction_id: 'live', amount_vnd }]

describe('renewalsByCycle', () => {
  it('splits principal + interest into what was carried and what the interest added', () => {
    expect(renewalsByCycle([cycle({})], live(7_122_548)).get('live')).toEqual({
      fromTransactionId: 'c1', fromExpiryDate: '2026-12-25',
      carried: 7_000_000, interestAdded: 122_548, interestPaidOut: 0, takenOut: 0, added: 0,
    })
  })

  it('says the interest was paid out when only the principal goes on', () => {
    expect(renewalsByCycle([cycle({})], live(7_000_000)).get('live'))
      .toMatchObject({ carried: 7_000_000, interestAdded: 0, interestPaidOut: 122_548, added: 0 })
  })

  it('tells money added on top, and money taken out, from both', () => {
    expect(renewalsByCycle([cycle({})], live(10_122_548)).get('live')).toMatchObject({ added: 3_000_000 })
    expect(renewalsByCycle([cycle({})], live(5_000_000)).get('live'))
      .toMatchObject({ carried: 5_000_000, interestAdded: 0, interestPaidOut: 122_548, takenOut: 2_000_000, added: 0 })
  })

  it('takes a withdrawal made during the old cycle off what it carried', () => {
    expect(renewalsByCycle([cycle({})], live(5_122_548), new Map([['c1', 2_000_000]])).get('live'))
      .toMatchObject({ carried: 5_000_000, interestAdded: 122_548, takenOut: 0, added: 0 })
  })

  it('follows each cycle to the next, and leaves the first deposit a deposit', () => {
    const all = renewalsByCycle([
      cycle({ transaction_id: 'c2', amount_vnd: 7_122_548, interest_earned_vnd: 100_000, created_at: '2027-06-26T01:00:00Z' }),
      cycle({}),
    ], live(7_222_548))
    expect(all.has('c1')).toBe(false)
    expect(all.get('c2')).toMatchObject({ fromTransactionId: 'c1', carried: 7_000_000, interestAdded: 122_548 })
    expect(all.get('live')).toMatchObject({ fromTransactionId: 'c2', carried: 7_122_548, interestAdded: 100_000 })
  })

  it('counts the tranches of a collapsed book as one cycle', () => {
    expect(renewalsByCycle([
      cycle({ amount_vnd: 4_000_000, interest_earned_vnd: 50_000 }),
      cycle({ transaction_id: 'c2', amount_vnd: 3_000_000, interest_earned_vnd: 50_000 }),
    ], live(7_100_000)).get('live')).toMatchObject({ carried: 7_000_000, interestAdded: 100_000, added: 0 })
  })

  it('does not name interest that was never recorded', () => {
    expect(renewalsByCycle([cycle({ interest_earned_vnd: null })], live(7_100_000)).get('live'))
      .toMatchObject({ interestAdded: null, added: 100_000 })
  })
})
