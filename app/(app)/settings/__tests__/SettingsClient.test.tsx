import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import SettingsClient from '../SettingsClient'
import { reportSessionExpired, resetSessionExpiry, useSessionExpired } from '@/lib/sessionExpiry'
import viMessages from '../../../../messages/vi.json'

// The page as it ships: both views at once (CSS picks one) over the real
// Vietnamese copy, so one test covers the phone and the desktop.

const { verify, updateUser, getSession, toastSuccess, signOut, clearAppCaches, replace } = vi.hoisted(() => ({
  verify: vi.fn(),
  updateUser: vi.fn(),
  getSession: vi.fn(),
  toastSuccess: vi.fn(),
  signOut: vi.fn(),
  clearAppCaches: vi.fn(),
  replace: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace }) }))
vi.mock('@/components/navigation/NavigationContext', () => ({
  useNavigation: () => ({ setMobileTopBar: vi.fn(), setUserName: vi.fn() }),
}))
vi.mock('@/components/layout/ThemeProvider', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn(), setTheme: vi.fn() }),
}))
vi.mock('@/lib/clientCache', () => ({ clearAppCaches }))
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: vi.fn() } }))
vi.mock('@supabase/ssr', () => ({ createBrowserClient: () => ({ auth: { updateUser, getSession, signOut } }) }))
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

  describe('removing the account (#873)', () => {
    const fetchMock = vi.fn()

    /** Answers the one request under test; everything else the page loads is empty. */
    function answerWith(answer: () => Promise<Response>) {
      fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) =>
        url === '/api/v1/account' && init?.method === 'DELETE' ? answer() : new Response('{}'))
    }
    const deletions = () => fetchMock.mock.calls.filter(([url]) => url === '/api/v1/account')

    beforeEach(() => {
      vi.stubGlobal('fetch', fetchMock)
      resetSessionExpiry()
      signOut.mockReset().mockResolvedValue({ error: null })
      clearAppCaches.mockReset().mockResolvedValue(undefined)
      replace.mockReset()
    })
    afterEach(() => vi.unstubAllGlobals())

    it('delete-account', async () => {
      answerWith(async () => new Response(null, { status: 204 }))
      for (const view of ['desktop', 'mobile'] as const) {
        const { unmount } = renderSettings()
        await openRow('Xóa tài khoản', view)
        const dialog = within(screen.getByRole('dialog', { name: 'Xóa tài khoản' }))
        expect(dialog.getByText(/mục tiêu.*giao dịch.*kế hoạch/i)).toBeInTheDocument()
        expect(dialog.getByText(/không thể hoàn tác/i)).toBeInTheDocument()

        // Nothing can be sent until the account's own email is typed.
        const confirm = dialog.getByRole('button', { name: 'Xóa vĩnh viễn' })
        const email = dialog.getByLabelText(/minh@example\.com/)
        expect(confirm).toBeDisabled()
        await userEvent.type(email, 'minh@example.co')
        expect(confirm).toBeDisabled()
        await userEvent.type(email, 'm')
        await userEvent.click(confirm)

        // Signed out, caches dropped, and out on the public page.
        await waitFor(() => expect(replace).toHaveBeenCalledWith('/'))
        expect(deletions()).toHaveLength(1)
        expect(JSON.parse(deletions()[0][1].body)).toEqual({ confirm: 'minh@example.com' })
        expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
        expect(clearAppCaches).toHaveBeenCalledTimes(1)
        expect(toastSuccess).toHaveBeenCalledWith('Đã xóa tài khoản của bạn')

        unmount()
        for (const mock of [fetchMock, signOut, clearAppCaches, replace, toastSuccess]) mock.mockClear()
      }
    })

    async function confirmDeletion() {
      renderSettings()
      await openRow('Xóa tài khoản', 'desktop')
      await userEvent.type(screen.getByLabelText(/minh@example\.com/), 'minh@example.com')
      await userEvent.click(screen.getByRole('button', { name: 'Xóa vĩnh viễn' }))
    }

    it('stays signed in and says so when the server refuses', async () => {
      answerWith(async () => new Response('{}', { status: 500 }))
      await confirmDeletion()
      expect(await screen.findByRole('alert')).toHaveTextContent('Không xóa được tài khoản')
      expect(signOut).not.toHaveBeenCalled()
      expect(clearAppCaches).not.toHaveBeenCalled()

      // The tab went quiet for its own sign-out; a real expiry is news again.
      const { result } = renderHook(() => useSessionExpired())
      reportSessionExpired()
      await waitFor(() => expect(result.current).toBe(true))
    })

    it('does not claim either way when the answer never arrives', async () => {
      answerWith(async () => { throw new TypeError('network') })
      await confirmDeletion()
      expect(await screen.findByRole('alert')).toHaveTextContent('chưa rõ tài khoản đã xóa hay chưa')
      expect(replace).not.toHaveBeenCalled()
    })

    it('cannot be closed while the deletion is running', async () => {
      answerWith(() => new Promise(() => {}))
      await confirmDeletion()
      await userEvent.keyboard('{Escape}')
      expect(screen.getByRole('dialog', { name: 'Xóa tài khoản' })).toBeInTheDocument()
    })

    it('hands over to the session-ended dialog when the session is gone', async () => {
      answerWith(async () => new Response('{}', { status: 401 }))
      const { result } = renderHook(() => useSessionExpired())
      await confirmDeletion()
      await waitFor(() => expect(result.current).toBe(true))
    })
  })
})
