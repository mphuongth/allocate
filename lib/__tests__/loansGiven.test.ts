import { describe, it, expect } from 'vitest'
import {
  suggestedTotalDue,
  extensionInterest,
  loanDueDate,
  loanStatus,
  receiptsExcess,
  buildLoansGivenOverview,
  parseLoanGivenInput,
  parseReceiptInput,
  receivedBeforeLent,
  splitReceipt,
  termsContradictSplit,
  type LoanTerms,
  type LoanGivenRow,
} from '../loansGiven'
import { ValidationError } from '../validation'

// The owner's case: 100m lent at 10 %/yr for 12 months → 110m back in total.
const friend: LoanTerms = {
  principal: 100_000_000, annualRatePct: 10, termMonths: 12, totalDue: 110_000_000, lentDate: '2026-12-13',
}

const got = (id: string, receivedDate: string, amount: number, createdAt?: string) => ({ id, receivedDate, amount, createdAt })

describe('suggestedTotalDue', () => {
  it('adds simple interest on the original principal for the whole term', () => {
    expect(suggestedTotalDue(100_000_000, 10, 12)).toBe(110_000_000)
    expect(suggestedTotalDue(100_000_000, 12, 6)).toBe(106_000_000)
  })

  it('is the principal alone for an interest-free loan', () => {
    expect(suggestedTotalDue(50_000_000, 0, 24)).toBe(50_000_000)
  })

  it('rounds the interest to a whole đồng', () => {
    expect(suggestedTotalDue(1_000_001, 10, 1)).toBe(1_000_001 + Math.round(1_000_001 * 0.1 / 12))
  })

  it('is 0 for an empty or nonsensical form', () => {
    expect(suggestedTotalDue(0, 10, 12)).toBe(0)
    expect(suggestedTotalDue(100, 10, 0)).toBe(0)
  })
})

describe('extensionInterest', () => {
  it('charges the same rate on the principal still out, for the months added', () => {
    // 50m still out, 10 %/yr, 3 more months → 1.25m.
    expect(extensionInterest(50_000_000, 10, 3)).toBe(1_250_000)
  })

  it('is 0 when nothing is out, the rate is 0, or no months are added', () => {
    expect(extensionInterest(0, 10, 3)).toBe(0)
    expect(extensionInterest(50_000_000, 0, 3)).toBe(0)
    expect(extensionInterest(50_000_000, 10, 0)).toBe(0)
  })
})

describe('loanDueDate', () => {
  it('is the lent date plus the term, clamped to the month end', () => {
    expect(loanDueDate('2026-12-13', 12)).toBe('2027-12-13')
    expect(loanDueDate('2027-01-31', 1)).toBe('2027-02-28')
  })
})

describe('loanStatus', () => {
  it('starts with the whole principal out and nothing received', () => {
    const s = loanStatus(friend, [], '2026-12-13')
    expect(s).toMatchObject({
      received: 0, remaining: 110_000_000, principalRecovered: 0, interestReceived: 0,
      principalOutstanding: 100_000_000, dueDate: '2027-12-13', status: 'on_track', progressPct: 0,
    })
  })

  it('splits what is received between principal and interest in the loan\'s own proportion', () => {
    // 11m of 110m: 10m principal, 1m interest — the asset drops to 90m.
    const s = loanStatus(friend, [got('a', '2027-01-10', 11_000_000)], '2027-02-01')
    expect(s.received).toBe(11_000_000)
    expect(s.remaining).toBe(99_000_000)
    expect(s.principalRecovered).toBe(10_000_000)
    expect(s.interestReceived).toBe(1_000_000)
    expect(s.principalOutstanding).toBe(90_000_000)
    expect(s.progressPct).toBeCloseTo(10)
  })

  it('splits on the running total so rounding never drifts across many receipts', () => {
    const terms: LoanTerms = { ...friend, principal: 100, totalDue: 103 }
    const receipts = [1, 2, 3].map((n) => got(String(n), `2027-0${n}-01`, n === 3 ? 33 : 35))
    const s = loanStatus(terms, receipts, '2027-04-01')
    expect(s.principalRecovered + s.interestReceived).toBe(103)
    expect(s.principalRecovered).toBe(100)
    expect(s.principalOutstanding).toBe(0)
  })

  it('is paid off once the total is received, in any number of pieces', () => {
    const s = loanStatus(friend, [got('a', '2027-03-01', 30_000_000), got('b', '2027-06-01', 80_000_000)], '2028-06-01')
    expect(s).toMatchObject({
      received: 110_000_000, remaining: 0, principalRecovered: 100_000_000, interestReceived: 10_000_000,
      principalOutstanding: 0, status: 'paid_off', progressPct: 100, daysUntilDue: null,
    })
  })

  it('is due soon within 7 days of the due date, overdue after it', () => {
    expect(loanStatus(friend, [], '2027-12-06').status).toBe('due_soon')
    expect(loanStatus(friend, [], '2027-12-13').status).toBe('due_soon')
    const late = loanStatus(friend, [got('a', '2027-06-01', 55_000_000)], '2027-12-23')
    expect(late.status).toBe('overdue')
    expect(late.daysUntilDue).toBe(-10)
    // Late adds nothing by itself: the total is what was agreed.
    expect(late.remaining).toBe(55_000_000)
  })

  it('treats an interest-free loan as all principal', () => {
    const s = loanStatus({ ...friend, annualRatePct: 0, totalDue: 100_000_000 }, [got('a', '2027-01-01', 40_000_000)], '2027-01-02')
    expect(s.principalRecovered).toBe(40_000_000)
    expect(s.interestReceived).toBe(0)
  })
})

describe('receiptsExcess', () => {
  it('is 0 while the receipts stay within the total', () => {
    expect(receiptsExcess(friend, [got('a', '2027-01-01', 110_000_000)])).toBe(0)
  })

  it('is how far the receipts go past the total', () => {
    expect(receiptsExcess(friend, [got('a', '2027-01-01', 100_000_000), got('b', '2027-02-01', 15_000_000)])).toBe(5_000_000)
  })
})

describe('buildLoansGivenOverview', () => {
  const row = (over: Partial<LoanGivenRow>): LoanGivenRow => ({
    loan_id: 'l1', borrower_name: 'Nam', note: null, principal_vnd: 100_000_000, annual_rate_pct: '10.000',
    term_months: 12, total_due_vnd: 110_000_000, lent_date: '2026-12-13', loan_receipts: [], ...over,
  })

  it('reads numeric columns PostgREST hands back as strings', () => {
    const [l] = buildLoansGivenOverview([row({ principal_vnd: '100000000' as unknown as number })], '2026-12-13')
    expect(l.principal).toBe(100_000_000)
    expect(l.annualRatePct).toBe(10)
  })

  it('lists receipts newest first, each with its principal and interest share', () => {
    const [l] = buildLoansGivenOverview([row({
      loan_receipts: [
        { receipt_id: 'r1', received_date: '2027-01-10', amount_vnd: 11_000_000, created_at: '2027-01-10T01:00:00Z' },
        { receipt_id: 'r2', received_date: '2027-03-10', amount_vnd: 22_000_000, created_at: '2027-03-10T01:00:00Z' },
      ],
    })], '2027-04-01')
    expect(l.receipts.map((r) => r.receiptId)).toEqual(['r2', 'r1'])
    expect(l.receipts[0]).toMatchObject({ amount: 22_000_000, principal: 20_000_000, interest: 2_000_000, remainingAfter: 77_000_000 })
    expect(l.receipts[1]).toMatchObject({ principal: 10_000_000, interest: 1_000_000, remainingAfter: 99_000_000 })
    expect(l.principalOutstanding).toBe(70_000_000)
  })

  it('orders same-day receipts by when they were recorded, then id', () => {
    const [l] = buildLoansGivenOverview([row({
      loan_receipts: [
        { receipt_id: 'b', received_date: '2027-01-10', amount_vnd: 1_000_000, created_at: '2027-01-10T02:00:00Z' },
        { receipt_id: 'a', received_date: '2027-01-10', amount_vnd: 2_000_000, created_at: '2027-01-10T01:00:00Z' },
        { receipt_id: 'c', received_date: '2027-01-10', amount_vnd: 3_000_000 },
      ],
    })], '2027-02-01')
    // Oldest first is a, then b, then c (no created_at sorts first) — reversed for display.
    expect(l.receipts.map((r) => r.receiptId)).toEqual(['b', 'a', 'c'])
  })

  it('puts open loans first, the soonest due on top, and paid-off loans last', () => {
    const out = buildLoansGivenOverview([
      row({ loan_id: 'done', total_due_vnd: 100_000_000, annual_rate_pct: 0,
        loan_receipts: [{ receipt_id: 'x', received_date: '2027-01-01', amount_vnd: 100_000_000 }] }),
      row({ loan_id: 'later', lent_date: '2026-11-01', term_months: 24 }),
      row({ loan_id: 'sooner', lent_date: '2026-10-01', term_months: 6 }),
    ], '2027-01-02')
    expect(out.map((l) => l.loanId)).toEqual(['sooner', 'later', 'done'])
  })

  it('handles a row with no embedded receipts', () => {
    const [l] = buildLoansGivenOverview([row({ loan_receipts: null })], '2026-12-13')
    expect(l.receipts).toEqual([])
  })
})

describe('parseLoanGivenInput', () => {
  const valid = {
    borrower_name: '  Nam  ', note: '', principal_vnd: 100_000_000, annual_rate_pct: 10,
    term_months: 12, total_due_vnd: 110_000_000, lent_date: '2026-12-13',
  }
  const today = '2026-12-13'

  it('accepts a loan and trims the name; a blank note is null', () => {
    expect(parseLoanGivenInput(valid, today)).toEqual({
      borrower_name: 'Nam', note: null, principal_vnd: 100_000_000, annual_rate_pct: 10,
      term_months: 12, total_due_vnd: 110_000_000, lent_date: '2026-12-13',
    })
  })

  it('keeps a note and accepts an interest-free loan with no rate sent', () => {
    const { annual_rate_pct: _drop, ...noRate } = valid
    expect(parseLoanGivenInput({ ...noRate, note: 'mua nhà', total_due_vnd: 100_000_000 }, today))
      .toMatchObject({ note: 'mua nhà', annual_rate_pct: 0, total_due_vnd: 100_000_000 })
  })

  it.each([
    ['a missing borrower', { borrower_name: '' }],
    ['a zero principal', { principal_vnd: 0 }],
    ['a fractional principal', { principal_vnd: 1.5 }],
    ['a negative rate', { annual_rate_pct: -1 }],
    ['a rate above 100', { annual_rate_pct: 101 }],
    ['a zero term', { term_months: 0 }],
    ['a term above 600 months', { term_months: 601 }],
    ['a total below the principal', { total_due_vnd: 99_999_999 }],
    ['a lent date in the future', { lent_date: '2026-12-14' }],
    ['a malformed date', { lent_date: '13/12/2026' }],
  ])('refuses %s', (_label, over) => {
    expect(() => parseLoanGivenInput({ ...valid, ...over }, today)).toThrow(ValidationError)
  })
})

describe('parseReceiptInput', () => {
  it('accepts a receipt up to today', () => {
    expect(parseReceiptInput({ received_date: '2027-01-10', amount_vnd: 11_000_000 }, '2027-01-10'))
      .toEqual({ received_date: '2027-01-10', amount_vnd: 11_000_000 })
  })

  it.each([
    ['a future date', { received_date: '2027-01-11', amount_vnd: 1 }],
    ['a malformed date', { received_date: '10/01/2027', amount_vnd: 1 }],
    ['a zero amount', { received_date: '2027-01-10', amount_vnd: 0 }],
    ['a fractional amount', { received_date: '2027-01-10', amount_vnd: 0.5 }],
  ])('refuses %s', (_label, body) => {
    expect(() => parseReceiptInput(body, '2027-01-10')).toThrow(ValidationError)
  })
})

describe('receivedBeforeLent', () => {
  it('flags money dated before it went out; the lent day itself is fine', () => {
    expect(receivedBeforeLent('2026-12-13', [{ receivedDate: '2026-12-13' }])).toBe(false)
    expect(receivedBeforeLent('2026-12-13', [{ receivedDate: '2027-01-01' }, { receivedDate: '2026-12-12' }])).toBe(true)
    expect(receivedBeforeLent('2026-12-13', [])).toBe(false)
  })
})

// 10m at 6 % for 12 months (10.6m back), 3m received, then extended one month.
describe('a receipt keeps the split it was recorded with', () => {
  const terms: LoanTerms = { principal: 10_000_000, annualRatePct: 6, termMonths: 12, totalDue: 10_600_000, lentDate: '2026-01-10' }
  const split = splitReceipt(terms, [], 3_000_000)
  const stored = { ...got('a', '2026-03-01', 3_000_000), principal: split.principal }

  it('splits in the proportion of principal in what is still owed', () => {
    expect(split).toEqual({ principal: 2_830_189, interest: 169_811 })
  })

  it('does not move the split of past receipts when the loan is extended', () => {
    const before = loanStatus(terms, [stored], '2026-04-01')
    const extra = extensionInterest(before.principalOutstanding, 6, 1)
    expect(extra).toBe(35_849)
    const longer = { ...terms, termMonths: 13, totalDue: terms.totalDue + extra }
    const after = loanStatus(longer, [stored], '2026-04-01')
    expect(after).toMatchObject({ principalRecovered: 2_830_189, interestReceived: 169_811, principalOutstanding: 7_169_811 })
    expect(after.remaining).toBe(before.remaining + extra)
  })

  it('still closes to the đồng: the last receipt clears all the principal', () => {
    const longer = { ...terms, termMonths: 13, totalDue: 10_635_849 }
    const last = splitReceipt(longer, [stored], 7_635_849)
    expect(last.principal).toBe(7_169_811)
    const s = loanStatus(longer, [stored, { ...got('b', '2026-05-01', 7_635_849), principal: last.principal }], '2026-06-01')
    expect(s).toMatchObject({ status: 'paid_off', principalOutstanding: 0, principalRecovered: 10_000_000, interestReceived: 635_849 })
  })

  it('is all principal on an interest-free loan, extended or not', () => {
    const free = { ...terms, annualRatePct: 0, totalDue: 10_000_000 }
    expect(splitReceipt(free, [], 3_000_000)).toEqual({ principal: 3_000_000, interest: 0 })
    expect(loanStatus({ ...free, termMonths: 24 }, [{ ...stored, principal: 3_000_000 }], '2026-04-01').interestReceived).toBe(0)
  })

  it('shows the stored split in the overview, not one worked out again', () => {
    const [l] = buildLoansGivenOverview([{
      loan_id: 'l', borrower_name: 'Nam', note: null, principal_vnd: 10_000_000, annual_rate_pct: 6, term_months: 13,
      total_due_vnd: 10_635_849, lent_date: '2026-01-10',
      loan_receipts: [{ receipt_id: 'a', received_date: '2026-03-01', amount_vnd: 3_000_000, principal_vnd: 2_830_189 }],
    }], '2026-04-01')
    expect(l.receipts[0]).toMatchObject({ principal: 2_830_189, interest: 169_811 })
  })

  it('knows when new terms cannot hold the split already recorded', () => {
    expect(termsContradictSplit(terms, [stored])).toBe(false)
    // Less left to pay than principal still out.
    expect(termsContradictSplit({ ...terms, totalDue: 10_000_000 }, [stored])).toBe(true)
    // More principal came back than the new terms lent.
    expect(termsContradictSplit({ ...terms, principal: 2_000_000 }, [stored])).toBe(true)
  })
})
