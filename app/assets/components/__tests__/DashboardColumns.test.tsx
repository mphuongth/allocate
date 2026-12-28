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
    expect(screen.getByTestId('dashboard-body').firstElementChild).toHaveClass('flex-col', 'xl:flex-row')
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

  // jsdom lays nothing out: the sizes are given, and where the panel then stands is
  // what the browser would make of the two sticky edges and the starting point.
  function sized(railHeight: number, pageHeight = 3000) {
    setWide(true)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(pageHeight)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(railHeight)
    const px = (rail: HTMLElement, name: string) => parseFloat(rail.style.getPropertyValue(name) || '0')
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      const y = screen.getByTestId('dashboard-body').scrollTop
      return Math.max(y + px(this, '--rail-over'), Math.min(y, parseFloat((this.previousElementSibling as HTMLElement).style.height || '0')))
    })
    const view = render(<DashboardColumns main={<p>goals</p>} rail={<p>net worth</p>} revealKey={null} />)
    const body = screen.getByTestId('dashboard-body')
    const scroll = (y: number) => { body.scrollTop = y; fireEvent.scroll(body) }
    return { ...view, body, scroll, rail: screen.getByTestId('dashboard-rail') }
  }

  it('has one scroll and no other, and a panel that fits just stays', () => {
    const { body, rail } = sized(500)
    expect(body).toHaveClass('overflow-y-auto')
    for (const el of [rail, ...rail.querySelectorAll('*'), screen.getByText('goals').parentElement!]) expect(String(el.className)).not.toMatch(/overflow/)
    expect(rail.style.getPropertyValue('--rail-over')).toBe('0px')
    expect(screen.queryByTestId('rail-more')).toBeNull()
  })

  it('moves a tall panel with the page to its end, and back from there', () => {
    const { scroll, rail } = sized(1000)
    expect(rail.style.getPropertyValue('--rail-over')).toBe('-400px')
    expect(screen.getByTestId('rail-more')).toBeInTheDocument()
    scroll(300)
    expect(rail.offsetTop).toBe(0)
    scroll(1500)
    expect(rail.offsetTop).toBe(1100)
    expect(screen.queryByTestId('rail-more')).toBeNull()
    // Back up: it does not wait for the top of the page to show its own beginning.
    scroll(1450)
    expect(rail.offsetTop).toBe(1050)
    scroll(1200)
    expect(rail.offsetTop).toBe(1050)
    scroll(1000)
    expect(rail.offsetTop).toBe(1000)
  })

  it('shows what was opened from its beginning, going up when there is no room below', () => {
    const { rerender, body, scroll, rail } = sized(1000)
    scroll(1500)
    rerender(<DashboardColumns main={null} rail={<p>goal</p>} revealKey="goal-1" />)
    expect([body.scrollTop, rail.offsetTop]).toEqual([1500, 1500])
    scroll(2400)
    rerender(<DashboardColumns main={null} rail={<p>goal</p>} revealKey="goal-2" />)
    expect([body.scrollTop, rail.offsetTop]).toEqual([2000, 2000])
  })

  it('the button moves the page', () => {
    const { body } = sized(1000)
    body.scrollBy = vi.fn() as never
    fireEvent.click(screen.getByRole('button', { name: /Xem thêm/ }))
    expect(body.scrollBy).toHaveBeenCalledWith({ top: 480, behavior: 'smooth' })
  })
})
