import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// createSupabaseServerClient throws on a Supabase Auth outage, so API routes stop
// answering "401 — your session ended" for what was only Auth being unreachable.
// The proxy has already checked this visitor's token, so the settings page must
// keep rendering through an outage rather than fall to a bare error screen.

const getUser = vi.fn()

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser } }),
}))

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}))

vi.mock('../SettingsClient', () => ({
  default: ({ email, displayName }: { email: string; displayName: string }) => (
    <div data-testid="settings">{`${email}|${displayName}`}</div>
  ),
}))

async function renderSettings() {
  const { default: SettingsPage } = await import('../page')
  render(await SettingsPage())
}

describe('settings page', () => {
  beforeEach(() => {
    getUser.mockReset()
  })

  it('shows the signed-in user', async () => {
    getUser.mockResolvedValue({
      data: { user: { email: 'mai.tran@example.com', user_metadata: { display_name: 'Mai' } } },
    })
    await renderSettings()
    expect(screen.getByTestId('settings')).toHaveTextContent('mai.tran@example.com|Mai')
  })

  // Sign-up stores the name as full_name; only the profile form here writes
  // display_name. Overview reads both, so Settings has to as well (#835).
  it('settings-uses-signup-name', async () => {
    const shownFor = async (user_metadata: Record<string, unknown>) => {
      getUser.mockResolvedValue({ data: { user: { email: 'mai.tran@example.com', user_metadata } } })
      const { default: SettingsPage } = await import('../page')
      const { unmount } = render(await SettingsPage())
      const shown = screen.getByTestId('settings').textContent
      unmount()
      return shown
    }

    expect(await shownFor({ full_name: 'Trần Thị Mai' })).toBe('mai.tran@example.com|Trần Thị Mai')
    expect(await shownFor({ full_name: 'Trần Thị Mai', display_name: 'Mai' })).toBe('mai.tran@example.com|Mai')
    expect(await shownFor({})).toBe('mai.tran@example.com|Mai')
    expect(await shownFor({ full_name: 'Ngọc', display_name: '' })).toBe('mai.tran@example.com|Ngọc')
  })

  it('still renders when Supabase Auth is unreachable', async () => {
    getUser.mockRejectedValue(new Error('Supabase Auth is unavailable'))
    await renderSettings()
    expect(screen.getByTestId('settings')).toBeInTheDocument()
  })
})
