import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ResetPasswordForm } from '../ResetPasswordForm'

const { updateUserMock, getSessionMock, announceMock } = vi.hoisted(() => ({
  updateUserMock: vi.fn(),
  getSessionMock: vi.fn(),
  announceMock: vi.fn(async () => {}),
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/lib/clientCache', () => ({ announceCacheOwner: (...args: unknown[]) => announceMock(...(args as [])) }))
vi.mock('@supabase/ssr', () => ({
  createBrowserClient: () => ({ auth: { updateUser: updateUserMock, getSession: getSessionMock } }),
}))

const authError = (status: number, code?: string, name = 'AuthApiError') => ({ __isAuthError: true, name, status, code })

async function save(password = 'new-secret-1') {
  await userEvent.type(screen.getByLabelText('newPasswordLabel'), password)
  await userEvent.click(screen.getByRole('button', { name: 'savePassword' }))
}

describe('ResetPasswordForm', () => {
  let assignMock: ReturnType<typeof vi.fn>
  const realLocation = window.location

  beforeEach(() => {
    updateUserMock.mockReset().mockResolvedValue({ data: {}, error: null })
    getSessionMock.mockReset().mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    announceMock.mockReset().mockResolvedValue(undefined)
    assignMock = vi.fn()
    Object.defineProperty(window, 'location', { value: { assign: assignMock }, writable: true, configurable: true })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'location', { value: realLocation, writable: true, configurable: true })
  })

  // The callback signed this account in on the server, so nothing has told the
  // service worker yet — a previous account's pages may still be cached (#565).
  it('takes over the caches as soon as it opens', () => {
    render(<ResetPasswordForm userId="u1" email="a@b.c" />)
    expect(announceMock).toHaveBeenCalledWith('u1')
  })

  it('saves the password, then enters the app signed in', async () => {
    const order: string[] = []
    const cookieWrites: string[] = []
    vi.spyOn(document, 'cookie', 'set').mockImplementation((value) => { cookieWrites.push(value) })
    updateUserMock.mockImplementation(async () => { order.push('update'); return { data: {}, error: null } })
    render(<ResetPasswordForm userId="u1" email="a@b.c" />)
    announceMock.mockImplementation(async () => { order.push('announce') })
    assignMock.mockImplementation(() => { order.push('navigate') })
    await save()

    await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/dashboard'))
    expect(updateUserMock).toHaveBeenCalledWith({ password: 'new-secret-1' })
    expect(order).toEqual(['update', 'announce', 'navigate'])
    // Used up: the page does not open a second time on this link.
    expect(cookieWrites).toContain('cairn-recovery=; path=/auth/reset-password; max-age=0')
  })

  // Signing in as someone else in another tab swaps the session under this
  // form; saving then would change that account's password.
  it('changes nothing when the session now belongs to another account', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'someone-else' } } } })
    render(<ResetPasswordForm userId="u1" email="a@b.c" />)
    await save()

    expect(await screen.findByRole('alert')).toHaveTextContent('resetLinkInvalid')
    expect(updateUserMock).not.toHaveBeenCalled()
  })

  it.each([
    ['resetLinkInvalid', authError(400, undefined, 'AuthSessionMissingError')],
    ['resetLinkInvalid', authError(403, 'session_not_found')],
  ])('offers a new link when the recovery session has ended (%s)', async (message, error) => {
    updateUserMock.mockResolvedValue({ data: null, error })
    render(<ResetPasswordForm userId="u1" email="a@b.c" />)
    await save()

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('link', { name: 'requestNewLink' })).toHaveAttribute('href', '/auth/forgot-password')
    expect(assignMock).not.toHaveBeenCalled()
  })

  it.each([
    ['passwordSameAsOld', authError(422, 'same_password')],
    ['passwordTooWeak', authError(422, 'weak_password')],
    ['tooManyRequests', authError(429, 'over_request_rate_limit')],
    ['cannotConnect', authError(0, undefined, 'AuthRetryableFetchError')],
    ['cannotUpdatePassword', authError(500, 'unexpected_failure')],
  ])('says %s and keeps the form', async (message, error) => {
    updateUserMock.mockResolvedValue({ data: null, error })
    render(<ResetPasswordForm userId="u1" email="a@b.c" />)
    await save()

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'savePassword' })).toBeEnabled()
    expect(assignMock).not.toHaveBeenCalled()
  })
})
