// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createServerClient } from '@supabase/ssr'
import type { NextRequest } from 'next/server'

// The real Supabase client on both ends, with only the network stubbed. Whether
// a session came from a reset link is known only through what the SDK stored
// when the reset was requested and hands back at the exchange, so a mock of the
// SDK would prove nothing about it (#841).
const jar = new Map<string, { value: string; options?: Record<string, unknown> }>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, { value }]) => ({ name, value })),
    set: (name: string, value: string, options?: Record<string, unknown>) => { jar.set(name, { value, options }) },
  }),
}))

import { GET } from '../route'

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

/** The browser that asks: a client sharing the cookie jar the callback reads. */
const requester = () =>
  createServerClient('http://supabase.test', 'anon', {
    cookies: {
      getAll: () => [...jar].map(([name, { value }]) => ({ name, value })),
      setAll: (all) => all.forEach(({ name, value, options }) => { jar.set(name, { value, options }) }),
    },
  })

const open = (query: string) => GET({ url: `http://localhost/auth/callback?${query}` } as unknown as NextRequest)

beforeEach(() => {
  jar.clear()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon')
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/recover')) return json({})
    if (url.includes('/signup')) return json({ id: 'u1', email: 'a@b.c' })
    if (url.includes('/token')) {
      return json({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: { id: 'u1', email: 'a@b.c' } })
    }
    throw new Error(`unexpected request: ${url}`)
  }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('GET /auth/callback — a working password-reset link (#841)', () => {
  it('opens the new-password page, marked for the account the link was for', async () => {
    await requester().auth.resetPasswordForEmail('a@b.c')
    const res = await open('flow=recovery&code=good')

    expect(res.headers.get('location')).toBe('http://localhost/auth/reset-password')
    const marker = jar.get('cairn-recovery')
    expect(marker?.value).toBe('u1')
    expect(marker?.options).toMatchObject({ path: '/auth/reset-password', sameSite: 'lax', maxAge: 1800 })
  })

  it('leaves a sign-up confirmation on its usual path, unmarked', async () => {
    await requester().auth.signUp({ email: 'a@b.c', password: 'secret123' })
    const res = await open('flow=recovery&code=good')

    expect(res.headers.get('location')).toBe('http://localhost/auth/complete')
    expect(jar.has('cairn-recovery')).toBe(false)
  })

  it('refuses a link opened in a browser that did not ask for it', async () => {
    const res = await open('flow=recovery&code=good')
    expect(res.headers.get('location')).toBe('http://localhost/auth/forgot-password?error=link')
    expect(jar.has('cairn-recovery')).toBe(false)
  })
})
