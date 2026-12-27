import { describe, expect, it } from 'vitest'
import { buildDebtsOverview, previewPayment, type DebtRow } from '../debts'

// The preview must be the figures the app shows once the payment is saved, so each
// case is compared with the debt read back from the rows the server would hold.
const TODAY = '2027-03-10'
type Pay = NonNullable<DebtRow['debt_payments']>[number]
const pay = (payment_id: string, paid_date: string, amount_vnd: number, n = 1): Pay => ({ payment_id, paid_date, amount_vnd, created_at: `2027-03-0${n}T00:00:00Z` })
const loan = (method: DebtRow['interest_method'], debt_payments: Pay[]): DebtRow => ({
  debt_id: 'd', debt_name: 'x', kind: 'loan', lender: null, principal_vnd: 120_000_000, interest_method: method, annual_rate_pct: method === 'none' ? 0 : 12,
  term_months: 12, monthly_payment_vnd: 11_000_000, first_due_date: '2027-01-05', debt_payments,
})
const view = (row: DebtRow) => buildDebtsOverview([row], TODAY)[0]

describe('previewPayment', () => {
  const two = [pay('a', '2027-01-05', 11_000_000), pay('b', '2027-02-05', 11_000_000, 2)]
  const cases: [string, string, number][] = [
    ['on time', '2027-03-05', 11_000_000],
    ['late', '2027-03-10', 11_000_000],
    ['early', '2027-02-20', 11_000_000],
    ['part of a period', '2027-03-05', 300_000],
    ['more than a period', '2027-03-05', 50_000_000],
    ['dated before another', '2027-01-20', 5_000_000],
    ['on the day of another', '2027-02-05', 5_000_000],
  ]
  for (const method of ['none', 'reducing', 'flat'] as const) {
    it.each(cases)(`${method}: %s is what the debt shows once saved`, (_, paidDate, amount) => {
      const before = view(loan(method, two))
      const p = previewPayment(before, TODAY, { paidDate, amount })
      const after = view(loan(method, [...two, pay('new', paidDate, amount, 9)]))
      const saved = after.payments.find((x) => x.paymentId === 'new')!
      expect(p).toMatchObject({ interest: saved.interest, principal: saved.principal, owedBefore: before.outstanding, owedAfter: after.outstanding, nextDueDate: after.nextDueDate, excess: 0 })
      expect(p.interest + p.principal).toBe(amount)
    })
  }

  for (const method of ['none', 'reducing', 'flat'] as const) {
    for (const kind of ['installment', 'extra_principal'] as const) {
      it.each(cases)(`${method}, ${kind}: %s is what the debt shows once saved`, (_, paidDate, amount) => {
        for (const interest_vnd of [null, 250_000]) {
          const before = view(loan(method, two))
          const p = previewPayment(before, TODAY, { paidDate, amount, kind, statementInterest: interest_vnd })
          const after = view(loan(method, [...two, { ...pay('new', paidDate, amount, 9), kind, interest_vnd }]))
          const saved = after.payments.find((x) => x.paymentId === 'new')!
          expect(p).toMatchObject({ interest: saved.interest, principal: saved.principal, owedAfter: after.outstanding, nextDueDate: after.nextDueDate, excess: 0 })
          expect(p.shortAfter).toBe(p.periodDone ? 0 : after.periodShort)
          expect(p.interest + p.principal).toBe(amount)
        }
      })
    }
  }

  it('settles in full, and says by how much a larger one is over', () => {
    const debt = view(loan('reducing', two))
    expect(previewPayment(debt, TODAY, { paidDate: TODAY, amount: debt.outstanding })).toMatchObject({ owedAfter: 0, nextDueDate: null, excess: 0 })
    expect(previewPayment(debt, TODAY, { paidDate: TODAY, amount: debt.outstanding + 7 }).excess).toBe(7)
  })

  it('corrects or takes out a past payment, splitting the later ones again', () => {
    const before = view(loan('reducing', two))
    const edited = view(loan('reducing', [pay('a', '2027-01-05', 6_000_000), two[1]]))
    expect(previewPayment(before, TODAY, { paidDate: '2027-01-05', amount: 6_000_000 }, 'a')).toMatchObject({ principal: 4_800_000, interest: 1_200_000, owedAfter: edited.outstanding })
    const without = view(loan('reducing', [two[1]]))
    expect(previewPayment(before, TODAY, null, 'a')).toMatchObject({ interest: 0, principal: 0, owedBefore: before.outstanding, owedAfter: without.outstanding, nextDueDate: without.nextDueDate, excess: 0 })
  })
})
