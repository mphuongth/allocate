import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import DesktopInsuranceDetail from '../DesktopInsuranceDetail'
import InsuranceDetailSheet from '../InsuranceDetailSheet'
import type { InsuranceData } from '@/features/dashboard/contracts'

// #865: "Đánh dấu đã thanh toán" and "Ghi nhận thanh toán" read alike, but one
// closes the year with the insurer and the other sets money aside. The dialog
// each button opens carries the same name.

const ins: InsuranceData = {
  insuranceId: 'ins-1', insuranceName: 'Minh', coverageType: 'Self',
  annualPremium: 12_000_000, amountSaved: 0, savingsProgressPercentage: 0,
  status: 'upcoming', nextPaymentDate: '2099-08-01', lastPaymentDate: null,
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [] }) })))
})

describe('insurance: the two payment buttons', () => {
  it('insurance-button-names', () => {
    for (const [locale, paid, setAside] of [
      ['vi', 'Đã đóng phí năm', 'Để dành thêm'],
      ['en', 'Annual premium paid', 'Set aside more'],
    ]) {
      const views = {
        desktop: <DesktopInsuranceDetail ins={ins} locale={locale} onClose={() => {}} />,
        mobile: <InsuranceDetailSheet open ins={ins} locale={locale} onClose={() => {}} />,
      }
      for (const view of Object.values(views)) {
        const { unmount } = render(view)
        for (const name of [paid, setAside]) {
          fireEvent.click(screen.getByRole('button', { name }))
          const dialog = screen.getByRole('dialog', { name })
          fireEvent.click(within(dialog).getByRole('button', { name: /^(Đóng|Close)$/ }))
        }
        unmount()
      }
    }
  })
})
