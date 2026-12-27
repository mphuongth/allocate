import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ProfitSummary from '../ProfitSummary'

const profit = { contributed: 1_548_137_956, withdrawn: 710_150_210, costHeld: 854_500_695, realized: 16_512_949, unrealized: -8_374_653, total: 8_138_296, percentage: 0.5257 }
const show = (over: Partial<typeof profit> = {}, isVi = true) => {
  const p = { ...profit, ...over }
  return render(<ProfitSummary profit={p} total={p.total} percentage={p.percentage} isVi={isVi} amount={(v) => `${v >= 0 ? '+' : ''}${v}`} />)
}

describe('ProfitSummary', () => {
  it('tells what is held now apart from everything since the start', () => {
    show()
    expect(screen.getByTestId('profit-held')).toHaveTextContent('Lãi/lỗ đang giữ: -8374653')
    expect(screen.getByText('-8374653')).toHaveStyle({ color: 'var(--c-neg)' })
    expect(screen.getByTestId('profit-lifetime')).toHaveTextContent('Lãi/lỗ từ trước đến nay: +8138296 (+0,53%)')
    expect(screen.getByText('+8138296 (+0,53%)')).toHaveStyle({ color: 'var(--c-pos)' })
  })

  it('says it in English too', () => {
    show({}, false)
    expect(screen.getByTestId('profit-held')).toHaveTextContent('Gain/loss on what is held: -8374653')
    expect(screen.getByTestId('profit-lifetime')).toHaveTextContent('Gain/loss since the start: +8138296 (+0.53%)')
  })

  it('gives one figure while nothing sold has made or lost anything: they are the same', () => {
    show({ realized: 0.4, total: -8_374_653, percentage: -0.98 })
    expect(screen.queryByTestId('profit-held')).not.toBeInTheDocument()
    expect(screen.getByTestId('profit-lifetime')).toHaveTextContent('Lãi/lỗ từ trước đến nay: -8374653 (-0,98%)')
  })

  it('keeps nothing held any more neutral, without a sign', () => {
    show({ unrealized: 0, total: 16_512_949 })
    expect(screen.getByTestId('profit-held')).toHaveTextContent('Lãi/lỗ đang giữ: 0')
    expect(screen.getByText('0 ₫')).toHaveStyle({ color: 'var(--c-muted)' })
  })

  it('names a figure cached before sales were counted for what it is: only what was held', () => {
    render(<ProfitSummary total={-5} percentage={-1} isVi amount={(v) => String(v)} />)
    expect(screen.getByTestId('profit-held')).toHaveTextContent('Lãi/lỗ đang giữ: -5 (-1,00%)')
    expect(screen.queryByTestId('profit-lifetime')).not.toBeInTheDocument()
  })
})
