import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import FundAddedNext from '../FundAddedNext'
import type { Fund } from '../useFundsData'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }))
vi.mock('@/app/assets/components/AddTransactionSheet', () => ({
  default: ({ prefill }: { prefill: { asset_type: string; fund_id: string } }) => <p>form {prefill.asset_type} {prefill.fund_id}</p>,
}))

const fund = { id: 'f1', code: 'ABC', name: 'Fund' } as Fund
beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })) })

describe('FundAddedNext', () => {
  it('opens the purchase form with the fund just added', () => {
    render(<FundAddedNext fund={fund} onDone={vi.fn()} />)
    fireEvent.click(screen.getByText('addedRecord'))
    expect(screen.getByText('form fund f1')).toBeInTheDocument()
  })

  it('"Later" records nothing', () => {
    const onDone = vi.fn()
    render(<FundAddedNext fund={fund} onDone={onDone} />)
    fireEvent.click(screen.getByText('addedLater'))
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/^form/)).not.toBeInTheDocument()
  })
})
