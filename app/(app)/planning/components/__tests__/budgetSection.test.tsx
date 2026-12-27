import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Wallet } from 'lucide-react'
import { BudgetSection } from '../planningCards'

vi.mock('next-intl', () => ({ useLocale: () => 'vi' }))

describe('BudgetSection', () => {
  // The chevron is a bare 16px icon with no padding; its tap area must still be
  // 44px, without pushing the header taller (#766).
  it('gives the collapse chevron a 44px hit area', () => {
    render(<BudgetSection icon={Wallet} iconColor="red" title="Chi phí" total={1000}>body</BudgetSection>)
    expect(screen.getByRole('button', { name: 'Thu gọn hoặc mở rộng' })).toHaveClass('hit-44')
  })

  it('still collapses from the chevron', async () => {
    render(<BudgetSection icon={Wallet} iconColor="red" title="Chi phí" total={1000}>body</BudgetSection>)
    expect(screen.getByText('body')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Thu gọn hoặc mở rộng' }))
    expect(screen.queryByText('body')).toBeNull()
  })
})
