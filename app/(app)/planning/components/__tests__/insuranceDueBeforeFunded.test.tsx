import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { challengeMonthState } from '@/lib/savingsChallenge'
import MobilePlanningView from '../MobilePlanningView'
import DesktopPlanningView from '../DesktopPlanningView'
import type { InsuranceMember } from '@/features/planning/contracts'

// #846: a 12M premium due today against a plan that sets 1M aside left the user
// to find out alone that 11M is missing.

let locale = 'vi'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => locale }))

const member: InsuranceMember = {
  member_id: 'i1', member_name: 'Minh', relationship: 'Self', annual_payment_vnd: 12_000_000,
  payment_date: '2026-12-22', last_payment_date: null,
  cycle_saved_vnd: 0, cycle_saved_this_month_vnd: 0,
}

const noop = vi.fn()
const props = (insuranceMembers: InsuranceMember[], over: { month?: number } = {}) => {
  const month = over.month ?? 12
  return {
    month, year: 2026, plan: { id: 'p1', month, year: 2026, salary_vnd: 45_000_000 }, insuranceMembers,
    investments: [], savings: [], fixedExpenses: [], otherExpenses: [], recurringSavings: [],
    recurringSavingOverrides: [], recurringFulfillments: [], dcaSkips: [], dcaPlans: [], funds: [], goals: [],
    loading: false, error: false,
    challenge: {
      challenge: null, unitVnd: null, days: [], loading: false, error: false, busy: false,
      view: challengeMonthState({ year: 2026, month, unitVnd: null, checkedDays: [] }),
      reload: noop, start: vi.fn(), restep: vi.fn(), abandon: vi.fn(), toggleDay: vi.fn(),
    },
    onRetry: noop, onPrev: noop, onNext: noop, onToday: noop, onPlanCreated: noop, onPlanDeleted: noop,
    onRefresh: noop, onCreateGoal: noop, onIncomeSaved: noop, onOtherExpenseSaved: noop, onOtherExpenseDeleted: noop, onToast: noop,
  }
}
const views = [MobilePlanningView, DesktopPlanningView]

beforeEach(() => {
  locale = 'vi'
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-22T05:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('planning: a premium due before it is saved up (#846)', () => {
  it('insurance-due-before-funded', () => {
    for (const View of views) {
      locale = 'vi'
      const { rerender, unmount } = render(<View {...props([member])} />)
      expect(screen.getByTestId('insurance-shortfall'))
        .toHaveTextContent(/Phí bảo hiểm của Minh: dự kiến thiếu 11\.000\.000\s?₫ khi đến hạn 22\/12\/2026/)

      locale = 'en'
      rerender(<View {...props([member])} />)
      expect(screen.getByTestId('insurance-shortfall'))
        .toHaveTextContent(/Minh.s insurance premium: expected 11\.000\.000\s?₫ short when due 22\/12\/2026/)
      unmount()
    }
  })

  it('offers what to do about it: the set-aside, or the member', () => {
    for (const View of views) {
      const { unmount } = render(<View {...props([member])} />)
      const notice = screen.getByTestId('insurance-shortfall')
      expect(within(notice).getByRole('link', { name: 'Xem chi tiết' })).toHaveAttribute('href', '/dashboard?insurance=i1')
      fireEvent.click(within(notice).getByRole('button', { name: 'Điều chỉnh khoản để dành' }))
      expect(screen.getByRole('dialog')).toHaveTextContent('Minh')
      expect(within(screen.getByRole('dialog')).getByRole('textbox')).toBeInTheDocument()
      unmount()
    }
  })

  it('stays quiet when the premium will be covered, and on any month but this one', () => {
    for (const View of views) {
      const { rerender, unmount } = render(<View {...props([{ ...member, cycle_saved_vnd: 11_000_000 }])} />)
      expect(screen.queryByTestId('insurance-shortfall')).not.toBeInTheDocument()
      rerender(<View {...props([member], { month: 11 })} />)
      expect(screen.queryByTestId('insurance-shortfall')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('folds several premiums behind their total on a phone, and lists them on a desktop', () => {
    const two = [member, { ...member, member_id: 'i2', member_name: 'An', payment_date: '2026-12-28' }]
    const { unmount } = render(<MobilePlanningView {...props(two)} />)
    const notice = screen.getByTestId('insurance-shortfall')
    expect(notice.querySelector('summary')).toHaveTextContent(/2 khoản phí bảo hiểm dự kiến thiếu tổng 22\.000\.000\s?₫ khi đến hạn, gần nhất 22\/12\/2026/)
    expect(notice.querySelector('details')).not.toHaveAttribute('open')
    expect(notice).toHaveTextContent('Phí bảo hiểm của An: dự kiến thiếu')
    unmount()
    render(<DesktopPlanningView {...props(two)} />)
    expect(screen.getByTestId('insurance-shortfall').querySelector('details')).toBeNull()
  })
})
