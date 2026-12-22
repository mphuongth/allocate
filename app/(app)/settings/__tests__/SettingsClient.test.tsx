import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import SettingsClient from '../SettingsClient'
import viMessages from '../../../../messages/vi.json'

// The page as it ships: both views at once (CSS picks one) over the real
// Vietnamese copy, so one test covers the phone and the desktop.

const { verify, updateUser, getSession, toastSuccess } = vi.hoisted(() => ({
  verify: vi.fn(),
  updateUser: vi.fn(),
  getSession: vi.fn(),
  toastSuccess: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/components/navigation/NavigationContext', () => ({
  useNavigation: () => ({ setMobileTopBar: vi.fn(), setUserName: vi.fn() }),
}))
vi.mock('@/components/layout/ThemeProvider', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn(), setTheme: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: vi.fn() } }))
vi.mock('@supabase/ssr', () => ({ createBrowserClient: () => ({ auth: { updateUser, getSession } }) }))
// The throwaway client that checks the current password.
vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => ({ auth: { signInWithPassword: verify, signOut: vi.fn().mockResolvedValue({ error: null }) } }),
}))

const authError = (status: number, code: string) => ({ __isAuthError: true, name: 'AuthApiError', status, code })

function renderSettings({ canChangePassword = true } = {}) {
  return render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      <SettingsClient email="minh@example.com" initials="M" displayName="Minh" canChangePassword={canChangePassword} />
    </NextIntlClientProvider>,
  )
}

/** Rows exist once per view; the desktop one comes with a test id. */
function openRow(name: string, view: 'desktop' | 'mobile') {
  const desktop = screen.getByTestId('desktop-settings-view')
  const row = screen.getAllByRole('button', { name }).find((b) => desktop.contains(b) === (view === 'desktop'))!
  return userEvent.click(row)
}

describe('SettingsClient', () => {
  beforeEach(() => {
    verify.mockReset().mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
    getSession.mockReset().mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    updateUser.mockReset().mockResolvedValue({ data: {}, error: null })
    toastSuccess.mockReset()
  })

  // The landing page invites everyone to sign up; the app is not internal (#886).
  it('version-label', () => {
    renderSettings()
    const labels = screen.getAllByText(/^Cairn v/)
    expect(labels).toHaveLength(2)
    for (const label of labels) expect(label).toHaveTextContent(/^Cairn v[\d.]+$/)
  })

  it('change-password-in-settings', async () => {
    renderSettings()
    for (const view of ['desktop', 'mobile'] as const) {
      await openRow('Đổi mật khẩu', view)
      const dialog = within(screen.getByRole('dialog', { name: 'Đổi mật khẩu' }))
      const current = dialog.getByLabelText('Mật khẩu hiện tại')
      const next = dialog.getByLabelText('Mật khẩu mới')
      const save = dialog.getByRole('button', { name: 'Lưu mật khẩu' })

      // Seven characters: refused here, nothing sent.
      await userEvent.type(current, 'old-secret')
      await userEvent.type(next, 'short-7')
      await userEvent.click(save)
      expect(dialog.getByRole('alert')).toHaveTextContent('Mật khẩu phải có ít nhất 8 ký tự.')
      expect(verify).not.toHaveBeenCalled()

      // An unlocked screen is not enough: the current password has to be right.
      verify.mockResolvedValueOnce({ data: { user: null }, error: authError(400, 'invalid_credentials') })
      await userEvent.type(next, '-more')
      await userEvent.click(save)
      expect(await dialog.findByText('Mật khẩu hiện tại không đúng.')).toBeInTheDocument()
      expect(updateUser).not.toHaveBeenCalled()

      await userEvent.click(save)
      await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Đã đổi mật khẩu'))
      expect(verify).toHaveBeenLastCalledWith({ email: 'minh@example.com', password: 'old-secret' })
      expect(updateUser).toHaveBeenCalledWith({ password: 'short-7-more', current_password: 'old-secret' })
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      for (const mock of [verify, updateUser, toastSuccess]) mock.mockClear()
    }
  })

  it('offers no password change to an account that has no password', () => {
    renderSettings({ canChangePassword: false })
    expect(screen.queryByRole('button', { name: 'Đổi mật khẩu' })).not.toBeInTheDocument()
  })

  it('does not touch the password of another account signed in since the page opened', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'someone-else' } } } })
    renderSettings()
    await openRow('Đổi mật khẩu', 'desktop')
    await userEvent.type(screen.getByLabelText('Mật khẩu hiện tại'), 'old-secret')
    await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'new-secret')
    await userEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Phiên làm việc đã hết hạn')
    expect(updateUser).not.toHaveBeenCalled()
  })
})
