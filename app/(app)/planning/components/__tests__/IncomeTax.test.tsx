import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { MonthlyPlan } from '@/features/planning/contracts'
import type { TaxAnswers, TaxSettlement } from '@/lib/taxSettlements'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }))
import { IncomeDetails, IncomeTaxAnswers, PendingTax, answersOf, answersProblem} from '../IncomeTax'

const M = 1_000_000
const tax = (id: string, over: Partial<TaxSettlement> = {}): TaxSettlement => ({ id, taxYear: 2026, kind: 'deduction', amount: 8 * M, payYm: '2027-03', incomeStatus: 'adjusted', bonusId: null, note: null, ...over })
const plan = (salary: number, ...tax_settlements: TaxSettlement[]): MonthlyPlan => ({ id: 'p', month: 3, year: 2027, salary_vnd: salary * M, tax_settlements })
const text = (id: string) => screen.getByTestId(id).textContent!.replace(/\s/g, ' ')

beforeEach(() => { global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({}) })) as never })

describe('IncomeDetails', () => {
  it('is not there for a month without a settlement', () => {
    const { container } = render(<IncomeDetails plan={plan(50)} isVI />)
    expect(container).toBeEmptyDOMElement()
  })
  it('shows the base and what was taken off it', () => {
    render(<IncomeDetails plan={plan(50, tax('a'))} isVI />)
    expect(text('income-details')).toBe('Chi tiết thu nhậpThu nhập cơ sở50.000.000 ₫Quyết toán thuế 2026−8.000.000 ₫Thu nhập khả dụng42.000.000 ₫')
  })
  it('takes nothing off an income that holds the tax already', () => {
    render(<IncomeDetails plan={plan(42, tax('a', { incomeStatus: 'included' }))} isVI />)
    expect(text('income-details')).toBe('Chi tiết thu nhậpThu nhập thực nhận42.000.000 ₫Quyết toán thuế 2026Đã bao gồm')
  })
})

describe('PendingTax', () => {
  it('asks about a settlement recorded before the month had an income, and sends the answer once', async () => {
    const onSaved = vi.fn()
    global.fetch = vi.fn(() => new Promise((r) => setTimeout(() => r({ ok: true, json: async () => ({}) }), 30))) as never
    render(<PendingTax plan={plan(50, tax('a', { incomeStatus: 'pending' }), tax('b'))} isVI onSaved={onSaved} />)
    expect(text('pending-tax')).toContain('Bạn có khoản quyết toán thuế 8.000.000 ₫ bị trừ trong kỳ lương này.')
    const apply = screen.getByRole('button', { name: /chưa bao gồm khoản thuế.*34\.000\.000/ })
    await userEvent.dblClick(apply)
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(50 * M, { a: 'adjusted' }))
    const calls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls
    expect(calls).toHaveLength(1)
    expect(JSON.parse(calls[0][1].body)).toEqual({ salary_vnd: 50 * M, tax_statuses: { a: 'adjusted' } })
  })
  it('can also say the income holds it', async () => {
    const onSaved = vi.fn()
    render(<PendingTax plan={plan(42, tax('a', { incomeStatus: 'pending' }))} isVI onSaved={onSaved} />)
    await userEvent.click(screen.getByRole('button', { name: /đã bao gồm khoản thuế/ }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(42 * M, { a: 'included' }))
  })
  it('offers nothing when nothing waits', () => {
    const { container } = render(<PendingTax plan={plan(50, tax('a'))} isVI onSaved={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('IncomeTaxAnswers, when the income is edited', () => {
  function Form({ p, salary }: { p: MonthlyPlan; salary: number }) {
    const [answers, setAnswers] = useState<TaxAnswers>(answersOf(p))
    return <><IncomeTaxAnswers plan={p} salary={salary * M} answers={answers} onChange={setAnswers} isVI /><output data-testid="problem">{answersProblem(p, salary * M, answers, true)}</output></>
  }
  it('starts from what each settlement says now, and shows what the month will have', async () => {
    render(<Form p={plan(50, tax('a'), tax('b', { kind: 'refund', amount: 3 * M, incomeStatus: 'included' }))} salary={55} />)
    expect(text('income-after')).toBe('Thu nhập khả dụng47.000.000 ₫')
    await userEvent.click(screen.getByRole('radio', { name: /^Đã bao gồm khoản bị trừ 8\.000\.000/ }))
    expect(text('income-after')).toBe('Thu nhập khả dụng55.000.000 ₫')
    await userEvent.click(screen.getByRole('radio', { name: /^Chưa bao gồm khoản được hoàn 3\.000\.000/ }))
    expect(text('income-after')).toBe('Thu nhập khả dụng58.000.000 ₫')
  })
  it('never answers for the user, and refuses an income below the tax', () => {
    const { unmount } = render(<Form p={plan(50, tax('a', { incomeStatus: 'pending' }))} salary={50} />)
    screen.getAllByRole('radio').forEach((r) => expect(r).not.toBeChecked())
    expect(text('problem')).toBe('Hãy cho biết thu nhập này đã bao gồm khoản quyết toán thuế chưa.')
    unmount()
    render(<Form p={plan(50, tax('a'))} salary={5} />)
    expect(text('problem')).toBe('Khoản thuế bị trừ đang lớn hơn thu nhập này.')
  })
})
