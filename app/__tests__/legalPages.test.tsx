import type { ComponentType } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { NextRequest } from 'next/server'
import { NextIntlClientProvider, createTranslator } from 'next-intl'
import { proxy } from '@/proxy'
import SignupPage from '../auth/signup/page'
import enMessages from '../../messages/en.json'
import viMessages from '../../messages/vi.json'

let locale: 'vi' | 'en' = 'vi'
const messages = () => (locale === 'vi' ? viMessages : enMessages)

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}))
// Signed out, for the proxy.
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } }),
  createBrowserClient: () => ({ auth: {} }),
}))
vi.mock('next/navigation', () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: 'landing' | 'legal') =>
    createTranslator({ locale, messages: messages(), namespace }),
}))

class NoopObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}

const show = (tree: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale={locale} messages={messages()} timeZone="Asia/Ho_Chi_Minh">{tree}</NextIntlClientProvider>,
  )

const PAGES: Record<string, () => Promise<{ default: ComponentType | (() => Promise<React.JSX.Element>) }>> = {
  '/privacy': () => import('../privacy/page'),
  '/terms': () => import('../terms/page'),
}

async function openLegal(path: string) {
  const Page = (await PAGES[path]()).default as () => Promise<React.JSX.Element>
  return show(await Page())
}

describe('privacy policy and terms (#885)', () => {
  beforeEach(() => {
    locale = 'vi'
    vi.stubGlobal('IntersectionObserver', NoopObserver)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('privacy-and-terms-links', async () => {
    const { default: HomePage } = await import('../page')
    const landing = await HomePage()

    for (const [name, path] of [['Chính sách bảo mật', '/privacy'], ['Điều khoản sử dụng', '/terms']]) {
      for (const from of [landing, <SignupPage key="signup" />]) {
        const { unmount } = show(from)
        expect(screen.getByRole('link', { name })).toHaveAttribute('href', path)
        unmount()
      }

      // The link opens for someone who is not signed in…
      const res = await proxy(new NextRequest(new URL(path, 'http://localhost')))
      expect(res.headers.get('location')).toBeNull()
      // …on the page it named, with a way back.
      const { unmount } = await openLegal(path)
      expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument()
      expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Cairn' })).toHaveAttribute('href', '/')
      unmount()
    }
  })

  it('reads in English too', async () => {
    locale = 'en'
    await openLegal('/privacy')
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Deleting your data' })).toBeInTheDocument()
  })
})
