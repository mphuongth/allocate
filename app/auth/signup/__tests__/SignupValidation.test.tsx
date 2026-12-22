import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import SignupPage from '../page'
import enMessages from '../../../../messages/en.json'
import viMessages from '../../../../messages/vi.json'

const signUp = vi.hoisted(() => vi.fn())

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@supabase/ssr', () => ({ createBrowserClient: () => ({ auth: { signUp } }) }))

function renderSignup(locale: 'vi' | 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'vi' ? viMessages : enMessages} timeZone="Asia/Ho_Chi_Minh">
      <SignupPage />
    </NextIntlClientProvider>,
  )
}

// The browser's own bubble speaks the browser's language, not the app's (#883).
describe('SignupPage — missing details', () => {
  beforeEach(() => {
    signUp.mockReset().mockResolvedValue({ data: { session: null, user: null }, error: null })
  })

  it('signup-validation-in-vietnamese', async () => {
    const { container } = renderSignup('vi')
    // Without this the browser stops the submit and shows its own message.
    expect(container.querySelector('form')).toHaveAttribute('novalidate')

    const name = screen.getByLabelText('Họ và tên')
    const email = screen.getByLabelText('Email')
    const password = screen.getByLabelText('Mật khẩu')
    const submit = screen.getByRole('button', { name: 'Đăng ký' })

    await userEvent.click(submit)
    expect(name).toHaveAccessibleDescription('Nhập họ và tên của bạn.')
    expect(email).toHaveAccessibleDescription('Nhập email của bạn.')
    expect(password).toHaveAccessibleDescription(/Nhập mật khẩu\./)
    expect(name).toBeInvalid()
    expect(name).toHaveFocus()

    // Fixing a field takes its message away; the rest still stand.
    await userEvent.type(name, 'Minh')
    expect(name).not.toHaveAccessibleDescription()
    await userEvent.type(email, 'minh@')
    await userEvent.type(password, 'secret123')
    await userEvent.click(submit)
    expect(email).toHaveAccessibleDescription('Email này chưa đúng. Ví dụ: ten@example.com')
    expect(email).toHaveFocus()
    expect(signUp).not.toHaveBeenCalled()

    await userEvent.type(email, 'example.com')
    await userEvent.click(submit)
    expect(signUp).toHaveBeenCalledTimes(1)
  })

  it('follows the app language, not only Vietnamese', async () => {
    renderSignup('en')
    await userEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(screen.getByLabelText('Full name')).toHaveAccessibleDescription('Enter your full name.')
  })
})
