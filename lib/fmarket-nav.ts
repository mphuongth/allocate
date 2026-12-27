import { boundedFetchText } from './boundedFetch'

// Every fund NAV in the app now comes from one place: Fmarket's public product
// feed, which is the distributor the funds themselves publish through.
//
// It replaced four per-provider scrapers because all four had rotted in
// different ways and one of them was unfixable:
//   - VinaCapital sits entirely behind Cloudflare. Every HTML path answers 403
//     with a challenge page to any datacenter IP, so no server-side scrape can
//     work — not a regex problem, an access problem.
//   - SSIAM's fund pages grew past 6 MB, over the scrape byte cap.
//   - VCBF embeds all seven of its funds in one blob and the scraper mapped only
//     three by URL substring; the other four silently fell through to the bond
//     fund's price, so VCBF-BCF was stored ~60% low with no error at all.
//   - Dragon Capital worked, but only via a 15-request fan-out over fund codes.
//
// One request now covers all of them, and the values were verified row-by-row
// against each provider's own site before the switch.
export const FMARKET_FILTER_URL = 'https://api.fmarket.vn/res/products/filter'

// The feed is a filter endpoint, so it needs a body even to list everything.
// pageSize is well above the ~68 funds it currently returns: paginating would
// mean a second request whose only job is to discover it wasn't needed, and a
// short page would silently drop funds rather than fail.
const FILTER_BODY = {
  types: ['NEW_FUND', 'TRADING_FUND'],
  issuerIds: [],
  sortOrder: 'DESC',
  sortField: 'navTo6Months',
  page: 1,
  pageSize: 500,
  isIpo: false,
  fundAssetTypes: [],
  bondRemainPeriods: [],
  searchField: '',
  isBuyByReward: false,
  thirdAppIds: [],
}

// Fund codes are written inconsistently by humans and by providers alike:
// "VCBF-BCF", "VCBFBCF", "vcbf bcf" and "SSI-SCA" vs "SSISCA" are all the same
// fund. Comparing on letters and digits only makes those collapse to one key.
// Takes unknown rather than string: the code arrives from a PostgREST row, and
// a shape surprise there must degrade to "this fund can't be matched" — one
// per-fund error — rather than throw and abandon the refresh for every fund.
export function normalizeFundCode(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export type NavIndex = Map<string, number>

type FmarketRow = { shortName?: unknown; code?: unknown; name?: unknown; nav?: unknown; dataFundAssetType?: unknown }

// Builds the lookup from BOTH identifiers each row carries — `shortName` is the
// hyphenated form ("VCBF-BCF") and `code` the compact one ("VCBFBCF") — because
// a stored fund code may have been copied from either.
export function buildNavIndex(rows: unknown): NavIndex {
  if (!Array.isArray(rows)) throw new Error('Fmarket: product list was not an array')

  const index: NavIndex = new Map()
  for (const row of rows as FmarketRow[]) {
    const nav = row?.nav
    // A fund that hasn't priced yet reports nav 0. Indexing it would let a
    // refresh overwrite a good NAV with zero, which the DB's nav >= 0.01 check
    // would then reject as a confusing write failure rather than a skip.
    if (typeof nav !== 'number' || !isFinite(nav) || nav <= 0) continue
    for (const id of [row?.shortName, row?.code]) {
      if (typeof id === 'string' && id.trim() !== '') index.set(normalizeFundCode(id), nav)
    }
  }

  if (index.size === 0) throw new Error('Fmarket: product list contained no priced funds')
  return index
}

/** A fund a user can pick: its code, its price today, and its full name and type when the feed states them. */
export interface SupportedFund { code: string; nav: number; name?: string; type?: 'equity' | 'debt' | 'balanced' }

// The feed's own three kinds, by the code its filter takes and by the name it prints.
// Anything else (a money-market fund, a kind added later) is left out, and the user
// is asked: a wrong type would put the fund in the wrong part of the allocation.
const FEED_TYPES: Record<string, SupportedFund['type']> = {
  STOCK: 'equity', 'QUỸ CỔ PHIẾU': 'equity',
  BOND: 'debt', 'QUỸ TRÁI PHIẾU': 'debt',
  BALANCED: 'balanced', 'QUỸ CÂN BẰNG': 'balanced',
}
function feedType(raw: unknown): SupportedFund['type'] {
  if (!raw || typeof raw !== 'object') return undefined
  const { code, name } = raw as { code?: unknown; name?: unknown }
  const said = [code, name].flatMap((v) => (typeof v === 'string' && FEED_TYPES[v.normalize('NFC').trim().toUpperCase()]) || [])
  return said.every((t) => t === said[0]) ? said[0] : undefined
}

// The same rows as a list to choose from. Only the fields the index reads are
// relied on; `name` is shown when it is there and is not a repeat of the code, and
// the type only where the feed names one this app has.
export function buildSupportedFunds(rows: unknown): SupportedFund[] {
  if (!Array.isArray(rows)) return []
  const byCode = new Map<string, SupportedFund>()
  for (const row of rows as FmarketRow[]) {
    const code = [row?.shortName, row?.code].find((id): id is string => typeof id === 'string' && id.trim() !== '')?.trim()
    const nav = row?.nav
    if (!code || typeof nav !== 'number' || !isFinite(nav) || nav <= 0) continue
    const name = typeof row?.name === 'string' ? row.name.trim() : ''
    const type = feedType(row?.dataFundAssetType)
    byCode.set(normalizeFundCode(code), {
      code: code.toUpperCase(), nav,
      ...(type ? { type } : {}),
      ...(name && normalizeFundCode(name) !== normalizeFundCode(code) ? { name } : {}),
    })
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code))
}

// Short-lived reuse of the last good index, shared by every caller in a warm
// instance. NAVs move once a business day, so the staleness this can introduce
// is far below the resolution of the data — while the burst it absorbs is real:
// the write-time code check runs on user-driven saves, and without this each one
// pulled the whole ~270 KB product list from the provider.
//
// Deliberately not a substitute for a durable rate limit, which the refresh
// routes still carry: this bounds what one warm instance costs the provider, not
// what a fleet of cold ones does.
const INDEX_TTL_MS = 60_000
interface Feed { index: NavIndex; funds: SupportedFund[] }
let cached: ({ at: number } & Feed) | null = null

// The request currently in flight, if any. Storing only the *resolved* index
// leaves a stampede: concurrent callers all miss the cache before the first
// response lands, and each starts its own full-feed fetch — the outbound
// semaphore then paces them 6 at a time rather than preventing them. Sharing the
// promise collapses any burst into one upstream request.
let inFlight: Promise<Feed> | null = null

// Exported for tests: module state outlives a single test file otherwise.
export function clearFmarketNavCache(): void {
  cached = null
  inFlight = null
}

export async function fetchFmarketNavIndex(now: number = Date.now()): Promise<NavIndex> {
  return (await fetchFeed(now)).index
}

/** Every fund the feed prices, by code. Throws when the feed can't be read. */
export async function fetchSupportedFunds(now: number = Date.now()): Promise<SupportedFund[]> {
  return (await fetchFeed(now)).funds
}

async function fetchFeed(now: number): Promise<Feed> {
  if (cached && now - cached.at < INDEX_TTL_MS) return cached

  // Join the request already running rather than starting a second one. A
  // rejection reaches every joiner, which is what they'd each have got anyway,
  // and `inFlight` is cleared either way so the next caller retries rather than
  // inheriting a stale failure.
  if (inFlight) return inFlight

  inFlight = fetchFeedUncached(now)
  try {
    return await inFlight
  } finally {
    inFlight = null
  }
}

async function fetchFeedUncached(now: number): Promise<Feed> {
  const body = await boundedFetchText(FMARKET_FILTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'application/json',
    },
    body: JSON.stringify(FILTER_BODY),
  })

  let rows: unknown
  try {
    rows = (JSON.parse(body) as { data?: { rows?: unknown } })?.data?.rows
  } catch {
    throw new Error('Fmarket: response was not JSON')
  }

  // Only a validated index is cached. Caching a throw would turn one bad
  // response into a minute of failures for every caller.
  const feed = { index: buildNavIndex(rows), funds: buildSupportedFunds(rows) }
  cached = { at: now, ...feed }
  return feed
}

// Exact match on the normalized code, then a unique-suffix fallback so a fund
// stored as bare "BCF" still resolves to "VCBFBCF". The fallback insists on
// exactly one candidate: an ambiguous suffix must fail loudly for that one fund
// rather than pick a plausible neighbour and store a wrong price, which is the
// exact failure mode the VCBF scraper had.
export function lookupFundNav(index: NavIndex, code: unknown): number | null {
  const key = normalizeFundCode(code)
  if (key === '') return null

  const exact = index.get(key)
  if (exact !== undefined) return exact

  const candidates = new Set<number>()
  for (const [indexed, nav] of index) {
    if (indexed.endsWith(key)) candidates.add(nav)
  }

  return candidates.size === 1 ? [...candidates][0] : null
}

// Answers "would automatic pricing actually find this fund?" at write time, so a
// code that can never price is rejected while the user is still looking at the
// form — rather than saved happily and discovered broken at the next sync.
//
// Returns null for "couldn't check". The upstream feed being down says nothing
// about the code, and must not stop someone editing their own fund: callers are
// expected to fail OPEN on null. That is the opposite of the refresh routes,
// which fail closed — there, an unverifiable price is a price not worth storing;
// here, an unverifiable code is no reason to block a save.
export async function isFundCodePriceable(code: unknown): Promise<boolean | null> {
  if (normalizeFundCode(code) === '') return false
  try {
    const index = await fetchFmarketNavIndex()
    return lookupFundNav(index, code) !== null
  } catch {
    return null
  }
}
