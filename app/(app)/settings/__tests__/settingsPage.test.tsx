import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// The page needs a name, an email and how the account signs in, and the session's
// signed token carries all three. Asking Supabase Auth for them held the whole page
// back, the sign-out button with it, for as long as that service took to wake up.

const getUser = vi.fn()
const getSessionUser = vi.fn()

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser } }),
}))
vi.mock('@/lib/sessionUser', () => ({ getSessionUser: () => getSessionUser() }))

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}))

vi.mock('../SettingsClient', () => ({
  default: ({ email, displayName, canChangePassword }: { email: string; displayName: string; canChangePassword: boolean }) => (
    <div data-testid="settings">{`${email}|${displayName}|${canChangePassword}`}</div>
  ),
}))

async function renderSettings() {
  const { default: SettingsPage } = await import('../page')
  render(await SettingsPage())
}

const user = { id: 'u1', email: 'mai.tran@example.com', providers: ['email'] }

describe('settings page', () => {
  beforeEach(() => {
    getUser.mockReset()
    getSessionUser.mockReset()
  })

  it('shows the signed-in user without asking the Auth server', async () => {
    getSessionUser.mockResolvedValue({ ...user, displayName: 'Mai' })
    await renderSettings()
    expect(screen.getByTestId('settings')).toHaveTextContent('mai.tran@example.com|Mai|true')
    expect(getUser).not.toHaveBeenCalled()
  })

  it('takes the name from the email when the account has none', async () => {
    getSessionUser.mockResolvedValue(user)
    await renderSettings()
    expect(screen.getByTestId('settings')).toHaveTextContent('mai.tran@example.com|Mai|true')
  })

  it('offers no password to change to an account that signs in with Google only', async () => {
    getSessionUser.mockResolvedValue({ ...user, providers: ['google'] })
    await renderSettings()
    expect(screen.getByTestId('settings')).toHaveTextContent('|false')
  })

  it('still renders when Supabase Auth is unreachable', async () => {
    getSessionUser.mockRejectedValue(new Error('Supabase Auth is unavailable'))
    await renderSettings()
    expect(screen.getByTestId('settings')).toBeInTheDocument()
  })
})
