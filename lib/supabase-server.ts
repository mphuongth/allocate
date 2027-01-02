import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { AuthUnavailableError, isAuthOutage, withAuthDeadline } from './authOutage'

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
  // No answer at all counts as an outage too, once the deadline passes.
  const getUser = supabase.auth.getUser.bind(supabase.auth)
  supabase.auth.getUser = async (...args: Parameters<typeof getUser>) => {
    const result = await withAuthDeadline(getUser(...args))
    if (result.error && isAuthOutage(result.error)) throw new AuthUnavailableError(result.error)
    return result
  }

  return supabase
}
