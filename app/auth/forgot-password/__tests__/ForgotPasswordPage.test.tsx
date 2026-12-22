import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ForgotPasswordPage from '../page'

const { resetMock } = vi.hoisted(() => ({ resetMock: vi.fn() }))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({ useSearchParams: () => ({ get: () => null }) }))
vi.mock('@supabase/ssr', () => ({
  createBrowserClient: () => ({ auth: { resetPasswordForEmail: resetMock } }),
}))

const authError = (status: number, code?: string, name = 'AuthApiError') => ({ __isAuthError: true, name, status, code })

async function request(email = 'user@example.com') {
  const field = screen.getByLabelText('emailLabel')
  await userEvent.clear(field)
  await userEvent.type(field, email)
  await userEvent.click(screen.getByRole('button', { name: 'sendResetLink' }))
}

describe('ForgotPasswordPage', () => {
  beforeEach(() => { resetMock.mockReset().mockResolvedValue({ data: {}, error: null }) })

  // Supabase only reaches these failures for an address that has an account, so
  // showing any of them would answer the question the page must not answer.
  it.each([
    ['the per-address email limit', authError(429, 'over_email_send_rate_limit')],
    ['an email that could not be sent', authError(500, 'unexpected_failure')],
    ['a mail server that timed out', authError(504, undefined, 'AuthRetryableFetchError')],
  ])('gives the usual answer after %s', async (_, error) => {
    resetMock.mockResolvedValue({ data: null, error })
    render(<ForgotPasswordPage />)
    await request()
    expect(await screen.findByText('resetSentMessage')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // These two come before Supabase looks the address up.
  it('says to wait when this device has made too many requests', async () => {
    resetMock.mockResolvedValue({ data: null, error: authError(429, 'over_request_rate_limit') })
    render(<ForgotPasswordPage />)
    await request()
    expect(await screen.findByRole('alert')).toHaveTextContent('tooManyRequests')
  })

  it('says so when Supabase cannot be reached', async () => {
    resetMock.mockResolvedValue({ data: null, error: authError(0, undefined, 'AuthRetryableFetchError') })
    render(<ForgotPasswordPage />)
    await request()
    expect(await screen.findByRole('alert')).toHaveTextContent('cannotConnect')
  })

  // A repeat inside Supabase's one-minute window is refused, and the SDK then
  // throws away the key the first email's link needs — the link would be dead.
  it('does not break the link just sent by asking again at once', async () => {
    render(<ForgotPasswordPage />)
    await request()
    await userEvent.click(await screen.findByRole('button', { name: 'resetSendAgain' }))
    await request()
    expect(await screen.findByText('resetSentMessage')).toBeInTheDocument()
    expect(resetMock).toHaveBeenCalledTimes(1)
  })

  it('lets a mistyped address be corrected straight away', async () => {
    render(<ForgotPasswordPage />)
    await request('usr@example.com')
    await userEvent.click(await screen.findByRole('button', { name: 'resetSendAgain' }))
    await request('user@example.com')
    expect(await screen.findByText('resetSentMessage')).toBeInTheDocument()
    expect(resetMock).toHaveBeenCalledTimes(2)
  })
})
