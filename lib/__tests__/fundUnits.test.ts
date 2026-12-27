import { describe, expect, it } from 'vitest'
import { cleanUnits, fmtFundUnits, fundUnitRule, isFinerThanRule, roundUnits, unitsInputText } from '../fundUnits'

describe('fundUnitRule — how finely each fund counts its units', () => {
  it('says where the rule of a fund comes from', () => {
    expect(fundUnitRule({ code: 'SSISCA' })).toEqual({ decimals: 2, rounding: 'down', source: 'fund' })
    expect(fundUnitRule({ code: 'VCBF-BCF' })).toEqual({ decimals: 2, rounding: 'down', source: 'manager' })
    expect(fundUnitRule({ code: 'vcbf tbf' }).source).toBe('manager')
  })

  it('does not claim a rule of its own for a fund nobody has checked', () => {
    for (const code of ['DCDS', 'DCBF', 'VESAF', 'VEOF', 'NEWFUND', null, undefined]) {
      expect(fundUnitRule({ code })).toEqual({ decimals: 2, rounding: 'nearest', source: 'regulation' })
    }
  })

  it('counts a listed ETF in whole units, whatever its code', () => {
    expect(fundUnitRule({ code: 'E1VFVN30', type: 'etf' })).toEqual({ decimals: 0, rounding: 'down', source: 'exchange' })
  })
})

describe('roundUnits', () => {
  it('follows the rule of the fund', () => {
    expect(roundUnits(1785.7199, fundUnitRule({ code: 'VCBFBCF' }))).toBe(1785.71)
    expect(roundUnits(1785.7199, fundUnitRule({ code: 'VESAF' }))).toBe(1785.72)
    expect(roundUnits(118.9, fundUnitRule({ type: 'etf' }))).toBe(118)
  })
  it('does not lose a hundredth to float dust', () => {
    // 1.15 * 100 is 114.99999999999999
    expect(roundUnits(1.15, fundUnitRule({ code: 'SSISCA' }))).toBe(1.15)
  })
})

describe('fmtFundUnits', () => {
  const two = fundUnitRule({ code: 'VESAF' })
  it('shows the same number of decimals for every balance of a fund', () => {
    expect(fmtFundUnits(108.17, two)).toBe('108,17')
    expect(fmtFundUnits(0, two)).toBe('0,00')
    expect(fmtFundUnits(1000, two)).toBe('1.000,00')
    expect(fmtFundUnits(401, fundUnitRule({ type: 'etf' }))).toBe('401')
  })
  it('never cuts a digit that was recorded', () => {
    expect(fmtFundUnits(995.7266, two)).toBe('995,7266')
    expect(fmtFundUnits(400.5, fundUnitRule({ type: 'etf' }))).toBe('400,5')
  })
  it('hides float dust, which nobody recorded', () => {
    expect(fmtFundUnits(829.16 - 500.12, two)).toBe('329,04')
  })
})

describe('isFinerThanRule', () => {
  it('marks a balance finer than its fund trades in', () => {
    const two = fundUnitRule({ code: 'VESAF' })
    expect(isFinerThanRule(995.7266, two)).toBe(true)
    expect(isFinerThanRule(829.16 - 500.12, two)).toBe(false)
    expect(isFinerThanRule(12.5, fundUnitRule({ type: 'etf' }))).toBe(true)
  })
})

describe('what a calculated figure puts in a field', () => {
  it('pads to the fund, and keeps every digit held', () => {
    const two = fundUnitRule({ code: 'VESAF' })
    expect(unitsInputText(108.1, two)).toBe('108.10')
    expect(unitsInputText(995.7266, two)).toBe('995.7266')
    expect(unitsInputText(401, fundUnitRule({ type: 'etf' }))).toBe('401')
  })
  it('cleans dust without rounding what was recorded', () => {
    expect(cleanUnits(829.16 - 500.12)).toBe(329.04)
    expect(cleanUnits(1778.9012345)).toBe(1778.9012345)
  })
})
