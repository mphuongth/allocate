import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecurringSavingManager from '../RecurringSavingManager'

// Guard for #688. The other half of Planning's delete confirmations. Like the
// fixed-expense one it had no dialog semantics, no Escape and no focus handling
// — and this is the overlay whose confirm button destroys a saving rule.
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => 'en',
}))
vi.mock('@/lib/formatters', () => ({ fmt: (n: number) => `${n} ₫`, fmtCompact: (n: number) => `${n} ₫` }))

const savings = [
  {
    saving_id: 'rs1', name: 'Monthly transfer', goal_id: null, amount_vnd: 5_000_000,
    effective_from: null, effective_to: null, linked_deposit_tx_id: null,
    savings_goals: null,
  },
]

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).includes('recurring-savings')) return { ok: true, json: async () => ({ savings }) }
    return { ok: true, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

for (const variant of ['modal', 'sheet'] as const) {
  describe(`RecurringSavingManager (${variant}) — delete confirmation contract (#688)`, () => {
    async function openConfirm() {
      render(<RecurringSavingManager viewedMonth="2027-01" goals={[]} onChange={vi.fn()} variant={variant} />)
      const del = await screen.findByTestId('rs-delete')
      await userEvent.click(del)
      return screen.getByTestId('rs-delete-overlay')
    }

    it('is a modal dialog with an accessible name', async () => {
      await openConfirm()

      const dialog = screen.getByRole('dialog', { name: 'Delete recurring saving?' })
      expect(dialog).toHaveAttribute('aria-modal', 'true')
    })

    it('closes on Escape without deleting anything', async () => {
      await openConfirm()

      fireEvent.keyDown(document, { key: 'Escape' })

      await waitFor(() => expect(screen.queryByTestId('rs-delete-overlay')).not.toBeInTheDocument())
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toBe(false)
    })

    it('moves focus into the confirmation and keeps Tab inside it', async () => {
      await openConfirm()
      const dialog = screen.getByRole('dialog')
      expect(dialog).toContainElement(document.activeElement as HTMLElement)

      const buttons = dialog.querySelectorAll<HTMLElement>('button:not([disabled])')
      buttons[buttons.length - 1].focus()
      await userEvent.tab()

      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    })

    it('restores focus to the delete button that opened it', async () => {
      await openConfirm()
      const trigger = screen.getByTestId('rs-delete')

      fireEvent.keyDown(document, { key: 'Escape' })

      await waitFor(() => expect(trigger).toHaveFocus())
    })
  })
}

describe('RecurringSavingManager — loading, empty, failed and listed are four states (#903)', () => {
  const row = savings[0]

  it('says the list failed, with a retry, instead of "nothing yet"', async () => {
    let ok = false
    const read = vi.fn(async () => ok ? { ok: true, json: async () => ({ savings: [row] }) } : { ok: false, status: 500, json: async () => ({}) })
    vi.stubGlobal('fetch', read)
    try {
      render(<RecurringSavingManager viewedMonth="2027-01" goals={[]} onChange={vi.fn()} />)
      const retry = await screen.findByRole('button', { name: 'tryAgain' })
      expect(screen.queryByText('No recurring savings yet.')).not.toBeInTheDocument()
      ok = true
      await userEvent.click(retry)
      expect(await screen.findByText(row.name)).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the first item as soon as it is saved, before the list reloads', async () => {
    let reads = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return { ok: true, status: 201, json: async () => row }
      if (!String(url).includes('recurring-savings')) return { ok: true, json: async () => ({}) }
      reads += 1
      if (reads > 1) return new Promise(() => {}) // the reload is still on its way
      return { ok: true, json: async () => ({ savings: [] }) }
    }))
    try {
      render(<RecurringSavingManager viewedMonth="2027-01" goals={[]} onChange={vi.fn()} />)
      await screen.findByText('No recurring savings yet.')
      await userEvent.click(screen.getByTestId('rs-add'))
      await userEvent.type(screen.getByTestId('rs-name'), row.name)
      await userEvent.type(screen.getByTestId('rs-amount'), '100000')
      await userEvent.click(screen.getByTestId('rs-save'))
      expect(await screen.findByText(row.name)).toBeInTheDocument()
      expect(screen.queryByText('No recurring savings yet.')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('RecurringSavingManager — which months a new amount applies to (#905)', () => {
  it('recurring-edit-from-month', async () => {
    const linked = { ...savings[0], amount_vnd: 2_000_000, linked_deposit_tx_id: 'dep-1' }
    const puts: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        puts.push(JSON.parse(String(init.body)))
        return { ok: true, json: async () => linked }
      }
      return { ok: true, json: async () => (String(url).includes('recurring-savings') ? { savings: [linked] } : {}) }
    }))
    try {
      render(<RecurringSavingManager goals={[]} onChange={vi.fn()} viewedMonth="2027-01" />)
      const editTo = async (amount: string) => {
        await userEvent.click(await screen.findByTestId('rs-edit'))
        expect(screen.queryByTestId('rs-amount-scope')).not.toBeInTheDocument()
        await userEvent.clear(screen.getByTestId('rs-amount'))
        await userEvent.type(screen.getByTestId('rs-amount'), amount)
      }

      // From the month on screen, unless told otherwise — and it says so first.
      await editTo('2500000')
      expect(screen.getByRole('radio', { name: 'From 01/2027' })).toBeChecked()
      expect(screen.getByRole('status')).toHaveTextContent('Changes from 01/2027 onwards. Plans of earlier months keep 2000000 ₫.')
      await userEvent.click(screen.getByTestId('rs-save'))
      await waitFor(() => expect(puts).toHaveLength(1))
      // The same saving, still linked to its deposit: nothing is split off it.
      expect(puts[0]).toMatchObject({ amount_vnd: 2_500_000, amount_from: '2027-01', linked_deposit_tx_id: 'dep-1' })

      await editTo('2500000')
      await userEvent.click(screen.getByRole('radio', { name: 'Every month' }))
      expect(screen.getByRole('status')).toHaveTextContent('Changes every month, past months included.')
      await userEvent.click(screen.getByTestId('rs-save'))
      await waitFor(() => expect(puts).toHaveLength(2))
      expect(puts[1]).not.toHaveProperty('amount_from')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers no choice when the saving starts in the month on screen, and still says what changes', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true, json: async () => (String(url).includes('recurring-savings') ? { savings: [{ ...savings[0], effective_from: '2027-01-01', effective_to: '2027-06-01' }] } : {}),
    }))
    render(<RecurringSavingManager goals={[]} onChange={vi.fn()} viewedMonth="2027-01" />)
    await userEvent.click(await screen.findByTestId('rs-edit'))
    await userEvent.type(screen.getByTestId('rs-amount'), '0')
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Changes from 01/2027 to 06/2027')
  })
})
