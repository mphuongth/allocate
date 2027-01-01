import { describe, it, expect } from 'vitest'
import { bonusCashFlow, compareBonusYears, groupBonusesByYear, netReceived, parseBonusInput, parseTaxLineInput, type Bonus, type BonusTaxLine } from '../bonuses'

const M = 1_000_000
const b = (date: string, millions: number, name = 'Thưởng'): Bonus => ({ id: `${date}-${name}`, name, amount: millions * M, receivedDate: date, note: null, year: Number(date.slice(0, 4)), taxAtReceipt: 'unknown', taxSettled: true, taxLines: [] })
const line = (date: string, kind: BonusTaxLine['kind'], millions: number): BonusTaxLine => ({ id: `${date}-${kind}-${millions}`, date, kind, amount: millions * M, note: null })

// 60 came in, 15 and 10 were taken for tax after that, and 10 came back two years on.
const taxed: Bonus = { ...b('2026-02-10', 60), taxAtReceipt: 'not_withheld', taxLines: [line('2028-04-15', 'refund', 10), line('2026-03-05', 'deduction', 15), line('2026-04-05', 'deduction', 10)] }

describe('netReceived', () => {
  it('takes off every deduction and adds every refund', () => {
    expect(netReceived(taxed)).toBe(45 * M)
  })

  it('is what came in when no tax line is written down', () => {
    const withheld: Bonus = { ...b('2026-02-10', 45), taxAtReceipt: 'withheld' }
    expect(netReceived(withheld)).toBe(45 * M)
  })

  it('follows an edited and a deleted line', () => {
    const [refund, first, second] = taxed.taxLines
    expect(netReceived({ ...taxed, taxLines: [refund, { ...first, amount: 20 * M }, second] })).toBe(40 * M)
    expect(netReceived({ ...taxed, taxLines: [first, second] })).toBe(35 * M)
  })
})

describe('bonusCashFlow', () => {
  it('runs by date, with the money received first on its own day', () => {
    const sameDay = { ...taxed, taxLines: [line('2026-02-10', 'deduction', 1), ...taxed.taxLines] }
    expect(bonusCashFlow(sameDay).map((m) => [m.date, m.kind, m.amount / M])).toEqual([
      ['2026-02-10', 'received', 60], ['2026-02-10', 'deduction', -1], ['2026-03-05', 'deduction', -15], ['2026-04-05', 'deduction', -10], ['2028-04-15', 'refund', 10],
    ])
  })
})

describe('compareBonusYears', () => {
  const rows = [b('2027-01-20', 30), b('2026-02-10', 20), b('2026-06-30', 5), b('2026-07-01', 7), b('2025-01-01', 99)]

  it('sets this year against last year up to the same day, and against all of it', () => {
    expect(compareBonusYears(rows, '2027-06-30')).toEqual({ year: 2027, lastYearUntil: '2026-06-30', soFar: 30 * M, lastYearSoFar: 25 * M, lastYear: 32 * M, change: 5 * M, changePct: 20, recorded: 1, lastYearByThen: 2, unsettled: 0, lastYearUnsettled: 0 })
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

describe('compareBonusYears with tax', () => {
  it('compares what was kept, and a refund in 2028 stays with its 2026 bonus', () => {
    expect(compareBonusYears([taxed, b('2027-01-20', 50)], '2027-06-30')).toMatchObject({ soFar: 50 * M, lastYearSoFar: 45 * M, lastYear: 45 * M, change: 5 * M })
    expect(compareBonusYears([taxed], '2028-06-30')).toMatchObject({ soFar: 0, recorded: 0, lastYear: null })
  })

  it('goes by the year of the bonus, not the day it came in', () => {
    const late = { ...b('2027-01-15', 8), year: 2026 }
    expect(compareBonusYears([late, b('2027-02-01', 30)], '2027-06-30')).toMatchObject({ soFar: 30 * M, lastYear: 8 * M, lastYearSoFar: 0, lastYearByThen: 0 })
  })

  it('counts the bonuses whose tax is still open, in each year', () => {
    const open = (date: string) => ({ ...b(date, 1), taxSettled: false })
    expect(compareBonusYears([open('2027-01-01'), open('2026-01-01'), open('2026-12-01'), b('2026-02-01', 1)], '2027-06-30')).toMatchObject({ unsettled: 1, lastYearUnsettled: 2 })
  })

  it('gives no percentage of a year that tax took whole', () => {
    expect(compareBonusYears([b('2027-01-20', 5), { ...b('2026-01-20', 5), taxLines: [line('2026-02-01', 'deduction', 6)] }], '2027-06-30')).toMatchObject({ lastYearSoFar: -1 * M, change: 6 * M, changePct: null })
  })
})

describe('groupBonusesByYear', () => {
  it('keeps a bonus in its own year, whatever the dates, and totals what was kept', () => {
    const years = groupBonusesByYear([taxed, { ...b('2027-01-15', 8), year: 2026, taxSettled: false }])
    expect(years.map((y) => [y.year, y.total, y.unsettled])).toEqual([[2026, 53 * M, 1]])
  })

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

  const tax = { bonus_year: 2026, tax_at_receipt: 'withheld', tax_settled: true }

  it('keeps the fields', () => {
    expect(parseBonusInput({ ...body, ...tax }, '2027-01-20')).toEqual({ name: 'Thưởng Tết', amount_vnd: 20 * M, received_date: '2027-01-20', note: null, ...tax })
  })

  it('leaves out what a page from before the tax fields does not send', () => {
    expect(parseBonusInput(body, '2027-01-20')).toEqual({ name: 'Thưởng Tết', amount_vnd: 20 * M, received_date: '2027-01-20', note: null })
  })

  it.each([
    ['no name', { name: '  ' }],
    ['no amount', { amount_vnd: 0 }],
    ['an empty amount', { amount_vnd: '' }],
    ['an amount below zero', { amount_vnd: -1 }],
    ['part of a đồng', { amount_vnd: 1.5 }],
    ['a day to come', { received_date: '2027-01-21' }],
    ['no real day', { received_date: '2027-02-30' }],
    ['a year far ahead', { bonus_year: 2029 }],
    ['no real year', { bonus_year: 26 }],
    ['an unknown tax status', { tax_at_receipt: 'maybe' }],
    ['a status that is no yes or no', { tax_settled: 'yes' }],
  ])('refuses %s', (_, change) => {
    expect(() => parseBonusInput({ ...body, ...tax, ...change }, '2027-01-20')).toThrow()
  })
})

describe('parseTaxLineInput', () => {
  const body = { line_date: '2028-04-15', kind: 'refund', amount_vnd: 10 * M, note: ' Quyết toán ' }

  it('keeps the fields', () => {
    expect(parseTaxLineInput(body, '2028-04-15')).toEqual({ line_date: '2028-04-15', kind: 'refund', amount_vnd: 10 * M, note: 'Quyết toán' })
  })

  it.each([
    ['zero', { amount_vnd: 0 }],
    ['below zero', { amount_vnd: -5 }],
    ['an empty amount', { amount_vnd: '' }],
    ['part of a đồng', { amount_vnd: 0.5 }],
    ['another kind', { kind: 'received' }],
    ['a day to come', { line_date: '2028-04-16' }],
  ])('refuses %s', (_, change) => {
    expect(() => parseTaxLineInput({ ...body, ...change }, '2028-04-15')).toThrow()
  })
})
