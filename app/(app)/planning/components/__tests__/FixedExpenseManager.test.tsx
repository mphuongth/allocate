import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FixedExpenseManager from '../FixedExpenseManager'
import enMessages from '@/messages/en.json'
import viMessages from '@/messages/vi.json'

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: toastErrorMock, success: vi.fn() }) }))

// Keys by default; a test about the wording swaps in a real catalogue.
const copy = vi.hoisted(() => ({ current: {} as Record<string, string> }))
const i18n = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    key in copy.current ? copy.current[key] : params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => i18n.locale,
}))

vi.mock('@/lib/formatters', () => ({
  fmt: (n: number) => `${n} ₫`,
  fmtCompact: (n: number) => `${n} ₫`,
}))

const expenses = [
  { expense_id: 'fe1', expense_name: 'Rent', amount_vnd: 8_500_000, category: 'Housing', effective_from: null, effective_to: null },
  { expense_id: 'fe2', expense_name: 'Power Bill', amount_vnd: 1_200_000, category: 'Utilities', effective_from: '2026-01-01', effective_to: null },
]

let fetchMock: ReturnType<typeof vi.fn>

function mockFetch(handler?: (url: string, init?: RequestInit) => unknown) {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (handler) {
      const custom = handler(url, init)
      if (custom !== undefined) return custom
    }
    if (url.includes('/api/v1/fixed-expenses') && method === 'GET') {
      return { ok: true, json: async () => ({ expenses }) }
    }
    // POST / PUT / DELETE default success
    return { ok: true, json: async () => ({ ...expenses[0], expense_id: 'new' }) }
  })
  // @ts-expect-error test stub
  global.fetch = fetchMock
}

beforeEach(() => mockFetch())
afterEach(() => vi.restoreAllMocks())

describe('FixedExpenseManager — list', () => {
  it('fetches and renders the fixed expense list', async () => {
    render(<FixedExpenseManager onChange={vi.fn()} />)
    expect(await screen.findByText('Rent')).toBeInTheDocument()
    expect(screen.getByText('Power Bill')).toBeInTheDocument()
  })

  it('shows an empty state when there are no expenses', async () => {
    mockFetch((url, init) => {
      if (url.includes('/api/v1/fixed-expenses') && (init?.method ?? 'GET') === 'GET') {
        return { ok: true, json: async () => ({ expenses: [] }) }
      }
      return undefined
    })
    render(<FixedExpenseManager onChange={vi.fn()} />)
    expect(await screen.findByText(/empty/i)).toBeInTheDocument()
  })

  it('exposes an Add button that opens the form', async () => {
    render(<FixedExpenseManager onChange={vi.fn()} />)
    await screen.findByText('Rent')
    await userEvent.click(screen.getByTestId('fe-add'))
    expect(screen.getByTestId('fe-name')).toBeInTheDocument()
    expect(screen.getByTestId('fe-category')).toBeInTheDocument()
    expect(screen.getByTestId('fe-amount')).toBeInTheDocument()
  })
})

describe('FixedExpenseManager — iOS zoom guard (issue #265)', () => {
  // iOS Safari zooms when a focused native field is < 16px. The shared inputStyle
  // backs every field in the create/edit form, so check a representative few.
  it('renders all form fields at >=16px', async () => {
    render(<FixedExpenseManager onChange={vi.fn()} />)
    await screen.findByText('Rent')
    await userEvent.click(screen.getByTestId('fe-add'))
    const fields = [
      screen.getByTestId('fe-name'),
      screen.getByTestId('fe-category'),
      screen.getByTestId('fe-amount'),
    ]
    for (const el of fields) {
      expect(parseFloat(getComputedStyle(el).fontSize)).toBeGreaterThanOrEqual(16)
    }
  })
})

describe('FixedExpenseManager — create', () => {
  it('POSTs a new expense and calls onChange', async () => {
    const onChange = vi.fn()
    render(<FixedExpenseManager onChange={onChange} />)
    await screen.findByText('Rent')

    await userEvent.click(screen.getByTestId('fe-add'))
    await userEvent.type(screen.getByTestId('fe-name'), 'Internet')
    await userEvent.selectOptions(screen.getByTestId('fe-category'), 'Utilities')
    await userEvent.type(screen.getByTestId('fe-amount'), '300000')
    await userEvent.click(screen.getByTestId('fe-save'))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([url, init]) => url === '/api/v1/fixed-expenses' && init?.method === 'POST'
      )
      expect(post).toBeTruthy()
      const body = JSON.parse((post![1] as RequestInit).body as string)
      expect(body.expense_name).toBe('Internet')
      expect(body.category).toBe('Utilities')
      expect(body.amount_vnd).toBe(300000)
    })
    expect(onChange).toHaveBeenCalled()
  })

  it('does not POST when required fields are missing', async () => {
    render(<FixedExpenseManager onChange={vi.fn()} />)
    await screen.findByText('Rent')
    await userEvent.click(screen.getByTestId('fe-add'))
    await userEvent.click(screen.getByTestId('fe-save'))

    const post = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/v1/fixed-expenses' && init?.method === 'POST'
    )
    expect(post).toBeFalsy()
  })
})

describe('FixedExpenseManager — edit', () => {
  it('pre-fills the form and PUTs to the expense id', async () => {
    const onChange = vi.fn()
    render(<FixedExpenseManager onChange={onChange} />)
    await screen.findByText('Rent')

    const row = screen.getByTestId('fe-row-fe1')
    await userEvent.click(within(row).getByTestId('fe-edit'))

    const name = screen.getByTestId('fe-name') as HTMLInputElement
    expect(name.value).toBe('Rent')
    await userEvent.clear(name)
    await userEvent.type(name, 'Rent Updated')
    await userEvent.click(screen.getByTestId('fe-save'))

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(
        ([url, init]) => url === '/api/v1/fixed-expenses/fe1' && init?.method === 'PUT'
      )
      expect(put).toBeTruthy()
      const body = JSON.parse((put![1] as RequestInit).body as string)
      expect(body.expense_name).toBe('Rent Updated')
    })
    expect(onChange).toHaveBeenCalled()
  })
})

describe('FixedExpenseManager — delete', () => {
  it('DELETEs after confirmation and calls onChange', async () => {
    const onChange = vi.fn()
    render(<FixedExpenseManager onChange={onChange} />)
    await screen.findByText('Rent')

    const row = screen.getByTestId('fe-row-fe1')
    await userEvent.click(within(row).getByTestId('fe-delete'))
    // confirmation appears
    await userEvent.click(screen.getByTestId('fe-delete-confirm'))

    await waitFor(() => {
      const del = fetchMock.mock.calls.find(
        ([url, init]) => url === '/api/v1/fixed-expenses/fe1' && init?.method === 'DELETE'
      )
      expect(del).toBeTruthy()
    })
    expect(onChange).toHaveBeenCalled()
  })

  it('shows an error toast and keeps the confirmation open when delete fails', async () => {
    mockFetch((url, init) => {
      if (url.includes('/api/v1/fixed-expenses/fe1') && init?.method === 'DELETE') {
        return { ok: false, json: async () => ({ error: 'boom' }) }
      }
      return undefined
    })
    toastErrorMock.mockClear()
    const onChange = vi.fn()
    render(<FixedExpenseManager onChange={onChange} />)
    await screen.findByText('Rent')
    await userEvent.click(within(screen.getByTestId('fe-row-fe1')).getByTestId('fe-delete'))
    await userEvent.click(screen.getByTestId('fe-delete-confirm'))
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled())
    // Confirmation stays open (not dismissed) and we didn't claim success.
    expect(screen.getByTestId('fe-delete-overlay')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('centers the delete confirmation in the default (modal) variant', async () => {
    render(<FixedExpenseManager onChange={vi.fn()} />)
    await screen.findByText('Rent')
    await userEvent.click(within(screen.getByTestId('fe-row-fe1')).getByTestId('fe-delete'))
    expect(screen.getByTestId('fe-delete-overlay')).toHaveStyle({ alignItems: 'center' })
  })

  it('anchors the delete confirmation to the bottom in the sheet (mobile) variant', async () => {
    render(<FixedExpenseManager onChange={vi.fn()} variant="sheet" />)
    await screen.findByText('Rent')
    await userEvent.click(within(screen.getByTestId('fe-row-fe1')).getByTestId('fe-delete'))
    expect(screen.getByTestId('fe-delete-overlay')).toHaveStyle({ alignItems: 'flex-end' })

    // Still confirms + deletes from the sheet-style confirmation
    await userEvent.click(screen.getByTestId('fe-delete-confirm'))
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.find(([url, init]) => url === '/api/v1/fixed-expenses/fe1' && init?.method === 'DELETE')
      ).toBeTruthy()
    })
  })
})

// Guard for #688. The delete confirmation — the one overlay in Planning where a
// misfire destroys data — had no dialog semantics, no Escape, and left focus on
// the row behind it, so the very next Tab or Enter landed somewhere the user
// could not see.
describe('FixedExpenseManager — delete confirmation dialog contract (#688)', () => {
  for (const variant of ['modal', 'sheet'] as const) {
    describe(variant, () => {
      async function openConfirm() {
        mockFetch()
        render(<FixedExpenseManager onChange={vi.fn()} variant={variant} />)
        const row = await screen.findByTestId('fe-row-fe1')
        await userEvent.click(within(row).getByTestId('fe-delete'))
        return screen.getByTestId('fe-delete-overlay')
      }

      it('is a modal dialog with an accessible name', async () => {
        await openConfirm()

        const dialog = screen.getByRole('dialog', { name: 'deleteModal' })
        expect(dialog).toHaveAttribute('aria-modal', 'true')
      })

      it('closes on Escape without deleting anything', async () => {
        await openConfirm()

        fireEvent.keyDown(document, { key: 'Escape' })

        await waitFor(() => expect(screen.queryByTestId('fe-delete-overlay')).not.toBeInTheDocument())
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
    })
  }
})

describe('FixedExpenseManager — category not chosen yet', () => {
  afterEach(() => { copy.current = {} })

  // "e.g., Housing" in a select reads as Housing already chosen, and the save
  // then complains that the category is missing (#839).
  it('expense-category-placeholder', async () => {
    for (const [messages, expected] of [[enMessages, 'Select a category'], [viMessages, 'Chọn danh mục']] as const) {
      copy.current = messages.expenses
      const { unmount } = render(<FixedExpenseManager onChange={vi.fn()} />)
      await screen.findByText('Rent')
      await userEvent.click(screen.getByTestId('fe-add'))
      expect(screen.getByTestId('fe-category')).toHaveDisplayValue(expected)
      unmount()
    }
  })
})

describe('FixedExpenseManager — loading, empty, failed and listed are four states (#903)', () => {
  const row = expenses[0]

  it('says the list failed, with a retry, instead of "nothing yet"', async () => {
    let ok = false
    const read = vi.fn(async () => ok ? { ok: true, json: async () => ({ expenses: [row] }) } : { ok: false, status: 500, json: async () => ({}) })
    vi.stubGlobal('fetch', read)
    try {
      render(<FixedExpenseManager onChange={vi.fn()} />)
      const retry = await screen.findByRole('button', { name: 'tryAgain' })
      expect(screen.queryByText('empty')).not.toBeInTheDocument()
      ok = true
      await userEvent.click(retry)
      expect(await screen.findByText(row.expense_name)).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the first item as soon as it is saved, before the list reloads', async () => {
    let reads = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return { ok: true, status: 201, json: async () => row }
      if (!String(url).includes('fixed-expenses')) return { ok: true, json: async () => ({}) }
      reads += 1
      if (reads > 1) return new Promise(() => {}) // the reload is still on its way
      return { ok: true, json: async () => ({ expenses: [] }) }
    }))
    try {
      render(<FixedExpenseManager onChange={vi.fn()} />)
      await screen.findByText('empty')
      await userEvent.click(screen.getByTestId('fe-add'))
      await userEvent.type(screen.getByTestId('fe-name'), row.expense_name)
      await userEvent.selectOptions(screen.getByTestId('fe-category'), 'Housing')
      await userEvent.type(screen.getByTestId('fe-amount'), '100000')
      await userEvent.click(screen.getByTestId('fe-save'))
      expect(await screen.findByText(row.expense_name)).toBeInTheDocument()
      expect(screen.queryByText('empty')).not.toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('FixedExpenseManager — categories (#881)', () => {
  afterEach(() => { i18n.locale = 'en' })

  it('expense-categories-food-subscriptions', async () => {
    i18n.locale = 'vi'
    mockFetch((url, init) => init?.method ? undefined : {
      ok: true, json: async () => ({ expenses: [{ ...expenses[0], expense_name: 'Netflix', category: 'Subscriptions' }] }),
    })
    render(<FixedExpenseManager onChange={vi.fn()} />)
    // An expense saved before the rename still carries the same stored category.
    const row = await screen.findByTestId('fe-row-fe1')
    expect(row).toHaveTextContent('Dịch vụ thuê bao')

    await userEvent.click(within(row).getByTestId('fe-edit'))
    const select = screen.getByTestId('fe-category')
    expect(select).toHaveValue('Subscriptions')
    expect(within(select).queryByText('Đăng ký')).not.toBeInTheDocument()
    await userEvent.selectOptions(select, 'Ăn uống')
    await userEvent.click(screen.getByTestId('fe-save'))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!
    expect(JSON.parse(put[1].body).category).toBe('Food')
  })
})

// Stored spellings differ ('housing', 'transport'); what is read never does.
describe('FixedExpenseManager — category labels', () => {
  afterEach(() => { i18n.locale = 'en' })
  it('shows a Vietnamese label however the category was stored, and keeps it when editing', async () => {
    i18n.locale = 'vi'
    const stored = ['housing', 'transport', 'food', 'utilities', 'education', 'Subscriptions'].map((category, i) => ({ ...expenses[0], expense_id: `c${i}`, expense_name: `Khoản ${i}`, category }))
    mockFetch((url, init) => ((init?.method ?? 'GET') === 'GET' && url.includes('fixed-expenses') ? { ok: true, json: async () => ({ expenses: stored }) } : undefined))
    render(<FixedExpenseManager onChange={vi.fn()} />)
    for (const label of ['Nhà ở', 'Đi lại', 'Ăn uống', 'Điện nước, tiện ích', 'Giáo dục', 'Dịch vụ thuê bao']) expect(await screen.findByText(label)).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('fe-row-c1')).getByTestId('fe-edit'))
    expect(screen.getByTestId('fe-category')).toHaveDisplayValue('Đi lại')
  })
})
