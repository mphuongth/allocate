import type { DashboardData } from '@/features/dashboard/contracts'

const OVERVIEW_ENDPOINT = '/api/v1/dashboard/overview'

const OVERVIEW_CACHE_TTL = 2 * 60 * 1000 // 2 minutes

// Bump when the cached shape gains a field a consumer RELIES on, so a payload
// written by the previous deploy is never served to code that needs the new one.
// v2: fund items carry `costBasis`, which the sell flow posts as the withdrawn
// principal (#587). Served without it, a sale falls back to a figure the database
// refuses — a pre-deploy snapshot is stale in a way the TTL cannot express, and
// `allowStale` reads have no age bound at all.
// v3: `debts`. A v2 payload has none, which the liabilities and the empty-state
// gate read as "owes nothing", hiding a debt recorded on another device.
// v4: `loansGiven` and `netWorth.totalLent`. A v3 payload has neither, so a
// loan recorded on another device would vanish until the next fetch.
const OVERVIEW_CACHE_SCHEMA = 'v4'

const OVERVIEW_CACHE_PREFIX = 'dashboardOverviewCache'

function overviewCacheKey(userId: string) {
  return `${OVERVIEW_CACHE_PREFIX}_${OVERVIEW_CACHE_SCHEMA}_${userId}`
}

/**
 * Read the cached overview snapshot. Returns null past its TTL unless
 * `allowStale` is set — callers fall back to a stale snapshot when a refresh
 * fails so a transient network/cold-start blip never blanks the dashboard.
 */
export function getCachedOverview(
  userId: string,
  opts?: { allowStale?: boolean },
): DashboardData | null {
  try {
    const raw = localStorage.getItem(overviewCacheKey(userId))
    if (!raw) return null
    const { data, ts } = JSON.parse(raw)
    if (!opts?.allowStale && Date.now() - ts > OVERVIEW_CACHE_TTL) return null
    return data
  } catch {
    return null
  }
}

export function setCachedOverview(userId: string, data: DashboardData) {
  try {
    localStorage.setItem(overviewCacheKey(userId), JSON.stringify({ data, ts: Date.now() }))
  } catch {
    /* ignore */
  }
}

// Bumped by every clear. A load remembers the value it started with and stores its
// answer only if it still holds: an overview request can take seconds on a cold
// start, long enough to save something on another page, and storing the answer
// from before that save would bring the old figures back as a fresh snapshot.
let cacheGeneration = 0

export function overviewCacheGeneration(): number {
  return cacheGeneration
}

/**
 * Drop every cached overview snapshot. Call it after any successful write that
 * the overview counts, from whichever page made it, so the next visit loads the
 * new figures instead of painting the ones from before the save (#814).
 */
export function clearOverviewCache(): void {
  cacheGeneration++
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(OVERVIEW_CACHE_PREFIX))
      .forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore — a failed cache bust must not fail the save */
  }
}

const changeListeners = new Set<() => void>()

/** Hear about saves made outside the page. Returns the unsubscribe function. */
export function onOverviewChanged(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => { changeListeners.delete(listener) }
}

/**
 * For a write made by a sheet that floats over whatever page is open: drops the
 * cache and has the page already on screen (Overview, Plan) reload. A page's own
 * sheets reload through their callbacks (`refreshAfterSave` on the Overview) —
 * using this there too would load twice.
 */
export function notifyOverviewChanged(): void {
  clearOverviewCache()
  changeListeners.forEach((listener) => listener())
}

export interface AllocationTotals {
  /**
   * Every non-ETF fund holding's value, regardless of `fund_type`. We
   * deliberately sum ALL of them (not just equity/debt/balanced) so a fund with
   * an unexpected type — e.g. money_market/cash — still lands in the "Fund"
   * bucket of the allocation bar instead of silently disappearing from it while
   * still counting toward net worth (#363 review #3).
   */
  fundTotal: number
  /**
   * ETF certificates. An ETF is stored as a `funds` row so it can reuse the
   * purchase ledger, the sale invariants and goal assignment — but on the
   * allocation bar it is not "a fund": it is the listed thing bought on the
   * exchange, and seeing it as its own slice is the point of holding it.
   *
   * Kept apart from `stockTotal` too. That bucket is the retired
   * `asset_type='stock'` holding, priced off its own stored unit_price and never
   * synced; one label over a live price and a frozen one would explain neither.
   */
  etfTotal: number
  bankTotal: number
  goldTotal: number
  stockTotal: number
}

/** Build the allocation-bar buckets from the overview payload. Pure + testable. */
export function computeAllocationTotals(data: DashboardData): AllocationTotals {
  const allFundItems = [...data.goals.flatMap((g) => g.funds), ...data.unallocated.funds]
  const sum = (items: typeof allFundItems) => items.reduce((total, f) => total + f.currentValue, 0)
  const fundTotal = sum(allFundItems.filter((f) => f.fundType !== 'etf'))
  const etfTotal = sum(allFundItems.filter((f) => f.fundType === 'etf'))
  const { bank: bankTotal, gold: goldTotal, stock: stockTotal } = data.byType
  return { fundTotal, etfTotal, bankTotal, goldTotal, stockTotal }
}

export interface OverviewLoadResult {
  data: DashboardData | null
  /** Raw error string from the response body, if any (untranslated). */
  error: string | null
  /** True when the failure was a 5xx / network reject (incl. the SW's synthetic 503). */
  transient: boolean
  /** True when `data` came from the stale cache rather than a fresh response. */
  fromCache: boolean
}

/**
 * Load the dashboard overview with resilience against slow cold starts.
 *
 * The service worker aborts a slow `/api/v1` request and substitutes a
 * synthetic `{ error: 'Offline' }` 503. A single such hiccup used to blank the
 * dashboard to a hard error. Here we retry once (the retry hits a now-warm
 * function) and, if it still fails transiently, fall back to the last cached
 * snapshot — surfacing an error only when there is genuinely nothing to show.
 */
export async function loadOverview(deps: {
  fetchFn?: typeof fetch
  getCache: (allowStale: boolean) => DashboardData | null
  setCache: (data: DashboardData) => void
  retries?: number
}): Promise<OverviewLoadResult> {
  const fetchFn = deps.fetchFn ?? fetch
  const retries = deps.retries ?? 1

  let lastError: string | null = null

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchFn(OVERVIEW_ENDPOINT, { cache: 'no-store' })
      if (res.ok) {
        const data = (await res.json()) as DashboardData
        deps.setCache(data)
        return { data, error: null, transient: false, fromCache: false }
      }

      const body = (await res.json().catch(() => ({}))) as { error?: string }
      lastError = body.error ?? null
      // 5xx (including the SW's synthetic 503) is transient → worth a retry.
      // A 4xx is a definitive answer (e.g. 401) — surface it immediately.
      if (res.status < 500) {
        return { data: null, error: lastError, transient: false, fromCache: false }
      }
      if (attempt < retries) continue
      break // transient but out of retries → fall through to the cache
    } catch {
      // Network rejection — transient.
      lastError = null
      if (attempt < retries) continue
      break
    }
  }

  // All attempts failed transiently. Prefer a stale snapshot over an error screen.
  const cached = deps.getCache(true)
  if (cached) return { data: cached, error: null, transient: true, fromCache: true }
  return { data: null, error: lastError, transient: true, fromCache: false }
}

/**
 * Decide the banner text for a load result. Returns null when there is data to
 * show (no banner). Transient failures map to the localized generic error so
 * the raw service-worker "Offline" string never reaches the user.
 */
export function overviewErrorText(result: OverviewLoadResult, genericError: string): string | null {
  if (result.data) return null
  if (result.transient) return genericError
  return result.error ?? genericError
}
