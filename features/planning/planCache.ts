// The planning page's per-month localStorage snapshots. Out of the page itself so
// a write made elsewhere (a recurring saving added from a goal) can drop them too.
const PREFIX = 'planningCache_'

export const planCacheKey = (month: number, year: number) => `${PREFIX}${month}_${year}`

// Every month's snapshot, not just the one on screen: a fixed expense or a
// recurring saving edited in one month is a line of the others too.
export function bustPlanCaches() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) localStorage.removeItem(key)
    }
  } catch {}
}
