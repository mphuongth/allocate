import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import FundSearch, { searchFunds } from '../FundSearch'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'vi' }))

const FUNDS = [
  { code: 'DCDS', nav: 100_000, name: 'Quỹ Đầu tư Chứng khoán Năng động' },
  { code: 'VCBF-BCF', nav: 40_000, name: 'Quỹ Cổ phiếu Hàng đầu' },
  { code: 'TCBF', nav: 20_000 },
]

describe('searchFunds', () => {
  it.each([
    ['dcds', ['DCDS']],
    ['vcbfbcf', ['VCBF-BCF']],
    ['co phieu', ['VCBF-BCF']],
    ['chung khoan', ['DCDS']],
    ['đầu tư', ['DCDS']],
    ['zzz', []],
    ['  ', []],
  ])('%s', (query, codes) => {
    expect(searchFunds(FUNDS, query).map((f) => f.code)).toEqual(codes)
  })
})

describe('FundSearch', () => {
  it('hands over the chosen fund with its price and name', () => {
    const onPick = vi.fn()
    render(<FundSearch funds={FUNDS} onPick={onPick} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'co phieu' } })
    fireEvent.click(screen.getByRole('button', { name: /VCBF-BCF/ }))
    expect(onPick).toHaveBeenCalledWith(FUNDS[1])
  })

  it('says so when nothing matches', () => {
    render(<FundSearch funds={FUNDS} onPick={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(screen.getByText('searchSupportedNone')).toBeInTheDocument()
  })
})
