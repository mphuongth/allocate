'use client'

import { useEffect, useRef, type ReactNode } from 'react'

// The desktop dashboard's two columns: goals and the rest on the left, the
// net-worth panel — or the detail of a clicked goal / insurance — on the right.
//
// From xl (1280px) up they sit side by side, each scrolling on its own. Below
// that — an iPad in portrait with the sidebar open left the goals ~250px beside a
// fixed right column, less than one goal card — the right column stacks ON TOP
// and the body scrolls as one. Layout lives in classes: an inline style would
// beat the breakpoint.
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
  const railRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (revealKey == null) return
    const sideBySide = typeof window.matchMedia === 'function' && window.matchMedia(XL).matches
    if (sideBySide) return
    railRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [revealKey])

  return (
    <div data-testid="dashboard-body" className="flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden" style={{ flex: 1, minHeight: 0 }}>
      <div className="xl:flex-1 xl:overflow-y-auto" style={{ minWidth: 0, padding: '20px 20px 40px 28px' }}>
        {main}
      </div>
      {/* Match the Plan page's right panel side by side: content ~flush to the
          divider (issue #230). Stacked: the page's own side padding. */}
      <div
        ref={railRef}
        data-testid="dashboard-rail"
        className="order-first w-full pt-5 pr-5 pl-7 xl:order-none xl:w-[clamp(360px,30vw,440px)] xl:shrink-0 xl:overflow-y-auto xl:border-l xl:pr-5 xl:pb-10 xl:pl-1"
        style={{ borderColor: 'var(--c-line)' }}
      >
        {rail}
      </div>
    </div>
  )
}
