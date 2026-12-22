'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  loadOverview,
  overviewErrorText,
  getCachedOverview,
  setCachedOverview,
  overviewCacheGeneration,
  onOverviewChanged,
  clearOverviewCache,
} from './overviewData'
import type { DashboardData } from './contracts'

// How long the app may sit backgrounded before a foreground counts as stale.
// Also the bound on the initial load in a PWA, which resumes from a force-quit
// with whatever was on screen when the user left.
const PWA_STALE_MS = 30_000

// How far the user must pull before the gesture triggers a refresh.
const PULL_THRESHOLD = 65

// Loads are numbered in the order they start, across every mount: leaving the page
// and coming back starts a second one while the first may still be on its way.
let loadsStarted = 0
// The newest load whose answer was cached. An older one that lands later must not
// put its figures back as a fresh snapshot (#900).
let newestCached = 0

/** Standalone display mode — an installed PWA rather than a browser tab. */
function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (window.navigator as { standalone?: boolean }).standalone === true
}

export interface OverviewState {
  data: DashboardData | null
  /** First paint has no data yet — show the skeleton. */
  loading: boolean
  /** Data is on screen and being refreshed — show the number pulse, not a skeleton. */
  refreshing: boolean
  /**
   * The figures on screen are a snapshot the server has not confirmed: painted
   * while a refresh runs, or left there because that refresh failed.
   */
  stale: boolean
  /** Something was saved, and the reload that will show it is still running. */
  updating: boolean
  error: string
  /** Pull-to-refresh travel in px (PWA only); 0 when not pulling. */
  pullY: number
  /** Bumped on every successful load, so the net-worth chart refetches with it. */
  historyKey: number
  refresh: (opts?: { force?: boolean }) => Promise<void>
  /**
   * Call after a successful save on this page. Reloads like a forced refresh, but
   * until an answer that includes the save arrives, the old figures are treated as
   * wrong rather than merely old: they are not cached, not exportable, and a
   * failed reload says so instead of passing silently (#900).
   */
  refreshAfterSave: () => void
}

/**
 * Owns the dashboard's data lifecycle (#602) — everything DashboardClient used
 * to spread across five effects and eight useState calls.
 *
 * Cache-first: a fresh cached snapshot paints immediately with no request.
 * `force` skips that shortcut and always asks the server. Either way, a
 * snapshot too old to trust still paints while the request is in flight, so
 * the full skeleton only appears when there is no snapshot at all; a load with
 * data already on screen refreshes silently.
 *
 * The three PWA-only behaviors (refetch on launch when the last fetch is >30s old, refetch when
 * foregrounded after >30s, pull-to-refresh) are no-ops in a browser tab.
 *
 * @param errorText Localised fallback message for a load that fails with no
 *   cache to fall back on. Passed in because this layer doesn't do i18n.
 * @param savedErrorText Localised message for when the reload after a save fails:
 *   the save itself went through, only the figures are behind.
 */
export function useOverviewData(userId: string, errorText: string, savedErrorText: string = errorText): OverviewState {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [stale, setStale] = useState(false)
  const [unconfirmedSave, setUnconfirmedSave] = useState(false)
  const [error, setError] = useState('')
  const [pullY, setPullY] = useState(0)
  const [historyKey, setHistoryKey] = useState(0)

  const hasDataRef = useRef(false)
  // Number of the newest load; an older one that lands later is ignored.
  const latestLoad = useRef(0)
  // The render-free twin of unconfirmedSave, for the load to read when it lands.
  const savePending = useRef(false)
  // The gesture and visibility listeners are bound once, so they read the
  // current refresh through a ref rather than re-binding on every identity change.
  const refreshRef = useRef<(opts?: { force?: boolean }) => Promise<void>>(async () => {})
  const touchStartY = useRef(-1)

  const refresh = useCallback(async (opts?: { force?: boolean }) => {
    const cached = !opts?.force && getCachedOverview(userId)
    if (cached) {
      setData(cached)
      setStale(false)
      hasDataRef.current = true
      setLoading(false)
      return
    }
    // Nothing on screen yet, and a request is about to start: paint the last
    // snapshot first, however old. The first load after the app has sat idle is
    // the slowest one there is (measured at 5–10 s on production against ~0.2 s
    // warm), and yesterday's figures under the refresh pulse beat a skeleton for
    // that long. Whether to refetch is still decided above and by `force` — this
    // only changes what is shown while the answer is on its way.
    if (!hasDataRef.current) {
      const lastSnapshot = getCachedOverview(userId, { allowStale: true })
      if (lastSnapshot) {
        setData(lastSnapshot)
        setStale(true)
        hasDataRef.current = true
        setLoading(false)
      }
    }
    // The skeleton is for a first load with no snapshot at all — once data is
    // visible, refresh silently with the number-refresh pulse instead.
    if (!hasDataRef.current) setLoading(true)
    else setRefreshing(true)
    setError('')

    // Resilient load: retries once on a transient failure (e.g. the service
    // worker's synthetic "Offline" 503 from a slow cold start) and falls back to
    // the last cached snapshot before ever surfacing an error banner.
    const load = ++loadsStarted
    latestLoad.current = load
    const generation = overviewCacheGeneration()
    const result = await loadOverview({
      getCache: (allowStale) => getCachedOverview(userId, { allowStale }),
      setCache: (json) => {
        if (overviewCacheGeneration() !== generation || load < newestCached) return
        newestCached = load
        setCachedOverview(userId, json)
      },
    })

    if (load !== latestLoad.current) return

    // A write that landed while this was loading: the answer predates it.
    const outdated = overviewCacheGeneration() !== generation

    if (result.data) {
      setData(result.data)
      hasDataRef.current = true
      setHistoryKey((k) => k + 1)
      // Only mark a real network refresh (not a stale-cache fallback) so the PWA
      // foreground-staleness check still triggers a true refetch later.
      if (!result.fromCache && !outdated) {
        try { localStorage.setItem('pwa_last_fetch', String(Date.now())) } catch {}
      }
    }
    setStale(!result.data || result.fromCache || outdated)
    if (result.data && !result.fromCache && !outdated) {
      savePending.current = false
      setUnconfirmedSave(false)
    }
    const failure = overviewErrorText(result, errorText)
    setError(failure && savePending.current ? savedErrorText : failure ?? '')
    setLoading(false)
    setRefreshing(false)
  }, [userId, errorText, savedErrorText])

  useEffect(() => { refreshRef.current = refresh }, [refresh])

  const reloadAfterSave = useCallback(() => {
    savePending.current = true
    setUnconfirmedSave(true)
    setStale(true)
    refreshRef.current({ force: true })
    // The net-worth history changed whether or not this reload succeeds.
    setHistoryKey((k) => k + 1)
  }, [])

  const refreshAfterSave = useCallback(() => {
    clearOverviewCache()
    reloadAfterSave()
  }, [reloadAfterSave])

  // A save from a sheet outside this page (the bottom tabs' "+"). It has already
  // dropped the cache.
  useEffect(() => onOverviewChanged(reloadAfterSave), [reloadAfterSave])

  // Initial load. In a PWA, bust the cache if the last fetch was over 30s ago —
  // that covers force-quit + reopen, where the process resumes with stale state.
  useEffect(() => {
    // Deferring prevents a synchronous state update while React commits this
    // effect, and lets cleanup cancel the work if the component unmounts.
    const timeoutId = window.setTimeout(() => {
      if (!isStandalone()) { refresh(); return }
      try {
        const last = localStorage.getItem('pwa_last_fetch')
        const stale = !last || Date.now() - Number(last) > PWA_STALE_MS
        refresh(stale ? { force: true } : undefined)
      } catch { refresh() }
    }, 0)
    return () => window.clearTimeout(timeoutId)
  }, [refresh])

  // PWA only: refresh when foregrounded after more than 30s in the background.
  useEffect(() => {
    if (!isStandalone()) return
    let hiddenAt = 0
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
      } else if (hiddenAt > 0 && Date.now() - hiddenAt > PWA_STALE_MS) {
        refreshRef.current({ force: true })
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  // PWA only: pull-to-refresh.
  useEffect(() => {
    if (!isStandalone()) return
    let pullCurrent = 0
    const onTouchStart = (e: TouchEvent) => {
      touchStartY.current = window.scrollY === 0 ? e.touches[0].clientY : -1
    }
    const onTouchMove = (e: TouchEvent) => {
      if (touchStartY.current < 0) return
      const delta = e.touches[0].clientY - touchStartY.current
      if (delta > 0) {
        pullCurrent = Math.min(delta * 0.5, 80)
        setPullY(pullCurrent)
      }
    }
    const onTouchEnd = () => {
      if (pullCurrent >= PULL_THRESHOLD) refreshRef.current({ force: true })
      pullCurrent = 0
      setPullY(0)
      touchStartY.current = -1
    }
    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchmove', onTouchMove, { passive: true })
    document.addEventListener('touchend', onTouchEnd)
    return () => {
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('touchend', onTouchEnd)
    }
  }, [])

  return {
    data, loading, refreshing, stale, error, pullY, historyKey, refresh, refreshAfterSave,
    updating: unconfirmedSave && (loading || refreshing),
  }
}
