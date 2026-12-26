import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MaturityResolveSheet } from '../MaturityResolveSheet'
import type { InvRow } from '../goalDetailShared'

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) }))) })
afterEach(() => { vi.unstubAllGlobals() })

describe('MaturityResolveSheet on a phone', () => {
  it('keeps the title and a way out on screen however far the form is scrolled', async () => {
    const onClose = vi.fn()
    const inv = { id: 'tx-1', assetType: 'bank', type: 'Bank', name: 'VCB', amount: 1_000_000, value: 1_050_000, interestRate: 5, investmentDate: '2025-01-01', expiryDate: '2026-01-01' } as unknown as InvRow
    render(<MaturityResolveSheet open inv={inv} isVi onClose={onClose} onRenewed={() => {}} onWithdraw={() => {}} />)
    const header = screen.getByTestId('maturity-sheet-header')
    expect(header).toHaveStyle({ position: 'sticky' })
    expect(within(header).getByText('Xử lý đáo hạn')).toBeInTheDocument()
    await userEvent.click(within(header).getByRole('button', { name: 'Đóng' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
