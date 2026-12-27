'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocale } from 'next-intl'

// The desktop dashboard's two columns: goals and the rest on the left, the
// net-worth panel — or the detail of a clicked goal / insurance — on the right.
//
// The page has one scroll, wherever the pointer is. From xl (1280px) up the columns
// sit side by side and the right one stays in view; only when it is taller than the
// screen does it scroll by itself, says so, and hands the wheel on at its end.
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
  const railRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const [scrolls, setScrolls] = useState(false)

  useEffect(() => {
    // What was opened starts at its beginning, not where the last one was left.
    if (railRef.current) railRef.current.scrollTop = 0
    if (revealKey == null) return
    const sideBySide = typeof window.matchMedia === 'function' && window.matchMedia(XL).matches
    if (sideBySide) return
    railRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [revealKey])

  useEffect(() => {
    const el = railRef.current
    if (!el) return
    const measure = () => {
      setScrolls(el.scrollHeight > el.clientHeight + 4)
      setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 24)
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    sizes?.observe(el)
    if (contentRef.current) sizes?.observe(contentRef.current)
    return () => { el.removeEventListener('scroll', measure); sizes?.disconnect() }
  }, [])

  return (
    <div data-testid="dashboard-body" className="flex flex-col xl:flex-row xl:items-start overflow-y-auto" style={{ flex: 1, minHeight: 0 }}>
      <div className="xl:flex-1" style={{ minWidth: 0, padding: '20px 20px 40px 28px' }}>
        {main}
      </div>
      {/* Match the Plan page's right panel side by side: content ~flush to the
          divider (issue #230). Stacked: the page's own side padding. */}
      <div
        className="order-first w-full xl:order-none xl:w-[clamp(360px,30vw,440px)] xl:shrink-0 xl:sticky xl:top-0 xl:h-full xl:border-l"
        style={{ borderColor: 'var(--c-line)' }}
        data-testid="dashboard-rail-frame"
      >
        <div
          ref={railRef}
          data-testid="dashboard-rail"
          // Reached with the keyboard only when there is something to scroll.
          {...(scrolls ? { tabIndex: 0, role: 'region', 'aria-label': isVi ? 'Bảng tài sản' : 'Asset panel' } : {})}
          className="pt-5 pr-5 pl-7 xl:h-full xl:overflow-y-auto xl:pl-1"
          style={{ scrollbarWidth: 'thin' }}
        >
          <div ref={contentRef} className="xl:pb-10">{rail}</div>
        </div>
        {more && (
          <div data-testid="rail-more" className="hidden xl:flex" style={{ position: 'absolute', left: 1, right: 14, bottom: 0, height: 56, alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 8, pointerEvents: 'none', background: 'linear-gradient(to bottom, transparent, var(--c-canvas) 75%)' }}>
            <button type="button" tabIndex={-1} onClick={() => railRef.current?.scrollBy({ top: railRef.current.clientHeight * 0.8, behavior: 'smooth' })} className="cn-btn" style={{ pointerEvents: 'auto', minHeight: 28, padding: '2px 12px', fontSize: 12, gap: 4 }}>
              <ChevronDown size={14} aria-hidden /> {isVi ? 'Xem thêm' : 'More below'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
