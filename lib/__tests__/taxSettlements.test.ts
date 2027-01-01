import { describe, it, expect } from 'vitest'
import { bonusNet, incomeBefore, monthIncome, parseIncomeStatuses, parseSettlementInput, settledYear, settlementOf, withNet, type TaxSettlement } from '../taxSettlements'

const M = 1_000_000
const ID = '11111111-1111-4111-8111-111111111111'
const s = (millions: number, o: Partial<TaxSettlement> = {}): TaxSettlement => ({ id: `${millions}`, taxYear: 2026, kind: 'deduction', amount: millions * M, payYm: '2027-03', incomeStatus: 'adjusted', bonusId: null, note: null, ...o })

describe('monthIncome', () => {
  it('takes a deduction off the typed salary, and starts from it again when it changes', () => {
    expect(monthIncome(50 * M, [s(8)])).toEqual({ base: 50 * M, adjustment: -8 * M, available: 42 * M })
    expect(monthIncome(50 * M, [s(6)]).available).toBe(44 * M)
    expect(monthIncome(50 * M, []).available).toBe(50 * M)
  })

  it('adds a refund', () => {
    expect(monthIncome(50 * M, [s(3, { kind: 'refund' })]).available).toBe(53 * M)
  })

  it('leaves alone what the salary already holds, and what is not settled yet', () => {
    expect(monthIncome(42 * M, [s(8, { incomeStatus: 'included' }), s(1, { incomeStatus: 'pending' }), s(2, { incomeStatus: 'history' })])).toEqual({ base: 42 * M, adjustment: 0, available: 42 * M })
  })

  it('takes each of several on its own', () => {
    expect(monthIncome(50 * M, [s(8), s(5, { incomeStatus: 'included' }), s(1, { kind: 'refund' })]).available).toBe(43 * M)
  })
})

it('adds up a tax year, newest pay period first, and the sign stays with the kind', () => {
  const rows = [s(8), s(2, { payYm: '2027-05' }), s(3, { kind: 'refund', payYm: null, incomeStatus: 'history' }), s(9, { taxYear: 2025 })]
  const y = settledYear(rows, 2026)
  expect(y).toMatchObject({ deducted: 10 * M, refunded: 3 * M, net: -7 * M })
  expect(y.settlements.map((x) => x.payYm)).toEqual(['2027-05', '2027-03', null])
  expect(settledYear(rows, 2024)).toMatchObject({ deducted: 0, refunded: 0, net: 0, settlements: [] })
})

it('sums what still waits for its month apart from what is settled', () => {
  const y = settledYear([s(8), s(2, { kind: 'refund', incomeStatus: 'pending' })], 2026)
  expect(y).toMatchObject({ deducted: 8 * M, refunded: 0, net: -8 * M, waiting: 2 * M })
  expect(y.settlements).toHaveLength(2)
})

it('reads a stored row', () => {
  const row = { settlement_id: ID, tax_year: 2026, kind: 'refund' as const, amount_vnd: 5, pay_year: 2027, pay_month: 3, income_status: 'pending' as const, note: null, bonus_id: 'b-1' }
  expect(settlementOf(row)).toEqual({ bonusId: 'b-1', id: ID, taxYear: 2026, kind: 'refund', amount: 5, payYm: '2027-03', incomeStatus: 'pending', note: null })
  expect(settlementOf({ ...row, pay_year: null, pay_month: null }).payYm).toBeNull()
})

describe('incomeBefore', () => {
  const held = (o: Partial<TaxSettlement>) => s(6, { incomeStatus: 'included', ...o })

  it('knows the income it was taken off, while that income still stands', () => {
    expect(incomeBefore(held({ baseBefore: 58 * M }), 52 * M)).toEqual({ amount: 58 * M, known: true })
    expect(incomeBefore(held({ kind: 'refund', amount: 2 * M, baseBefore: 58 * M }), 60 * M)).toEqual({ amount: 58 * M, known: true })
  })

  it('only suggests one when none was written down, or the income is another since', () => {
    expect(incomeBefore(held({ amount: 8 * M }), 50 * M)).toEqual({ amount: 58 * M, known: false })
    expect(incomeBefore(held({ baseBefore: 58 * M }), 55 * M)).toEqual({ amount: 61 * M, known: false })
    expect(incomeBefore(held({ amount: 5 * M, baseBefore: 58 * M }), 52 * M)).toMatchObject({ known: false })
  })
})

describe('what a bonus comes to after tax', () => {
  const today = '2027-06-30'

  it('is what was received, less what was taken, plus what came back, whatever the income says of it', () => {
    const own = [s(15), s(10, { incomeStatus: 'pending', payYm: '2027-06' }), s(10, { kind: 'refund', incomeStatus: 'history', payYm: null })]
    expect(bonusNet(60 * M, own, today)).toEqual({ net: 45 * M, lowest: 45 * M })
    expect(bonusNet(45 * M, [], today)).toEqual({ net: 45 * M, lowest: 45 * M })
  })

  it('leaves out a pay period still to come, but knows the lowest it will get', () => {
    const own = [s(50), s(20, { payYm: '2027-07' }), s(30, { kind: 'refund', payYm: '2028-01' })]
    expect(bonusNet(60 * M, own, today)).toEqual({ net: 10 * M, lowest: -10 * M })
    expect(bonusNet(60 * M, own, '2028-01-01')).toMatchObject({ net: 20 * M })
  })

  it('takes only the tax filed under that bonus, in the year of the bonus', () => {
    const bonus = { id: 'b-1', amount: 60 * M, year: 2026 }
    const rows = [s(15, { bonusId: 'b-1' }), s(7), s(4, { bonusId: 'b-2' }), s(5, { bonusId: 'b-1', kind: 'refund', payYm: '2028-02' })]
    expect(withNet([bonus], rows, '2028-03-01')).toEqual([{ ...bonus, net: 50 * M }])
    expect(withNet([bonus], rows.slice(1, 3), today)).toEqual([{ ...bonus, net: 60 * M }])
  })
})

describe('parseSettlementInput', () => {
  it('takes the bonus it is the tax of, none, or no word about it', () => {
    const row = (bonus_id?: unknown) => parseSettlementInput({ tax_year: 2026, kind: 'refund', amount_vnd: 1, pay_ym: '2027-03', income_status: 'history', bonus_id }, '2027-06-30')
    expect(row(ID)).toMatchObject({ bonus_id: ID })
    expect(row(null)).toMatchObject({ bonus_id: null })
    expect(row()).not.toHaveProperty('bonus_id')
    expect(() => row('x')).toThrow()
  })

  const body = { tax_year: 2026, kind: 'deduction', amount_vnd: 8 * M, pay_ym: '2027-03', income_status: 'adjusted', note: '' }
  const day = '2027-01-20'

  it('keeps the year settled apart from the pay period', () => {
    expect(parseSettlementInput(body, day)).toEqual({ tax_year: 2026, kind: 'deduction', amount_vnd: 8 * M, pay_year: 2027, pay_month: 3, income_status: 'adjusted', note: null })
    expect(parseSettlementInput({ ...body, pay_ym: null, income_status: 'history' }, day)).toMatchObject({ pay_year: null, pay_month: null })
  })

  it.each([
    ['nothing', { amount_vnd: 0 }], ['a month without which it cannot be held against an income', { pay_ym: '' }], ['no such month', { pay_ym: '2027-13' }], ['no month at all', { pay_ym: 'March' }],
    ['a year to come', { tax_year: 2028 }], ['another kind', { kind: 'fine' }], ['another status', { income_status: 'done' }],
  ])('refuses %s', (_, change) => {
    expect(() => parseSettlementInput({ ...body, ...change }, day)).toThrow()
  })
})

it('takes an answer for each settlement, and only the two there are', () => {
  expect(parseIncomeStatuses(undefined)).toBeNull()
  expect(parseIncomeStatuses({ [ID]: 'included' })).toEqual({ [ID]: 'included' })
  for (const bad of ['x', [ID], { [ID]: 'pending' }, { nope: 'adjusted' }]) expect(() => parseIncomeStatuses(bad)).toThrow()
})
