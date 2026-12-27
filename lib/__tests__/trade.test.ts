import { describe, it, expect } from 'vitest'
import { exceedsUnits, fundPurchase, fundSale, goldSale, isEarlyWithdrawal, shareOfUnits, unitsForGross, unitsMismatch } from '../trade'

import { fundUnitRule } from '../fundUnits'

const etf = fundUnitRule({ type: 'etf' })

describe('fundPurchase', () => {
  it('buys 3 million at 92.450 as 32,45 units', () => {
    expect(fundPurchase({ amount: 3_000_000, nav: 92_450, units: null, fee: 0, feeIncluded: false }))
      .toEqual({ amount: 3_000_000, units: 32.45, total: 3_000_000, unitsAreCalculated: true, amountIsCalculated: false })
  })
  it('adds a fee paid on top once, and takes one already inside off once', () => {
    const onTop = fundPurchase({ amount: 10_000_000, nav: 10_000, units: null, fee: 50_000, feeIncluded: false })
    expect(onTop).toMatchObject({ units: 1000, total: 10_050_000 })
    const inside = fundPurchase({ amount: 10_000_000, nav: 10_000, units: null, fee: 50_000, feeIncluded: true })
    expect(inside).toMatchObject({ units: 995, total: 10_000_000 })
  })
  it('keeps the units and the money exactly as confirmed, even when they do not divide', () => {
    expect(fundPurchase({ amount: 3_000_000, nav: 92_450, units: 32.44, fee: 0, feeIncluded: false }))
      .toMatchObject({ amount: 3_000_000, units: 32.44, unitsAreCalculated: false, amountIsCalculated: false })
  })
  it('works the money out from units and NAV when no money was entered', () => {
    expect(fundPurchase({ amount: null, nav: 10_000, units: 100, fee: 5_000, feeIncluded: true }))
      .toMatchObject({ amount: 1_005_000, total: 1_005_000, amountIsCalculated: true })
    expect(fundPurchase({ amount: null, nav: 10_000, units: 100, fee: 5_000, feeIncluded: false }))
      .toMatchObject({ amount: 1_000_000, total: 1_005_000 })
  })
  it('works nothing out without a NAV', () => {
    expect(fundPurchase({ amount: 1_000_000, nav: null, units: null, fee: 0, feeIncluded: false })).toMatchObject({ units: null, total: 1_000_000 })
    expect(fundPurchase({ amount: null, nav: null, units: 3, fee: 0, feeIncluded: false })).toMatchObject({ amount: null, total: null })
  })
})

describe('unitsMismatch', () => {
  it('says what the money would buy only when it is more than rounding away', () => {
    expect(unitsMismatch({ money: 3_000_000, nav: 92_450, units: 32.45 })).toBeNull()
    expect(unitsMismatch({ money: 3_000_000, nav: 92_450, units: 32.44 })).toBeNull()
    expect(unitsMismatch({ money: 3_000_000, nav: 92_450, units: 30 })).toBe(32.45)
    expect(unitsMismatch({ money: 0, nav: 92_450, units: 30 })).toBeNull()
  })
})

describe('fundSale', () => {
  const held = { heldUnits: 1000, totalBasis: 9_000_000 }
  it('receives 9,99 million for 10 million less 0,1% tax and no fee', () => {
    const s = fundSale({ ...held, units: 100, nav: 100_000, gross: 10_000_000, fee: 0, tax: null, valuationNav: 100_000 })
    expect(s).toMatchObject({ gross: 10_000_000, tax: 10_000, net: 9_990_000, principal: 900_000, gain: 9_090_000, remainingUnits: 900, remainingValue: 90_000_000 })
  })
  it('reprices on another NAV, fee or tax without touching the units', () => {
    const s = fundSale({ ...held, units: 100, nav: 90_000, gross: null, fee: 20_000, tax: 5_000, valuationNav: 100_000 })
    expect(s).toMatchObject({ units: 100, gross: 9_000_000, net: 8_975_000, remainingValue: 90_000_000 })
  })
  it('sells everything without leaving a sliver or a đồng of basis', () => {
    const s = fundSale({ heldUnits: 1778.9012345, totalBasis: 55_000_001, units: 1778.9012345, nav: 31_239, gross: null, fee: 0, tax: null, valuationNav: 31_239 })
    expect(s).toMatchObject({ units: 1778.9012345, principal: 55_000_001, remainingUnits: 0, remainingValue: 0, isAll: true })
  })
  it('treats what is left under a rounding sliver as everything', () => {
    expect(fundSale({ heldUnits: 32.45004, totalBasis: 3_000_000, units: 32.45, nav: 10, gross: null, fee: 0, tax: 0, valuationNav: null }))
      .toMatchObject({ units: 32.45004, principal: 3_000_000, remainingUnits: 0, isAll: true, remainingValue: null })
  })
  it('knows no gain without a cost basis', () => {
    expect(fundSale({ heldUnits: 10, totalBasis: null, units: 5, nav: 100, gross: null, fee: 0, tax: 0, valuationNav: 100 })).toMatchObject({ principal: null, gain: null })
  })
})

describe('unitsForGross', () => {
  it('turns money into units at 2 decimals, and all but a sliver into all', () => {
    expect(unitsForGross(10_000_000, 92_450, 500)).toBe(108.17)
    expect(unitsForGross(1_000_000, 10_000, 100.0049)).toBe(100.0049)
    expect(unitsForGross(9_999_999, 10_000, 50)).toBe(1000)
    expect(unitsForGross(1, 0, 50)).toBe(0)
  })
})

describe('a listed ETF trades in whole units', () => {
  it('drops the fraction wherever units are worked out', () => {
    expect(fundPurchase({ amount: 3_000_000, nav: 25_300, units: null, fee: 0, feeIncluded: false, rule: etf }).units).toBe(118)
    expect(unitsForGross(1_000_000, 25_300, 400, etf)).toBe(39)
    expect(shareOfUnits(401, 50, etf)).toBe(200)
  })
})

describe('exceedsUnits', () => {
  it('lets a rounded-up figure of the whole holding through, and no more', () => {
    expect(exceedsUnits(32.4567, 32.46)).toBe(false)
    expect(exceedsUnits(32.4567, 32.47)).toBe(true)
    expect(exceedsUnits(32.4567, 10)).toBe(false)
  })
})

describe('shareOfUnits', () => {
  it('rounds a share down to 2 decimals and takes the whole as it is', () => {
    expect(shareOfUnits(32.4567, 50)).toBe(16.22)
    expect(shareOfUnits(32.4567, 100)).toBe(32.4567)
  })
})

describe('goldSale', () => {
  it('leaves exactly 4 chỉ after selling 1 of 5', () => {
    expect(goldSale({ heldUnits: 5, principal: 42_000_000, units: 1, price: 10_000_000, valuationPrice: 9_000_000 }))
      .toEqual({ units: 1, net: 10_000_000, principal: 8_400_000, gain: 1_600_000, remainingUnits: 4, remainingValue: 36_000_000, isAll: false })
  })
  it('has no float dust and takes the whole basis on a full sale', () => {
    expect(goldSale({ heldUnits: 0.3, principal: 100, units: 0.1, price: 1000, valuationPrice: null })).toMatchObject({ remainingUnits: 0.2, remainingValue: null })
    expect(goldSale({ heldUnits: 0.3, principal: 101, units: 0.3, price: 1000, valuationPrice: 1000 })).toMatchObject({ remainingUnits: 0, principal: 101, isAll: true })
    expect(goldSale({ heldUnits: 1, principal: null, units: 1, price: 1000, valuationPrice: 1 })).toMatchObject({ principal: null, gain: null })
  })
})

describe('isEarlyWithdrawal', () => {
  it('is any day before maturity', () => {
    expect(isEarlyWithdrawal('2026-12-31', '2026-12-30')).toBe(true)
    expect(isEarlyWithdrawal('2026-12-31', '2026-12-31')).toBe(false)
    expect(isEarlyWithdrawal(null, '2026-12-31')).toBe(false)
  })
})

describe('the balance of a fund that trades in 2 decimals', () => {
  const sale = (heldUnits: number, units: number) =>
    fundSale({ heldUnits, totalBasis: 10_000_000, units, nav: 23_417.36, gross: null, fee: 10_000, tax: null, valuationNav: 23_417.36 })

  it('leaves 329,04 after 500,12 of 829,16', () => {
    expect(sale(829.16, 500.12)).toMatchObject({ units: 500.12, remainingUnits: 329.04, isAll: false })
  })
  it('leaves nothing after all of it, float dust included', () => {
    expect(sale(829.16, shareOfUnits(829.16, 100))).toMatchObject({ units: 829.16, remainingUnits: 0, remainingValue: 0, isAll: true })
    const left = 829.16 - 500.12 // 329.03999999999996
    expect(shareOfUnits(left, 100)).toBe(329.04)
    expect(sale(left, 329.04)).toMatchObject({ units: 329.04, remainingUnits: 0, isAll: true })
  })
  it('sells every digit of an older, finer balance', () => {
    expect(shareOfUnits(995.7266, 100)).toBe(995.7266)
    expect(sale(995.7266, 995.7266)).toMatchObject({ units: 995.7266, remainingUnits: 0 })
    expect(sale(995.7266, 108.17).remainingUnits).toBe(887.5566)
  })
  it('does not apply the rule for units to NAV, fee or tax', () => {
    const s = fundSale({ heldUnits: 829.16, totalBasis: null, units: 500.12, nav: 23_417.3642, gross: null, fee: 12_345, tax: null, valuationNav: null })
    expect(s.gross).toBe(Math.round(500.12 * 23_417.3642))
    expect(s.tax).toBe(Math.round(s.gross * 0.001))
    expect(s.net).toBe(s.gross - 12_345 - s.tax)
  })
})

describe('the rounding a manager publishes', () => {
  const vcbf = fundUnitRule({ code: 'VCBF-BCF' })
  it('cuts off the units bought', () => {
    expect(fundPurchase({ amount: 50_000_000, nav: 27_999.9, units: null, fee: 0, feeIncluded: false, rule: vcbf }).units).toBe(1785.72)
    expect(fundPurchase({ amount: 50_000_000, nav: 28_000, units: null, fee: 0, feeIncluded: false, rule: vcbf }).units).toBe(1785.71)
    expect(fundPurchase({ amount: 1_999, nav: 1_000, units: null, fee: 0, feeIncluded: false, rule: vcbf }).units).toBe(1.99)
    expect(fundPurchase({ amount: 1_999, nav: 1_000, units: null, fee: 0, feeIncluded: false }).units).toBe(2)
  })
  it('does not cut the last decimal off a balance sold by its value', () => {
    expect(unitsForGross(Math.round(500.12 * 23_417.36), 23_417.36, 829.16, vcbf)).toBe(500.12)
    expect(unitsForGross(Math.round(829.16 * 23_417.36), 23_417.36, 829.16, vcbf)).toBe(829.16)
  })
})
