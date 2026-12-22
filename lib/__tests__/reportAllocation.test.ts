import { describe, it, expect } from 'vitest'
import { reportAllocation } from '../reportAllocation'

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)

describe('reportAllocation', () => {
  it('drops the kinds the user holds none of', () => {
    const { rows } = reportAllocation({ funds: 0, bank: 60, gold: 0, stock: 0, lent: 40 }, 100)
    expect(rows).toEqual([
      { kind: 'bank', value: 60, percentage: 60 },
      { kind: 'lent', value: 40, percentage: 40 },
    ])
  })

  it('returns no rows when nothing is held', () => {
    expect(reportAllocation({ funds: 0, bank: 0, gold: 0, stock: 0, lent: 0 }, 0)).toEqual({ rows: [], total: 0 })
  })

  // NAV × units and accrued interest are fractions of a đồng. Rounded one by one
  // these three print 10 + 20 + 30 = 60 under a total of 61.
  it('makes the whole-đồng rows add up to the rounded total', () => {
    const { rows, total } = reportAllocation({ funds: 10.4, bank: 20.4, gold: 30.3, stock: 0, lent: 0 }, 61.1)
    expect(total).toBe(61)
    expect(sum(rows.map((r) => r.value))).toBe(61)
  })

  it('makes the one-decimal percentages add up to 100', () => {
    const { rows } = reportAllocation({ funds: 1, bank: 1, gold: 1, stock: 0, lent: 0 }, 3)
    expect(rows.map((r) => r.percentage)).toEqual([33.4, 33.3, 33.3])
  })

  it('never hides money that has no row behind a rounding adjustment', () => {
    const { rows, total } = reportAllocation({ funds: 0, bank: 60.4, gold: 0, stock: 0, lent: 0 }, 100)
    expect(rows).toEqual([{ kind: 'bank', value: 60, percentage: 60.4 }])
    expect(total).toBe(100)
  })
})
