import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import DesktopInsuranceDetail from '../DesktopInsuranceDetail'
import type { InsuranceData } from '@/features/dashboard/contracts'

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastErrorMock, success: vi.fn() } }))

const ins: InsuranceData = {
  insuranceId: 'ins-1',
  insuranceName: 'John Doe',
  coverageType: 'Self',
  annualPremium: 12_000_000,
  amountSaved: 2_500_000,
  savingsProgressPercentage: 20.8,
  status: 'upcoming',
  nextPaymentDate: '2026-08-01',
} as InsuranceData

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (typeof url === 'string' && url.includes('/savings')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          entries: [
            { id: 's1', amount: 1_500_000, date: '2026-03-15' },
            { id: 's2', amount: 1_000_000, date: '2026-03-01' },
          ],
          totalSaved: 2_500_000,
        }),
      })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  }))
})

describe('DesktopInsuranceDetail — payment history (issue #223)', () => {
  it('writes the progress with the decimal mark of the language', () => {
    render(<DesktopInsuranceDetail ins={ins} locale="vi" onClose={vi.fn()} />)
    expect(screen.getByText('20,8%')).toBeInTheDocument()
  })

  it('shows the exact logged amount, not a lossy compact value', async () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    expect(await screen.findByText(/1\.500\.000\s?₫/)).toBeInTheDocument()
    expect(screen.queryByText('1.5M ₫')).not.toBeInTheDocument()
  })

  it('lists each logged payment under its own date', async () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    expect(await screen.findAllByText('Logged payment')).toHaveLength(2)
    expect(screen.getByText('15 Mar 2026')).toBeInTheDocument()
    expect(screen.getByText('01 Mar 2026')).toBeInTheDocument()
  })

  it('shows a total that reconciles with the Saved amount', async () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    const total = await screen.findByTestId('insurance-history-total')
    // 1,500,000 + 1,000,000 = 2,500,000 == amountSaved
    expect(total).toHaveTextContent(/2\.500\.000\s?₫/)
  })
})

describe('DesktopInsuranceDetail — history load error vs empty', () => {
  it('shows a retry state (not "No payments yet") when the savings fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, json: () => Promise.resolve({}) })))

    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)

    expect(await screen.findByTestId('load-error')).toBeInTheDocument()
    expect(screen.queryByText('No payments yet')).not.toBeInTheDocument()
  })

  it('retry re-fetches and renders the history on success', async () => {
    let call = 0
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/savings')) {
        call += 1
        if (call === 1) return Promise.resolve({ ok: false, json: () => Promise.resolve({}) })
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ entries: [{ id: 's1', amount: 1_500_000, date: '2026-03-15' }] }),
        })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }))

    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    expect(await screen.findByTestId('load-error')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('load-error-retry'))

    expect(await screen.findByText('Logged payment')).toBeInTheDocument()
    expect(screen.queryByTestId('load-error')).not.toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — delete a logged payment', () => {
  it('deletes the logged savings row, re-fetches history and signals onChanged', async () => {
    let deletedId: string | null = null
    let savingsCall = 0
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/insurance-savings/') && init?.method === 'DELETE') {
        deletedId = url.split('/insurance-savings/')[1]
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      }
      if (typeof url === 'string' && url.includes('/savings')) {
        savingsCall += 1
        const entries = savingsCall === 1
          ? [{ id: 's1', amount: 1_500_000, date: '2026-03-15' }]
          : []
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries, totalSaved: savingsCall === 1 ? 1_500_000 : 0 }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }))
    const onChanged = vi.fn()
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} onChanged={onChanged} />)

    await screen.findByText('Logged payment')
    fireEvent.click(screen.getByTestId('insurance-delete-savings-s1'))
    fireEvent.click(screen.getByTestId('insurance-delete-savings-confirm'))

    await waitFor(() => expect(deletedId).toBe('s1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    // History re-fetched → the row is gone.
    await waitFor(() => expect(screen.queryByText('Logged payment')).not.toBeInTheDocument())
  })

  it('shows an error toast and keeps the row when the delete fails', async () => {
    toastErrorMock.mockClear()
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/insurance-savings/') && init?.method === 'DELETE') {
        return Promise.resolve({ ok: false, json: () => Promise.resolve({}) })
      }
      if (typeof url === 'string' && url.includes('/savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [{ id: 's1', amount: 1_500_000, date: '2026-03-15' }], totalSaved: 1_500_000 }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }))
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} onChanged={vi.fn()} />)

    await screen.findByText('Logged payment')
    fireEvent.click(screen.getByTestId('insurance-delete-savings-s1'))
    fireEvent.click(screen.getByTestId('insurance-delete-savings-confirm'))

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
    expect(screen.getByText('Logged payment')).toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — delete failure feedback', () => {
  it('shows an error toast and keeps the member (no onChanged/onClose) when the delete fails', async () => {
    toastErrorMock.mockClear()
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('insurance-members') && init?.method === 'DELETE') {
        return Promise.resolve({ ok: false, json: () => Promise.resolve({}) })
      }
      if (typeof url === 'string' && url.includes('/savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [], totalSaved: 0 }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }))
    const onChanged = vi.fn()
    const onClose = vi.fn()

    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={onClose} onChanged={onChanged} />)

    fireEvent.click(screen.getByTestId('insurance-remove-btn'))
    fireEvent.click(screen.getByTestId('insurance-remove-confirm'))

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
    expect(onChanged).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('DesktopInsuranceDetail — header presence (moved off dashboard E2E)', () => {
  it('shows avatar initials derived from the member name, not just a shield icon', () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    const avatar = screen.getByTestId('insurance-avatar')
    expect(avatar).toBeInTheDocument()
    // "John Doe" → "JD" (1–2 uppercase letters).
    expect(avatar.textContent?.trim()).toMatch(/^[A-ZÀ-Ỹ]{1,2}$/)
  })

  it('exposes a Remove member control', () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-remove-btn')).toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — edit-form labels are accurate', () => {
  it('labels the relationship picker "Relationship" and the date "Payment date" (not "Coverage type"/"Start date")', () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('insurance-edit-btn'))

    expect(screen.getByText('Relationship')).toBeInTheDocument()
    expect(screen.queryByText('Coverage type')).not.toBeInTheDocument()
    expect(screen.getByText('Payment date')).toBeInTheDocument()
    expect(screen.queryByText('Start date')).not.toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — coverage round-trips through relationship', () => {
  it('preselects the member’s coverage in the edit form and offers Parent/Other', async () => {
    const parentIns = { ...ins, coverageType: 'Parent' } as InsuranceData
    render(<DesktopInsuranceDetail ins={parentIns} locale="en" onClose={vi.fn()} />)

    // Coverage shown on the header (proves it round-trips, not stuck on Self).
    expect(screen.getByText('Parent')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('insurance-edit-btn'))

    // Full option set available, Husband/Wife folded away.
    for (const label of ['Self', 'Spouse', 'Child', 'Parent', 'Other']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Husband' })).not.toBeInTheDocument()

    // The member's current coverage (Parent) is the selected/active option.
    expect(screen.getByRole('button', { name: 'Parent' })).toHaveStyle({ color: 'var(--c-btn-ink)' })
    expect(screen.getByRole('button', { name: 'Self' })).not.toHaveStyle({ color: 'var(--c-btn-ink)' })
  })
})

describe('DesktopInsuranceDetail — undo mark-paid', () => {
  afterEach(() => vi.useRealTimers())

  const paidIns: InsuranceData = {
    ...ins,
    status: 'on_track',
    amountSaved: 0,
    savingsProgressPercentage: 0,
    nextPaymentDate: '2027-06-15',
    lastPaymentDate: '2026-05-28',
    paidPeriod: '2026-06-15',
  } as InsuranceData

  // Render in the settled state deterministically, then hand control back to real
  // timers so waitFor (which polls on a timer) resolves.
  function renderPaid(onChanged = vi.fn()) {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28))
    const utils = render(<DesktopInsuranceDetail ins={paidIns} locale="en" onClose={vi.fn()} onChanged={onChanged} />)
    vi.useRealTimers()
    return { ...utils, onChanged }
  }

  it('reverts the settlement (POST .../mark-paid/undo) and refreshes', async () => {
    let undoCalled = false
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/mark-paid/undo') && init?.method === 'POST') {
        undoCalled = true
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: {} }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [], totalSaved: 0 }) })
    }))
    const { onChanged } = renderPaid()

    fireEvent.click(screen.getByTestId('insurance-undo-mark-paid'))

    await waitFor(() => expect(undoCalled).toBe(true))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('shows an error toast and does not refresh when the undo fails', async () => {
    toastErrorMock.mockClear()
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/mark-paid/undo') && init?.method === 'POST') {
        return Promise.resolve({ ok: false, json: () => Promise.resolve({}) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [], totalSaved: 0 }) })
    }))
    const { onChanged } = renderPaid()

    fireEvent.click(screen.getByTestId('insurance-undo-mark-paid'))

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('offers no undo control when the member is not settled this year', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [], totalSaved: 0 }) })))
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    expect(screen.queryByTestId('insurance-undo-mark-paid')).not.toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — paid-for-the-year state (issue #227)', () => {
  afterEach(() => vi.useRealTimers())

  // After mark-paid the backend sets last_payment_date to today, advances the
  // due date a year, and resets savings — so status recomputes to on_track.
  const paidIns: InsuranceData = {
    ...ins,
    status: 'on_track',
    amountSaved: 0,
    savingsProgressPercentage: 0,
    nextPaymentDate: '2027-06-15',
    lastPaymentDate: '2026-05-28',
    paidPeriod: '2026-06-15',
  } as InsuranceData

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 4, 28))
  })

  it('shows a "Paid" status instead of the computed one, and names the period once', () => {
    render(<DesktopInsuranceDetail ins={paidIns} locale="en" onClose={vi.fn()} />)
    expect(screen.getByText('Paid')).toBeInTheDocument()
    expect(screen.getAllByText('Paid for 15/06/2026')).toHaveLength(1)
    // on_track now renders "Not due"; the paid badge replaces it.
    expect(screen.queryByText('Not due')).not.toBeInTheDocument()
  })

  it('confirms the period settled, apart from the day it was paid', () => {
    render(<DesktopInsuranceDetail ins={paidIns} locale="en" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-paid-period')).toHaveTextContent('Paid for 15/06/2026')
    expect(screen.getByText('Paid on 28/05/2026')).toBeInTheDocument()
  })

  it('shows the next cycle\'s reserve apart from the premium just paid', () => {
    render(<DesktopInsuranceDetail ins={paidIns} locale="en" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-next-cycle')).toHaveTextContent(/Reserve for 15\/06\/2027: .*₫ to go/)
  })

  it('hides the "Mark as paid" status CTA once paid this year', () => {
    render(<DesktopInsuranceDetail ins={paidIns} locale="en" onClose={vi.fn()} />)
    expect(screen.queryByTestId('insurance-cta-status')).not.toBeInTheDocument()
  })

  // Due 15/04/2027 and paid on 26/12/2026: it read "paid 2026, reserve for 2027".
  it('names the period, not the year of the payment, when paid early', () => {
    vi.setSystemTime(new Date(2026, 11, 26))
    render(<DesktopInsuranceDetail ins={{ ...paidIns, lastPaymentDate: '2026-12-26', paidPeriod: '2027-04-15', nextPaymentDate: '2028-04-15', dueDate: '2028-04-15' }} locale="vi" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-paid-period')).toHaveTextContent('Đã đóng kỳ 15/04/2027')
    expect(screen.getByTestId('insurance-heading')).toHaveTextContent('Hạn đóng 15/04/2028')
    expect(screen.getByTestId('insurance-next-cycle')).toHaveTextContent('Dự phòng cho kỳ 15/04/2028')
    expect(screen.getByTestId('insurance-undo-mark-paid')).toBeInTheDocument()
    // The next one can still be paid early, and says which it is.
    fireEvent.click(screen.getByTestId('insurance-cta-early'))
    expect(screen.getByTestId('settle-period')).toHaveTextContent('15/04/2028')
    expect(screen.getByTestId('settle-next')).toHaveTextContent('15/04/2029')
  })

  it('warns again once the next premium is near, though this year already saw one paid', () => {
    render(<DesktopInsuranceDetail ins={{ ...paidIns, status: 'upcoming', lastPaymentDate: '2026-01-02' }} locale="vi" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-heading')).toHaveTextContent('Sắp đến hạn')
    expect(screen.getByTestId('insurance-cta-status')).toBeInTheDocument()
  })

  it('does NOT show the paid state when the last payment was a previous year', () => {
    const stale: InsuranceData = { ...paidIns, lastPaymentDate: '2025-05-28', paidPeriod: '2025-05-28' } as InsuranceData
    render(<DesktopInsuranceDetail ins={stale} locale="en" onClose={vi.fn()} />)
    expect(screen.queryByText(/Paid for/)).not.toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — settle via the payment modal', () => {
  // The status CTA opens the editable payment modal (like the design). The
  // overdue case must reach a modal that, on confirm, settles via mark-paid.
  it('opens the payment modal in settle mode when the overdue CTA is clicked', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [], totalSaved: 0 }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    const overdue = { ...ins, status: 'overdue' } as InsuranceData

    render(<DesktopInsuranceDetail ins={overdue} locale="en" onClose={vi.fn()} onChanged={vi.fn()} />)

    // Clicking the CTA opens the modal in settle mode (it does NOT settle on its own).
    fireEvent.click(screen.getByTestId('insurance-cta-status'))
    expect(screen.getByTestId('log-payment-modal')).toBeInTheDocument()
    expect(screen.getByText(/transferred the premium to the insurer/i)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/mark-paid'),
      expect.anything()
    )
  })

  it('tells the modal what has been recorded (#907)', async () => {
    render(<DesktopInsuranceDetail ins={{ ...ins, status: 'overdue' }} locale="en" onClose={vi.fn()} />)
    await screen.findByTestId('insurance-history-total')
    fireEvent.click(screen.getByTestId('insurance-cta-status'))
    expect(screen.getByTestId('insurance-carryover')).toHaveTextContent(/Reserve counted for this cycle2\.500\.000\s?₫/)
  })

  it('settles via mark-paid when the modal is confirmed', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/savings')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ entries: [], totalSaved: 0 }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    const overdue = { ...ins, status: 'overdue' } as InsuranceData

    render(<DesktopInsuranceDetail ins={overdue} locale="en" onClose={vi.fn()} onChanged={onChanged} />)

    fireEvent.click(screen.getByTestId('insurance-cta-status'))
    // Settle mode has no amount — confirm directly.
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }))

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/insurance-members/ins-1/mark-paid'),
        expect.objectContaining({ method: 'POST' })
      )
    )
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })
})

// The detail view (desktop panel and the mobile full-screen sheet, which reuses
// it) is where the user reads a member's numbers — show them in full, never the
// lossy compact "12.0M ₫" used by the dense list rows.
describe('DesktopInsuranceDetail — full amounts', () => {
  it('shows the annual premium, saved and monthly amounts in full', () => {
    const m = { ...ins, annualPremium: 12_345_678, amountSaved: 2_512_345 }
    render(<DesktopInsuranceDetail ins={m} locale="vi" onClose={vi.fn()} />)
    const kpis = screen.getByTestId('insurance-kpis')
    expect(kpis).toHaveTextContent(/12\.345\.678\s?₫/)
    expect(kpis).toHaveTextContent(/2\.512\.345\s?₫/)
    expect(kpis).toHaveTextContent(/1\.028\.807\s?₫/) // 12,345,678 / 12, rounded
    expect(kpis).not.toHaveTextContent(/triệu|nghìn|[MK]\s₫/)
  })

  it('shows the monthly contribution in full while editing', () => {
    const m = { ...ins, annualPremium: 12_345_678 }
    render(<DesktopInsuranceDetail ins={m} locale="vi" onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('insurance-edit-btn'))
    expect(screen.getByText(/1\.028\.807\s?₫ \/ tháng/)).toBeInTheDocument()
    expect(screen.queryByText(/(triệu|nghìn|M)\s₫ \/ tháng/)).not.toBeInTheDocument()
  })
})

// The due date used to appear only inside the edit form. The detail view (and
// the mobile sheet that reuses it) shows it read-only, red once missed, and from
// the same dueDate the status is judged against.
describe('DesktopInsuranceDetail — due date', () => {
  it('shows the due date in Vietnamese without opening the edit form', () => {
    render(<DesktopInsuranceDetail ins={{ ...ins, dueDate: '2027-01-05' }} locale="vi" onClose={vi.fn()} />)
    const el = screen.getByTestId('insurance-due-date')
    expect(el).toHaveTextContent('Hạn đóng 05/01/2027')
    expect(el).toHaveStyle({ color: 'var(--c-muted)' })
  })

  it('paints a missed due date red, in English', () => {
    render(<DesktopInsuranceDetail ins={{ ...ins, status: 'overdue', dueDate: '2026-12-01' }} locale="en" onClose={vi.fn()} />)
    const el = screen.getByTestId('insurance-due-date')
    expect(el).toHaveTextContent('Due 01/12/2026')
    expect(el).toHaveStyle({ color: 'var(--c-neg)' })
  })

  it('falls back to the stored payment date for a cached payload without dueDate', () => {
    render(<DesktopInsuranceDetail ins={ins} locale="vi" onClose={vi.fn()} />)
    expect(screen.getByTestId('insurance-due-date')).toHaveTextContent('Hạn đóng 01/08/2026')
  })

  it('shows no due line when there is no date at all', () => {
    render(<DesktopInsuranceDetail ins={{ ...ins, nextPaymentDate: null, dueDate: null }} locale="vi" onClose={vi.fn()} />)
    expect(screen.queryByTestId('insurance-due-date')).not.toBeInTheDocument()
  })
})

describe('DesktopInsuranceDetail — planned months to confirm, and earlier cycles', () => {
  const posted: unknown[] = []
  let refuse = false
  const answer = {
    entries: [{ id: 's1', amount: 500_000, date: '2026-03-15' }],
    past: [{ id: 'old1', amount: 900_000, date: '2025-11-02' }],
    payments: [{ date: '2026-01-10', period: '2026-02-01' }, { date: '2025-01-08', period: '2025-02-01' }],
    pending: [
      { month: '2026-03', amount: 500_000, closed: false },
      { month: '2026-02', amount: 1_000_000, closed: false },
      { month: '2025-10', amount: 800_000, closed: true },
    ],
  }
  beforeEach(() => {
    posted.length = 0
    refuse = false
    toastErrorMock.mockClear()
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return { ok: true, json: async () => answer }
      posted.push(JSON.parse(String(init.body)))
      return { ok: !refuse, json: async () => ({}) }
    }))
  })

  it('confirm-planned-month: shows it as unconfirmed, outside the total, and records it on one press', async () => {
    const onChanged = vi.fn()
    render(<DesktopInsuranceDetail ins={ins} locale="vi" onClose={vi.fn()} onChanged={onChanged} />)
    const february = await screen.findByTestId('insurance-pending-2026-02')
    expect(february).toHaveTextContent('Tháng 2/2026')
    expect(february).toHaveTextContent('Chưa xác nhận')
    expect(screen.getByTestId('insurance-history-total')).toHaveTextContent(/500\.000\s?₫/)

    fireEvent.click(within(february).getByRole('button', { name: 'Xác nhận Tháng 2/2026' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(posted).toEqual([{ insurance_member_id: 'ins-1', amount_saved_vnd: 1_000_000, saved_date: '2026-02-01' }])
  })

  it('confirms every open month at once, not the closed ones', async () => {
    render(<DesktopInsuranceDetail ins={ins} locale="en" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm all 2 months' }))
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(posted).toEqual([expect.objectContaining({ saved_date: '2026-03-01' }), expect.objectContaining({ saved_date: '2026-02-01' })])
  })

  it('says so when it could not be recorded', async () => {
    refuse = true
    render(<DesktopInsuranceDetail ins={ins} locale="vi" onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận Tháng 2/2026' }))
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith('Chưa ghi nhận được, vui lòng thử lại'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Xác nhận Tháng 2/2026' })).toBeEnabled())
  })

  it('past-cycle-history: folds earlier cycles away from the open one', async () => {
    render(<DesktopInsuranceDetail ins={{ ...ins, lastPaymentDate: '2025-12-20' }} locale="vi" onClose={vi.fn()} />)
    const past = await screen.findByTestId('insurance-past-cycles')
    expect(past).not.toHaveAttribute('open')
    expect(past).toHaveTextContent('Khoản để dành của các kỳ đã đóng')
    // The premiums paid are listed apart from the money set aside for them.
    const paid = screen.getByTestId('insurance-premium-payments')
    expect(paid).toHaveTextContent('Kỳ 01/02/2026Đóng ngày 10/01/2026')
    expect(paid).toHaveTextContent('Kỳ 01/02/2025Đóng ngày 08/01/2025')
    expect(within(screen.getByTestId('insurance-payment-history')).queryByText(/Đóng ngày/)).toBeNull()
    expect(past).toHaveTextContent('Lần đóng gần nhất: 20/12/2025')
    expect(past).toHaveTextContent(/900\.000\s?₫/)
    expect(within(past).getByTestId('insurance-pending-2025-10')).toBeInTheDocument()
    // A month confirmed here by mistake can be taken back.
    fireEvent.click(within(past).getByTestId('insurance-delete-savings-old1'))
    expect(screen.getByTestId('insurance-delete-savings-confirm')).toBeInTheDocument()
    expect(screen.getByTestId('insurance-history-total')).not.toHaveTextContent('900')
  })
})

// The panel is a 300px column on desktop, so nothing may squeeze its neighbour.
describe('DesktopInsuranceDetail — fits the narrow desktop column', () => {
  it('gives the status its own line, not a slice of the name', () => {
    render(<DesktopInsuranceDetail ins={{ ...ins, status: 'on_track' }} locale="vi" onClose={vi.fn()} />)
    const heading = screen.getByTestId('insurance-heading')
    expect(within(heading).getByText('John Doe')).toBeInTheDocument()
    expect(within(heading).getByText('Chưa đến hạn')).toBeInTheDocument()
  })

  it("moves a planned month's amount to a new line instead of breaking its label", async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ entries: [], pending: [{ month: '2026-12', amount: 12_650_000, closed: false }] }),
    })))
    render(<DesktopInsuranceDetail ins={ins} locale="vi" onClose={vi.fn()} />)
    const title = await screen.findByText('Tháng 12/2026')
    const label = title.parentElement!
    expect(label).toHaveStyle({ whiteSpace: 'nowrap' })
    expect(within(label).getByText('Chưa xác nhận')).toBeInTheDocument()
    expect(label.parentElement).toHaveStyle({ flexWrap: 'wrap' })
    expect(within(label.parentElement!).getByText(/12\.650\.000/)).toBeInTheDocument()
  })

  it('wraps the relationship choices instead of pushing the edit form out of its card', () => {
    render(<DesktopInsuranceDetail ins={ins} locale="vi" onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('insurance-edit-btn'))
    const choice = screen.getByRole('button', { name: 'Bản thân' })
    expect(choice).toHaveStyle({ whiteSpace: 'nowrap' })
    expect(choice.parentElement).toHaveStyle({ flexWrap: 'wrap' })
    expect(within(choice.parentElement!).getAllByRole('button')).toHaveLength(5)
  })
})
