import { describe, it, expect, vi, beforeEach } from 'vitest'

// Production CSP is nonce-based (`script-src 'self' 'nonce-…' 'strict-dynamic'`,
// no 'unsafe-inline'), so an un-nonced inline <script> returned as raw HTML is
// blocked — the old callback error page's 2-second JS redirect never fired and
// the user got stuck (#516). A failed code exchange must instead navigate via a
// plain server-side redirect (no script at all).
const h = vi.hoisted(() => ({ exchangeError: null as unknown }))

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: { exchangeCodeForSession: async () => ({ data: { user: null, session: null }, error: h.exchangeError }) },
  }),
}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}))

import { GET } from '../route'
import type { NextRequest } from 'next/server'

const req = (url: string) => ({ url } as unknown as NextRequest)

beforeEach(() => {
  h.exchangeError = null
})

describe('GET /auth/callback — CSP-safe failure navigation (#516)', () => {
  // Not straight to /dashboard: this is a server redirect, so nothing has told
  // the service worker that the account changed. If a previous account still
  // owned the caches, that dashboard navigation could be answered from their
  // cached HTML — which carries *their* ownership claim and re-asserts it (#565).
  // /auth/complete hands ownership over first, and has no cached entry of its
  // own to be served from.
  it('redirects through the ownership handoff on a successful code exchange', async () => {
    const res = await GET(req('http://localhost/auth/callback?code=good'))
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
    expect(res.headers.get('location')).toContain('/auth/complete')
  })

  it('redirects to the dedicated error page (no inline script) when the exchange fails', async () => {
    h.exchangeError = { message: 'invalid grant' }
    const res = await GET(req('http://localhost/auth/callback?code=bad'))
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
    expect(res.headers.get('location')).toContain('/auth/auth-code-error')
    // A redirect has no body — but assert no executable script is ever returned.
    expect(await res.text()).not.toContain('<script')
  })

  it('redirects to the error page when no code is present at all', async () => {
    const res = await GET(req('http://localhost/auth/callback'))
    expect(res.headers.get('location')).toContain('/auth/auth-code-error')
    expect(await res.text()).not.toContain('<script')
  })
})

describe('GET /auth/callback — a password-reset link that does not work (#841)', () => {
  // The person came for a new password, so they land where they can ask again,
  // not on the generic sign-in failure page.
  it('goes back to the reset request when the code cannot be exchanged', async () => {
    h.exchangeError = { message: 'flow state expired' }
    const res = await GET(req('http://localhost/auth/callback?flow=recovery&code=used'))
    expect(res.headers.get('location')).toBe('http://localhost/auth/forgot-password?error=link')
  })

  it('does the same when Supabase refused the link and sent no code', async () => {
    const res = await GET(req('http://localhost/auth/callback?flow=recovery&error=access_denied&error_code=otp_expired'))
    expect(res.headers.get('location')).toBe('http://localhost/auth/forgot-password?error=link')
  })

  it('takes no destination from the link', async () => {
    for (const query of ['code=good&next=https://evil.example', 'flow=https://evil.example', 'flow=recovery&next=//evil.example']) {
      const res = await GET(req(`http://localhost/auth/callback?${query}`))
      expect(new URL(res.headers.get('location')!).origin, query).toBe('http://localhost')
      expect(res.headers.get('location'), query).not.toContain('evil')
    }
  })

  // `flow` is only text in a link: it must not turn an ordinary sign-in into a
  // session allowed to set a password.
  it('does not take the link\'s word for it that a session is a recovery one', async () => {
    const res = await GET(req('http://localhost/auth/callback?flow=recovery&code=signup-code'))
    expect(res.headers.get('location')).toBe('http://localhost/auth/complete')
  })
})
