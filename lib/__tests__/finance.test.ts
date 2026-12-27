import { describe, it, expect, vi, afterEach } from 'vitest'
import { calcProjectedInterest, isNavStale, insuranceStatus, insuranceNextDueDate, insurancePaidPeriod, isPremiumPaid, isPlanMonthRealized, isInCurrentCycle, currentCycleSavings, splitAtPayment, realizedRecurringContributions, matchRecurringDeposits } from '../finance'

describe('calcProjectedInterest', () => {
  it('returns 0 when rate is null', () => {
    expect(calcProjectedInterest(10_000_000, null, '2026-01-01')).toBe(0)
  })
  it('returns 0 when rate is 0', () => {
    expect(calcProjectedInterest(10_000_000, 0, '2026-01-01')).toBe(0)
  })
  it('returns 0 when amount is 0', () => {
    expect(calcProjectedInterest(0, 8, '2026-01-01')).toBe(0)
  })
  it('returns 0 when amount is negative', () => {
    expect(calcProjectedInterest(-1000, 8, '2026-01-01')).toBe(0)
  })
  it('caps at expiry date when expiry is in the past', () => {
    const asOf = new Date('2026-01-01').getTime()
    const noExpiry = calcProjectedInterest(10_000_000, 8, '2025-01-01', null, asOf)
    const withExpiry = calcProjectedInterest(10_000_000, 8, '2025-01-01', '2025-06-01', asOf)
    // with a past expiry, interest should be less than without expiry
    expect(withExpiry).toBeLessThan(noExpiry)
    expect(withExpiry).toBeGreaterThan(0)
  })
  it('accrues simple (linear) interest pro-rated over the year', () => {
    // 10M at 8%/yr for exactly 365 days = 10M × 0.08 × 1 = 800,000 (no compounding).
    const asOf = new Date('2026-04-29').getTime()
    expect(calcProjectedInterest(10_000_000, 8, '2025-04-29', null, asOf)).toBeCloseTo(800_000, 0)
  })
  // A flexible deposit with a rate (#870): simple interest, day by day, up to now.
  it('accrues to the valuation day when there is no maturity', () => {
    expect(calcProjectedInterest(10_000_000, 0.5, '2026-01-01', null, Date.parse('2026-12-31'))).toBeCloseTo(49_863, 0)
  })

  it('freezes accrual at maturity — an overdue deposit earns no more after expiry', () => {
    const atMaturity = calcProjectedInterest(10_000_000, 8, '2025-01-01', '2025-07-01', new Date('2025-07-01').getTime())
    const longOverdue = calcProjectedInterest(10_000_000, 8, '2025-01-01', '2025-07-01', new Date('2026-06-01').getTime())
    expect(longOverdue).toBe(atMaturity) // capped — no extra interest past maturity
  })
})

describe('isNavStale', () => {
  afterEach(() => vi.useRealTimers())

  it('returns false when updated 30 minutes ago', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-29T12:00:00Z'))
    expect(isNavStale('2026-04-29T11:30:00Z')).toBe(false)
  })
  it('returns true when updated 2 days ago', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-29T12:00:00Z'))
    expect(isNavStale('2026-04-27T12:00:00Z')).toBe(true)
  })
  it('returns false when updated exactly 23 hours ago', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-29T12:00:00Z'))
    expect(isNavStale('2026-04-28T13:00:00Z')).toBe(false)
  })
  it('returns true when updated exactly 25 hours ago', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-29T12:00:00Z'))
    expect(isNavStale('2026-04-28T11:00:00Z')).toBe(true)
  })
})

describe('insuranceStatus', () => {
  afterEach(() => vi.useRealTimers())

  it('returns on_track when paymentDate is null', () => {
    expect(insuranceStatus(null)).toBe('on_track')
  })

  // payment_date is the premium's DUE date (mark-paid rolls it forward a year).
  // A due date that has passed with no payment recorded is overdue — it must not
  // be read as a "start date already covered" and pushed a year out (the bug
  // that showed a missed premium as "Chưa đến hạn").
  it('returns overdue when the due date passed this year and nothing was paid', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 20)) // 20 Dec 2026
    expect(insuranceStatus('2026-12-01')).toBe('overdue')
  })

  it('returns overdue when an older due date was never paid', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28)) // 28 May 2026
    expect(insuranceStatus('2025-11-11')).toBe('overdue')
  })

  it('returns upcoming when the due date is today', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 20)) // 20 Dec 2026
    expect(insuranceStatus('2026-12-20')).toBe('upcoming')
  })

  it('returns upcoming when the due date is within 30 days', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 3, 29)) // 29 Apr 2026
    expect(insuranceStatus('2026-05-15')).toBe('upcoming')
  })

  it('returns on_track when the due date is 31+ days away', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 3, 29)) // 29 Apr 2026
    expect(insuranceStatus('2026-06-15')).toBe('on_track')
  })

  // A settlement on/before a due date that was never rolled forward (older rows)
  // still covers that cycle: the next due is the first anniversary after it.
  it('treats a stale due date as covered when a later payment exists', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 20)) // 20 Dec 2026
    expect(insuranceStatus('2026-12-01', '2026-12-05')).toBe('on_track')
  })

  // A payment recorded before the current due date settled the PREVIOUS cycle,
  // so the current due date still applies.
  it('uses the due date when the last payment was before it', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 20)) // 20 Dec 2026
    expect(insuranceStatus('2026-12-01', '2025-11-28')).toBe('overdue')
  })

  // Overdue requires an anniversary that came due AFTER the covered date and was
  // never settled — i.e. a genuinely missed renewal, not just a past start date.
  it('returns overdue once an anniversary passes unpaid', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 3, 29)) // 29 Apr 2026
    // Started Apr 2025; the Apr 2026 anniversary has passed with no payment.
    expect(insuranceStatus('2025-04-01')).toBe('overdue')
  })

  it('clears overdue when the passed anniversary was settled', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 3, 29)) // 29 Apr 2026
    // Same policy, but the 2026 renewal was paid on 5 Apr 2026.
    expect(insuranceStatus('2025-04-01', '2026-04-05')).toBe('on_track')
  })

  it('stays on_track right after a future renewal date is set', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28)) // 28 May 2026
    // mark-paid advanced the due date to next year and recorded the payment.
    expect(insuranceStatus('2027-05-28', '2026-05-28')).toBe('on_track')
  })

  // A future payment_date with no history is the upcoming due date itself — it
  // must not be pushed a year out by the anniversary roll-forward.
  it('treats a near-future payment date as upcoming', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28)) // 28 May 2026
    expect(insuranceStatus('2026-06-01')).toBe('upcoming')
  })

  it('treats a far-future payment date as on_track', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28)) // 28 May 2026
    expect(insuranceStatus('2026-08-01')).toBe('on_track')
  })

  it('parses a timestamptz last_payment_date (date portion only)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 3, 29)) // 29 Apr 2026
    expect(insuranceStatus('2025-04-01', '2026-04-05T00:00:00+00:00')).toBe('on_track')
  })
})

describe('insuranceNextDueDate', () => {
  it('returns null without a payment date', () => {
    expect(insuranceNextDueDate(null)).toBeNull()
    expect(insuranceNextDueDate('not-a-date')).toBeNull()
  })
  it('returns the due date itself when nothing was paid, past or future', () => {
    expect(insuranceNextDueDate('2026-12-01')).toBe('2026-12-01')
    expect(insuranceNextDueDate('2027-03-09')).toBe('2027-03-09')
  })
  it('returns the due date when the last payment settled an earlier cycle', () => {
    expect(insuranceNextDueDate('2027-05-28', '2026-05-28')).toBe('2027-05-28')
  })
  it('rolls a stale due date to the first anniversary after the payment', () => {
    expect(insuranceNextDueDate('2025-04-01', '2026-04-05')).toBe('2027-04-01')
    expect(insuranceNextDueDate('2026-12-01', '2026-11-20T00:00:00+00:00')).toBe('2026-12-01')
  })
})

describe('isInCurrentCycle', () => {
  it('counts every contribution when nothing has been settled yet', () => {
    expect(isInCurrentCycle('2026-01-01', null)).toBe(true)
    expect(isInCurrentCycle('2026-12-31', null)).toBe(true)
  })
  it('counts a contribution made after the last settlement', () => {
    expect(isInCurrentCycle('2026-06-01', '2026-05-20')).toBe(true)
  })
  // A contribution made on the settlement date starts the next cycle — e.g. you
  // pay today, then log money toward next year today. It must count.
  it('counts a contribution made on the settlement date', () => {
    expect(isInCurrentCycle('2026-05-20', '2026-05-20')).toBe(true)
  })
  it('excludes a contribution made before the last settlement', () => {
    expect(isInCurrentCycle('2026-05-01', '2026-05-20')).toBe(false)
  })
  it('reads only the date portion of a timestamptz', () => {
    expect(isInCurrentCycle('2026-05-20', '2026-05-20T00:00:00+00:00')).toBe(true)
  })

  // #907: on the payment day itself the date cannot say which came first, so the
  // moment the money was recorded is compared with the moment "paid" was pressed.
  it('excludes money recorded on the payment day before it was marked paid', () => {
    const marked = '2026-05-20T05:00:00Z'
    expect(isInCurrentCycle('2026-05-20', '2026-05-20', '2026-05-20T04:59:00.123456+00:00', marked)).toBe(false)
    expect(isInCurrentCycle('2026-05-20', '2026-05-20', '2026-05-20T05:01:00+00:00', marked)).toBe(true)
  })
  it('keeps going by the date on every other day', () => {
    const marked = '2026-05-20T05:00:00Z'
    expect(isInCurrentCycle('2026-05-21', '2026-05-20', '2026-05-20T04:00:00Z', marked)).toBe(true)
    expect(isInCurrentCycle('2026-05-19', '2026-05-20', '2026-05-20T06:00:00Z', marked)).toBe(false)
  })
})

describe('currentCycleSavings / splitAtPayment', () => {
  const rows = [
    { id: 'a', amount_saved_vnd: 1, saved_date: '2026-05-01', created_at: '2026-05-01T03:00:00Z' },
    { id: 'b', amount_saved_vnd: 2, saved_date: '2026-05-20', created_at: '2026-05-20T03:00:00Z' },
    { id: 'c', amount_saved_vnd: 4, saved_date: '2026-05-25', created_at: '2026-05-20T03:00:00Z' },
    { id: 'd', amount_saved_vnd: 8, saved_date: null, created_at: '2026-05-02T03:00:00Z' },
  ]
  const ids = (member: Parameters<typeof currentCycleSavings>[1]) => currentCycleSavings(rows, member).map((r) => r.id)

  it('lists what counts toward the open cycle', () => {
    expect(ids({ last_payment_date: null })).toEqual(['a', 'b', 'c', 'd'])
    expect(ids({ last_payment_date: '2026-05-20', last_payment_marked_at: '2026-05-20T05:00:00Z' })).toEqual(['c'])
  })

  // A payment marked before the instant was recorded: nothing is reclassified.
  it('keeps same-day money in the open cycle when the instant is unknown', () => {
    expect(ids({ last_payment_date: '2026-05-20', last_payment_marked_at: null })).toEqual(['b', 'c'])
    expect(ids({ last_payment_date: '2026-05-20' })).toEqual(['b', 'c'])
  })

  it('previews exactly what the open cycle holds once the premium is marked paid', () => {
    const saved = currentCycleSavings(rows, { last_payment_date: null })
      .map((r) => ({ amount: r.amount_saved_vnd, date: String(r.saved_date ?? r.created_at).slice(0, 10) }))
    expect(splitAtPayment(saved, '2026-05-20')).toEqual({ settled: 11, carried: 4 })
  })
})

describe('realizedRecurringContributions — dedup against logged deposits', () => {
  afterEach(() => vi.useRealTimers())

  const saving = { saving_id: 's1', goal_id: 'g1', name: 'Vikki', amount_vnd: 2_000_000, effective_from: null, effective_to: null, auto_counted_through: '2999-12-01' }
  const plan = { id: 'p1', year: 2026, month: 5 }

  it('synthesizes a realized contribution when no deposit is logged', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 15)) // May 2026
    const out = realizedRecurringContributions([saving], [plan], [])
    expect(out).toHaveLength(1)
    expect(out[0].amount).toBe(2_000_000)
  })

  it('suppresses the synthesized contribution when a matching deposit was logged', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 15))
    const out = realizedRecurringContributions([saving], [plan], [], [
      { month: '2026-05', goalId: 'g1', amount: 2_000_000 },
    ])
    expect(out).toHaveLength(0) // the real deposit represents it — no duplicate
  })

  it('does not suppress when the logged deposit differs in amount', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 15))
    const out = realizedRecurringContributions([saving], [plan], [], [
      { month: '2026-05', goalId: 'g1', amount: 1_000_000 },
    ])
    expect(out).toHaveLength(1)
  })

  it('suppresses one synthesized row per matching deposit (two savings, one deposit)', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 15))
    const s2 = { ...saving, saving_id: 's2' }
    const out = realizedRecurringContributions([saving, s2], [plan], [], [
      { month: '2026-05', goalId: 'g1', amount: 2_000_000 },
    ])
    expect(out).toHaveLength(1) // one suppressed, one still synthesized
  })
})

// #899. A recurring saving is "recorded" when a deposit of its amount exists. Edit
// the amount afterwards and the two no longer match, so the month was counted
// twice: the real deposit, plus the new amount on top. The edit now pins the
// month to its deposit first (pinRecordedMonths) with a fulfillment naming it.
describe('recurring-not-double-counted-after-edit', () => {
  afterEach(() => vi.useRealTimers())

  it('counts the logged 2,000,000 once, and still counts the other recurring of the goal', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 22)) // December 2026
    const base = { goal_id: 'g1', name: 'Vikki', amount_vnd: 2_000_000, effective_from: null, effective_to: null, auto_counted_through: '2999-12-01' }
    // `other` comes first on purpose: it must not take the deposit that belongs
    // to the edited one.
    const other = { ...base, saving_id: 'other' }
    const edited = { ...base, saving_id: 'edited' }
    const plans = [{ id: 'p12', year: 2026, month: 12 }]
    const deposits = [{ id: 'd1', month: '2026-12', goalId: 'g1', amount: 2_000_000 }]

    const { matched } = matchRecurringDeposits([edited, other], plans, [], deposits)
    expect(matched).toEqual([{ savingId: 'edited', ym: '2026-12', deposit: deposits[0] }])

    const out = realizedRecurringContributions(
      [other, { ...edited, amount_vnd: 2_500_000 }], plans, [], deposits,
      matched.map((m) => ({ recurring_saving_id: m.savingId, ym: m.ym, amount_vnd: m.deposit.amount, deposit_tx_id: m.deposit.id })),
    )
    expect(out.map((c) => [c.savingId, c.amount])).toEqual([['other', 2_000_000]])
  })
})

describe('matchRecurringDeposits', () => {
  const saving = { saving_id: 's1', goal_id: 'g1', name: 'Vikki', amount_vnd: 2_500_000, effective_from: null, effective_to: null, auto_counted_through: '2999-12-01' }
  const plans = [{ id: 'p5', year: 2026, month: 5 }]

  it('sets a book top-up aside by what was paid, not by the amount edited since', () => {
    // Topped up at 2,000,000, then edited to 2,500,000. The tranche must not pass
    // for the other saving's deposit.
    const other = { ...saving, saving_id: 's2', amount_vnd: 2_000_000 }
    const { contributions } = matchRecurringDeposits([other, saving], plans, [],
      [{ id: 'tranche', month: '2026-05', goalId: 'g1', amount: 2_000_000 }],
      [{ recurring_saving_id: 's1', ym: '2026-05', amount_vnd: 2_000_000 }])
    expect(contributions.map((c) => c.savingId)).toEqual(['s2'])
  })

  it('gives the month back when the deposit it was pinned to is deleted', () => {
    // The fulfillment row goes with the deposit (on delete cascade).
    const { contributions } = matchRecurringDeposits([saving], plans, [], [], [])
    expect(contributions.map((c) => c.amount)).toEqual([2_500_000])
  })
})

describe('isPlanMonthRealized', () => {
  afterEach(() => vi.useRealTimers())

  // A monthly plan only exists once income is set for that month. Its insurance
  // allocation counts as saved once the month has arrived (current or past);
  // a future month's allocation is not saved yet.
  it('counts a past month in the current year', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 28)) // May 2026
    expect(isPlanMonthRealized(2026, 3)).toBe(true)
  })
  it('counts the current month', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 28)) // May 2026
    expect(isPlanMonthRealized(2026, 5)).toBe(true)
  })
  it('excludes a future month in the current year', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 28)) // May 2026
    expect(isPlanMonthRealized(2026, 6)).toBe(false)
  })
  it('counts any month of a prior year', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 28)) // May 2026
    expect(isPlanMonthRealized(2025, 12)).toBe(true)
  })
  it('excludes any month of a future year', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 4, 28)) // May 2026
    expect(isPlanMonthRealized(2027, 1)).toBe(false)
  })
})

describe('the premium period a payment settled', () => {
  afterEach(() => vi.useRealTimers())
  const today = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${iso}T05:00:00Z`)) }

  it.each([
    ['on time', '2027-04-15', '2027-04-15', '2028-04-15'],
    ['early, in the year before', '2026-12-26', '2027-04-15', '2028-04-15'],
    ['late', '2027-06-30', '2027-04-15', '2028-04-15'],
    ['more than a year late', '2028-06-30', '2027-04-15', '2028-04-15'],
  ])('is the due date that was settled when paid %s', (_when, paidOn, settled, next) => {
    const member = { payment_date: next, last_payment_date: paidOn, prev_payment_date: settled }
    expect(insurancePaidPeriod(member)).toBe(settled)
    expect(insuranceNextDueDate(next, paidOn, settled)).toBe(next)
  })

  it('still owes the next period when a payment came more than a year late', () => {
    today('2028-06-30')
    expect(insuranceStatus('2028-04-15', '2028-06-30', '2027-04-15')).toBe('overdue')
  })

  it('is a year before the next due date for a member saved as already paid', () => {
    expect(insurancePaidPeriod({ payment_date: '2027-05-28', last_payment_date: '2026-05-28T00:00:00+00:00' })).toBe('2026-05-28')
  })

  it('is none without a payment or a due date', () => {
    expect(insurancePaidPeriod({ payment_date: '2027-05-28', last_payment_date: null })).toBeNull()
    expect(insurancePaidPeriod({ payment_date: null, last_payment_date: '2026-05-28' })).toBeNull()
  })

  it('counts as paid through the year of the payment, or until the period paid for has come', () => {
    today('2027-02-01')
    expect(isPremiumPaid('2026-12-26', '2027-04-15')).toBe(true)
    expect(isPremiumPaid('2026-04-10', '2026-04-15')).toBe(false)
    expect(isPremiumPaid('2027-01-01T00:00:00+00:00', '2026-12-15')).toBe(true)
    expect(isPremiumPaid(null, null)).toBe(false)
  })
})

// Between 00:00 and 06:59 Vietnam time the UTC calendar date is still yesterday,
// so a UTC- or server-local-derived "now" assigns the wrong business month/year.
// These pin the boundary instants that used to drift (#591).
describe('business-day boundaries (Asia/Ho_Chi_Minh)', () => {
  afterEach(() => vi.useRealTimers())

  it('realizes the new month at 00:30 Vietnam time on the 1st', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-31T17:30:00Z')) // 1 Jun 2026, 00:30 in VN
    expect(isPlanMonthRealized(2026, 6)).toBe(true)
    expect(isPlanMonthRealized(2026, 7)).toBe(false)
  })

  it('realizes the new year at 00:30 Vietnam time on 1 January', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-12-31T17:30:00Z')) // 1 Jan 2026, 00:30 in VN
    expect(isPlanMonthRealized(2026, 1)).toBe(true)
    expect(isPlanMonthRealized(2025, 12)).toBe(true)
    expect(isPlanMonthRealized(2026, 2)).toBe(false)
  })

  it('holds the month across the 06:59 → 07:00 UTC-date rollover', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-31T23:59:00Z')) // 1 Jun 2026, 06:59 in VN
    expect(isPlanMonthRealized(2026, 6)).toBe(true)
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z')) // 1 Jun 2026, 07:00 in VN
    expect(isPlanMonthRealized(2026, 6)).toBe(true)
  })

  it('counts a 1 January payment as the current year at 00:30 Vietnam time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-12-31T17:30:00Z')) // 1 Jan 2026, 00:30 in VN
    expect(isPremiumPaid('2026-01-01', null)).toBe(true)
  })

  it('reads a premium that came due yesterday as overdue at 00:30 Vietnam time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-14T17:30:00Z')) // 15 Jun 2026, 00:30 in VN
    // Due on 14 Jun 2026 — yesterday in Vietnam, but still "today" by the UTC
    // clock, which read it as merely upcoming.
    expect(insuranceStatus('2026-06-14')).toBe('overdue')
    // The one falling today is due, not yet missed.
    expect(insuranceStatus('2026-06-15')).toBe('upcoming')
  })
})

// ─── A finished goal stops being fed (#722) ───────────────────────────────────
//
// These contributions are synthesized, not stored: for every realized plan month
// inside a saving's window the goal's value gains the monthly amount, forever,
// with no investment_transactions row behind it. A finish liquidates rows, so it
// cannot liquidate these — and the goal's completion snapshot has already frozen
// them into what the goal achieved. Keeping them after the finish would count the
// same money twice: once in the archived result, once in net worth, for good.

describe('realizedRecurringContributions — a goal that has been finished', () => {
  afterEach(() => vi.useRealTimers())

  const saving = { saving_id: 's1', goal_id: 'g1', name: 'Vikki', amount_vnd: 2_000_000, effective_from: null, effective_to: '2026-08-01', auto_counted_through: '2999-12-01' }
  const plan = { id: 'p1', year: 2026, month: 5 }

  it('stops synthesizing once the goal it feeds is finished', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 15)) // September 2026

    const out = realizedRecurringContributions([saving], [plan], [], [], [], new Set(['g1']))

    expect(out).toHaveLength(0)
  })

  it('keeps synthesizing while the goal is still open', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 15))

    const out = realizedRecurringContributions([saving], [plan], [], [], [], new Set(['other-goal']))

    expect(out).toHaveLength(1)
  })

  // Unallocated is not a goal and cannot be finished, so a saving with no goal is
  // never swept up by an unrelated finish.
  it('leaves an unallocated saving alone', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 15))

    const out = realizedRecurringContributions(
      [{ ...saving, goal_id: null }], [plan], [], [], [], new Set(['g1']),
    )

    expect(out).toHaveLength(1)
  })
})
