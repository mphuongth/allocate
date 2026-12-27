import { describe, it, expect } from 'vitest'
import { buildDebtsOverview, debtInstallmentsForMonth, debtStatus, parsePaymentInput, previewPayment, replayPayments, type DebtPaymentInput, type DebtRow, type DebtTerms } from '../debts'
import { ValidationError } from '../validation'

// 120m at 1 %/month over 12 months; the 1st of each month.
const bank: DebtTerms = { principal: 120_000_000, method: 'reducing', annualRatePct: 12, termMonths: 12, monthlyPayment: 10_661_855, firstDueDate: '2027-01-01' }
const p = (id: string, paidDate: string, amount: number, over: Partial<DebtPaymentInput> = {}): DebtPaymentInput => ({ id, paidDate, amount, kind: 'installment', ...over })

describe('which period a payment settles', () => {
  it('keeps the period on a part payment and says what is still short', () => {
    const s = debtStatus(bank, [p('a', '2026-12-27', 1_000_000)], '2026-12-27')
    expect(s).toMatchObject({ paidCount: 0, currentPeriod: 1, nextDueDate: '2027-01-01', periodPaid: 1_000_000, periodShort: 9_661_855 })
  })

  it('moves on once the part payments add up, however many there were', () => {
    const parts = [p('a', '2026-12-27', 1_000_000), p('b', '2026-12-28', 4_000_000), p('c', '2026-12-29', 5_661_855)]
    expect(debtStatus(bank, parts, '2026-12-29')).toMatchObject({ paidCount: 1, currentPeriod: 2, nextDueDate: '2027-02-01', periodPaid: 0, periodShort: 10_661_855 })
    expect(debtStatus(bank, parts.slice(0, 2), '2026-12-29')).toMatchObject({ paidCount: 0, periodShort: 5_661_855 })
  })

  it('carries what is over to the next period', () => {
    expect(debtStatus(bank, [p('a', '2027-01-01', 12_000_000)], '2027-01-01')).toMatchObject({ paidCount: 1, periodPaid: 1_338_145, periodShort: 9_323_710 })
    expect(debtStatus(bank, [p('a', '2027-01-01', 21_323_710)], '2027-01-01').paidCount).toBe(2)
  })

  it('closes a period the lender calls met, whatever was paid', () => {
    expect(debtStatus(bank, [p('a', '2027-01-01', 10_600_000, { closesPeriod: true })], '2027-01-01')).toMatchObject({ paidCount: 1, periodPaid: 0, nextDueDate: '2027-02-01' })
    // Enough by itself: closed once, not twice.
    expect(debtStatus(bank, [p('a', '2027-01-01', 10_661_855, { closesPeriod: true })], '2027-01-01').paidCount).toBe(1)
  })

  it('does not count extra principal as a period paid', () => {
    const s = debtStatus(bank, [p('a', '2026-12-20', 20_000_000, { kind: 'extra_principal' })], '2026-12-20')
    expect(s).toMatchObject({ paidCount: 0, nextDueDate: '2027-01-01', outstanding: 100_000_000, periodShort: 10_661_855 })
  })

  it('counts a payment recorded before kinds existed as one period, as it did then', () => {
    expect(debtStatus(bank, [{ id: 'a', paidDate: '2026-12-27', amount: 1_000_000 }], '2026-12-27')).toMatchObject({ paidCount: 1, nextDueDate: '2027-02-01' })
  })

  it('asks for all that is left in the last period', () => {
    const two = { ...bank, termMonths: 2, monthlyPayment: 60_000_000 }
    const s = debtStatus(two, [p('a', '2027-01-01', 60_000_000), p('b', '2027-02-01', 60_000_000)], '2027-02-01')
    // 1.2m + 612,000 of interest came on top of the two payments.
    expect(s).toMatchObject({ paidCount: 1, currentPeriod: 2, nextDueDate: '2027-02-01', periodShort: 1_812_000 })
  })

  it('marks the plan month paid by the same rule', () => {
    const row = (amount: number): DebtRow => ({
      debt_id: 'd', debt_name: 'Loan', kind: 'loan', lender: null, principal_vnd: 120_000_000, interest_method: 'reducing', annual_rate_pct: 12,
      term_months: 12, monthly_payment_vnd: 10_661_855, first_due_date: '2027-01-01',
      debt_payments: [{ payment_id: 'a', paid_date: '2027-01-01', amount_vnd: amount, kind: 'installment', interest_vnd: null, closes_period: false }],
    })
    expect(debtInstallmentsForMonth([row(1_000_000)], '2027-01')[0].paid).toBeUndefined()
    expect(debtInstallmentsForMonth([row(10_661_855)], '2027-01')[0].paid).toBe(true)
  })
})

describe('interest on a payment', () => {
  it('charges the period under way on a payment made before its due date', () => {
    const r = replayPayments(bank, [p('a', '2026-12-27', 10_661_855)], '2026-12-27')
    expect(r.splits[0]).toMatchObject({ interest: 1_200_000, principal: 9_461_855, period: 1 })
    // The due date brings nothing more.
    expect(replayPayments(bank, [p('a', '2026-12-27', 10_661_855)], '2027-01-15').outstanding).toBe(110_538_145)
  })

  it('splits part payments to the same total as one', () => {
    const r = replayPayments(bank, [p('a', '2026-12-27', 1_000_000), p('b', '2026-12-28', 9_661_855)], '2026-12-28')
    expect(r.splits.map((s) => s.interest)).toEqual([1_000_000, 200_000])
    expect(r.outstanding).toBe(110_538_145)
  })

  it('leaves the rest of that interest owed once the due date passes', () => {
    expect(replayPayments(bank, [p('a', '2026-12-27', 1_000_000)], '2027-01-01')).toMatchObject({ unpaidInterest: 200_000, outstanding: 120_200_000 })
  })

  it('charges a late payment only the period it is for', () => {
    // On 10 January the second period is under way, but this pays the first.
    expect(replayPayments(bank, [p('a', '2027-01-10', 10_661_855)], '2027-01-10').splits[0].interest).toBe(1_200_000)
  })

  it('does not charge a period that has not begun', () => {
    const r = replayPayments(bank, [p('a', '2026-12-27', 10_661_855), p('b', '2026-12-28', 10_661_855)], '2026-12-28')
    expect(r.splits[1]).toMatchObject({ interest: 0, principal: 10_661_855 })
  })

  it('takes the statement over the estimate, and drops what the estimate had left', () => {
    const r = replayPayments(bank, [p('a', '2027-01-01', 10_661_855, { statementInterest: 1_100_000 })], '2027-01-20')
    expect(r.splits[0]).toMatchObject({ interest: 1_100_000, principal: 9_561_855 })
    expect(r).toMatchObject({ unpaidInterest: 0, outstanding: 110_438_145 })
    // Before the due date too, and with more interest than estimated.
    const early = replayPayments(bank, [p('a', '2026-12-27', 10_661_855, { statementInterest: 1_300_000 })], '2027-01-20')
    expect(early).toMatchObject({ unpaidInterest: 0, interestPaid: 1_300_000, outstanding: 110_638_145 })
  })

  it('counts a part payment’s statement interest toward the period’s', () => {
    expect(replayPayments(bank, [p('a', '2026-12-27', 2_000_000, { statementInterest: 500_000 })], '2027-01-01')).toMatchObject({ unpaidInterest: 700_000 })
    expect(replayPayments(bank, [p('a', '2027-01-01', 2_000_000, { statementInterest: 500_000 })], '2027-01-01')).toMatchObject({ unpaidInterest: 700_000 })
  })

  it('takes extra principal off the principal alone, unless the lender charged interest on it', () => {
    const extra = { kind: 'extra_principal' as const }
    expect(replayPayments(bank, [p('a', '2027-01-02', 5_000_000, extra)], '2027-01-02')).toMatchObject({ unpaidInterest: 1_200_000, principalPaid: 5_000_000 })
    expect(replayPayments(bank, [p('a', '2026-12-20', 5_000_000, { ...extra, statementInterest: 50_000 })], '2026-12-20')).toMatchObject({ interestPaid: 50_000, principalPaid: 4_950_000 })
  })

  it('clears the debt on the amount shown as owed, and charges nothing after', () => {
    const r = replayPayments(bank, [p('a', '2026-12-20', 1_000_000), p('b', '2026-12-27', 120_000_000)], '2027-06-01')
    expect(r.outstanding).toBe(0)
  })
})

describe('previewPayment by kind', () => {
  const row = (payments: DebtRow['debt_payments']): DebtRow => ({
    debt_id: 'd', debt_name: 'Loan', kind: 'loan', lender: null, principal_vnd: 120_000_000, interest_method: 'reducing', annual_rate_pct: 12,
    term_months: 12, monthly_payment_vnd: 10_661_855, first_due_date: '2027-01-01', debt_payments: payments,
  })
  const [fresh] = buildDebtsOverview([row([])], '2026-12-27')

  it('says a part payment leaves the period open', () => {
    expect(previewPayment(fresh, '2026-12-27', { paidDate: '2026-12-27', amount: 1_000_000, kind: 'installment' })).toMatchObject({
      period: 1, periodDone: false, shortAfter: 9_661_855, nextDueDate: '2027-01-01', interest: 1_000_000, principal: 0,
    })
  })

  it('says a full payment closes it', () => {
    expect(previewPayment(fresh, '2026-12-27', { paidDate: '2026-12-27', amount: 10_661_855, kind: 'installment' })).toMatchObject({ period: 1, periodDone: true, shortAfter: 0, nextDueDate: '2027-02-01' })
  })

  it('says extra principal leaves the period as it was', () => {
    expect(previewPayment(fresh, '2026-12-27', { paidDate: '2026-12-27', amount: 20_000_000, kind: 'extra_principal' })).toMatchObject({
      period: 1, periodDone: false, shortAfter: 10_661_855, nextDueDate: '2027-01-01', owedBefore: 120_000_000, owedAfter: 100_000_000,
    })
  })

  it('follows an edit and a delete back to the open period', () => {
    const [d] = buildDebtsOverview([row([{ payment_id: 'a', paid_date: '2026-12-27', amount_vnd: 10_661_855, kind: 'installment', interest_vnd: 1_100_000, closes_period: false }])], '2026-12-27')
    expect(d.payments[0]).toMatchObject({ kind: 'installment', statementInterest: 1_100_000, closesPeriod: false, period: 1 })
    expect(previewPayment(d, '2026-12-27', { paidDate: '2026-12-27', amount: 1_000_000, kind: 'installment' }, 'a')).toMatchObject({ period: 1, periodDone: false, nextDueDate: '2027-01-01', shortAfter: 9_661_855 })
    expect(previewPayment(d, '2026-12-27', null, 'a')).toMatchObject({ nextDueDate: '2027-01-01', owedAfter: 120_000_000 })
  })
})

describe('parsePaymentInput with a kind', () => {
  const body = (over: Record<string, unknown>) => ({ paid_date: '2026-12-08', amount_vnd: 2_000_000, ...over })
  it('stores the kind, the statement interest and a period called met', () => {
    expect(parsePaymentInput(body({ kind: 'installment', interest_vnd: 100_000, closes_period: true }), '2026-12-08'))
      .toEqual({ paid_date: '2026-12-08', amount_vnd: 2_000_000, kind: 'installment', interest_vnd: 100_000, closes_period: true })
    expect(parsePaymentInput(body({ kind: 'extra_principal' }), '2026-12-08'))
      .toEqual({ paid_date: '2026-12-08', amount_vnd: 2_000_000, kind: 'extra_principal', interest_vnd: null, closes_period: false })
  })
  it.each([
    ['an unknown kind', { kind: 'fee' }],
    ['more interest than was paid', { kind: 'installment', interest_vnd: 2_000_001 }],
    ['a fraction of interest', { kind: 'installment', interest_vnd: 0.5 }],
    ['extra principal that closes a period', { kind: 'extra_principal', closes_period: true }],
    ['a closes_period that is not a yes or no', { kind: 'installment', closes_period: 'yes' }],
  ])('refuses %s', (_l, over) => {
    expect(() => parsePaymentInput(body(over), '2026-12-08')).toThrow(ValidationError)
  })
})
