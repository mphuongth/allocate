import { describe, it, expect } from 'vitest'
import { parseMoveInto, parseTradeDetails } from '../tradeInput'

const GOAL = '11111111-1111-4111-8111-111111111111'
const FUND = '22222222-2222-4222-8222-222222222222'

describe('parseTradeDetails', () => {
  it('names only the fields the body names', () => {
    expect(parseTradeDetails({})).toEqual({})
    expect(parseTradeDetails({ fee_vnd: 5000, tax_vnd: 0, gold_kind: 'ring', units_estimated: true }))
      .toEqual({ fee_vnd: 5000, tax_vnd: 0, gold_kind: 'ring', units_estimated: true })
    expect(parseTradeDetails({ fee_vnd: null, tax_vnd: '', gold_kind: null })).toEqual({ fee_vnd: null, tax_vnd: null, gold_kind: null })
  })
  it('refuses a negative or fractional cost, an unknown kind and a flag that is no flag', () => {
    expect(() => parseTradeDetails({ fee_vnd: -1 })).toThrow(/fee_vnd/)
    expect(() => parseTradeDetails({ tax_vnd: 1.5 })).toThrow(/tax_vnd/)
    expect(() => parseTradeDetails({ gold_kind: 'SJC' })).toThrow(/gold_kind/)
    expect(() => parseTradeDetails({ units_estimated: 'yes' })).toThrow(/units_estimated/)
  })
})

describe('parseMoveInto', () => {
  const fund = { asset_type: 'fund', goal_id: GOAL, fund_id: FUND, amount_vnd: 9_990_000, units: 108.06, unit_price: 92_450 }
  it('reads a complete fund purchase and drops what is not a fund’s', () => {
    expect(parseMoveInto({ ...fund, bank_code: 'VCB', user_id: 'x' }, 9_990_000, '2026-01-01')).toEqual({ ...fund, units_estimated: false })
  })
  it('reads gold with its kind, and a deposit with its term', () => {
    expect(parseMoveInto({ asset_type: 'gold', amount_vnd: 10_000_000, units: 1, unit_price: 10_000_000, gold_kind: 'bar', notes: 'SJC' }, 10_000_000, '2026-01-01'))
      .toEqual({ asset_type: 'gold', goal_id: null, amount_vnd: 10_000_000, units: 1, unit_price: 10_000_000, gold_kind: 'bar', notes: 'SJC' })
    expect(parseMoveInto({ asset_type: 'bank', amount_vnd: 1000, interest_rate: 5, expiry_date: '2027-01-01', bank_code: 'VCB', notes: 'VCB' }, 1000, '2026-01-01'))
      .toEqual({ asset_type: 'bank', goal_id: null, amount_vnd: 1000, interest_rate: 5, expiry_date: '2027-01-01', bank_code: 'VCB', notes: 'VCB' })
    expect(parseMoveInto({ asset_type: 'bank', amount_vnd: 1000 }, 1000, '2026-01-01')).toMatchObject({ interest_rate: null, expiry_date: null, bank_code: null })
  })
  it('refuses a purchase that is not complete, or costs more than was received', () => {
    const at = (over: object) => () => parseMoveInto({ ...fund, ...over }, 9_990_000, '2026-01-01')
    expect(at({ units: null })).toThrow(/units/)
    expect(at({ unit_price: 0 })).toThrow(/unit_price/)
    expect(at({ fund_id: null })).toThrow(/fund_id/)
    expect(at({ amount_vnd: 9_990_001 })).toThrow(/more than/)
    expect(at({ asset_type: 'stock' })).toThrow(/asset_type/)
    expect(at({ asset_type: 'bank', expiry_date: '2026-01-01' })).toThrow(/expiry_date/)
    expect(() => parseMoveInto('x', 1, '2026-01-01')).toThrow(/move_into/)
  })
})
