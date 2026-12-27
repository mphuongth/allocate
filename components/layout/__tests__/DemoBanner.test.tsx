import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import viMessages from '@/messages/vi.json'
import DemoBanner from '../DemoBanner'

const { push, signOut, clearAppCaches } = vi.hoisted(() => ({ push: vi.fn(), signOut: vi.fn(), clearAppCaches: vi.fn() }))
let path = '/dashboard'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => path }))
vi.mock('@supabase/ssr', () => ({ createBrowserClient: () => ({ auth: { signOut } }) }))
vi.mock('@/lib/clientCache', () => ({ clearAppCaches }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const show = (email: string) => render(
  <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh"><DemoBanner email={email} /></NextIntlClientProvider>,
)

describe('DemoBanner', () => {
  beforeEach(() => { vi.clearAllMocks(); signOut.mockResolvedValue({ error: null }); vi.stubEnv('NEXT_PUBLIC_DEMO_EMAIL', 'demo@example.com') })
  afterEach(() => vi.unstubAllEnvs())

  it('is for the sample account only', () => {
    const { unmount } = show('someone@example.com')
    expect(screen.queryByTestId('demo-banner')).toBeNull()
    unmount()
    vi.stubEnv('NEXT_PUBLIC_DEMO_EMAIL', '')
    show('')
    expect(screen.queryByTestId('demo-banner')).toBeNull()
  })

  it.each([['Tạo tài khoản của tôi', '/auth/signup'], ['Quay lại trang giới thiệu', '/']])('%s leaves the sample behind first', async (name, path) => {
    show('demo@example.com')
    expect(screen.getByText(/Bạn đang dùng dữ liệu mẫu/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(path))
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(clearAppCaches).toHaveBeenCalled()
  })

  it('stays where it is when signing out fails', async () => {
    signOut.mockResolvedValue({ error: new Error('offline') })
    show('demo@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Quay lại trang giới thiệu' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quay lại trang giới thiệu' })).toBeEnabled())
    expect(push).not.toHaveBeenCalled()
    expect(clearAppCaches).not.toHaveBeenCalled()
  })

  it('folds to one line on the next page, never away, and opens again', async () => {
    const ui = () => <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh"><DemoBanner email="demo@example.com" /></NextIntlClientProvider>
    localStorage.clear()
    vi.resetModules()
    const { rerender } = render(ui())
    // Wide screens always show it in full (md:); this is the phone's half.
    const oneLine = () => screen.getByText('Dữ liệu mẫu').parentElement!.className
    path = '/planning'
    rerender(ui())
    expect(oneLine()).toMatch(/^flex /)
    await userEvent.click(screen.getByRole('button', { name: 'Xem thêm' }))
    expect(oneLine()).toMatch(/^hidden /)
    await userEvent.click(screen.getByRole('button', { name: 'Thu gọn' }))
    expect(oneLine()).toMatch(/^flex /)
    path = '/dashboard'
  })
})
