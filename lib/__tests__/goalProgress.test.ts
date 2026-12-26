import { describe, it, expect } from 'vitest'
import { fmtProgressPct, goalExcess } from '../goalProgress'

describe('fmtProgressPct — 100% only when it is reached', () => {
  it.each([
    [99.58, '99,6%'], [99.96, '99,9%'], [99.9999, '99,9%'], [100, '100%'], [130, '100%'],
    [50, '50%'], [41.67, '41,7%'], [0, '0%'], [0.01, '0,1%'], [-3, '0%'],
  ])('%s reads %s', (pct, text) => expect(fmtProgressPct(pct, true)).toBe(text))
  it('writes the decimal the English way', () => expect(fmtProgressPct(99.58, false)).toBe('99.6%'))
  it('is 0% for a figure that is not a number', () => {
    expect(fmtProgressPct(null, true)).toBe('0%')
    expect(fmtProgressPct(NaN, true)).toBe('0%')
    expect(fmtProgressPct(Infinity, true)).toBe('0%')
  })
})

describe('goalExcess', () => {
  it('is how far past the target the goal went', () => expect(goalExcess(160_000_000, 150_000_000)).toBe(10_000_000))
  it('is 0 short of it, exactly on it, or with no target', () => {
    expect(goalExcess(149_300_000, 150_000_000)).toBe(0)
    expect(goalExcess(150_000_000, 150_000_000)).toBe(0)
    expect(goalExcess(1, null)).toBe(0)
    expect(goalExcess(1, 0)).toBe(0)
  })
})
