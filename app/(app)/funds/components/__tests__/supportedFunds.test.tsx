import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import DesktopFundLibraryView from '../DesktopFundLibraryView'
import MobileFundLibraryView from '../MobileFundLibraryView'
import { useFundsBusy } from './helpers/fundsBusy'

// The Funds page can start from the funds the price source supports (#843).
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }))
vi.mock('@/components/navigation/NavigationContext', () => ({ useNavigation: () => ({ setMobileTopBar: vi.fn() }) }))

let listed = true
const posted: object[] = []
beforeEach(() => {
  listed = true
  posted.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posted.push(JSON.parse(init.body as string)); return { ok: true, status: 201, json: async () => ({}) } }
    return { ok: listed, status: 200, json: async () => (url === '/api/funds/supported' ? { funds: [{ code: 'DCDS', nav: 100_000 }] } : {}) }
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

describe.each([['desktop', DesktopFundLibraryView, 'add'], ['mobile', MobileFundLibraryView, 'saveBtn']] as const)('Funds page (%s) — supported funds', (_name, View, saveLabel) => {
  function Harness() {
    return <View {...useFundsBusy()} funds={[]} setFunds={vi.fn()} goals={[]} loading={false} error={false} reload={async () => {}} />
  }
  const openAdd = () => { render(<Harness />); fireEvent.click(screen.getAllByRole('button', { name: 'add' }).at(-1)!) }

  it('fills the form from the chosen fund', async () => {
    openAdd()
    fireEvent.change(await screen.findByLabelText('pickSupported'), { target: { value: 'DCDS' } })
    fireEvent.click(screen.getAllByRole('button', { name: saveLabel }).at(-1)!)
    await waitFor(() => expect(posted).toEqual([{ name: 'DCDS', code: 'DCDS', fund_type: 'equity', nav: 100_000, nav_auto_sync: true }]))
  })

  it('leaves the form as it was when the list cannot be loaded', async () => {
    listed = false
    openAdd()
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/funds/supported'))
    expect(screen.queryByLabelText('pickSupported')).toBeNull()
    expect(screen.getByPlaceholderText('codePlaceholder')).toBeInTheDocument()
  })
})
