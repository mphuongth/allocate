import { createServerClient } from '@supabase/ssr'
import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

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
function isAuthOutage(error: unknown): boolean {
  if (isAuthRetryableFetchError(error)) return true
  if (!isAuthError(error) || typeof error.status !== 'number') return false
  return error.status === 429 || error.status >= 500
}

export async function createSupabaseServerClient() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options)
            })
          } catch {
            // Called from a Server Component — session refresh is handled by middleware
          }
        },
      },
    }
  )

  // Every route reads `if (!user) return 401`, and getUser also returns a null
  // user when Auth simply could not be reached. That 401 is what the browser
  // treats as "your session ended" (lib/sessionExpiry.ts), so an Auth blip put
  // the sign-in-again dialog over a session that was fine — and signing in again
  // bounced straight back to the same failing screen. Throwing here makes an
  // outage fail as a server error instead, which every caller already shows as
  // "couldn't load — try again": the right message, with a retry that can work.
  const getUser = supabase.auth.getUser.bind(supabase.auth)
  supabase.auth.getUser = async (...args: Parameters<typeof getUser>) => {
    const result = await getUser(...args)
    if (result.error && isAuthOutage(result.error)) throw new AuthUnavailableError(result.error)
    return result
  }

  return supabase
}
