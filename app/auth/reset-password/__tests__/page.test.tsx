import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  marker: undefined as string | undefined,
  user: null as { id: string; email: string } | null,
  getSessionUser: vi.fn(),
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'cairn-recovery' && h.marker ? { value: h.marker } : undefined) }),
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect:${to}`) },
}))
vi.mock('@/lib/supabase-server', () => ({ createSupabaseServerClient: async () => ({}) }))
vi.mock('@/lib/sessionUser', () => ({ getSessionUser: h.getSessionUser }))
vi.mock('../ResetPasswordForm', () => ({ ResetPasswordForm: () => null }))

import ResetPasswordPage from '../page'

const REFUSED = 'redirect:/auth/forgot-password?error=link'

describe('reset-password page — who may set a password', () => {
  beforeEach(() => {
    h.marker = undefined
    h.user = { id: 'u1', email: 'a@b.c' }
    h.getSessionUser.mockReset().mockImplementation(async () => h.user)
  })

  it('turns away someone merely signed in, without touching their session', async () => {
    await expect(ResetPasswordPage()).rejects.toThrow(REFUSED)
    // Reading an expired session here would spend its refresh token on a page
    // that cannot store the new one.
    expect(h.getSessionUser).not.toHaveBeenCalled()
  })

  it('turns away a recovery whose session is gone', async () => {
    h.marker = 'u1'
    h.user = null
    await expect(ResetPasswordPage()).rejects.toThrow(REFUSED)
  })

  it('turns away a recovery that was for another account', async () => {
    h.marker = 'u2'
    await expect(ResetPasswordPage()).rejects.toThrow(REFUSED)
  })

  it('shows the form to the account the link was for', async () => {
    h.marker = 'u1'
    await expect(ResetPasswordPage()).resolves.toBeTruthy()
  })
})
