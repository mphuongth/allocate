import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useSavingsChallenge } from '../useSavingsChallenge'

// The three things this hook has to get right, none of which a component test
// would reach:
//
//   1. A failed read is not an empty month. `challenge: null` is what makes the
//      card offer the step picker, so degrading into it would invite the user to
//      start a month that may already be running.
//   2. A tick is optimistic, and a refusal puts back exactly the list that was
//      there — not a re-derived one, which would lose a second tick that landed
//      while the first was in flight. Picking the month's step is optimistic for
//      the same reason: a control that waits for a round trip before it changes
//      reads as broken.
//   3. A month's answer may not land on a different month. Stepping through
//      months faster than the network replies would otherwise paint August's
//      days onto September.

const NOW = new Date('2026-09-16T00:30:00Z')

const json = (body: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body } as Response)

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const SEPTEMBER = { challenge_id: 'c-1', year: 2026, month: 9, unit_vnd: 1000 }

describe('reading a month', () => {
  it('loads the month’s step and its ticked days', async () => {
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [1, 2] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.challenge).toEqual(SEPTEMBER)
    expect(result.current.days).toEqual([1, 2])
    // 30,000 + 29,000
    expect(result.current.view.savedVnd).toBe(59_000)
  })

  it('reports a failed read as an error, never as an unstarted month', async () => {
    fetchMock.mockReturnValue(json({ error: 'boom' }, 500))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))

    // Past the automatic retries below.
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe(true)
    expect(result.current.challenge).toBeNull()
  })

  // The dashboard card is silent on a failed read — it has no retry button of
  // its own. A read that failed once (a cold backend after the app sat idle)
  // used to hide the card until the next full page load.
  it('tries a failed read again on its own, and shows the month once it answers', async () => {
    fetchMock
      .mockReturnValueOnce(json({ error: 'boom' }, 500))
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockReturnValue(json({ challenge: SEPTEMBER, days: [1] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    await waitFor(() => expect(result.current.challenge).toEqual(SEPTEMBER))
    expect(result.current.error).toBe(false)
    expect(result.current.loading).toBe(false)
    expect(result.current.days).toEqual([1])
  })

  it('stays loading between attempts rather than flashing the error', async () => {
    fetchMock
      .mockReturnValueOnce(json({ error: 'boom' }, 500))
      .mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))

    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(result.current.error).toBe(false)
    expect(result.current.loading).toBe(true)
  })

  it('gives up after a few attempts, and a manual reload starts again', async () => {
    fetchMock.mockReturnValue(json({ error: 'boom' }, 500))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    await waitFor(() => expect(result.current.error).toBe(true))
    const attempts = fetchMock.mock.calls.length
    expect(attempts).toBe(3)

    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [] }))
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.challenge).toEqual(SEPTEMBER))
    expect(result.current.error).toBe(false)
  })

  it('distinguishes a month with no challenge from one that failed', async () => {
    fetchMock.mockReturnValue(json({ challenge: null, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe(false)
    expect(result.current.challenge).toBeNull()
  })

  it('reads a failed month again when the app comes back to the foreground', async () => {
    fetchMock.mockReturnValue(json({ error: 'boom' }, 500))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    await waitFor(() => expect(result.current.error).toBe(true))

    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [2] }))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(result.current.challenge).toEqual(SEPTEMBER))
    expect(result.current.error).toBe(false)
  })

  it('does not re-read a month that loaded fine when the app comes back', async () => {
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores an answer for a month the user has already left', async () => {
    let settleSeptember: (v: unknown) => void = () => {}
    fetchMock.mockImplementation((url: string) =>
      url.includes('month=9')
        ? new Promise(resolve => { settleSeptember = resolve })
        : json({ challenge: { ...SEPTEMBER, month: 10, unit_vnd: 10000 }, days: [4] }),
    )

    const { result, rerender } = renderHook(
      ({ month }) => useSavingsChallenge(2026, month),
      { initialProps: { month: 9 } },
    )
    rerender({ month: 10 })
    await waitFor(() => expect(result.current.challenge?.month).toBe(10))

    // September finally answers — long after the user moved on.
    await act(async () => {
      settleSeptember({ ok: true, status: 200, json: async () => ({ challenge: SEPTEMBER, days: [1] }) })
    })
    expect(result.current.challenge?.month).toBe(10)
    expect(result.current.days).toEqual([4])
  })
})

describe('ticking a day', () => {
  const loaded = async (days: number[] = []) => {
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days }))
    const hook = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(hook.result.current.loading).toBe(false))
    fetchMock.mockReset()
    return hook
  }

  it('fills the day in before the server answers', async () => {
    const { result } = await loaded()
    let settle: (v: unknown) => void = () => {}
    fetchMock.mockReturnValue(new Promise(resolve => { settle = resolve }))

    act(() => { void result.current.toggleDay(5) })
    expect(result.current.days).toContain(5)

    await act(async () => { settle({ ok: true, status: 201, json: async () => ({}) }) })
    expect(result.current.days).toContain(5)
  })

  it('puts the day back when the server refuses, and says why', async () => {
    const onError = vi.fn()
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9, onError))
    await waitFor(() => expect(result.current.loading).toBe(false))

    fetchMock.mockReturnValue(json({ error: 'That day has not arrived yet.' }, 409))
    await act(async () => { await result.current.toggleDay(20) })

    expect(result.current.days).not.toContain(20)
    // The server's own words, not a generic failure — it is the only place the
    // reason exists.
    expect(onError).toHaveBeenCalledWith('That day has not arrived yet.')
  })

  it('un-ticks through DELETE, and restores the day if that fails', async () => {
    const { result } = await loaded([7])
    fetchMock.mockReturnValue(json({ error: 'nope' }, 500))

    await act(async () => { await result.current.toggleDay(7) })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/savings-challenges/c-1/days/7',
      expect.objectContaining({ method: 'DELETE' }),
    )
    expect(result.current.days).toContain(7)
  })

  it('does not lose a second tick when the first one rolls back', async () => {
    const { result } = await loaded()
    let failFirst: (v: unknown) => void = () => {}
    fetchMock
      .mockReturnValueOnce(new Promise(resolve => { failFirst = resolve }))
      .mockReturnValue(json({ day: 6 }, 201))

    act(() => { void result.current.toggleDay(5) })
    await act(async () => { await result.current.toggleDay(6) })
    await act(async () => {
      failFirst({ ok: false, status: 500, json: async () => ({ error: 'nope' }) })
    })

    // Day 5 is gone (it was refused) and day 6 survived (it was not).
    expect(result.current.days).not.toContain(5)
    expect(result.current.days).toContain(6)
  })

  it('does nothing at all with no challenge to tick against', async () => {
    fetchMock.mockReturnValue(json({ challenge: null, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(result.current.loading).toBe(false))
    fetchMock.mockReset()

    await act(async () => { expect(await result.current.toggleDay(1)).toBe(false) })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('choosing and abandoning', () => {
  it('starts the month and clears any stale day list', async () => {
    fetchMock.mockReturnValue(json({ challenge: null, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(result.current.loading).toBe(false))

    fetchMock.mockReturnValue(json({ ...SEPTEMBER, unit_vnd: 5000 }, 201))
    await act(async () => { expect(await result.current.start(5000)).toBe(true) })

    expect(result.current.challenge?.unit_vnd).toBe(5000)
    expect(result.current.days).toEqual([])
    expect(result.current.view.targetVnd).toBe(2_325_000)
  })

  it('relays the lock refusal rather than a generic failure', async () => {
    const onError = vi.fn()
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [3] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9, onError))
    await waitFor(() => expect(result.current.loading).toBe(false))

    fetchMock.mockReturnValue(json(
      { error: 'the amount is locked once a day has been set aside', code: 'challenge_locked' },
      409,
    ))
    await act(async () => { expect(await result.current.restep(10000)).toBe(false) })

    expect(onError).toHaveBeenCalledWith('the amount is locked once a day has been set aside')
    // The step on screen is still the real one.
    expect(result.current.challenge?.unit_vnd).toBe(1000)
  })

  it('empties the month when it is abandoned', async () => {
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(result.current.loading).toBe(false))

    fetchMock.mockReturnValue(json(null, 204))
    await act(async () => { expect(await result.current.abandon()).toBe(true) })

    expect(result.current.challenge).toBeNull()
    expect(result.current.view.targetVnd).toBe(0)
  })

  it('reads the month again when a cancel fails, since its days may already be gone', async () => {
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [3] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(result.current.loading).toBe(false))

    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'DELETE' ? json({ error: 'x' }, 500) : json({ challenge: SEPTEMBER, days: [] }))
    await act(async () => { expect(await result.current.abandon()).toBe(false) })
    await waitFor(() => expect(result.current.days).toEqual([]))
    expect(result.current.challenge).not.toBeNull()
  })
})

describe('picking a step is optimistic', () => {
  // A deferred response, so the state can be read while the request is still in
  // flight — which is the only moment any of this is about.
  const deferred = () => {
    let settle: (r: Response) => void = () => {}
    const promise = new Promise<Response>(resolve => { settle = resolve })
    return { promise, ok: (body: unknown, status = 200) => settle({ ok: status < 400, status, json: async () => body } as Response) }
  }

  it('shows the month at the chosen step before the server answers', async () => {
    fetchMock.mockReturnValue(json({ challenge: null, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9))
    await waitFor(() => expect(result.current.loading).toBe(false))

    const d = deferred()
    fetchMock.mockReturnValue(d.promise)
    let started: Promise<boolean> = Promise.resolve(false)
    act(() => { started = result.current.start(5000) })

    // The whole point: the schedule is on screen now, not after the round trip.
    expect(result.current.unitVnd).toBe(5000)
    // Started on the 16th, so it is worth the fifteen days left (#848).
    expect(result.current.view.targetVnd).toBe(600_000)
    expect(result.current.view.schedule).toHaveLength(30)
    // ...but the row has no id yet, so nothing may be ticked against it.
    expect(result.current.challenge).toBeNull()

    await act(async () => { d.ok({ ...SEPTEMBER, unit_vnd: 5000 }, 201); await started })
    expect(result.current.challenge?.unit_vnd).toBe(5000)
    expect(result.current.unitVnd).toBe(5000)
  })

  it('takes the month back off screen when the start is refused', async () => {
    const onError = vi.fn()
    fetchMock.mockReturnValue(json({ challenge: null, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9, onError))
    await waitFor(() => expect(result.current.loading).toBe(false))

    fetchMock.mockReturnValue(json({ error: 'This month already has a savings challenge.' }, 409))
    await act(async () => { expect(await result.current.start(5000)).toBe(false) })

    expect(result.current.unitVnd).toBeNull()
    expect(result.current.view.schedule).toEqual([])
    expect(onError).toHaveBeenCalledWith('This month already has a savings challenge.')
  })

  it('re-prices the month on the press, and puts it back on a refusal', async () => {
    const onError = vi.fn()
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9, onError))
    await waitFor(() => expect(result.current.loading).toBe(false))

    const d = deferred()
    fetchMock.mockReturnValue(d.promise)
    let stepped: Promise<boolean> = Promise.resolve(false)
    act(() => { stepped = result.current.restep(7000) })
    expect(result.current.unitVnd).toBe(7000)

    await act(async () => { d.ok({ error: 'nope' }, 409); await stepped })
    expect(result.current.unitVnd).toBe(1000)
  })

  it('does not let an overtaken re-price undo the newer one', async () => {
    // The same trap the day list has: rolling back to what was on screen when
    // THIS request was sent would wipe a later press that already landed.
    fetchMock.mockReturnValue(json({ challenge: SEPTEMBER, days: [] }))
    const { result } = renderHook(() => useSavingsChallenge(2026, 9, vi.fn()))
    await waitFor(() => expect(result.current.loading).toBe(false))

    const first = deferred()
    const second = deferred()
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    let a: Promise<boolean> = Promise.resolve(false)
    let b: Promise<boolean> = Promise.resolve(false)
    act(() => { a = result.current.restep(3000) })
    act(() => { b = result.current.restep(8000) })
    expect(result.current.unitVnd).toBe(8000)

    await act(async () => { second.ok({ ...SEPTEMBER, unit_vnd: 8000 }); await b })
    await act(async () => { first.ok({ error: 'nope' }, 409); await a })

    // The stale refusal is reported, but 8,000 is what the user chose last and
    // what the server confirmed.
    expect(result.current.unitVnd).toBe(8000)
  })
})
