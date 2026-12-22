import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import SettingsClient from '../SettingsClient'
import viMessages from '../../../../messages/vi.json'

// The page as it ships: both views at once (CSS picks one) over the real
// Vietnamese copy, so one test covers the phone and the desktop.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/components/navigation/NavigationContext', () => ({
  useNavigation: () => ({ setMobileTopBar: vi.fn(), setUserName: vi.fn() }),
}))
vi.mock('@/components/layout/ThemeProvider', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn(), setTheme: vi.fn() }),
}))
vi.mock('@supabase/ssr', () => ({ createBrowserClient: () => ({ auth: {} }) }))

function renderSettings() {
  return render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      <SettingsClient email="minh@example.com" initials="M" displayName="Minh" />
    </NextIntlClientProvider>,
  )
}

describe('SettingsClient', () => {
  // The landing page invites everyone to sign up; the app is not internal (#886).
  it('version-label', () => {
    renderSettings()
    const labels = screen.getAllByText(/^Cairn v/)
    expect(labels).toHaveLength(2)
    for (const label of labels) expect(label).toHaveTextContent(/^Cairn v[\d.]+$/)
  })
})
