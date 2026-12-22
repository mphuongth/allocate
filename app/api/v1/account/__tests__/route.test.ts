import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { getUser, signOut, deleteUser, adminClient } = vi.hoisted(() => {
  const deleteUser = vi.fn()
  return { getUser: vi.fn(), signOut: vi.fn(), deleteUser, adminClient: vi.fn() }
})

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser, signOut } }),
}))
vi.mock('@/lib/supabase-admin', () => ({ createSupabaseAdminClient: adminClient }))

import { DELETE } from '../route'

const call = (body: unknown) =>
  DELETE(new NextRequest('http://localhost/api/v1/account', { method: 'DELETE', body: JSON.stringify(body) }))

describe('DELETE /api/v1/account', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getUser.mockReset().mockResolvedValue({ data: { user: { id: 'me', email: 'Me@Example.com' } } })
    signOut.mockReset().mockResolvedValue({ error: null })
    deleteUser.mockReset().mockResolvedValue({ data: {}, error: null })
    adminClient.mockReset().mockReturnValue({ auth: { admin: { deleteUser } } })
  })

  it('deletes the signed-in account, then drops its session', async () => {
    const res = await call({ confirm: ' me@example.com ' })
    expect(res.status).toBe(204)
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith('me')
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('takes the account from the session, whatever the body names', async () => {
    await call({ confirm: 'me@example.com', user_id: 'victim', id: 'victim' })
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith('me')
  })

  it('refuses without a session', async () => {
    getUser.mockResolvedValue({ data: { user: null } })
    expect((await call({ confirm: 'me@example.com' })).status).toBe(401)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  // A tab left open on one account while another signed in elsewhere: the email
  // it confirms is not the session's, so nothing may be deleted.
  it.each([{ confirm: 'other@example.com' }, { confirm: '' }, { confirm: null }, {}])('refuses the confirmation %j', async (body) => {
    expect((await call(body)).status).toBe(400)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it('refuses an account whose email is unknown rather than matching it with nothing', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'me' } } })
    expect((await call({ confirm: '' })).status).toBe(400)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it('keeps the session when the deletion fails', async () => {
    deleteUser.mockResolvedValue({ data: {}, error: { message: 'db says no' } })
    const res = await call({ confirm: 'me@example.com' })
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('db says no')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('answers 500 where the admin key is not configured', async () => {
    adminClient.mockReturnValue(null)
    expect((await call({ confirm: 'me@example.com' })).status).toBe(500)
  })

  it('still answers that the account is gone when clearing the session fails', async () => {
    signOut.mockRejectedValue(new Error('network'))
    expect((await call({ confirm: 'me@example.com' })).status).toBe(204)
  })
})
