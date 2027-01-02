import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
} from '@supabase/supabase-js'
import { AUTH_DEADLINE_MS, AuthUnavailableError } from '../authOutage'

// Every API route asks `supabase.auth.getUser()` and answers 401 when the user
// comes back null. But getUser also comes back null when Supabase Auth simply
// could not be reached — a network blip, a 502/503/504, a cold Auth service.
// That 401 told the browser the session had ended, so the "session ended"
// dialog appeared over a session that was fine, and "Sign in again" bounced
// straight back to the dashboard. "Auth is down" must not read as "signed out".

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: h.getUser } }),
}))

const user = { id: 'user-1', email: 'a@b.c' }

describe('createSupabaseServerClient().auth.getUser', () => {
  beforeEach(() => {
    h.getUser.mockReset()
  })

  it('returns the user when Auth confirms the session', async () => {
    h.getUser.mockResolvedValue({ data: { user }, error: null })
    const { createSupabaseServerClient } = await import('../supabase-server')
    const supabase = await createSupabaseServerClient()

    await expect(supabase.auth.getUser()).resolves.toEqual({ data: { user }, error: null })
  })

  it('still reports no user when there is no session — a genuine 401', async () => {
    const result = { data: { user: null }, error: new AuthSessionMissingError() }
    h.getUser.mockResolvedValue(result)
    const { createSupabaseServerClient } = await import('../supabase-server')
    const supabase = await createSupabaseServerClient()

    await expect(supabase.auth.getUser()).resolves.toBe(result)
  })

  it('still reports no user when Auth rejects the token — a genuine 401', async () => {
    const result = { data: { user: null }, error: new AuthApiError('invalid JWT', 403, 'bad_jwt') }
    h.getUser.mockResolvedValue(result)
    const { createSupabaseServerClient } = await import('../supabase-server')
    const supabase = await createSupabaseServerClient()

    await expect(supabase.auth.getUser()).resolves.toBe(result)
  })

  it('throws instead of reporting no user when Auth could not be reached', async () => {
    h.getUser.mockResolvedValue({
      data: { user: null },
      error: new AuthRetryableFetchError('fetch failed', 0),
    })
    const { createSupabaseServerClient } = await import('../supabase-server')
    const supabase = await createSupabaseServerClient()

    await expect(supabase.auth.getUser()).rejects.toBeInstanceOf(AuthUnavailableError)
  })

  it('throws instead of reporting no user when Auth is rate-limiting', async () => {
    h.getUser.mockResolvedValue({
      data: { user: null },
      error: new AuthApiError('too many requests', 429, 'over_request_rate_limit'),
    })
    const { createSupabaseServerClient } = await import('../supabase-server')
    const supabase = await createSupabaseServerClient()

    await expect(supabase.auth.getUser()).rejects.toBeInstanceOf(AuthUnavailableError)
  })

  it('throws instead of reporting no user when Auth answered with a server error', async () => {
    h.getUser.mockResolvedValue({
      data: { user: null },
      error: new AuthApiError('internal error', 500, 'unexpected_failure'),
    })
    const { createSupabaseServerClient } = await import('../supabase-server')
    const supabase = await createSupabaseServerClient()

    await expect(supabase.auth.getUser()).rejects.toBeInstanceOf(AuthUnavailableError)
  })

  // Nothing bounded the wait: a screen kept its skeleton for as long as Auth hung.
  it('throws when Auth never answers, instead of waiting with it', async () => {
    vi.useFakeTimers()
    try {
      h.getUser.mockReturnValue(new Promise(() => {}))
      const { createSupabaseServerClient } = await import('../supabase-server')
      const supabase = await createSupabaseServerClient()
      const outcome = expect(supabase.auth.getUser()).rejects.toBeInstanceOf(AuthUnavailableError)
      await vi.advanceTimersByTimeAsync(AUTH_DEADLINE_MS)
      await outcome
    } finally { vi.useRealTimers() }
  })
})
