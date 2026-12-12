import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AffectsProgressControl } from '../goalDetailShared'

// The OFF copy used to read "for rebalancing or moving money within the goal",
// which advertises a within-goal transfer the flow never performs: proceeds
// route to Unallocated, and re-buying into the same goal double-counts the bar
// (issue #342). The honest framing states what actually happens — the money
// still leaves, but it keeps counting toward the goal — without implying a
// transfer between holdings.
describe('AffectsProgressControl — OFF copy does not promise a within-goal transfer', () => {
  function renderOff(isVi: boolean) {
    render(
      <AffectsProgressControl
        checked={false}
        onChange={() => {}}
        isVi={isVi}
        progressValue={20_000_000}
        targetAmount={50_000_000}
        withdrawnValue={4_000_000}
      />,
    )
    return screen.getByTestId('affects-progress-control').textContent ?? ''
  }

  it('drops the misleading "moving money within the goal" framing (en)', () => {
    const text = renderOff(false)
    expect(text).not.toMatch(/moving money/i)
    expect(text).not.toMatch(/within the goal/i)
    // States the real semantics instead: the money leaves but still counts.
    expect(text).toMatch(/still leaves/i)
    expect(text).toMatch(/counting toward/i)
  })

  it('drops the misleading "luân chuyển trong mục tiêu" framing (vi)', () => {
    const text = renderOff(true)
    expect(text).not.toMatch(/luân chuyển/i)
    expect(text).toMatch(/vẫn rời mục tiêu/i)
    expect(text).toMatch(/vẫn được tính vào tiến độ/i)
  })
})

// #342 again, from the other side: a user settled a deposit to split it into
// two, turned the flag OFF, and re-deposited both halves into the same goal —
// the bar then counted the money twice. The OFF state has to say so before the
// user confirms, not only after.
describe('AffectsProgressControl — OFF warns against re-depositing into the goal', () => {
  function renderOff(isVi: boolean) {
    render(
      <AffectsProgressControl checked={false} onChange={() => {}} isVi={isVi}
        progressValue={20_000_000} targetAmount={50_000_000} withdrawnValue={4_000_000} />,
    )
    return screen.getByTestId('affects-progress-warning').textContent ?? ''
  }

  it('tells the user to keep it on when the money goes back into this goal (vi)', () => {
    const text = renderOff(true)
    expect(text).toMatch(/gửi lại/i)
    expect(text).toMatch(/2 lần/)
  })

  it('tells the user to keep it on when the money goes back into this goal (en)', () => {
    const text = renderOff(false)
    expect(text).toMatch(/re-deposit/i)
    expect(text).toMatch(/twice/i)
  })

  it('says nothing of the kind while the flag is on', () => {
    render(
      <AffectsProgressControl checked onChange={() => {}} isVi
        progressValue={20_000_000} targetAmount={50_000_000} withdrawnValue={4_000_000} />,
    )
    expect(screen.queryByTestId('affects-progress-warning')).toBeNull()
  })
})
