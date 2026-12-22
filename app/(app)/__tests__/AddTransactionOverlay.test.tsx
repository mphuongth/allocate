import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AddTransactionOverlay from '../AddTransactionOverlay'

vi.mock('@/components/navigation/NavigationContext', () => ({
  useNavigation: () => ({ addTransactionOpen: true, closeAddTransaction: vi.fn() }),
}))
vi.mock('@/app/assets/components/AddTransactionSheet', () => ({
  default: ({ onSaved }: { onSaved?: () => void }) => <button onClick={() => onSaved?.()}>save</button>,
}))

// The bottom tabs' "+" opens this sheet on every page, the Plan page included.
describe('AddTransactionOverlay', () => {
  it('drops the cached Overview snapshot after a save (#814)', async () => {
    localStorage.setItem('dashboardOverviewCache_test', '{}')
    render(<AddTransactionOverlay />)
    expect(localStorage.getItem('dashboardOverviewCache_test')).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(localStorage.getItem('dashboardOverviewCache_test')).toBeNull()
  })
})
