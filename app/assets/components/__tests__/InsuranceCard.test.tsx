import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import InsuranceCard from '../InsuranceCard'
import DesktopInsuranceList from '../DesktopInsuranceList'
import DesktopInsuranceDetail from '../DesktopInsuranceDetail'
import LogInsurancePaymentModal from '../LogInsurancePaymentModal'

let mockLocale = 'en'
vi.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
    vars && 'year' in vars ? `${key}:${vars.year}`
      : vars && 'date' in vars ? `${key}:${vars.date}` : key,
}))

const baseProps = {
  insuranceName: 'John Doe',
  coverageType: 'Self',
  annualPremium: 12_000_000,
  amountSaved: 6_000_000,
  savingsProgressPercentage: 50,
  status: 'on_track' as const,
}

describe('InsuranceCard — tappable on mobile (issue #222)', () => {
  it('calls onClick when the row is tapped', async () => {
    const onClick = vi.fn()
    render(<InsuranceCard {...baseProps} onClick={onClick} />)
    await userEvent.click(screen.getByText('John Doe'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('exposes the row as an interactive button when onClick is provided', () => {
    render(<InsuranceCard {...baseProps} onClick={vi.fn()} />)
    expect(screen.getByRole('button', { name: /john doe/i })).toBeInTheDocument()
  })
})

describe('InsuranceCard — paid-for-the-year badge (issue #227)', () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28))
  })

  it('shows the "Paid for <year>" badge when the last payment is in the current year', () => {
    render(<InsuranceCard {...baseProps} status="on_track" lastPaymentDate="2026-05-28" />)
    expect(screen.getByText('statusPaidForYear:2026')).toBeInTheDocument()
    // on_track maps to statusNotDue; the paid badge replaces it.
    expect(screen.queryByText('statusNotDue')).not.toBeInTheDocument()
  })

  it('falls back to the computed status when not paid this year', () => {
    render(<InsuranceCard {...baseProps} status="on_track" lastPaymentDate="2025-05-28" />)
    expect(screen.getByText('statusNotDue')).toBeInTheDocument()
    expect(screen.queryByText(/statusPaidForYear/)).not.toBeInTheDocument()
  })
})

// The card shows the date the premium is due, so a missed one is visible at a
// glance — not only behind the status label.
describe('InsuranceCard — due date', () => {
  it('shows the due date as dd/mm/yyyy', () => {
    render(<InsuranceCard {...baseProps} status="upcoming" dueDate="2027-01-05" />)
    expect(screen.getByTestId('insurance-due-date')).toHaveTextContent('insuranceDueOn:05/01/2027')
  })

  it('paints an overdue due date in the negative colour', () => {
    render(<InsuranceCard {...baseProps} status="overdue" dueDate="2026-12-01" />)
    const el = screen.getByTestId('insurance-due-date')
    expect(el).toHaveTextContent('insuranceDueOn:01/12/2026')
    expect(el).toHaveStyle({ color: 'var(--c-neg)' })
  })

  it('falls back to the stored payment date for a cached payload without dueDate', () => {
    render(<InsuranceCard {...baseProps} nextPaymentDate="2026-08-01" />)
    expect(screen.getByTestId('insurance-due-date')).toHaveTextContent('01/08/2026')
  })

  it('shows no due line when there is no date at all', () => {
    render(<InsuranceCard {...baseProps} />)
    expect(screen.queryByTestId('insurance-due-date')).not.toBeInTheDocument()
  })
})

// The relationship is stored in English and used to be printed as stored (#834).
describe('insurance views — Vietnamese', () => {
  afterEach(() => { mockLocale = 'en' })

  it('no-english-in-vietnamese-ui', async () => {
    mockLocale = 'vi'
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [] }) })))
    const ins = { ...baseProps, insuranceId: 'i1', nextPaymentDate: null, lastPaymentDate: null }
    const noop = () => {}
    for (const view of [
      <InsuranceCard key="card" {...baseProps} />,
      <DesktopInsuranceList key="list" insurance={[ins]} locale="vi" onOpen={noop} onAdd={noop} />,
      <DesktopInsuranceDetail key="detail" ins={ins} locale="vi" onClose={noop} />,
      <LogInsurancePaymentModal key="form" open ins={ins} locale="vi" onClose={noop} />,
    ]) {
      const { container, unmount } = render(view)
      expect(await screen.findByText(/Bản thân/)).toBeInTheDocument()
      expect(container).not.toHaveTextContent(/Self|\/yr/)
      unmount()
    }
  })
})

describe('Insurance rows — due today, and what is still missing', () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-28T03:00:00Z'))
  })

  it('names the day itself instead of "due soon"', () => {
    render(<InsuranceCard {...baseProps} status="upcoming" dueDate="2026-05-28" />)
    expect(screen.getByText('statusDueToday')).toBeInTheDocument()
  })

  it('stays "due soon" the day before', () => {
    render(<InsuranceCard {...baseProps} status="upcoming" dueDate="2026-05-29" />)
    expect(screen.queryByText('statusDueToday')).not.toBeInTheDocument()
  })

  it('shows a shortfall until the premium is all set aside', () => {
    const { rerender } = render(<InsuranceCard {...baseProps} />)
    expect(screen.getByTestId('insurance-short')).toBeInTheDocument()
    rerender(<InsuranceCard {...baseProps} amountSaved={12_000_000} />)
    expect(screen.queryByTestId('insurance-short')).not.toBeInTheDocument()
  })
})
