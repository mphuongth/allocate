import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useMainScroll } from '../useMainScroll'

function Main({ path }: { path: string }) {
  return <main ref={useMainScroll(path)} data-testid="main" />
}
const go = (path: string) => window.history.pushState(null, '', path)
const scrollTo = (y: number) => { const m = screen.getByTestId('main'); m.scrollTop = y; fireEvent.scroll(m) }
const at = () => screen.getByTestId('main').scrollTop

describe('useMainScroll', () => {
  afterEach(() => { vi.useRealTimers(); go('/') })

  it('opens a new screen at its top, and Back returns to where it was left', () => {
    go('/dashboard')
    const { rerender } = render(<Main path="/dashboard" />)
    scrollTo(400)
    go('/planning'); rerender(<Main path="/planning" />)
    expect(at()).toBe(0)
    scrollTo(90)

    go('/dashboard') // where Back lands
    fireEvent.popState(window)
    rerender(<Main path="/dashboard" />)
    expect(at()).toBe(400)

    // A link, not Back: the top again, although a position is remembered.
    go('/planning'); rerender(<Main path="/planning" />)
    expect(at()).toBe(0)
  })

  it('leaves the position alone when Back only closes a dialog', () => {
    go('/dashboard')
    const { rerender } = render(<Main path="/dashboard" />)
    scrollTo(400)
    fireEvent.popState(window)
    rerender(<Main path="/dashboard" />)
    expect(at()).toBe(400)
    go('/planning'); rerender(<Main path="/planning" />)
    expect(at()).toBe(0)
  })

  it('waits for the page to grow past its skeleton', () => {
    vi.useFakeTimers()
    go('/dashboard')
    const { rerender } = render(<Main path="/dashboard" />)
    scrollTo(400)
    go('/planning'); rerender(<Main path="/planning" />)
    let max = 100, top = 0
    Object.defineProperty(screen.getByTestId('main'), 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = Math.min(v, max) } })
    go('/dashboard'); fireEvent.popState(window); rerender(<Main path="/dashboard" />)
    expect(top).toBe(100)
    max = 2000
    act(() => { vi.advanceTimersByTime(150) })
    expect(top).toBe(400)
  })
})
