import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useOverviewData } from '../useOverviewData'
import { clearOverviewCache, getCachedOverview, notifyOverviewChanged, setCachedOverview } from '../overviewData'
import type { DashboardData } from '../contracts'

// The dashboard's data-loading owner, lifted out of DashboardClient (#602).
// It carries the whole load lifecycle — cache-first paint, skeleton vs. silent
// refresh, the error banner, and the PWA-only staleness rules — which the page
// previously spread across five effects and eight useState calls.

const payload = (netWorth: number): DashboardData => ({
  netWorth: {
    totalAssets: netWorth, totalLiabilities: 0, netWorth, totalInvested: 0, currentValue: 0,
    overallProfitLoss: 0, overallProfitLossPercentage: 0, navStale: false, hasGold: false,
    navUpdatedAt: null,
  },
  goals: [], unallocated: { totalValue: 0, funds: [], nonFunds: [] },
  byType: { bank: 0, gold: 0, stock: 0 }, insurance: [],
})

const okResponse = (body: DashboardData) =>
  ({ ok: true, status: 200, json: async () => body }) as Response

beforeEach(() => {
  localStorage.clear()
  // Not a PWA in these tests unless a case says otherwise — the standalone
  // branches add their own listeners and would leak across cases.
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useOverviewData', () => {
  it('loads on mount and clears the skeleton', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(500))))
    const { result } = renderHook(() => useOverviewData('u1', 'Something went wrong'))

    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.data?.netWorth.netWorth).toBe(500)
    expect(result.current.error).toBe('')
  })

  it('surfaces an error when the load fails and no cache can cover it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
    const { result } = renderHook(() => useOverviewData('u1', 'Something went wrong'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Something went wrong')
    expect(result.current.data).toBeNull()
  })

  it('refreshes silently once data is on screen — no second skeleton', async () => {
    // The distinction that matters to the user: `loading` paints the full
    // skeleton, `refreshing` is the number-pulse. A refresh over visible data
    // must never blank the page.
    const fetchMock = vi.fn().mockResolvedValue(okResponse(payload(500)))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data).not.toBeNull())

    fetchMock.mockResolvedValue(okResponse(payload(900)))
    let done!: Promise<void>
    act(() => { done = result.current.refresh({ force: true }) })
    expect(result.current.loading).toBe(false)
    await act(async () => { await done })
    expect(result.current.data?.netWorth.netWorth).toBe(900)
  })

  it('serves the cached snapshot without a network call, and force skips it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(payload(500)))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data).not.toBeNull())
    const afterFirstLoad = fetchMock.mock.calls.length

    await act(async () => { await result.current.refresh() })
    expect(fetchMock.mock.calls.length).toBe(afterFirstLoad) // cache hit, no request

    fetchMock.mockResolvedValue(okResponse(payload(900)))
    await act(async () => { await result.current.refresh({ force: true }) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(afterFirstLoad)
    expect(result.current.data?.netWorth.netWorth).toBe(900)
  })

  it('bumps historyKey on every successful load so the chart refetches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(500))))
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data).not.toBeNull())
    const first = result.current.historyKey

    await act(async () => { await result.current.refresh({ force: true }) })
    expect(result.current.historyKey).toBeGreaterThan(first)
  })

  it('records the fetch time only for a real network load', async () => {
    // The PWA foreground check reads this. Stamping it on a stale-cache
    // fallback would suppress the next genuine refetch.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(500))))
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(localStorage.getItem('pwa_last_fetch')).not.toBeNull()
  })
})

// Opening the app after it has sat idle is when the backend is slowest: measured
// on production, the overview took 5–10 s on the first call after ~20 minutes
// against ~0.2 s warm. Until now that wait was spent looking at a skeleton, because
// a snapshot past its TTL (or, in the PWA, older than 30 s) was thrown away before
// the request even started. The last snapshot is the better thing to look at:
// paint it at once, refresh behind it with the number pulse.
describe('useOverviewData — the last snapshot paints first', () => {
  /** Store a snapshot for u1 as if it had been fetched `ageMs` ago. */
  function seedSnapshot(netWorth: number, ageMs: number) {
    setCachedOverview('u1', payload(netWorth))
    for (const key of Object.keys(localStorage)) {
      const entry = JSON.parse(localStorage.getItem(key)!)
      localStorage.setItem(key, JSON.stringify({ ...entry, ts: Date.now() - ageMs }))
    }
  }

  /** A fetch that stays pending until the test settles it. */
  function pendingFetch() {
    let settle!: (res: Response) => void
    let fail!: (err: Error) => void
    const fetchMock = vi.fn().mockImplementation(
      () => new Promise<Response>((resolve, reject) => { settle = resolve; fail = reject }),
    )
    vi.stubGlobal('fetch', fetchMock)
    return { fetchMock, settle: (res: Response) => settle(res), fail: (err: Error) => fail(err) }
  }

  const TEN_MINUTES = 10 * 60 * 1000

  it('shows an expired snapshot at once, then replaces it with the fresh load', async () => {
    seedSnapshot(500, TEN_MINUTES)
    const net = pendingFetch()
    const { result } = renderHook(() => useOverviewData('u1', 'error'))

    // The request is still in flight: the old figure is on screen, not a skeleton,
    // and the pulse says a newer one is coming.
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(500))
    expect(result.current.loading).toBe(false)
    expect(result.current.refreshing).toBe(true)
    expect(net.fetchMock).toHaveBeenCalledTimes(1)

    await act(async () => { net.settle(okResponse(payload(900))) })
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(900))
    expect(result.current.refreshing).toBe(false)
  })

  it('does the same in the installed app, where a 30 s old snapshot used to be discarded', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    seedSnapshot(500, 60_000)
    localStorage.setItem('pwa_last_fetch', String(Date.now() - 60_000))
    const net = pendingFetch()
    const { result } = renderHook(() => useOverviewData('u1', 'error'))

    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(500))
    expect(result.current.loading).toBe(false)
    // Still a real refetch — the staleness rule decides whether to ask, not what to show.
    expect(net.fetchMock).toHaveBeenCalledTimes(1)

    await act(async () => { net.settle(okResponse(payload(900))) })
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(900))
  })

  it('keeps the old snapshot on screen, without an error, when the refresh fails', async () => {
    seedSnapshot(500, TEN_MINUTES)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
    const { result } = renderHook(() => useOverviewData('u1', 'Something went wrong'))

    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(500))
    await waitFor(() => expect(result.current.refreshing).toBe(false))
    expect(result.current.data?.netWorth.netWorth).toBe(500)
    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBe('')
  })

  it('does not count the old snapshot as a fetch', async () => {
    // pwa_last_fetch drives the foreground-staleness check. Stamping it when the
    // old snapshot paints would tell the app it had just loaded fresh numbers.
    seedSnapshot(500, TEN_MINUTES)
    pendingFetch()
    const { result } = renderHook(() => useOverviewData('u1', 'error'))

    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(localStorage.getItem('pwa_last_fetch')).toBeNull()
  })

  it('never shows another account\'s snapshot', async () => {
    seedSnapshot(500, TEN_MINUTES)
    pendingFetch()
    const { result } = renderHook(() => useOverviewData('u2', 'error'))

    await waitFor(() => expect(result.current.loading).toBe(true))
    expect(result.current.data).toBeNull()
  })

  it('says the figures are stale until a fresh load replaces them', async () => {
    seedSnapshot(500, TEN_MINUTES)
    const net = pendingFetch()
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(result.current.stale).toBe(true)

    await act(async () => { net.settle(okResponse(payload(900))) })
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(900))
    expect(result.current.stale).toBe(false)
  })

  it('stays stale when the refresh fails and the old figures remain', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(500))))
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(result.current.stale).toBe(false)

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
    await act(async () => { await result.current.refresh({ force: true }) })
    expect(result.current.refreshing).toBe(false)
    expect(result.current.stale).toBe(true)
  })

  it('does not store an answer requested before the cache was cleared', async () => {
    // Overview still loading (a cold start takes seconds) → the user saves on the
    // Plan page, which clears the cache → the old answer lands. Stored, it would
    // be served as fresh for two minutes (#814).
    const net = pendingFetch()
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(net.fetchMock).toHaveBeenCalled())
    clearOverviewCache()
    await act(async () => { net.settle(okResponse(payload(500))) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(getCachedOverview('u1', { allowStale: true })).toBeNull()
    // Nor are the figures on screen current: the export stays locked.
    expect(result.current.stale).toBe(true)
  })

  it('reloads the figures on screen when a sheet outside the page saves', async () => {
    // The bottom tabs' "+" opens over the Dashboard but is not part of it, so
    // the page never hears of the save through its own callbacks (#814).
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(500))))
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(500))
    const historyBefore = result.current.historyKey

    const net = pendingFetch()
    act(() => { notifyOverviewChanged() })
    // Until the answer lands the old figures are not current: export is locked.
    expect(result.current.stale).toBe(true)
    await act(async () => { net.settle(okResponse(payload(900))) })
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(900))
    expect(result.current.stale).toBe(false)
    expect(result.current.historyKey).toBeGreaterThan(historyBefore)
  })

  it('ignores a slow answer that lands after a newer one', async () => {
    const first = pendingFetch()
    const { result } = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(first.fetchMock).toHaveBeenCalled())

    const second = pendingFetch()
    act(() => { notifyOverviewChanged() })
    await waitFor(() => expect(second.fetchMock).toHaveBeenCalled())
    await act(async () => { second.settle(okResponse(payload(900))) })
    await waitFor(() => expect(result.current.data?.netWorth.netWorth).toBe(900))

    await act(async () => { first.settle(okResponse(payload(500))) })
    expect(result.current.data?.netWorth.netWorth).toBe(900)
    expect(result.current.stale).toBe(false)
  })
})

// #900: saved on the Overview itself, the new item did not show.
describe('useOverviewData — after a save on this page', () => {
  function pendingFetch() {
    let settle!: (r: Response) => void
    const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((resolve) => { settle = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    return { fetchMock, settle: (r: Response) => settle(r) }
  }
  const loaded = async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(500))))
    const hook = renderHook(() => useOverviewData('u1', 'error', 'saved, not updated'))
    await waitFor(() => expect(hook.result.current.data).not.toBeNull())
    return hook
  }

  it('overview-shows-item-after-save', async () => {
    // A load is on its way when the user saves. Its answer predates the save and
    // lands last: it must not be what the next visit paints for two minutes.
    const before = pendingFetch()
    const first = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(before.fetchMock).toHaveBeenCalled())

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(900))))
    await act(async () => { await first.result.current.refresh({ force: true }) })
    await act(async () => { before.settle(okResponse(payload(500))) })
    first.unmount()

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const next = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(next.result.current.data?.netWorth.netWorth).toBe(900))
  })

  it('keeps an old load from a previous visit out of the cache', async () => {
    const before = pendingFetch()
    const first = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(before.fetchMock).toHaveBeenCalled())
    first.unmount()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(900))))
    const second = renderHook(() => useOverviewData('u1', 'error'))
    await waitFor(() => expect(second.result.current.data?.netWorth.netWorth).toBe(900))
    await act(async () => { before.settle(okResponse(payload(500))) })
    expect(getCachedOverview('u1')?.netWorth.netWorth).toBe(900)
  })

  it('says it is updating until the saved figures arrive', async () => {
    const { result } = await loaded()
    const history = result.current.historyKey
    const net = pendingFetch()
    act(() => { result.current.refreshAfterSave() })
    expect(result.current).toMatchObject({ updating: true, stale: true, loading: false })
    expect(result.current.historyKey).toBeGreaterThan(history)
    await act(async () => { net.settle(okResponse(payload(900))) })
    await waitFor(() => expect(result.current.updating).toBe(false))
    expect(result.current.data?.netWorth.netWorth).toBe(900)
    expect(result.current.stale).toBe(false)
  })

  it('does not claim a save for an ordinary refresh', async () => {
    const { result } = await loaded()
    pendingFetch()
    act(() => { void result.current.refresh({ force: true }) })
    expect(result.current).toMatchObject({ updating: false, refreshing: true })
  })

  it('says the save went through but the figures did not, until a retry works', async () => {
    const { result } = await loaded()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    act(() => { result.current.refreshAfterSave() })
    await waitFor(() => expect(result.current.error).toBe('saved, not updated'))
    expect(result.current).toMatchObject({ updating: false, stale: true })
    // Not even as a fallback for the next visit: those figures miss the save.
    expect(getCachedOverview('u1', { allowStale: true })).toBeNull()

    await act(async () => { await result.current.refresh({ force: true }) })
    expect(result.current.error).toBe('saved, not updated')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload(900))))
    await act(async () => { await result.current.refresh({ force: true }) })
    expect(result.current.error).toBe('')
    expect(result.current.data?.netWorth.netWorth).toBe(900)
  })
})
