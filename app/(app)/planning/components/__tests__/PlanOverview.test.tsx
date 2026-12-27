import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import PlanOverview from '../PlanOverview'

const totals = (planned: number, contributed: number, missing: number, pct: number) =>
  ({ planned, contributed, missing, pct }) as Parameters<typeof PlanOverview>[0]['totals']

describe('PlanOverview', () => {
  it('says what is in and what is still to go, with the share', () => {
    render(<PlanOverview totals={totals(18_000_000, 10_000_000, 8_000_000, 55.6)} savedNote="(mục tiêu) ÷ thu nhập" isVI pad={14} />)
    expect(screen.getByTestId('planning-progress')).toHaveTextContent(/Đã góp10\.000\.000\s₫Còn cần góp8\.000\.000\s₫/)
    expect(screen.getByRole('progressbar', { name: 'Tiến độ góp cho mục tiêu' })).toHaveAttribute('aria-valuenow', '56')
    expect(screen.getByText(/Đây không phải số dư tài khoản/)).toBeInTheDocument()
    expect(screen.getByText(/Có tính cả khoản để dành cho bảo hiểm/)).toBeInTheDocument()
  })
  it('shows no progress when nothing is planned and nothing went in', () => {
    render(<PlanOverview totals={totals(0, 0, 0, 0)} savedNote="" isVI pad={14} />)
    expect(screen.queryByTestId('planning-progress')).not.toBeInTheDocument()
    expect(screen.queryByText(/NaN|Infinity/)).not.toBeInTheDocument()
  })
})
