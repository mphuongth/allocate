import { describe, it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('next-intl', () => ({ useLocale: () => 'vi' }))
import DashboardColumns from '../DashboardColumns'

// Reported from an iPad in portrait (~820px) with the sidebar open: 220px of
// sidebar and a fixed 300px right column left the dashboard's goals ~250px —
// less than a goal card's 280px minimum, so the cards were clipped. Below
// Tailwind's xl (1280px) the right column stacks ON TOP of the main one (it is
// the net-worth overview, and where a clicked goal's detail opens); from xl up
// it sits beside it as before. jsdom has no layout, so this pins the classes and
// that no inline width overrides them.

function setWide(wide: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: wide && q.includes('80rem'), media: q, addEventListener() {}, removeEventListener() {} }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('DashboardColumns', () => {
  it('stacks the right column first below xl and beside the main one from xl up', () => {
    setWide(false)
    render(<DashboardColumns main={<p>goals</p>} rail={<p>net worth</p>} revealKey={null} />)
    expect(screen.getByTestId('dashboard-body')).toHaveClass('flex-col', 'xl:flex-row')
    const rail = screen.getByTestId('dashboard-rail-frame')
    expect(rail).toHaveClass('order-first', 'xl:order-none', 'w-full', 'xl:w-[clamp(360px,30vw,440px)]')
    expect(rail.style.width).toBe('')
    expect(screen.getByText('goals')).toBeInTheDocument()
    expect(screen.getByText('net worth')).toBeInTheDocument()
  })

  it('brings a newly opened detail into view when the columns are stacked', () => {
    setWide(false)
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    const { rerender } = render(<DashboardColumns main={null} rail={null} revealKey={null} />)
    expect(spy).not.toHaveBeenCalled()
    rerender(<DashboardColumns main={null} rail={<p>goal detail</p>} revealKey="goal-1" />)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('leaves the scroll alone side by side — the detail is already in view', () => {
    setWide(true)
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    const { rerender } = render(<DashboardColumns main={null} rail={null} revealKey={null} />)
    rerender(<DashboardColumns main={null} rail={<p>goal detail</p>} revealKey="goal-1" />)
    expect(spy).not.toHaveBeenCalled()
  })

  it('has one page scroll; the panel scrolls only when it is taller than the screen, and says so', () => {
    setWide(true)
    let content = 500
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => content)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
    const { unmount } = render(<DashboardColumns main={<p>goals</p>} rail={<p>net worth</p>} revealKey={null} />)
    expect(screen.getByTestId('dashboard-body')).toHaveClass('overflow-y-auto')
    expect(screen.getByTestId('dashboard-body')).not.toHaveClass('xl:overflow-hidden')
    expect(screen.getByText('goals').parentElement!.className).not.toMatch(/overflow/)
    expect(screen.getByTestId('dashboard-rail')).not.toHaveAttribute('tabindex')
    expect(screen.queryByTestId('rail-more')).toBeNull()
    unmount()

    content = 1200
    const { rerender } = render(<DashboardColumns main={null} rail={<p>net worth</p>} revealKey={null} />)
    const rail = screen.getByTestId('dashboard-rail')
    expect(rail).toHaveAttribute('tabindex', '0')
    expect(rail).toHaveAccessibleName('Bảng tài sản')
    expect(screen.getByTestId('rail-more')).toBeInTheDocument()
    rail.scrollTop = 600
    fireEvent.scroll(rail)
    expect(screen.queryByTestId('rail-more')).toBeNull()
    // The next thing opened starts at its top.
    rerender(<DashboardColumns main={null} rail={<p>goal</p>} revealKey="goal-1" />)
    expect(rail.scrollTop).toBe(0)
  })
})
