import { describe, it, expect } from 'vitest'
import { compareBonusYears, groupBonusesByYear, parseBonusInput, type Bonus } from '../bonuses'

const M = 1_000_000
const b = (date: string, millions: number, name = 'Thưởng'): Bonus => ({ id: `${date}-${name}`, name, amount: millions * M, receivedDate: date, note: null })

describe('compareBonusYears', () => {
  const rows = [b('2027-01-20', 30), b('2026-02-10', 20), b('2026-06-30', 5), b('2026-07-01', 7), b('2025-01-01', 99)]

  it('sets this year against last year up to the same day, and against all of it', () => {
    expect(compareBonusYears(rows, '2027-06-30')).toEqual({ year: 2027, lastYearUntil: '2026-06-30', soFar: 30 * M, lastYearSoFar: 25 * M, lastYear: 32 * M, change: 5 * M, changePct: 20 })
  })

  it('counts nothing dated after today', () => {
    expect(compareBonusYears([b('2027-03-01', 10), b('2027-03-02', 1)], '2027-03-01').soFar).toBe(10 * M)
  })

  it('has nothing to compare with when last year holds no bonus', () => {
    expect(compareBonusYears([b('2027-01-20', 30)], '2027-06-30')).toMatchObject({ lastYear: null, lastYearSoFar: null, change: null, changePct: null })
  })

  it('gives no percentage of nothing: last year only had bonuses later on', () => {
    expect(compareBonusYears([b('2027-01-20', 30), b('2026-12-01', 8)], '2027-06-30')).toMatchObject({ lastYearSoFar: 0, lastYear: 8 * M, change: 30 * M, changePct: null })
  })

  it('takes 28 February as the same day on 29 February', () => {
    expect(compareBonusYears([b('2027-02-28', 4), b('2027-03-01', 9)], '2028-02-29')).toMatchObject({ lastYearUntil: '2027-02-28', lastYearSoFar: 4 * M })
  })
})

describe('groupBonusesByYear', () => {
  it('lists the newest year and the newest bonus first, with each total', () => {
    const years = groupBonusesByYear([b('2026-02-10', 20), b('2027-01-20', 30), b('2026-06-30', 5)])
    expect(years.map((y) => [y.year, y.total, y.bonuses.map((x) => x.receivedDate)])).toEqual([
      [2027, 30 * M, ['2027-01-20']],
      [2026, 25 * M, ['2026-06-30', '2026-02-10']],
    ])
  })
})

describe('parseBonusInput', () => {
  const body = { name: ' Thưởng Tết ', amount_vnd: 20 * M, received_date: '2027-01-20', note: '' }

  it('keeps the four fields', () => {
    expect(parseBonusInput(body, '2027-01-20')).toEqual({ name: 'Thưởng Tết', amount_vnd: 20 * M, received_date: '2027-01-20', note: null })
  })

  it.each([
    ['no name', { name: '  ' }],
    ['no amount', { amount_vnd: 0 }],
    ['part of a đồng', { amount_vnd: 1.5 }],
    ['a day to come', { received_date: '2027-01-21' }],
    ['no real day', { received_date: '2027-02-30' }],
  ])('refuses %s', (_, change) => {
    expect(() => parseBonusInput({ ...body, ...change }, '2027-01-20')).toThrow()
  })
})
