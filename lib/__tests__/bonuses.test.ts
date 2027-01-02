import { describe, it, expect } from 'vitest'
import {
  availableOn, bonusBalance, bonusFlow, bonusRefusal, bonusShortfall, bonusYears, compareBonusYears, flowYear, flowYears, parseBonusInput, parseBonusPart,
  parseInYearTotal, parseLinkInput, parseTrackingInput, parseUseInput, parseYearTotalInput, yearStat, type Bonus, type BonusData, type BonusUse,
} from '../bonuses'

const M = 1_000_000
const ID = '11111111-1111-4111-8111-111111111111'
const b = (date: string, millions: number, o: Partial<Bonus> = {}): Bonus => ({ id: date, name: 'Thưởng', amount: millions * M, receivedDate: date, note: null, year: Number(date.slice(0, 4)), taxDone: true, inYearTotal: false, net: (o.amount ?? millions * M), ...o })
const spent = (date: string, millions: number, category: BonusUse['category'] = 'spending'): BonusUse => ({ id: `${date}-${category}`, date, amount: millions * M, category, label: 'x', note: null, source: null })
const data = (o: Partial<BonusData> = {}): BonusData => ({ bonuses: [], yearTotals: [], tracking: { startYear: 2027, opening: 0 }, uses: [], ...o })
// The example of the brief: 100 in; 30 + 20 + 10 + 15 out.
const used = data({ bonuses: [b('2027-01-15', 100)], uses: [spent('2027-01-20', 30, 'savings'), spent('2027-02-01', 20, 'fund'), spent('2027-02-05', 10, 'debt'), spent('2027-03-01', 15)] })

describe('the balance', () => {
  it('is what came in less what was used', () => {
    expect(bonusBalance(used)).toEqual({ sources: 100 * M, used: 75 * M, left: 25 * M, pct: 75 })
  })

  it('goes by the day the money came in, not the year it is for', () => {
    const late = b('2027-01-01', 40, { year: 2026 })
    expect(bonusBalance(data({ bonuses: [late, b('2026-12-31', 99)] }))).toMatchObject({ sources: 40 * M, left: 40 * M })
    expect(yearStat({ bonuses: [late], yearTotals: [] }, 2026).total).toBe(40 * M)
    expect(yearStat({ bonuses: [late], yearTotals: [] }, 2027).total).toBe(0)
  })

  it('counts a confirmed opening balance, and never a year typed as a sum', () => {
    expect(bonusBalance(data({ tracking: { startYear: 2027, opening: 5 * M }, yearTotals: [{ year: 2026, amount: 200 * M, note: null }] }))).toMatchObject({ sources: 5 * M, left: 5 * M })
  })

  it('is nothing, without a percentage of nothing, until the money is followed', () => {
    expect(bonusBalance(data({ tracking: null, bonuses: [b('2027-01-15', 100)] }))).toEqual({ sources: 0, used: 0, left: 0, pct: null })
    expect(bonusFlow(data({ tracking: null, bonuses: [b('2027-01-15', 100)] }))).toEqual([])
  })

  it('puts what came in before what went out on the same day', () => {
    const d = data({ tracking: { startYear: 2027, opening: 1 * M }, bonuses: [b('2027-01-01', 10)], uses: [spent('2027-01-01', 11)] })
    expect(bonusFlow(d).map((e) => [e.kind, e.amount / M])).toEqual([['opening', 1], ['received', 10], ['used', -11]])
    expect(bonusShortfall(d)).toBeNull()
  })
})

describe('availableOn', () => {
  it('keeps what a later use already took', () => {
    const d = data({ bonuses: [b('2027-01-15', 100), b('2027-06-01', 50)], uses: [spent('2027-07-01', 120)] })
    expect(availableOn(d, '2027-02-01')).toBe(30 * M)
    expect(availableOn(d, '2027-08-01')).toBe(30 * M)
    expect(availableOn({ ...d, uses: [] }, '2027-02-01')).toBe(100 * M)
  })

  it('is zero before the money came in, and never below', () => {
    expect(availableOn(used, '2027-01-14')).toBe(0)
    expect(availableOn({ ...used, bonuses: [] }, '2027-03-01')).toBe(0)
  })
})

describe('bonusShortfall', () => {
  it('finds the first day that no longer adds up, and how much is missing at worst', () => {
    expect(bonusShortfall(used)).toBeNull()
    expect(bonusShortfall({ ...used, bonuses: [b('2027-01-15', 45)] })).toEqual({ date: '2027-02-01', short: 30 * M })
  })

  it('counts a use older than the start', () => {
    expect(bonusShortfall({ ...used, tracking: { startYear: 2028, opening: 500 * M } })).toEqual({ date: '2027-01-20', short: 75 * M })
    expect(bonusShortfall({ ...used, tracking: null })).toEqual({ date: '2027-01-20', short: 75 * M })
  })
})

describe('flowYear', () => {
  const two = { ...used, bonuses: [...used.bonuses, b('2028-01-10', 40)], uses: [...used.uses, spent('2028-02-01', 5, 'gift')] }

  it('carries what is left into the next year without counting it as received again', () => {
    expect(flowYear(two, 2027)).toMatchObject({ carried: 0, received: 100 * M, used: 75 * M, left: 25 * M })
    expect(flowYear(two, 2028)).toMatchObject({ carried: 25 * M, received: 40 * M, used: 5 * M, left: 60 * M, byCategory: [{ category: 'gift', amount: 5 * M }] })
    expect(yearStat(two, 2028).total).toBe(40 * M)
  })

  it('shows the opening balance as carried in, and lists the newest move first', () => {
    const y = flowYear({ ...used, tracking: { startYear: 2027, opening: 3 * M } }, 2027)
    expect(y).toMatchObject({ carried: 3 * M, left: 28 * M })
    expect(y.entries.map((e) => e.date)).toEqual(['2027-03-01', '2027-02-05', '2027-02-01', '2027-01-20', '2027-01-15'])
  })

  it('offers every year since the start', () => {
    expect(flowYears(two, 2029)).toEqual([2029, 2028, 2027])
    expect(flowYears(data({ tracking: null }), 2029)).toEqual([])
  })
})

describe('yearStat', () => {
  it('counts a bonus the typed total holds once, and another beside it', () => {
    const d = { yearTotals: [{ year: 2026, amount: 200 * M, note: null }], bonuses: [b('2026-02-01', 50, { inYearTotal: true }), b('2027-01-15', 10, { year: 2026 })] }
    expect(yearStat(d, 2026)).toMatchObject({ total: 210 * M, included: 50 * M, itemized: 60 * M })
    expect(yearStat({ ...d, yearTotals: [] }, 2026).total).toBe(60 * M)
    expect(bonusYears({ ...d, yearTotals: [...d.yearTotals, { year: 2024, amount: 1, note: null }] })).toEqual([2026, 2024])
  })
})

describe('a year after tax', () => {
  const taxed = b('2026-02-10', 60, { net: 45 * M, taxDone: false })

  it('adds up what the bonuses came to after tax, and says when that is not final', () => {
    expect(yearStat({ bonuses: [taxed, b('2026-03-01', 10)], yearTotals: [] }, 2026)).toMatchObject({ total: 55 * M, itemized: 55 * M, taxOpen: true })
    expect(yearStat({ bonuses: [taxed], yearTotals: [] }, 2027)).toMatchObject({ total: 0, taxOpen: false })
  })

  it('leaves a typed total as typed, whatever tax its bonuses have', () => {
    const inside = { bonuses: [{ ...taxed, inYearTotal: true }], yearTotals: [{ year: 2026, amount: 80 * M, note: null }] }
    expect(yearStat(inside, 2026)).toMatchObject({ total: 80 * M, included: 45 * M, taxOpen: true })
  })

  it('compares years after tax, the same days too', () => {
    const rows = { yearTotals: [], bonuses: [taxed, b('2027-02-01', 90)] }
    expect(compareBonusYears(rows, 2027, '2027-06-30')).toMatchObject({ base: 45 * M, change: 45 * M, changePct: 100, wholeBefore: 45 * M })
  })

  it('keeps the balance at what was received', () => {
    expect(bonusBalance(data({ bonuses: [b('2027-01-15', 60, { net: 45 * M })] })).left).toBe(60 * M)
  })
})

describe('compareBonusYears', () => {
  const rows = { yearTotals: [], bonuses: [b('2027-01-20', 30), b('2026-02-10', 20), b('2026-06-30', 5), b('2026-07-01', 7), b('2025-01-01', 16)] }

  it('sets the running year against the same days of the last one', () => {
    expect(compareBonusYears(rows, 2027, '2027-06-30')).toEqual({ year: 2027, running: true, total: 30 * M, until: '2026-06-30', base: 25 * M, change: 5 * M, changePct: 20, wholeBefore: 32 * M })
  })

  it('compares finished years whole', () => {
    expect(compareBonusYears(rows, 2026, '2027-06-30')).toMatchObject({ running: false, total: 32 * M, base: 16 * M, changePct: 100 })
  })

  it('has no same days to compare with when last year is only a sum, but shows the sum', () => {
    expect(compareBonusYears({ ...rows, yearTotals: [{ year: 2026, amount: 200 * M, note: null }], bonuses: [b('2027-01-20', 30)] }, 2027, '2027-06-30')).toMatchObject({ base: null, change: null, changePct: null, wholeBefore: 200 * M })
  })

  it('has nothing to compare with when last year holds nothing', () => {
    expect(compareBonusYears(rows, 2025, '2027-06-30')).toMatchObject({ base: null, change: null, wholeBefore: null })
  })

  it('gives no percentage of nothing', () => {
    expect(compareBonusYears({ yearTotals: [], bonuses: [b('2027-01-20', 30), b('2026-12-01', 8)] }, 2027, '2027-06-30')).toMatchObject({ base: 0, change: 30 * M, changePct: null, wholeBefore: 8 * M })
  })

  it('takes 28 February as the same day on 29 February', () => {
    expect(compareBonusYears({ yearTotals: [], bonuses: [b('2027-02-28', 4), b('2027-03-01', 9)] }, 2028, '2028-02-29')).toMatchObject({ until: '2027-02-28', base: 4 * M })
  })
})

describe('what the API takes', () => {
  const body = { name: ' Thưởng Tết ', amount_vnd: 20 * M, received_date: '2027-01-20', note: '', bonus_year: 2026, tax_done: true }
  const day = '2027-01-20'

  it('keeps a bonus, and leaves out what an older page does not send', () => {
    const kept = { name: 'Thưởng Tết', amount_vnd: 20 * M, received_date: day, note: null }
    expect(parseBonusInput(body, day)).toEqual({ ...kept, bonus_year: 2026, tax_done: true })
    expect(parseBonusInput({ ...body, bonus_year: undefined, tax_done: undefined }, day)).toEqual(kept)
  })

  it.each([
    ['no name', { name: '  ' }], ['no amount', { amount_vnd: 0 }], ['an empty amount', { amount_vnd: '' }], ['an amount below zero', { amount_vnd: -1 }], ['part of a đồng', { amount_vnd: 1.5 }],
    ['a day to come', { received_date: '2027-01-21' }], ['no real day', { received_date: '2027-02-30' }], ['a year far ahead', { bonus_year: 2029 }], ['no real year', { bonus_year: 26 }], ['an unknown tax answer', { tax_done: 'maybe' }],
  ])('refuses a bonus with %s', (_, change) => {
    expect(() => parseBonusInput({ ...body, ...change }, day)).toThrow()
  })

  it('reads the answer about a year\'s total, or that there is none', () => {
    expect([parseInYearTotal({}), parseInYearTotal({ in_year_total: true })]).toEqual([null, true])
    expect(() => parseInYearTotal({ in_year_total: 'yes' })).toThrow()
    expect(parseYearTotalInput(2025, { amount_vnd: 5, covers: false }, day)).toEqual({ p_year: 2025, p_amount_vnd: 5, p_note: null, p_covers: false })
    expect(() => parseYearTotalInput(2025, { amount_vnd: 0 }, day)).toThrow()
  })

  it('starts following in any year up to this one', () => {
    expect(parseTrackingInput({ start_year: 2027 }, day)).toEqual({ start_year: 2027, opening_balance_vnd: 0 })
    expect(() => parseTrackingInput({ start_year: 2028 }, day)).toThrow()
    expect(() => parseTrackingInput({ start_year: 2027, opening_balance_vnd: -1 }, day)).toThrow()
  })

  it('takes a use of its own only for what is no purchase', () => {
    const u = { label: ' Du lịch ', category: 'spending', amount_vnd: 5, used_date: day, note: null }
    expect(parseUseInput(u, day)).toEqual({ ...u, label: 'Du lịch' })
    for (const bad of [{ category: 'savings' }, { label: '' }, { amount_vnd: 0 }, { used_date: '2027-01-21' }]) expect(() => parseUseInput({ ...u, ...bad }, day)).toThrow()
  })

  it('takes a link, and a part no larger than what was paid', () => {
    expect(parseLinkInput({ source_id: ID, amount_vnd: 5 })).toEqual({ sourceId: ID, amount_vnd: 5 })
    expect([parseBonusPart(undefined, 10), parseBonusPart(10, 10)]).toEqual([null, 10])
    expect(() => parseBonusPart(11, 10)).toThrow()
    expect(() => parseBonusPart(0, 10)).toThrow()
  })

  it('tells a refusal from a failure', () => {
    expect(bonusRefusal({ message: 'bonus_balance: 5 short' })).toMatchObject({ code: 'bonus_balance' })
    expect(bonusRefusal({ message: 'tax_income_negative: more tax than income' })).toMatchObject({ code: 'tax_income_negative' })
    expect([bonusRefusal({ message: 'deadlock detected' }), bonusRefusal(null), bonusRefusal({})]).toEqual([null, null, null])
  })
})
