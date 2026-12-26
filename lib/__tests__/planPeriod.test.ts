import { describe, expect, it } from 'vitest'
import { creditedYm, displayYm, movedYm } from '../planPeriod'

describe('the month a contribution counts for', () => {
  it('is the month of its day, unless another is named', () => {
    expect(creditedYm('2026-11-26')).toBe('2026-11')
    expect(creditedYm('2026-11-26', '2026-12')).toBe('2026-12')
    expect(displayYm('2026-11')).toBe('11/2026')
  })

  const dec = { plan_month: '2026-12-01', investment_date: '2026-12-10', units: 5 }

  it('follows the day of an edit into another month', () => {
    expect(movedYm(dec, { date: '2026-11-26' })).toBe('2026-11')
    expect(movedYm(dec, { date: '2026-12-26' })).toBeNull()
    expect(movedYm(dec, {})).toBeNull()
  })

  it('stays where the user filed it, until they file it elsewhere', () => {
    const filed = { ...dec, investment_date: '2026-11-26' }
    expect(movedYm(filed, { date: '2026-11-20' })).toBeNull()
    expect(movedYm(filed, { date: '2026-11-20', named: '2026-11' })).toBe('2026-11')
    expect(movedYm(dec, { date: '2026-11-26', named: '2026-12' })).toBeNull()
  })

  it('leaves alone what no plan counts, and a planned purchase still waiting', () => {
    expect(movedYm({ ...dec, plan_month: null }, { date: '2026-11-26', named: '2026-11' })).toBeNull()
    const waiting = { plan_month: '2026-12-01', investment_date: '2026-12-01', is_dca_seeded: true, units: null }
    expect(movedYm(waiting, { date: '2026-11-26' })).toBeNull()
    expect(movedYm(waiting, { date: '2026-11-26', units: 5 })).toBe('2026-11')
  })
})
