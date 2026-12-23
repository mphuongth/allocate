// How the month screens pace their reads. Planning and the savings challenge load
// the same month side by side, so they share these.

/**
 * How long a newly chosen month has to stay on screen before it is loaded.
 * Stepping from December to March passes eight months nobody wants to read, and
 * loading each of them left the one that was wanted queueing behind the rest.
 */
export const MONTH_SETTLE_MS = 300

/**
 * Waits before each automatic re-read of a month that failed to load. A failed
 * read is almost always a backend that is waking up or briefly busy. Reads only:
 * a write that fails is reported, never repeated on its own.
 */
export const READ_RETRY_DELAYS_MS = [1_500, 4_000]

/** Past this long since the first attempt, a failed load is reported instead. */
export const READ_RETRY_WINDOW_MS = 15_000
