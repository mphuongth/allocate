import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AddInsuranceMemberModal from '../AddInsuranceMemberModal'

describe('AddInsuranceMemberModal — responsive presentation', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <AddInsuranceMemberModal open={false} onClose={vi.fn()} locale="en" />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('presents as a centered modal on desktop', () => {
    render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="en" desktop />)
    const overlay = screen.getByTestId('add-insurance-modal')
    expect(overlay).toHaveStyle({ alignItems: 'center' })
    expect(screen.queryByTestId('add-insurance-sheet-handle')).not.toBeInTheDocument()
  })

  it('presents as a bottom sheet on mobile (desktop falsy)', () => {
    render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="en" />)
    const overlay = screen.getByTestId('add-insurance-modal')
    expect(overlay).toHaveStyle({ alignItems: 'flex-end' })
    // bottom sheets carry a drag handle
    expect(screen.getByTestId('add-insurance-sheet-handle')).toBeInTheDocument()
  })

  it('shows the form fields in both presentations', () => {
    render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="en" />)
    expect(screen.getByText('Add insurance member')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add member/i })).toBeInTheDocument()
  })

  it('labels the relationship picker and the payment-date field accurately (not "Coverage type"/"Start date")', () => {
    render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="en" />)
    // The picker holds relationships (Self/Spouse/Parent…), not coverage tiers.
    expect(screen.getByText('Relationship')).toBeInTheDocument()
    expect(screen.queryByText('Coverage type')).not.toBeInTheDocument()
    // The date is the annual premium due date, not a policy start date.
    expect(screen.getByText('Premium due date')).toBeInTheDocument()
    expect(screen.queryByText('Start date')).not.toBeInTheDocument()
  })

  it('offers the full relationship set including Parent and Other (no Husband/Wife)', () => {
    render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="en" />)
    for (const label of ['Self', 'Spouse', 'Child', 'Parent', 'Other']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Husband' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Wife' })).not.toBeInTheDocument()
  })
})

// The date is the premium's DUE date. A date that has already arrived may be a
// premium already paid (an existing policy) or a missed one: the form asks, so
// an existing policy isn't reported overdue and a missed one isn't hidden.
describe('AddInsuranceMemberModal — already-paid cycle', () => {
  afterEach(() => vi.unstubAllGlobals())

  function setup(date: string) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="vi" />)
    fireEvent.change(screen.getByPlaceholderText('VD. Linh Nguyễn'), { target: { value: 'Minh' } })
    fireEvent.change(screen.getByLabelText('Phí bảo hiểm năm (₫)'), { target: { value: '9000000' } })
    fireEvent.change(container.querySelector('input[type="date"]')!, { target: { value: date } })
    return fetchMock
  }
  const sentBody = (fetchMock: ReturnType<typeof vi.fn>) => JSON.parse(fetchMock.mock.calls[0][1].body)

  it('asks whether a past due date is already paid, unticked by default', () => {
    setup('2020-01-15')
    const box = screen.getByRole('checkbox', { name: 'Kỳ này đã đóng' })
    expect(box).not.toBeChecked()
  })

  it('does not ask for a future due date', () => {
    setup('2999-01-15')
    expect(screen.queryByRole('checkbox', { name: 'Kỳ này đã đóng' })).not.toBeInTheDocument()
  })

  it('sends already_paid when ticked', async () => {
    const fetchMock = setup('2020-01-15')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kỳ này đã đóng' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thành viên' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody(fetchMock)).toMatchObject({ payment_date: '2020-01-15', already_paid: true })
  })

  it('sends no already_paid when left unticked', async () => {
    const fetchMock = setup('2020-01-15')
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thành viên' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody(fetchMock).already_paid).toBeUndefined()
  })

  it('drops a tick once the date moves into the future', async () => {
    const fetchMock = setup('2020-01-15')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kỳ này đã đóng' }))
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2999-01-15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thành viên' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody(fetchMock).already_paid).toBeUndefined()
  })
})

// A made-up premium or due date would be planned for as if it were the policy's (brief 7, §9).
describe('AddInsuranceMemberModal — nothing is assumed', () => {
  it('starts without a premium or a due date, and cannot be saved until both are given', () => {
    const { container } = render(<AddInsuranceMemberModal open onClose={vi.fn()} locale="vi" />)
    const premium = screen.getByLabelText('Phí bảo hiểm năm (₫)')
    const due = container.querySelector<HTMLInputElement>('input[type="date"]')!
    const save = screen.getByRole('button', { name: 'Thêm thành viên' })
    expect(premium).toHaveValue('')
    expect(premium).toHaveAttribute('placeholder', 'VD. 12.000.000')
    expect(due).toHaveValue('')

    fireEvent.change(screen.getByPlaceholderText('VD. Linh Nguyễn'), { target: { value: 'Minh' } })
    fireEvent.change(premium, { target: { value: '9000000' } })
    expect(save).toBeDisabled()
    fireEvent.change(due, { target: { value: '2999-01-15' } })
    expect(save).toBeEnabled()
  })
})
