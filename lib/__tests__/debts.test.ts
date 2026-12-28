import { describe, it, expect } from 'vitest'
import {
  suggestedMonthlyPayment,
  replayPayments,
  debtSchedule,
  debtStatus,
  buildDebtsOverview,
  parseDebtInput,
  parsePaymentInput,
  overpaidBy,
  ledgerExcess,
  debtInstallmentsForMonth,
  type DebtTerms,
  type DebtRow,
} from '../debts'
import { ValidationError } from '../validation'

// A 0 % phone: 24m over 12 months, 2m a month.
const phone: DebtTerms = {
  principal: 24_000_000, method: 'none', annualRatePct: 0,
  termMonths: 12, monthlyPayment: 2_000_000, firstDueDate: '2027-01-05',
}

// A bank loan on a reducing balance: 120m at 12 %/yr (1 %/month) over 12 months.
const bank: DebtTerms = {
  principal: 120_000_000, method: 'reducing', annualRatePct: 12,
  termMonths: 12, monthlyPayment: 10_661_854, firstDueDate: '2026-12-31',
}

// Consumer finance, flat: 12m at 24 %/yr (2 %/month on the ORIGINAL principal).
const flat: DebtTerms = {
  principal: 12_000_000, method: 'flat', annualRatePct: 24,
  termMonths: 12, monthlyPayment: 1_240_000, firstDueDate: '2027-01-10',
}

const pay = (id: string, paidDate: string, amount: number) => ({ id, paidDate, amount })

describe('suggestedMonthlyPayment', () => {
  it('splits a 0 % debt evenly, rounding up so the last month is never short', () => {
    expect(suggestedMonthlyPayment(24_000_000, 'none', 0, 12)).toBe(2_000_000)
    expect(suggestedMonthlyPayment(10_000_000, 'none', 0, 3)).toBe(3_333_334)
  })

  it('uses the annuity formula on a reducing balance', () => {
    // 120m at 1 %/month over 12 months → 10,661,854.6 a month.
    expect(suggestedMonthlyPayment(120_000_000, 'reducing', 12, 12)).toBe(10_661_855)
  })

  it('adds the flat interest on the original principal to an even principal split', () => {
    // 1m principal + 2 % of 12m = 240k interest.
    expect(suggestedMonthlyPayment(12_000_000, 'flat', 24, 12)).toBe(1_240_000)
  })

  it('treats a 0 % rate as interest-free whatever the method says', () => {
    expect(suggestedMonthlyPayment(12_000_000, 'reducing', 0, 12)).toBe(1_000_000)
  })

  it('returns 0 for a term or principal that is not positive', () => {
    expect(suggestedMonthlyPayment(12_000_000, 'none', 0, 0)).toBe(0)
    expect(suggestedMonthlyPayment(0, 'none', 0, 12)).toBe(0)
  })
})

describe('replayPayments', () => {
  it('owes the whole principal before anything is paid', () => {
    const r = replayPayments(phone, [], '2026-12-01')
    expect(r.outstanding).toBe(24_000_000)
    expect(r.unpaidInterest).toBe(0)
    expect(r.principalPaid).toBe(0)
    expect(r.interestPaid).toBe(0)
    expect(r.splits).toEqual([])
  })

  it('takes a 0 % payment entirely off the principal', () => {
    const r = replayPayments(phone, [pay('a', '2027-01-05', 2_000_000), pay('b', '2027-02-05', 2_000_000)], '2027-02-05')
    expect(r.outstanding).toBe(20_000_000)
    expect(r.principalPaid).toBe(4_000_000)
    expect(r.splits.map((s) => s.balanceAfter)).toEqual([22_000_000, 20_000_000])
  })

  it('charges reducing-balance interest on what is still owed', () => {
    const r = replayPayments(bank, [pay('a', '2026-12-31', 10_661_854), pay('b', '2027-01-31', 10_661_854)], '2027-01-31')
    // Month 1: 1 % of 120m = 1.2m interest, 9,461,854 principal.
    expect(r.splits[0]).toMatchObject({ interest: 1_200_000, principal: 9_461_854, balanceAfter: 110_538_146 })
    // Month 2: 1 % of 110,538,146 = 1,105,381 interest.
    expect(r.splits[1]).toMatchObject({ interest: 1_105_381, principal: 9_556_473, balanceAfter: 100_981_673 })
    expect(r.outstanding).toBe(100_981_673)
    expect(r.interestPaid).toBe(2_305_381)
  })

  it('charges flat interest on the original principal every month', () => {
    const r = replayPayments(flat, [pay('a', '2027-01-10', 1_240_000), pay('b', '2027-02-10', 1_240_000)], '2027-02-10')
    expect(r.splits.map((s) => s.interest)).toEqual([240_000, 240_000])
    expect(r.splits.map((s) => s.principal)).toEqual([1_000_000, 1_000_000])
    expect(r.outstanding).toBe(10_000_000)
  })

  it('replays in date order, whatever order the rows arrive in', () => {
    const r = replayPayments(bank, [pay('b', '2027-01-31', 10_661_854), pay('a', '2026-12-31', 10_661_854)], '2027-01-31')
    expect(r.splits.map((s) => s.id)).toEqual(['a', 'b'])
    expect(r.outstanding).toBe(100_981_673)
  })

  it('orders same-day payments by when they were recorded, whatever order the rows arrive in', () => {
    // Two payments on one day split differently depending on which goes first
    // on a reducing balance, so the order can't be left to the database.
    const first = { id: 'z', paidDate: '2026-12-31', amount: 1_200_000, createdAt: '2026-12-31T01:00:00Z' }
    const second = { id: 'a', paidDate: '2026-12-31', amount: 10_000_000, createdAt: '2026-12-31T02:00:00Z' }
    const one = replayPayments(bank, [first, second], '2026-12-31')
    const other = replayPayments(bank, [second, first], '2026-12-31')
    expect(other.splits.map((s) => s.id)).toEqual(['z', 'a'])
    expect(other.splits).toEqual(one.splits)
  })

  it('falls back to the id when same-day payments carry no recorded time', () => {
    const r = replayPayments(bank, [pay('b', '2026-12-31', 1_000), pay('a', '2026-12-31', 2_000)], '2026-12-31')
    expect(r.splits.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('carries interest a short payment left unpaid, and counts it as owed', () => {
    // 1.2m of interest falls due; only 500k is paid. The other 700k is owed now.
    const r = replayPayments(bank, [pay('a', '2026-12-31', 500_000)], '2026-12-31')
    expect(r.splits[0]).toMatchObject({ interest: 500_000, principal: 0, balanceAfter: 120_000_000 })
    expect(r.unpaidInterest).toBe(700_000)
    expect(r.outstanding).toBe(120_700_000)
  })

  it('settles carried interest first on the next payment', () => {
    // Month 2 owes 700k carried + 1.2m on the untouched 120m balance = 1.9m.
    const r = replayPayments(bank, [pay('a', '2026-12-31', 500_000), pay('b', '2027-01-31', 10_000_000)], '2027-01-31')
    expect(r.splits[1]).toMatchObject({ interest: 1_900_000, principal: 8_100_000, balanceAfter: 111_900_000 })
    expect(r.unpaidInterest).toBe(0)
    expect(r.outstanding).toBe(111_900_000)
  })

  it('accrues a period of interest on every due date that passes, paid or not', () => {
    // Three due dates (31 Dec, 31 Jan, 28 Feb) pass with nothing paid: 3 × 1.2m.
    const r = replayPayments(bank, [], '2027-03-01')
    expect(r.unpaidInterest).toBe(3_600_000)
    expect(r.outstanding).toBe(123_600_000)
  })

  it('does not accrue for a due date that has not come yet', () => {
    expect(replayPayments(bank, [], '2026-12-30').unpaidInterest).toBe(0)
    expect(replayPayments(bank, [], '2026-12-31').unpaidInterest).toBe(1_200_000)
  })

  it('settles every overdue period\'s interest before principal on a late payment', () => {
    const r = replayPayments(bank, [pay('a', '2027-02-28', 10_661_854)], '2027-02-28')
    expect(r.splits[0]).toMatchObject({ interest: 3_600_000, principal: 7_061_854, balanceAfter: 112_938_146 })
    expect(r.unpaidInterest).toBe(0)
  })

  it('charges no interest on a payment made before the first due date, then accrues on what is left', () => {
    const r = replayPayments(bank, [pay('a', '2026-12-10', 20_000_000)], '2026-12-31')
    expect(r.splits[0]).toMatchObject({ interest: 0, principal: 20_000_000 })
    expect(r.unpaidInterest).toBe(1_000_000) // 1 % of the 100m left
  })

  it('stops accruing after the last period of the term', () => {
    expect(replayPayments(bank, [], '2030-01-01').unpaidInterest).toBe(12 * 1_200_000)
  })

  it('accrues nothing on an interest-free debt however late it runs', () => {
    expect(replayPayments(phone, [], '2030-01-01').outstanding).toBe(24_000_000)
  })

  it('never takes the balance below zero, and charges no interest once it is paid off', () => {
    const r = replayPayments(phone, [pay('a', '2027-01-05', 30_000_000), pay('b', '2027-02-05', 2_000_000)], '2027-02-05')
    expect(r.splits[0]).toMatchObject({ principal: 24_000_000, balanceAfter: 0 })
    expect(r.splits[1]).toMatchObject({ interest: 0, principal: 0, balanceAfter: 0 })
    expect(r.outstanding).toBe(0)
    expect(r.principalPaid).toBe(24_000_000)
  })

  it('stops charging flat interest once the debt is cleared', () => {
    const r = replayPayments(flat, [pay('a', '2027-01-10', 20_000_000), pay('b', '2027-02-10', 1_240_000)], '2027-02-10')
    expect(r.splits[0]).toMatchObject({ interest: 240_000, principal: 12_000_000, balanceAfter: 0 })
    expect(r.splits[1]).toMatchObject({ interest: 0, principal: 0 })
  })
})

describe('debtSchedule', () => {
  it('lays out one row per month, due on the same day each month', () => {
    const rows = debtSchedule(phone)
    expect(rows).toHaveLength(12)
    expect(rows[0]).toMatchObject({ period: 1, dueDate: '2027-01-05', payment: 2_000_000, principal: 2_000_000, interest: 0, balanceAfter: 22_000_000 })
    expect(rows[11]).toMatchObject({ period: 12, dueDate: '2027-12-05', balanceAfter: 0 })
  })

  it('clamps a month-end due day to shorter months', () => {
    const rows = debtSchedule(bank)
    expect(rows.slice(0, 3).map((r) => r.dueDate)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28'])
  })

  it('pays a reducing loan off exactly in the final period, absorbing the rounding', () => {
    const rows = debtSchedule(bank)
    expect(rows).toHaveLength(12)
    expect(rows[11].balanceAfter).toBe(0)
    const principal = rows.reduce((s, r) => s + r.principal, 0)
    expect(principal).toBe(120_000_000)
  })

  it('totals the flat interest as rate × original principal × term', () => {
    const rows = debtSchedule(flat)
    expect(rows.reduce((s, r) => s + r.interest, 0)).toBe(2_880_000)
    expect(rows[11].balanceAfter).toBe(0)
  })

  it('ends early when the agreed payment clears the debt before the term', () => {
    const rows = debtSchedule({ ...phone, monthlyPayment: 5_000_000 })
    expect(rows).toHaveLength(5)
    expect(rows[4]).toMatchObject({ payment: 4_000_000, principal: 4_000_000, balanceAfter: 0 })
  })
})

describe('debtStatus', () => {
  it('is on track with the first installment more than a week away', () => {
    const s = debtStatus(phone, [], '2026-12-01')
    expect(s).toMatchObject({
      outstanding: 24_000_000, paidCount: 0, nextDueDate: '2027-01-05',
      daysUntilDue: 35, status: 'on_track', progressPct: 0,
    })
  })

  it('is due soon within seven days of the next installment', () => {
    expect(debtStatus(phone, [], '2026-12-29').status).toBe('due_soon')
    expect(debtStatus(phone, [], '2027-01-05').status).toBe('due_soon')
  })

  it('owes the interest of an overdue installment', () => {
    const s = debtStatus(bank, [], '2027-01-05')
    expect(s).toMatchObject({ status: 'overdue', unpaidInterest: 1_200_000, outstanding: 121_200_000 })
  })

  it('is overdue once the next installment date has passed unpaid', () => {
    const s = debtStatus(phone, [], '2027-01-06')
    expect(s.status).toBe('overdue')
    expect(s.daysUntilDue).toBe(-1)
  })

  it('moves the next due date on by one month per recorded payment', () => {
    const s = debtStatus(phone, [pay('a', '2027-01-04', 2_000_000)], '2027-01-06')
    expect(s).toMatchObject({ paidCount: 1, nextDueDate: '2027-02-05', status: 'on_track' })
    expect(s.progressPct).toBeCloseTo(8.33, 2)
  })

  it('counts carried interest in what is owed and is not paid off while it stands', () => {
    const s = debtStatus(bank, [pay('a', '2026-12-31', 500_000)], '2027-01-01')
    expect(s).toMatchObject({ outstanding: 120_700_000, unpaidInterest: 700_000, status: 'on_track', progressPct: 0 })
  })

  it('is paid off with nothing left owing, and has no next due date', () => {
    const s = debtStatus(phone, [pay('a', '2027-01-05', 24_000_000)], '2027-01-06')
    expect(s).toMatchObject({ outstanding: 0, status: 'paid_off', nextDueDate: null, daysUntilDue: null, progressPct: 100 })
  })
})

describe('buildDebtsOverview', () => {
  const row = (over: Partial<DebtRow> = {}): DebtRow => ({
    debt_id: 'd', debt_name: 'iPhone', kind: 'installment', lender: null,
    principal_vnd: 24_000_000, interest_method: 'none', annual_rate_pct: 0, term_months: 12,
    monthly_payment_vnd: 2_000_000, first_due_date: '2027-01-05', debt_payments: [],
    ...over,
  })

  it('reads the database row into terms, coercing a numeric rate that arrives as a string', () => {
    const [d] = buildDebtsOverview([row({ interest_method: 'flat', annual_rate_pct: '24.000', principal_vnd: 12_000_000, monthly_payment_vnd: 1_240_000 })], '2026-12-01')
    expect(d).toMatchObject({
      debtId: 'd', debtName: 'iPhone', kind: 'installment', lender: null,
      principal: 12_000_000, interestMethod: 'flat', annualRatePct: 24, termMonths: 12,
      monthlyPayment: 1_240_000, firstDueDate: '2027-01-05', outstanding: 12_000_000, status: 'on_track',
    })
  })

  it('lists payments newest first, split into interest and principal', () => {
    const [d] = buildDebtsOverview([row({
      debt_payments: [
        { payment_id: 'a', paid_date: '2027-01-05', amount_vnd: 2_000_000 },
        { payment_id: 'b', paid_date: '2027-02-05', amount_vnd: 2_000_000 },
      ],
    })], '2027-02-06')
    expect(d.payments.map((p) => p.paymentId)).toEqual(['b', 'a'])
    expect(d.payments[0]).toMatchObject({ paymentId: 'b', paidDate: '2027-02-05', amount: 2_000_000, interest: 0, principal: 2_000_000, balanceAfter: 20_000_000 })
    expect(d.outstanding).toBe(20_000_000)
  })

  it('reads each payment\'s recorded time so same-day payments replay in a fixed order', () => {
    const [d] = buildDebtsOverview([row({
      debt_payments: [
        { payment_id: 'late', paid_date: '2027-01-05', amount_vnd: 1_000_000, created_at: '2027-01-05T09:00:00Z' },
        { payment_id: 'early', paid_date: '2027-01-05', amount_vnd: 1_000_000, created_at: '2027-01-05T08:00:00Z' },
      ],
    })], '2027-01-06')
    expect(d.payments.map((p) => p.paymentId)).toEqual(['late', 'early'])
  })

  it('treats missing embedded payments as none', () => {
    const [d] = buildDebtsOverview([row({ debt_payments: null })], '2026-12-01')
    expect(d.payments).toEqual([])
  })

  it('puts the soonest-due open debt first and paid-off debts last', () => {
    const list = buildDebtsOverview([
      row({ debt_id: 'paid', debt_payments: [{ payment_id: 'x', paid_date: '2027-01-05', amount_vnd: 24_000_000 }] }),
      row({ debt_id: 'later', first_due_date: '2027-03-01' }),
      row({ debt_id: 'sooner', first_due_date: '2027-02-01' }),
      row({ debt_id: 'paid2', debt_payments: [{ payment_id: 'y', paid_date: '2027-01-05', amount_vnd: 24_000_000 }] }),
    ], '2026-12-01')
    expect(list.map((d) => d.debtId)).toEqual(['sooner', 'later', 'paid', 'paid2'])
  })
})

describe('parseDebtInput', () => {
  const body = (over: Record<string, unknown> = {}) => ({
    debt_name: '  Vay mua xe ', kind: 'loan', lender: ' VCB ', principal_vnd: 300_000_000,
    interest_method: 'reducing', annual_rate_pct: 9.5, term_months: 36,
    monthly_payment_vnd: 9_610_000, first_due_date: '2026-12-15',
    ...over,
  })

  it('returns the row to store, trimmed', () => {
    expect(parseDebtInput(body())).toEqual({
      debt_name: 'Vay mua xe', kind: 'loan', lender: 'VCB', principal_vnd: 300_000_000,
      interest_method: 'reducing', annual_rate_pct: 9.5, term_months: 36,
      monthly_payment_vnd: 9_610_000, first_due_date: '2026-12-15',
    })
  })

  it('accepts numbers sent as strings', () => {
    expect(parseDebtInput(body({ principal_vnd: '1000', term_months: '12', annual_rate_pct: '9.5', monthly_payment_vnd: '100' })))
      .toMatchObject({ principal_vnd: 1000, term_months: 12, annual_rate_pct: 9.5, monthly_payment_vnd: 100 })
  })

  it('stores a missing or blank lender as null', () => {
    expect(parseDebtInput(body({ lender: undefined })).lender).toBeNull()
    expect(parseDebtInput(body({ lender: '   ' })).lender).toBeNull()
    expect(parseDebtInput(body({ lender: null })).lender).toBeNull()
  })

  it('gives a 0 % debt a 0 rate when none is sent', () => {
    expect(parseDebtInput(body({ interest_method: 'none', annual_rate_pct: undefined })).annual_rate_pct).toBe(0)
    expect(parseDebtInput(body({ interest_method: 'none', annual_rate_pct: 0 })).annual_rate_pct).toBe(0)
  })

  it.each([
    ['a blank name', { debt_name: '  ' }],
    ['an unknown kind', { kind: 'mortgage' }],
    ['an unknown interest method', { interest_method: 'compound' }],
    ['a zero principal', { principal_vnd: 0 }],
    ['a fractional principal', { principal_vnd: 10.5 }],
    ['a zero monthly payment', { monthly_payment_vnd: 0 }],
    ['a zero-month term', { term_months: 0 }],
    ['a term over 600 months', { term_months: 601 }],
    ['a fractional term', { term_months: 1.5 }],
    ['a bad first due date', { first_due_date: '2026-02-30' }],
    ['a rate on a 0 % debt', { interest_method: 'none', annual_rate_pct: 5 }],
    ['an interest method with no rate', { annual_rate_pct: undefined }],
    ['an interest method at 0 %', { interest_method: 'flat', annual_rate_pct: 0 }],
    ['a rate over 100 %', { annual_rate_pct: 101 }],
    ['a rate that is not a number', { annual_rate_pct: 'abc' }],
    ['a lender that is not text', { lender: 5 }],
  ])('refuses %s', (_label, over) => {
    expect(() => parseDebtInput(body(over))).toThrow(ValidationError)
  })
})

describe('parsePaymentInput', () => {
  it('returns the payment to store', () => {
    expect(parsePaymentInput({ paid_date: '2026-12-08', amount_vnd: 2_000_000 }, '2026-12-08'))
      .toEqual({ paid_date: '2026-12-08', amount_vnd: 2_000_000 })
  })

  it.each([
    ['a zero amount', { paid_date: '2026-12-08', amount_vnd: 0 }],
    ['a fractional amount', { paid_date: '2026-12-08', amount_vnd: 1.5 }],
    ['a bad date', { paid_date: '08/12/2026', amount_vnd: 1000 }],
    ['a date after today', { paid_date: '2026-12-09', amount_vnd: 1000 }],
  ])('refuses %s', (_label, input) => {
    expect(() => parsePaymentInput(input, '2026-12-08')).toThrow(ValidationError)
  })
})

describe('overpaidBy', () => {
  it('is 0 for a payment within what is owed', () => {
    expect(overpaidBy(phone, [], pay('new', '2027-01-05', 24_000_000), '2027-01-05')).toBe(0)
  })

  it('is the excess of a payment above what is owed', () => {
    expect(overpaidBy(phone, [pay('a', '2027-01-05', 2_000_000)], pay('new', '2027-02-05', 30_000_000), '2027-02-05')).toBe(8_000_000)
  })

  it('counts interest due as owed', () => {
    // 120m + the 1.2m of interest due on 31 Dec can be paid in full.
    expect(overpaidBy(bank, [], pay('new', '2026-12-31', 121_200_000), '2026-12-31')).toBe(0)
    expect(overpaidBy(bank, [], pay('new', '2026-12-31', 121_200_001), '2026-12-31')).toBe(1)
  })

  it('catches a backdated payment that leaves a later one paying more than was owed', () => {
    const later = pay('b', '2027-03-05', 20_000_000)
    expect(overpaidBy(phone, [later], pay('new', '2027-01-05', 10_000_000), '2027-03-05')).toBe(6_000_000)
  })
})

describe('ledgerExcess', () => {
  it('is 0 while every payment fits what was owed', () => {
    expect(ledgerExcess(phone, [pay('a', '2027-01-05', 24_000_000)], '2027-01-05')).toBe(0)
  })

  it('is what the recorded payments paid beyond the debt — e.g. after its principal was lowered', () => {
    const lowered = { ...phone, principal: 20_000_000 }
    expect(ledgerExcess(lowered, [pay('a', '2027-01-05', 24_000_000)], '2027-01-05')).toBe(4_000_000)
  })
})

describe('debtInstallmentsForMonth', () => {
  // A 0 % phone: 2m a month for 12 months, Jan–Dec 2027.
  const row = (over: Partial<DebtRow> = {}): DebtRow => ({
    debt_id: 'd', debt_name: 'iPhone', kind: 'installment', lender: null,
    principal_vnd: 24_000_000, interest_method: 'none', annual_rate_pct: 0, term_months: 12,
    monthly_payment_vnd: 2_000_000, first_due_date: '2027-01-05', debt_payments: [],
    ...over,
  })
  const ids = (rows: DebtRow[], ym: string) => debtInstallmentsForMonth(rows, ym).map((d) => d.debt_id)

  it('starts in the month of the first due date, not before', () => {
    expect(ids([row()], '2026-12')).toEqual([])
    expect(debtInstallmentsForMonth([row()], '2027-01')).toEqual([
      { debt_id: 'd', debt_name: 'iPhone', amount_vnd: 2_000_000 },
    ])
  })

  it('runs through the month of the last scheduled period and stops after it', () => {
    expect(ids([row()], '2027-12')).toEqual(['d'])
    expect(ids([row()], '2028-01')).toEqual([])
  })

  it('budgets the agreed payment even when the final period is smaller', () => {
    // 23.5m at 2m a month: the 12th period only pays 1.5m.
    const [line] = debtInstallmentsForMonth([row({ principal_vnd: 23_500_000 })], '2027-12')
    expect(line.amount_vnd).toBe(2_000_000)
  })

  it('ends with the schedule when the agreed payment clears the debt early', () => {
    // 24m at 4m a month is done after 6 periods (Jan–Jun), though the term says 12.
    const early = row({ monthly_payment_vnd: 4_000_000 })
    expect(ids([early], '2027-06')).toEqual(['d'])
    expect(ids([early], '2027-07')).toEqual([])
  })

  it('drops a debt paid off before the month starts', () => {
    const paid = row({ debt_payments: [{ payment_id: 'p', paid_date: '2027-03-20', amount_vnd: 24_000_000 }] })
    expect(ids([paid], '2027-04')).toEqual([])
  })

  it('keeps the line in the month the debt was paid off, and in the months before', () => {
    const paid = row({ debt_payments: [{ payment_id: 'p', paid_date: '2027-03-20', amount_vnd: 24_000_000 }] })
    expect(ids([paid], '2027-03')).toEqual(['d'])
    expect(ids([paid], '2027-02')).toEqual(['d'])
  })

  it('keeps a debt that is only partly repaid', () => {
    const part = row({ debt_payments: [
      { payment_id: 'a', paid_date: '2027-01-05', amount_vnd: 2_000_000 },
      { payment_id: 'b', paid_date: '2027-02-05', amount_vnd: 2_000_000 },
    ] })
    expect(ids([part], '2027-03')).toEqual(['d'])
  })

  it('counts interest that fell due unpaid as still owed', () => {
    // Reducing balance: principal fully repaid on day one, but January's
    // interest (1 % of 120m) fell due afterwards and is unpaid — not paid off.
    const loan = row({
      interest_method: 'reducing', annual_rate_pct: '12.000', principal_vnd: 120_000_000,
      monthly_payment_vnd: 10_661_854, first_due_date: '2027-01-31',
      debt_payments: [{ payment_id: 'p', paid_date: '2027-01-01', amount_vnd: 120_000_000 }],
    })
    expect(ids([loan], '2027-02')).toEqual([])
    const lateInterest = row({
      interest_method: 'reducing', annual_rate_pct: 12, principal_vnd: 120_000_000,
      monthly_payment_vnd: 10_661_854, first_due_date: '2027-01-31',
      debt_payments: [{ payment_id: 'p', paid_date: '2027-01-31', amount_vnd: 120_000_000 }],
    })
    // On the due date interest is charged first, so 1.2m of principal is left.
    expect(ids([lateInterest], '2027-02')).toEqual(['d'])
  })

  it('lists every debt in the month, in the order given, coercing amounts read as strings', () => {
    const lines = debtInstallmentsForMonth([
      row({ debt_id: 'a', debt_name: 'Phone' }),
      row({ debt_id: 'b', debt_name: 'Laptop', monthly_payment_vnd: '1500000' as unknown as number, first_due_date: '2027-02-10' }),
      row({ debt_id: 'c', debt_name: 'Later', first_due_date: '2027-05-01' }),
    ], '2027-02')
    expect(lines).toEqual([
      { debt_id: 'a', debt_name: 'Phone', amount_vnd: 2_000_000 },
      { debt_id: 'b', debt_name: 'Laptop', amount_vnd: 1_500_000 },
    ])
  })

  it('marks the month paid once its installment is recorded, as the dashboard counts them', () => {
    const pays = (...dates: string[]) => dates.map((d, i) => ({ payment_id: `p${i}`, paid_date: d, amount_vnd: 2_000_000 }))
    const paid = (over: Partial<DebtRow>, ym: string) => !!debtInstallmentsForMonth([row(over)], ym)[0].paid
    expect(paid({}, '2027-01')).toBe(false)
    // Paid a week early, in December: that is January's installment.
    expect(paid({ debt_payments: pays('2026-12-29') }, '2027-01')).toBe(true)
    expect(paid({ debt_payments: pays('2027-01-04') }, '2027-02')).toBe(false)
    // January never recorded: a payment in February settles January first.
    expect(paid({ debt_payments: pays('2027-02-05') }, '2027-01')).toBe(true)
    expect(paid({ debt_payments: pays('2027-02-05') }, '2027-02')).toBe(false)
    // One payment that clears the debt settles the month it was made in.
    expect(paid({ debt_payments: [{ payment_id: 'p', paid_date: '2027-03-20', amount_vnd: 24_000_000 }] }, '2027-03')).toBe(true)
  })

  it('returns nothing for no debts', () => {
    expect(debtInstallmentsForMonth([], '2027-01')).toEqual([])
  })
})
