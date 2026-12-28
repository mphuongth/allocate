'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocale } from 'next-intl'

// The desktop dashboard's two columns: goals and the rest on the left, the
// net-worth panel — or the detail of a clicked goal / insurance — on the right.
//
// The page has one scroll and one scrollbar, wherever the pointer is. From xl (1280px)
// up the columns sit side by side and the right one stays in view. Taller than the
// screen, it moves along with the page until its end shows, stays there, and moves
// back the same way on the way up: both its sticky edges reach as far past the screen
// as it is too tall, and each turn starts from where it then stands.
// Below that — an iPad in portrait with the sidebar open left the goals ~250px beside
// a fixed right column, less than one goal card — the right column stacks ON TOP.
// Layout lives in classes: an inline style would beat the breakpoint.
//
// Stacked, a detail opened by clicking a goal further down would appear above
// the fold, so the body brings it into view. Side by side it is already there.
const XL = '(min-width: 80rem)'

export default function DashboardColumns({ main, rail, revealKey }: {
  main: ReactNode
  rail: ReactNode
  /** The opened detail's id; a change brings the rail into view when stacked. */
  revealKey: string | null
}) {
  const isVi = useLocale() === 'vi'
  const bodyRef = useRef<HTMLDivElement>(null)
  const startRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)

  useEffect(() => {
    const body = bodyRef.current
    const rail = railRef.current
    if (!body || !rail) return
    let last = body.scrollTop
    let down = true
    const place = (at: number) => { if (startRef.current) startRef.current.style.height = `${Math.max(0, Math.min(at, body.scrollHeight - rail.offsetHeight))}px` }
    const settle = () => setMore(rail.offsetTop + rail.offsetHeight > body.scrollTop + body.clientHeight + 24)
    const onScroll = () => {
      const goesDown = body.scrollTop > last
      if (body.scrollTop !== last && goesDown !== down) { place(rail.offsetTop); down = goesDown }
      last = body.scrollTop
      settle()
    }
    const measure = () => {
      rail.style.setProperty('--rail-over', `${Math.min(0, body.clientHeight - rail.offsetHeight)}px`)
      settle()
    }
    measure()
    body.addEventListener('scroll', onScroll, { passive: true })
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    sizes?.observe(body)
    sizes?.observe(rail)
    return () => { body.removeEventListener('scroll', onScroll); sizes?.disconnect() }
  }, [])

  const shown = useRef(revealKey)
  useEffect(() => {
    if (shown.current === revealKey) return
    shown.current = revealKey
    const body = bodyRef.current
    const rail = railRef.current
    const start = startRef.current
    if (!body || !rail || !start) return
    if (typeof window.matchMedia !== 'function' || !window.matchMedia(XL).matches) {
      if (revealKey != null) rail.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
      return
    }
    // What was opened starts at its beginning, not where the last one was left. Near the
    // page's end there may be no room for all of it below: the page then goes up to it.
    start.style.height = '0px'
    const at = Math.max(0, Math.min(body.scrollTop, body.scrollHeight - rail.offsetHeight))
    start.style.height = `${at}px`
    if (at < body.scrollTop) body.scrollTop = at
  }, [revealKey])

  return (
    <div ref={bodyRef} data-testid="dashboard-body" className="relative overflow-y-auto" style={{ flex: 1, minHeight: 0 }}>
      <div className="flex flex-col xl:flex-row min-h-full">
        <div className="xl:flex-1" style={{ minWidth: 0, padding: '20px 20px 40px 28px' }}>
          {main}
        </div>
        {/* Match the Plan page's right panel side by side: content ~flush to the
            divider (issue #230). Stacked: the page's own side padding. */}
        <div data-testid="dashboard-rail-frame" className="order-first w-full xl:order-none xl:w-[clamp(360px,30vw,440px)] xl:shrink-0 xl:border-l" style={{ borderColor: 'var(--c-line)' }}>
          {/* Where the panel starts from. A box above it, not its own margin: a sticky
              element cannot move up into that. */}
          <div aria-hidden ref={startRef} className="hidden xl:block" />
          <div ref={railRef} className="xl:sticky xl:top-[var(--rail-over,0px)] xl:bottom-[var(--rail-over,0px)]" data-testid="dashboard-rail">
            <div className="pt-5 pr-5 pl-7 xl:pb-10 xl:pl-1">{rail}</div>
            {more && (
              <div data-testid="rail-more" className="hidden xl:flex" style={{ position: 'sticky', bottom: 0, height: 56, marginTop: -56, alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 8, pointerEvents: 'none', background: 'linear-gradient(to bottom, transparent, var(--c-canvas) 75%)' }}>
                <button type="button" tabIndex={-1} onClick={() => bodyRef.current?.scrollBy({ top: bodyRef.current.clientHeight * 0.8, behavior: 'smooth' })} className="cn-btn" style={{ pointerEvents: 'auto', minHeight: 28, padding: '2px 12px', fontSize: 12, gap: 4 }}>
                  <ChevronDown size={14} aria-hidden /> {isVi ? 'Xem thêm' : 'More below'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
