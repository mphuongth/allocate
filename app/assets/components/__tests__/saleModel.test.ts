import { describe, it, expect } from 'vitest'
import { EMPTY_DEST, buildSale, readDest, readSale, startSale, type SaleItem, type SaleState } from '../saleModel'

const DAY = '2026-07-01'
const fund: SaleItem = { type: 'fund', name: 'Vesaf', fundId: 'f1', units: 1778.9, navPerUnit: 31_239, currentValue: 55_572_057, costBasis: 40_000_000, fundType: 'equity' }
const gold: SaleItem = { type: 'gold', name: 'SJC', transactionId: 'g1', units: 5, navPerUnit: 9_000_000, currentValue: 45_000_000, purchasePrice: 42_000_000 }
const bank: SaleItem = { type: 'bank', name: 'VCB', transactionId: 'b1', currentValue: 103_000_000, purchasePrice: 100_000_000, interestRate: 6, investmentDate: '2026-01-01', expiryDate: '2026-12-31' }
const read = (item: SaleItem, over: Partial<SaleState>, date = DAY) => readSale(item, { ...startSale(item), ...over }, date, DAY)
const post = (item: SaleItem, over: Partial<SaleState>, moveInto?: object) => {
  const s = { ...startSale(item), ...over }
  return buildSale(item, s, readSale(item, s, DAY, DAY), { date: DAY, note: '', goalId: 'goal', affectsProgress: true, moveInto })
}

describe('selling a fund', () => {
  it('sells by value: 10 million less 0,1% tax arrives as 9,99 million', () => {
    const v = read({ ...fund, navPerUnit: 100_000, units: 1000 }, { gross: '10000000', units: '100' })
    expect(v).toMatchObject({ gross: 10_000_000, tax: 10_000, net: 9_990_000, units: 100, problem: null })
  })
  it('keeps the units when the NAV, the fee or the tax is corrected', () => {
    const v = read(fund, { units: '100', nav: '30000', fee: '15000', tax: '1000' })
    expect(v).toMatchObject({ units: 100, gross: 3_000_000, net: 2_984_000 })
    // What stays is valued at today's price, not the sale's.
    expect(v.remainingValue).toBe(Math.round(1678.9 * 31_239))
  })
  it('is an estimate until the NAV is confirmed', () => {
    expect(post(fund, { units: '100' }).body).toMatchObject({ unit_price: 31_239, units_estimated: true })
    expect(post(fund, { units: '100', nav: '31000', navConfirmed: true }).body).toMatchObject({ unit_price: 31_000, units_estimated: false })
  })
  it('posts the three figures and the costs of the sale', () => {
    expect(post(fund, { units: '1778.9', fee: '5000' })).toEqual({
      url: '/api/v1/investment-transactions',
      body: {
        transaction_type: 'withdrawal', asset_type: 'fund', fund_id: 'f1', goal_id: 'goal', investment_date: DAY, notes: null, affects_progress: true,
        amount_vnd: 55_510_486, units_withdrawn: 1778.9, principal_withdrawn: 40_000_000,
        unit_price: 31_239, fee_vnd: 5000, tax_vnd: 55_571, units_estimated: true,
      },
    })
  })
  it('asks for a quantity, refuses more than is held, and a sale that costs more than it brings', () => {
    expect(read(fund, {}).problem).toMatchObject({ field: 'sellUnits', key: 'unitsRequired' })
    expect(read(fund, { units: '0' }).problem).toMatchObject({ field: 'sellUnits' })
    expect(read(fund, { units: '1779' }).problem).toMatchObject({ field: 'sellUnits', key: 'exceedsUnits', live: true })
    expect(read(fund, { units: '10', nav: '0' }).problem).toMatchObject({ field: 'nav', key: 'saleNavRequired' })
    expect(read(fund, { units: '1', fee: '40000' }).problem).toMatchObject({ field: 'fee', key: 'costsExceedValue', live: true })
  })
})

describe('selling gold', () => {
  it('leaves exactly 4 chỉ after selling 1 of 5, at the price it really fetched', () => {
    expect(read(gold, { goldQty: '1', goldPrice: '9500000' })).toMatchObject({ net: 9_500_000, principal: 8_400_000, gain: 1_100_000, remainingUnits: 4, problem: null })
    expect(post(gold, { goldQty: '1', goldPrice: '9500000' }).body).toMatchObject({ units_withdrawn: 1, amount_vnd: 9_500_000, principal_withdrawn: 8_400_000, unit_price: 9_500_000, parent_transaction_id: 'g1' })
  })
  it('reads lượng as ten chỉ, for the same money', () => {
    expect(read(gold, { goldUnit: 'luong', goldQty: '0.2', goldPrice: '100000000' })).toMatchObject({ units: 2, net: 20_000_000, remainingUnits: 3 })
  })
  it('starts at the current price and stops at what is held', () => {
    expect(startSale(gold).goldPrice).toBe('9000000')
    expect(read(gold, { goldQty: '5.1' }).problem).toMatchObject({ field: 'goldQty', key: 'exceedsQty', live: true })
    expect(read(gold, {}).problem).toMatchObject({ field: 'goldQty', key: 'goldQtyRequired' })
    expect(read(gold, { goldQty: '1', goldPrice: '' }).problem).toMatchObject({ field: 'goldPrice' })
  })
})

describe('withdrawing a deposit', () => {
  it('never assumes the interest: it has to be stated, and may be 0', () => {
    expect(read(bank, { principal: '50000000' }).problem).toMatchObject({ field: 'interest', key: 'interestRequired' })
    expect(read(bank, { principal: '50000000', interest: '0' })).toMatchObject({ problem: null, net: 50_000_000, gain: 0, remainingUnits: 50_000_000, isAll: false })
  })
  it('posts principal and payout apart, all of it or part', () => {
    expect(post(bank, { principal: '40000000', interest: '120000' }).body).toMatchObject({ principal_withdrawn: 40_000_000, amount_vnd: 40_120_000, parent_transaction_id: 'b1' })
    expect(read(bank, { principal: '100000000', interest: '3000000' })).toMatchObject({ isAll: true, net: 103_000_000 })
  })
  it('allows a bank that took interest back, and refuses a payout of nothing', () => {
    expect(read(bank, { principal: '1000000', interest: '-5000' })).toMatchObject({ net: 995_000, gain: -5000, problem: null })
    expect(read(bank, { principal: '1000', interest: '-1000' }).problem).toMatchObject({ field: 'received' })
  })
  it('says when it is early, and what the interest so far would be', () => {
    expect(read(bank, { principal: '50000000' })).toMatchObject({ early: true, expectedInterest: 1_500_000 })
    expect(read(bank, { principal: '50000000' }, '2026-12-31').early).toBe(false)
  })
  it('refuses more than the principal left', () => {
    expect(read(bank, { principal: '100000001' }).problem).toMatchObject({ field: 'sellAmount', key: 'exceedsPrincipal', live: true })
    expect(read(bank, {}).problem).toMatchObject({ field: 'sellAmount', key: 'amountRequired' })
  })
  it('takes a book apart through its own route', () => {
    const r = post({ ...bank, depositGroupId: 'b1' }, { principal: '100000000', interest: '10' })
    expect(r).toEqual({ url: '/api/v1/investment-transactions/b1/withdraw-book', body: { withdraw_principal: 100_000_000, total_received: 100_000_010, investment_date: DAY, affects_progress: true } })
  })
  it('opens at the payout the maturity step already asked for', () => {
    expect(startSale(bank, 106_000_000)).toMatchObject({ principal: '100000000', interest: '6000000' })
  })
})

describe('the date of a sale', () => {
  it('cannot be missing, ahead of today, or before the deposit', () => {
    expect(read(fund, { units: '1' }, '').problem).toMatchObject({ field: 'date', key: 'dateRequired' })
    expect(read(fund, { units: '1' }, '2026-07-02').problem).toMatchObject({ field: 'date', key: 'futureDate', live: true })
    expect(read(bank, { principal: '1', interest: '0' }, '2025-12-31').problem).toMatchObject({ field: 'date', key: 'beforeDeposit', live: true })
  })
})

describe('where the money goes', () => {
  const dest = (over: object) => readDest({ ...EMPTY_DEST, ...over }, { received: 9_990_000, date: DAY })
  it('buys nothing until the NAV and the units are known', () => {
    expect(dest({ type: 'fund' })).toMatchObject({ problem: { field: 'fund' } })
    expect(dest({ type: 'fund', fundId: 'f2' })).toMatchObject({ problem: { field: 'nav', key: 'saleNavRequired' } })
    expect(dest({ type: 'fund', fundId: 'f2', nav: '92450' })).toMatchObject({ problem: null, payload: { units: 108.06, unit_price: 92_450, amount_vnd: 9_990_000, units_estimated: false, goal_id: null } })
    expect(dest({ type: 'fund', fundId: 'f2', nav: '92450', units: '108', goalId: 'g' }).payload).toMatchObject({ units: 108, goal_id: 'g' })
  })
  it('can take part of the money, never more than arrived', () => {
    expect(dest({ type: 'fund', fundId: 'f2', nav: '10000', amount: '5000000' })).toMatchObject({ problem: null, left: 4_990_000 })
    expect(dest({ type: 'fund', fundId: 'f2', nav: '10000', amount: '9990001' }).problem).toMatchObject({ field: 'amount', key: 'moreThanReceived', live: true })
    expect(dest({ type: 'fund', fundId: 'f2', nav: '10000', amount: '0' }).problem).toMatchObject({ field: 'amount' })
  })
  it('buys gold by quantity, price and kind', () => {
    expect(dest({ type: 'gold' }).problem).toMatchObject({ field: 'goldProvider' })
    expect(dest({ type: 'gold', goldProvider: 'SJC' }).problem).toMatchObject({ field: 'goldKind' })
    expect(dest({ type: 'gold', goldKind: 'bar', goldProvider: 'SJC' }).problem).toMatchObject({ field: 'goldQty' })
    expect(dest({ type: 'gold', goldKind: 'bar', goldProvider: 'SJC', goldQty: '1', goldPrice: '9000000' })).toMatchObject({
      problem: null, left: 990_000, payload: { asset_type: 'gold', units: 1, unit_price: 9_000_000, amount_vnd: 9_000_000, notes: 'SJC', gold_kind: 'bar' },
    })
    expect(dest({ type: 'gold', goldKind: 'bar', goldProvider: 'SJC', goldQty: '2', goldPrice: '9000000' }).problem).toMatchObject({ key: 'moreThanReceived' })
  })
  it('opens a deposit with its bank, rate and maturity', () => {
    expect(dest({ type: 'bank' }).problem).toMatchObject({ field: 'bank' })
    expect(dest({ type: 'bank', bankCode: 'VCB', bankName: 'Vietcombank', rate: '5' }).problem).toMatchObject({ field: 'maturity', key: 'maturityRequired' })
    expect(dest({ type: 'bank', bankCode: 'VCB', bankName: 'Vietcombank', rate: '5', maturity: DAY }).problem).toMatchObject({ key: 'maturityNotAfterDeposit' })
    expect(dest({ type: 'bank', bankCode: 'VCB', bankName: 'Vietcombank', rate: '5', maturity: '2027-01-01' })).toMatchObject({
      problem: null, payload: { asset_type: 'bank', bank_code: 'VCB', notes: 'Vietcombank', interest_rate: 5, expiry_date: '2027-01-01', amount_vnd: 9_990_000 },
    })
    expect(dest({ type: 'bank', bankCode: 'VCB', bankName: 'Vietcombank' }).problem).toMatchObject({ field: 'rate' })
  })
  it('goes with the sale', () => {
    expect(post(gold, { goldQty: '1' }, { asset_type: 'fund' }).body.move_into).toEqual({ asset_type: 'fund' })
  })
})
