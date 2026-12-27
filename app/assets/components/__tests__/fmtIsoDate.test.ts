import { describe, it, expect } from 'vitest'
import { fmtIsoDate } from '../debtShared'

describe('fmtIsoDate', () => {
  it('writes a day as dd/mm/yyyy and a month-only deadline as mm/yyyy', () => {
    expect(fmtIsoDate('2026-12-05')).toBe('05/12/2026')
    expect(fmtIsoDate('2026-12-05T10:00:00Z')).toBe('05/12/2026')
    // A goal's deadline is stored as a month.
    expect(fmtIsoDate('2045-12')).toBe('12/2045')
  })
})
