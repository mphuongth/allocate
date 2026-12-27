import { describe, expect, it } from 'vitest'
import { debtChange, type DebtRow } from '../debts'

const debt = (over: Partial<DebtRow> & { created_at?: string } = {}) => ({
  debt_id: 'd', debt_name: 'Xe', kind: 'loan' as const, lender: null, principal_vnd: 12_000_000, interest_method: 'none' as const, annual_rate_pct: 0,
  term_months: 12, monthly_payment_vnd: 1_000_000, first_due_date: '2026-02-10', created_at: '2026-01-10T03:00:00Z',
  debt_payments: [
    { payment_id: 'p1', paid_date: '2026-02-10', amount_vnd: 1_000_000, created_at: '2026-02-10T03:00:00Z' },
    { payment_id: 'p2', paid_date: '2026-06-10', amount_vnd: 1_000_000, created_at: '2026-06-10T03:00:00Z' },
  ], ...over,
})

describe('debtChange', () => {
  it('takes what was owed on the opening day, and what was repaid since', () => {
    expect(debtChange([debt()], '2026-03-01')).toEqual({ owed: 11_000_000, borrowed: 0, repaid: 1_000_000 })
  })

  it('counts a debt begun since as borrowed, with everything repaid on it', () => {
    expect(debtChange([debt()], '2025-12-31')).toEqual({ owed: 0, borrowed: 12_000_000, repaid: 2_000_000 })
  })

  it('an old debt only written down later was owed all the same', () => {
    expect(debtChange([debt({ created_at: '2026-12-01T03:00:00Z' })], '2026-03-01').owed).toBe(11_000_000)
  })

  it('a debt recorded before its first month began was owed too', () => {
    expect(debtChange([debt({ created_at: '2025-12-20T03:00:00Z', debt_payments: [] })], '2025-12-31')).toEqual({ owed: 12_000_000, borrowed: 0, repaid: 0 })
  })

  it('counts interest fallen due and unpaid on the opening day', () => {
    const d = debt({ interest_method: 'flat', annual_rate_pct: 12, debt_payments: [] })
    expect(debtChange([d], '2026-02-28').owed).toBe(12_120_000)
  })
})
