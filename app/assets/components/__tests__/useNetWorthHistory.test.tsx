import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useNetWorthHistory } from '../useNetWorthHistory'
import type { TimeRange } from '../netWorthHistory'

const POINTS = [{ label: 'a', value: 1 }, { label: 'b', value: 2 }]

/** Every request waits until the test answers it, in order. */
function pendingFetch() {
  const answers: Array<(points: unknown) => void> = []
  vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => {
    answers.push((points) => resolve({ ok: true, json: async () => points }))
  })))
  return (i: number, points: unknown) => act(async () => { answers[i](points) })
}

const setup = () => renderHook(
  ({ range, refreshKey }: { range: TimeRange; refreshKey: number }) => useNetWorthHistory(range, refreshKey),
  { initialProps: { range: '1Y', refreshKey: 0 } },
)

afterEach(() => vi.unstubAllGlobals())

describe('useNetWorthHistory (#832)', () => {
  it('is loading until the first answer, even when that answer is empty', async () => {
    const answer = pendingFetch()
    const { result } = setup()
    expect(result.current).toEqual({ history: [], loading: true })
    await answer(0, [])
    await waitFor(() => expect(result.current).toEqual({ history: [], loading: false }))
  })

  it('keeps the line on screen while the same range is refetched', async () => {
    const answer = pendingFetch()
    const { result, rerender } = setup()
    await answer(0, POINTS)
    rerender({ range: '1Y', refreshKey: 1 })
    expect(result.current).toEqual({ history: POINTS, loading: true })
  })

  it('does not show one range\'s line under another', async () => {
    const answer = pendingFetch()
    const { result, rerender } = setup()
    await answer(0, POINTS)
    rerender({ range: '1M', refreshKey: 0 })
    expect(result.current).toEqual({ history: [], loading: true })
    await answer(1, POINTS)
    expect(result.current).toEqual({ history: POINTS, loading: false })
  })
})
