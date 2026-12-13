import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { DashboardSkeleton, DesktopDashboardSkeleton, TxRowsSkeleton } from '../Skeletons'

// The dashboard first-load skeleton must match the design (§02 · Skeleton
// screens → "Overview — mobile first load"): net-worth card with a drawing-in
// sparkline + time-range chips, then a goals list. No insurance cards.
describe('DashboardSkeleton (mobile)', () => {
  it('renders branded shimmer primitives, not the old animate-pulse blocks', () => {
    const { container, getByTestId } = render(<DashboardSkeleton />)
    expect(getByTestId('dashboard-skeleton')).toBeInTheDocument()
    expect(container.querySelectorAll('.sk').length).toBeGreaterThan(0)
    expect(container.querySelector('.animate-pulse')).toBeNull()
  })

  it('includes the drawing-in sparkline from the design', () => {
    const { container } = render(<DashboardSkeleton />)
    expect(container.querySelector('.spark-draw')).toBeInTheDocument()
  })

  it('renders the five time-range chips', () => {
    const { getByTestId } = render(<DashboardSkeleton />)
    expect(getByTestId('skeleton-range-chips').querySelectorAll('.sk')).toHaveLength(5)
  })

  it('renders two goal-card placeholders', () => {
    const { getAllByTestId } = render(<DashboardSkeleton />)
    expect(getAllByTestId('skeleton-goal-card')).toHaveLength(2)
  })
})

// The desktop Overview is a two-column shell, not the mobile stack — the
// updated design (§02 · "Overview — desktop first load") needs its OWN skeleton.
describe('DesktopDashboardSkeleton', () => {
  it('renders branded shimmer primitives', () => {
    const { container, getByTestId } = render(<DesktopDashboardSkeleton />)
    expect(getByTestId('dashboard-skeleton-desktop')).toBeInTheDocument()
    expect(container.querySelectorAll('.sk').length).toBeGreaterThan(0)
    expect(container.querySelector('.animate-pulse')).toBeNull()
  })

  it('includes the right-rail net-worth sparkline', () => {
    const { container } = render(<DesktopDashboardSkeleton />)
    expect(container.querySelector('.spark-draw')).toBeInTheDocument()
  })

  it('renders a two-column goal grid (4 cards)', () => {
    const { getAllByTestId } = render(<DesktopDashboardSkeleton />)
    expect(getAllByTestId('skeleton-desktop-goal-card')).toHaveLength(4)
  })
})

// The detail panels / sheets (transaction history, goal-detail tabs, insurance
// payment history, recent activity) are lists, so their first-load uses a shared
// row-shimmer instead of "Loading…" text or a bare "…". Issue #235 · §04 / "PR 4".
describe('TxRowsSkeleton', () => {
  it('renders branded shimmer rows, not the old animate-pulse blocks', () => {
    const { container, getByTestId } = render(<TxRowsSkeleton />)
    expect(getByTestId('skeleton-tx-rows')).toBeInTheDocument()
    expect(container.querySelectorAll('.sk').length).toBeGreaterThan(0)
    expect(container.querySelector('.animate-pulse')).toBeNull()
  })

  it('is hidden from assistive tech (decorative)', () => {
    const { getByTestId } = render(<TxRowsSkeleton />)
    expect(getByTestId('skeleton-tx-rows')).toHaveAttribute('aria-hidden', 'true')
  })

  it('defaults to a handful of rows', () => {
    const { getAllByTestId } = render(<TxRowsSkeleton />)
    expect(getAllByTestId('skeleton-tx-row')).toHaveLength(4)
  })

  it('honours the rows count', () => {
    const { getAllByTestId } = render(<TxRowsSkeleton rows={6} />)
    expect(getAllByTestId('skeleton-tx-row')).toHaveLength(6)
  })
})

// Mirrors DashboardColumns: below xl (an iPad in portrait with the sidebar
// open) the net-worth rail stacks on top, from xl up it sits on the right —
// otherwise the page jumps shape when the data arrives (#806).
describe('DesktopDashboardSkeleton — narrow desktop', () => {
  it('stacks the rail like the loaded page', () => {
    const { getByTestId } = render(<DesktopDashboardSkeleton />)
    expect(getByTestId('dashboard-skeleton-body')).toHaveClass('flex-col', 'xl:flex-row')
    const rail = getByTestId('dashboard-skeleton-rail')
    expect(rail).toHaveClass('order-first', 'xl:order-none', 'w-full', 'xl:w-[300px]')
    expect(rail.style.width).toBe('')
  })
})
