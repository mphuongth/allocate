import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LoginPage from '../page'
import ForgotPasswordPage from '../../forgot-password/page'
import { ResetPasswordForm } from '../../reset-password/ResetPasswordForm'

const { signInMock, resetMock, updateUserMock, getSessionMock, pushMock, refreshMock, announceCacheOwnerMock, searchParams } = vi.hoisted(() => ({
  signInMock: vi.fn(),
  resetMock: vi.fn(),
  updateUserMock: vi.fn(),
  getSessionMock: vi.fn(),
  searchParams: {} as Record<string, string | undefined>,
  pushMock: vi.fn(),
  refreshMock: vi.fn(),
  announceCacheOwnerMock: vi.fn(async () => {}),
}))

vi.mock('@/lib/clientCache', () => ({
  announceCacheOwner: (...args: unknown[]) => announceCacheOwnerMock(...(args as [])),
}))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
  useSearchParams: () => ({ get: (key: string) => searchParams[key] ?? null }),
}))

vi.mock('@supabase/ssr', () => ({
  createBrowserClient: () => ({
    auth: {
      signInWithPassword: signInMock,
      resetPasswordForEmail: resetMock,
      updateUser: updateUserMock,
      getSession: getSessionMock,
    },
  }),
}))

async function submitLogin() {
  await userEvent.type(screen.getByLabelText(/email/i), 'user@example.com')
  await userEvent.type(screen.getByLabelText(/password/i), 'secret123')
  await userEvent.click(screen.getByRole('button', { name: /loginBtn/i }))
}

describe('LoginPage — navigation after successful sign-in', () => {
  let assignMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    for (const key of Object.keys(searchParams)) delete searchParams[key]
    signInMock.mockReset()
    pushMock.mockReset()
    refreshMock.mockReset()
    announceCacheOwnerMock.mockReset()
    announceCacheOwnerMock.mockResolvedValue(undefined)
    // jsdom does not implement navigation; replace location with a spy so we can
    // observe a full-page navigation without it throwing.
    assignMock = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, assign: assignMock, href: 'http://localhost/auth/login' },
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('navigates to /dashboard via a full-page load (not a soft router.push) on success', async () => {
    // Sign-in succeeds — this is the exact state where the button flips to
    // "redirecting". A soft router.push() here can race with auth-cookie
    // propagation and bounce back to /login when a stale session cookie was
    // present, leaving the user stuck. A full-page navigation forces the server
    // to re-read the fresh cookies, so the user actually lands on the dashboard.
    signInMock.mockResolvedValue({ error: null })

    render(<LoginPage />)
    await submitLogin()

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith('/dashboard')
    })
    // A soft client-side push must NOT be the mechanism that moves the user off
    // the login route — that is the bug being fixed.
    expect(pushMock).not.toHaveBeenCalled()
  })

  // The navigation to /dashboard reaches the service worker before the
  // authenticated layout can mount and announce this account. If the previous
  // account's ownership were still recorded at that moment, a failed request
  // would be answered from their cached dashboard (#565).
  it('hands the service worker the new account before navigating', async () => {
    signInMock.mockResolvedValue({ data: { user: { id: 'user-b' } }, error: null })
    const order: string[] = []
    announceCacheOwnerMock.mockImplementation(async () => { order.push('announce') })
    assignMock.mockImplementation(() => { order.push('navigate') })

    render(<LoginPage />)
    await submitLogin()

    await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/dashboard'))
    expect(announceCacheOwnerMock).toHaveBeenCalledWith('user-b')
    expect(order).toEqual(['announce', 'navigate'])
  })

  it('still navigates when the worker cannot be told who signed in', async () => {
    signInMock.mockResolvedValue({ data: { user: { id: 'user-b' } }, error: null })
    announceCacheOwnerMock.mockRejectedValueOnce(new Error('no service worker'))

    render(<LoginPage />)
    await submitLogin()

    await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/dashboard'))
  })

  // Signing in again after a session ended mid-task should put the user back
  // where they were, not on the dashboard with their place lost (#719).
  it('returns to the page recorded in ?next', async () => {
    searchParams.next = '/assets?goal=g1'
    signInMock.mockResolvedValue({ error: null })

    render(<LoginPage />)
    await submitLogin()

    await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/assets?goal=g1'))
  })

  // ?next is attacker-controllable in a link, so it may only ever name a path
  // inside this app.
  it('ignores a ?next pointing off this site', async () => {
    searchParams.next = 'https://evil.example/phish'
    signInMock.mockResolvedValue({ error: null })

    render(<LoginPage />)
    await submitLogin()

    await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/dashboard'))
  })

  it('stays on the login page and shows an error when credentials are invalid', async () => {
    signInMock.mockResolvedValue({ error: { message: 'Invalid login credentials' } })

    render(<LoginPage />)
    await submitLogin()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(assignMock).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })
})

// The form used to render a "Forgot password?" button with no onClick, no href
// and no reset flow behind it — clicking it did nothing (#568). It is back now
// that there is a flow for it to start (#841).
describe('LoginPage — password reset', () => {
  it('forgot-password-flow', async () => {
    for (const key of Object.keys(searchParams)) delete searchParams[key]

    // 1. The login form leads to the page that asks for an email.
    const login = render(<LoginPage />)
    expect(screen.getByRole('link', { name: 'forgotPassword' })).toHaveAttribute('href', '/auth/forgot-password')
    login.unmount()

    // 2. Asking calls Supabase, and the answer never says whether the address
    //    has an account — Supabase only refuses the second address because it
    //    already mailed it.
    const answers: (string | null)[] = []
    for (const [email, error] of [
      ['nobody@example.com', null],
      ['user@example.com', { name: 'AuthApiError', status: 429, code: 'over_email_send_rate_limit' }],
    ] as const) {
      resetMock.mockResolvedValueOnce({ data: {}, error })
      const forgot = render(<ForgotPasswordPage />)
      await userEvent.type(screen.getByLabelText('emailLabel'), email)
      await userEvent.click(screen.getByRole('button', { name: 'sendResetLink' }))
      await screen.findByText('resetSentMessage')
      expect(resetMock).toHaveBeenLastCalledWith(email, {
        redirectTo: expect.stringMatching(/^https?:\/\/[^/]+\/auth\/callback\?flow=recovery$/),
      })
      answers.push(forgot.container.textContent)
      forgot.unmount()
    }
    expect(answers[0]).toBe(answers[1])

    // 3. The page the link opens holds the new password to the sign-up rule.
    const reset = render(<ResetPasswordForm userId="u1" email="user@example.com" />)
    expect(screen.getByLabelText('newPasswordLabel')).toHaveAccessibleDescription('passwordHint')
    await userEvent.type(screen.getByLabelText('newPasswordLabel'), 'short')
    await userEvent.click(screen.getByRole('button', { name: 'savePassword' }))
    expect(await screen.findByText('passwordTooShort')).toBeInTheDocument()
    expect(updateUserMock).not.toHaveBeenCalled()
    reset.unmount()

    // 4. A dead link says so, on the page that can send another.
    searchParams.error = 'link'
    render(<ForgotPasswordPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('resetLinkInvalid')
    expect(screen.getByRole('button', { name: 'sendResetLink' })).toBeEnabled()
    delete searchParams.error
  })
})

describe('LoginPage — no dead controls', () => {
  it('gives every non-submit button something to do when clicked', () => {
    render(<LoginPage />)

    // Guards against another decorative control creeping in. React attaches
    // handlers through its own props object rather than the DOM `onclick`
    // attribute, so read the props React stored on the element.
    const inert = screen.getAllByRole('button').filter((button) => {
      if (button.getAttribute('type') === 'submit') return false
      const props = Object.entries(button)
        .find(([key]) => key.startsWith('__reactProps$'))?.[1] as { onClick?: unknown } | undefined
      return typeof props?.onClick !== 'function'
    })

    expect(inert.map((b) => b.textContent)).toEqual([])
  })
})
