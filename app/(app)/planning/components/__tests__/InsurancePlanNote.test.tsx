import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import InsurancePlanNote from '../InsurancePlanNote'
import type { InsuranceMember } from '@/features/planning/contracts'

const member = (over: Partial<InsuranceMember> = {}): InsuranceMember => ({
  member_id: 'm1', member_name: 'Minh', relationship: 'Self', annual_payment_vnd: 12_000_000,
  payment_date: '2027-03-01', last_payment_date: null, cycle_saved_vnd: 5_000_000, cycle_saved_this_month_vnd: 0, ...over,
})
const note = () => screen.getByTestId('insurance-note-m1')

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T03:00:00Z') }))
afterEach(() => { vi.useRealTimers() })

describe('InsurancePlanNote', () => {
  it('tells what is missing now from what will be missing on the due date', () => {
    render(<InsurancePlanNote member={member()} isVI when="tháng 12/2026" current />)
    expect(note()).toHaveTextContent(/Phí 12\.000\.000\s₫\/năm · hạn đóng 01\/03\/2027/)
    expect(note()).toHaveTextContent(/Đã để dành 5\.000\.000\s₫ · hiện còn thiếu 7\.000\.000\s₫/)
    expect(note()).toHaveTextContent(/Dự kiến thiếu 3\.000\.000\s₫ khi đến hạn/)
  })
  it('does not warn when the plan covers it in time', () => {
    render(<InsurancePlanNote member={member({ cycle_saved_vnd: 9_000_000 })} isVI when="tháng 12/2026" current />)
    expect(note()).toHaveTextContent(/hiện còn thiếu 3\.000\.000/)
    expect(note()).toHaveTextContent('Dự kiến đủ khi đến hạn')
  })
  it('claims nothing as of today when another month is on screen', () => {
    render(<InsurancePlanNote member={member()} isVI when="tháng 1/2027" current={false} />)
    expect(note()).not.toHaveTextContent(/Đã để dành|Dự kiến/)
  })
})
