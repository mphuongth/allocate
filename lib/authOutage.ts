import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'

// What to do when Supabase Auth does not answer. On the free instance it is swapped
// out after a few idle minutes, so the first visit in days meets it at its slowest.

/**
 * Supabase Auth could not say whether the session is good — it was unreachable
 * or failed on its side. Not the same answer as "signed out".
 */
export class AuthUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Supabase Auth is unavailable', { cause })
    this.name = 'AuthUnavailableError'
  }
}

/**
 * Auth failed to answer, as opposed to answering "no". A retryable fetch error is
 * a network failure or a 502/503/504; any other 5xx is Auth's own fault too,
 * and a 429 is Auth declining to answer for now. Everything else — no session,
 * a rejected token — is a real "not signed in".
 */
export function isAuthOutage(error: unknown): boolean {
  if (isAuthRetryableFetchError(error)) return true
  if (!isAuthError(error) || typeof error.status !== 'number') return false
  return error.status === 429 || error.status >= 500
}

// Long enough for a sleeping Auth service to wake, which takes seconds, and short of
// the 25 s Vercel gives the proxy to start answering and the 30 s at which the service
// worker drops an API call.
export const AUTH_DEADLINE_MS = 15_000

/**
 * Wait for Auth, but not for ever: nothing in supabase-js bounds a request, so a
 * screen kept its skeleton for as long as the service hung.
 */
export async function withAuthDeadline<T>(asked: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AuthUnavailableError(`no answer in ${AUTH_DEADLINE_MS} ms`)), AUTH_DEADLINE_MS)
  })
  try {
    return await Promise.race([asked, deadline])
  } finally {
    clearTimeout(timer)
  }
}

const WORDS = {
  vi: { title: 'Chưa kết nối được', body: 'Dịch vụ đăng nhập đang phản hồi chậm. Bạn chưa bị đăng xuất, và dữ liệu vẫn còn nguyên. Hãy thử lại sau ít giây.', retry: 'Thử lại' },
  en: { title: 'Could not connect', body: 'The sign-in service is slow to answer. You have not been signed out, and your data is safe. Try again in a few seconds.', retry: 'Try again' },
}

/**
 * The page sent when a session could not be renewed. Plain HTML: it stands in for the
 * app before anything of it is rendered. The link's empty address is the page asked for.
 */
export function authUnavailablePage(locale: keyof typeof WORDS): string {
  const { title, body, retry } = WORDS[locale]
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;font:15px/1.55 system-ui,sans-serif;background:#f7f6f2;color:#202a33}
main{max-width:360px;text-align:center}h1{margin:0 0 8px;font-size:20px}p{margin:0 0 20px}
a{display:inline-block;padding:12px 24px;border-radius:10px;background:#122b45;color:#fff;font-weight:600;text-decoration:none}
@media (prefers-color-scheme:dark){body{background:#0f1a26;color:#e8ecf0}a{background:#24476b}}
</style></head><body><main><h1>${title}</h1><p>${body}</p><a href="">${retry}</a></main></body></html>`
}
