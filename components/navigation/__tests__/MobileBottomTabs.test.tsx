import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import MobileBottomTabs from '../MobileBottomTabs'
import { useMaturingDepositsCount } from '../useMaturingDepositsCount'

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }))
vi.mock('../useMaturingDepositsCount', () => ({ useMaturingDepositsCount: vi.fn() }))

const mockPathname = vi.mocked(usePathname)
const mockCount = vi.mocked(useMaturingDepositsCount)

function addButton() {
  return screen.queryByRole('button', { name: 'Add transaction' })
}

beforeEach(() => {
  mockPathname.mockReturnValue('/dashboard')
  mockCount.mockReturnValue(0)
})

describe('MobileBottomTabs — center add button (#FAB→tab-bar)', () => {
  // The add action moved off a floating FAB into a permanent center button in the
  // tab bar, so it can never cover the "Cần xử lý" card and is consistent everywhere.
  it.each(['/dashboard', '/planning', '/funds', '/settings', '/funds/abc-123'])(
    'renders the center add button on %s (present on every page)',
    (path) => {
      mockPathname.mockReturnValue(path)
      render(<MobileBottomTabs onAdd={() => {}} onTransactions={() => {}} />)
      expect(addButton()).toBeInTheDocument()
    },
  )

  it('keeps the add button in the middle of the screen, with equal room on both sides', () => {
    render(<MobileBottomTabs onAdd={() => {}} onTransactions={() => {}} />)
    expect(addButton()!.style.left).toBe('50%')
    const row = screen.getByTestId('nav-tab-row')
    const columns = row.style.gridTemplateColumns.split(' ')
    const gap = [...row.children].findIndex((c) => c.getAttribute('aria-hidden') === 'true')
    const width = (cols: string[]) => cols.reduce((sum, c) => sum + parseFloat(c), 0)
    expect(columns).toHaveLength(row.children.length)
    expect(width(columns.slice(0, gap))).toBe(width(columns.slice(gap + 1)))
  })

  // An iPhone's rounded corner cut the "t" off "Cài đặt". A screenshot is a full
  // rectangle, so it never showed there. jsdom has no layout: this pins the inset
  // and the lift; the widths were measured in a browser.
  it('keeps the outer labels away from the rounded corners of an iPhone', () => {
    render(<MobileBottomTabs onAdd={() => {}} onTransactions={() => {}} />)
    const row = screen.getByTestId('nav-tab-row')
    expect(row).toHaveClass('px-3')
    expect(row.closest('nav')).toHaveClass('tab-bar-lift')
    const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')
    expect(css).toMatch(/@media \(display-mode: standalone\) \{\s*@supports \(-webkit-touch-callout: none\) \{\s*:root \{ --tab-lift: 20px; \}/)
    expect(css).toMatch(/\.tab-bar-lift \{ padding-bottom: max\(env\(safe-area-inset-bottom, 0px\), var\(--tab-lift\)\); \}/)
  })

  it('shows the add button even while term deposits need a maturity decision', () => {
    mockPathname.mockReturnValue('/dashboard')
    mockCount.mockReturnValue(3)
    render(<MobileBottomTabs onAdd={() => {}} onTransactions={() => {}} />)
    expect(addButton()).toBeInTheDocument()
  })

  it('calls onAdd when the center button is tapped', () => {
    const onAdd = vi.fn()
    render(<MobileBottomTabs onAdd={onAdd} onTransactions={() => {}} />)
    fireEvent.click(addButton()!)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('still renders the four navigation tabs as links', () => {
    render(<MobileBottomTabs onAdd={() => {}} onTransactions={() => {}} />)
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(4)
  })

  it('still shows the maturity badge on the Overview tab when deposits are due', () => {
    mockCount.mockReturnValue(2)
    render(<MobileBottomTabs onAdd={() => {}} onTransactions={() => {}} />)
    expect(screen.getByTestId('nav-maturity-badge')).toHaveTextContent('2')
  })
})
