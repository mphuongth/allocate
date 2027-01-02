import { describe, expect, it } from 'vitest'
import { canTakeMore, openingBalanceRefusal, openingContributions, partAt, recordedImpact, recordedProblem, type RecordedBalance } from '../openingBalances'

const M = 1_000_000
const NOW = Date.parse('2026-12-28T00:00:00Z')
const rec = (amount: number, part: number, left: number, over: Partial<RecordedBalance> = {}): RecordedBalance => ({
  balanceId: 'b', month: '2026-11', part, left, deposit: { amount, rate: null, date: '2026-12-28', expiry: null },
  countedYm: '2026-11', contributed: amount, fixed: null, dependents: [], ...over,
})
const to = (r: RecordedBalance, amount: number, over = {}) => ({ ...r.deposit, amount, ...over })
const edit = (r: RecordedBalance, amount: number, more = false) => {
  const part = partAt(r, amount, more)
  return { part, ...recordedImpact(r, to(r, amount), part, NOW) }
}

describe('correcting a deposit recorded over the opening balance', () => {
  it('gives back what it no longer stands for, and changes no total', () => {
    expect(edit(rec(5 * M, 5 * M, 0), 3 * M)).toEqual({ part: 3 * M, left: 2 * M, contributed: 3 * M, capital: 0, interest: 0, netWorth: 0 })
  })

  it('drops only the new money when it held both', () => {
    expect(edit(rec(6 * M, 5 * M, 0), 3 * M)).toMatchObject({ part: 3 * M, left: 2 * M, capital: -M, netWorth: -M })
    expect(edit(rec(6 * M, 5 * M, 0), 5.5 * M)).toMatchObject({ part: 5 * M, left: 0, capital: -M / 2 })
  })

  it('asks which money an increase is, only while the month has some left', () => {
    const r = rec(3 * M, 3 * M, 2 * M)
    expect(canTakeMore(r, 4 * M)).toBe(true)
    expect(edit(r, 4 * M, true)).toMatchObject({ part: 4 * M, left: M, capital: 0 })
    expect(edit(r, 4 * M)).toMatchObject({ part: 3 * M, left: 2 * M, capital: M })
    expect(edit(r, 7 * M, true)).toMatchObject({ part: 5 * M, left: 0, capital: 2 * M })
    expect(canTakeMore(r, 2 * M)).toBe(false)
    expect(canTakeMore(r, 3 * M)).toBe(false)
    expect(canTakeMore(rec(5 * M, 5 * M, 0), 7 * M)).toBe(false)
  })

  it('always leaves the month whole, however often it is corrected', () => {
    let r = rec(5 * M, 5 * M, 0)
    for (const amount of [3, 4, 2, 7, 1, 5]) {
      const e = edit(r, amount * M, true)
      expect(e.left + e.part).toBe(5 * M)
      expect(e.left).toBeGreaterThanOrEqual(0)
      r = rec(amount * M, e.part, e.left)
    }
    expect([r.part, r.left]).toEqual([5 * M, 0])
  })

  it('counts interest apart from the money itself', () => {
    const r = rec(5 * M, 5 * M, 0, { deposit: { amount: 5 * M, rate: 7.3, date: '2026-12-18', expiry: null } })
    expect(recordedImpact(r, to(r, 5 * M, { rate: 3.65 }), 5 * M, NOW)).toMatchObject({ capital: 0, interest: -5000, netWorth: -5000, left: 0 })
    expect(edit(r, 3 * M)).toMatchObject({ capital: 0, interest: -4000, netWorth: -4000 })
  })

  it('deleting it puts the month back and takes only new money and interest away', () => {
    expect(recordedImpact(rec(6 * M, 5 * M, 0), null, 0, NOW)).toEqual({ left: 5 * M, contributed: 0, capital: -M, interest: 0, netWorth: -M })
  })

  it('stops at what was recorded on it since', () => {
    const r = rec(5 * M, 5 * M, 0, { dependents: [{ kind: 'move', date: '2026-12-29', amount: 2 * M }] })
    expect(recordedProblem(r, to(r, 2 * M))).toBeNull()
    expect(recordedProblem(r, to(r, M))).toBe('withdrawn')
    expect(recordedProblem(r, to(r, 5 * M, { date: '2026-12-30' }))).toBe('dated')
    expect(recordedProblem(r, null)).toBe('dependents')
    expect(recordedProblem(rec(M, M, 0), null)).toBeNull()
    const renewed = rec(5 * M, 5 * M, 0, { fixed: 'renewed' })
    expect(recordedProblem(renewed, to(renewed, 4 * M))).toBe('fixed')
    expect(recordedProblem(renewed, to(renewed, 5 * M, { rate: 4 }))).toBeNull()
  })
})

it('counts only what is left of a month', () => {
  const row = { id: 'a', saving_id: null, goal_id: 'g', name: 'TCB', month: '2026-11-01', amount_vnd: 2 * M }
  expect(openingContributions([row, { ...row, id: 'b', amount_vnd: 0 }, { ...row, id: 'c', goal_id: 'done' }], new Set(['done'])))
    .toEqual([{ balanceId: 'a', savingId: 'a', goalId: 'g', name: 'TCB', amount: 2 * M, date: '2026-11-01' }])
})

it('names why nothing was written', () => {
  expect(openingBalanceRefusal({ message: 'opening balance: linked' })?.code).toBe('opening_balance_linked')
  expect(openingBalanceRefusal({ message: 'opening balance: not enough left' })?.code).toBe('opening_balance_changed')
  expect(openingBalanceRefusal({ message: 'other' })).toBeNull()
  expect(openingBalanceRefusal(null)).toBeNull()
})
