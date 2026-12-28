import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within, fireEvent } from '@testing-library/react'
import TransactionLedgerSheet from '../TransactionLedgerSheet'
import enMessages from '../../../../messages/en.json'
import viMessages from '../../../../messages/vi.json'

// Keys pass through, but interpolated values come with them — a message whose
// whole job is to name something (the savings a delete would unlink, #655) is
// untestable if the mock throws the params away.
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (k: string, params?: Record<string, unknown>) =>
    params ? `${k}:${JSON.stringify(params)}` : k,
}))
// Nested sheets fetch/render on their own; stub them so this test only exercises
// the ledger rows.
vi.mock('../AddTransactionSheet', () => ({ default: () => null }))
const toastError = vi.fn()
const toastSuccess = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m), success: (...a: unknown[]) => toastSuccess(...a) } }))

// The ledger ("Xem tất cả") shares txKind with the Recent activity card and the
// goal-detail History tab. A held-for-merge settlement is parked cash, not a spend,
// so it must read neutrally here too — never the "−" of a withdrawal. This locks
// that the LEDGER calls txKind at render time (a logic-only txKind test can't).
// (t mock returns the key, so the direction label == the i18n key.)
describe('TransactionLedgerSheet — held-for-merge rows read neutrally', () => {
  const base = {
    asset_type: 'bank', investment_date: '2026-06-01', amount_vnd: 10_000_000,
    savings_goals: { goal_name: 'House' },
  }
  const heldTx = { ...base, transaction_id: 'h1', transaction_type: 'withdrawal', held_for_merge: true, consumed_by_inv_id: null }
  const withdrawTx = { ...base, transaction_id: 'w1', transaction_type: 'withdrawal' }

  const mockTxs = (list: unknown[]) => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: list, total: list.length }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  }

  beforeEach(() => { mockTxs([]) })

  const props = { open: true, desktop: true, locale: 'en', onClose: vi.fn() }

  it('a held settlement reads as "held" with no minus sign', async () => {
    mockTxs([heldTx])
    render(<TransactionLedgerSheet {...props} />)
    const row = await screen.findByTestId('tx-ledger-row')
    expect(screen.getByText('For merge')).toBeInTheDocument()
    expect(screen.queryByText(/withdrawal|Withdrawal|sale$/)).toBeNull()
    expect(row.textContent).not.toContain('−')
  })

  it('labels a contribution that counts for another month than its date, and only that one', async () => {
    const buy = { ...base, transaction_type: 'investment' }
    mockTxs([{ ...buy, transaction_id: 'p1', plan_month: '2026-05-01' }, { ...buy, transaction_id: 'p2', plan_month: '2026-06-01' }])
    render(<TransactionLedgerSheet {...props} />)
    expect(await screen.findAllByTestId('tx-ledger-row')).toHaveLength(2)
    expect(screen.getAllByTestId('plan-month-label')).toHaveLength(1)
  })

  it('a plain withdrawal carries the "−" but is not painted as a loss', async () => {
    mockTxs([withdrawTx])
    render(<TransactionLedgerSheet {...props} />)
    const row = await screen.findByTestId('tx-ledger-row')
    expect(screen.getByText(/withdrawal|Withdrawal|sale$/)).toBeInTheDocument()
    expect(row.textContent).toContain('−')
    expect(row.innerHTML.split('tx-ledger-delete')[0]).not.toContain('--c-neg')
  })

  it('gives the row edit/delete buttons a ≥44px touch target', async () => {
    mockTxs([{ ...base, transaction_id: 'd1', transaction_type: 'deposit' }])
    render(<TransactionLedgerSheet {...props} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    expect(parseFloat(del.style.minWidth)).toBeGreaterThanOrEqual(44)
    expect(parseFloat(del.style.minHeight)).toBeGreaterThanOrEqual(44)

    const edit = screen.getByRole('button', { name: 'edit' })
    expect(parseFloat(edit.style.minWidth)).toBeGreaterThanOrEqual(44)
    expect(parseFloat(edit.style.minHeight)).toBeGreaterThanOrEqual(44)
  })
})

// A refused delete used to do nothing at all: handleDelete checked res.ok with
// no else, so the dialog sat there and the row stayed put with no explanation
// (#550). The message is looked up by the server's `code`, which the mocked
// translator echoes back — so asserting on the code proves the right reason was
// chosen, not merely that *some* toast fired.
describe('TransactionLedgerSheet — a refused delete says why', () => {
  const tx = {
    transaction_id: 'x1', asset_type: 'bank', investment_date: '2026-06-01',
    amount_vnd: 10_000_000, transaction_type: 'investment',
    savings_goals: { goal_name: 'House' },
  }

  function mockWithDelete(deleteResponse: { ok: boolean; status?: number; body?: unknown }) {
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return Promise.resolve({
          ok: deleteResponse.ok,
          status: deleteResponse.status ?? 200,
          json: async () => deleteResponse.body ?? {},
        })
      }
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [tx], total: 1 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  }

  beforeEach(() => { toastError.mockClear() })

  it.each([
    ['settlement_consumed'],
    ['settlement_pending'],
    ['merge_target'],
    ['withdrawal_invariant'],
  ])('surfaces the %s refusal', async (code) => {
    mockWithDelete({ ok: false, status: 409, body: { error: 'nope', code } })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    // Delete is held until the unlink lookup settles (#655), so a click fired
    // the instant the dialog appears lands on a disabled button.
    const confirm = await screen.findByTestId('tx-ledger-delete-confirm')
    await vi.waitFor(() => expect(confirm).toBeEnabled())
    confirm.click()

    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith(code))
  })

  it('says nothing when the delete succeeds', async () => {
    mockWithDelete({ ok: true, body: { message: 'Transaction deleted.' } })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    // Delete is held until the unlink lookup settles (#655), so a click fired
    // the instant the dialog appears lands on a disabled button.
    const confirm = await screen.findByTestId('tx-ledger-delete-confirm')
    await vi.waitFor(() => expect(confirm).toBeEnabled())
    confirm.click()

    await vi.waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(toastError).not.toHaveBeenCalled()
  })
})

// A deposit recorded over the opening balance gives that money back (brief 14).
describe('TransactionLedgerSheet — deleting a deposit the opening balance knows', () => {
  const tx = { transaction_id: 'x1', asset_type: 'bank', investment_date: '2026-06-01', amount_vnd: 3_000_000, transaction_type: 'investment', savings_goals: { goal_name: 'House' } }
  const recorded = { balanceId: 'b', month: '2026-05', part: 3_000_000, left: 2_000_000, deposit: { amount: 3_000_000, rate: null, date: '2026-06-01', expiry: null }, countedYm: '2026-05', contributed: 3_000_000, fixed: null, dependents: [] as object[] }
  const ask = async (over: object = {}) => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      const body = url.endsWith('/opening-balance') ? { recorded: { ...recorded, ...over } } : url.includes('investment-transactions') ? { transactions: [tx], total: 1 } : url.includes('savings-goals') ? { goals: [] } : url.includes('/api/funds') ? { funds: [] } : {}
      return Promise.resolve({ ok: true, json: async () => body })
    })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)
    ;(await screen.findByTestId('tx-ledger-delete')).click()
  }

  it('says what comes back before it goes', async () => {
    await ask()
    expect(await screen.findByTestId('recorded-delete')).toBeInTheDocument()
    expect(screen.getByTestId('tx-ledger-delete-confirm')).toBeEnabled()
  })

  it('offers no delete while something rests on it', async () => {
    await ask({ dependents: [{ kind: 'withdrawal', date: '2026-06-10', amount: 1_000_000 }] })
    expect(await screen.findByTestId('recorded-delete-blocked')).toBeInTheDocument()
    expect(screen.queryByTestId('tx-ledger-delete-confirm')).toBeNull()
  })
})

// not_found isn't an ordinary refusal — the row really is gone (a stale tab, or
// another surface deleted it). Toasting and leaving it on screen means every
// retry hits the same 404 against a row that only exists in this render.
describe('TransactionLedgerSheet — a not_found delete reconciles the list', () => {
  const tx = {
    transaction_id: 'x1', asset_type: 'bank', investment_date: '2026-06-01',
    amount_vnd: 10_000_000, transaction_type: 'investment',
    savings_goals: { goal_name: 'House' },
  }

  it('refetches and notifies the parent, so the stale row disappears', async () => {
    let listCalls = 0
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ error: 'gone', code: 'not_found' }) })
      }
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) {
        listCalls++
        // Gone on the refetch — the server's view, which the UI must adopt.
        const list = listCalls === 1 ? [tx] : []
        return Promise.resolve({ ok: true, json: async () => ({ transactions: list, total: list.length }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    const onChanged = vi.fn()
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} onChanged={onChanged} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    // Delete is held until the unlink lookup settles (#655), so a click fired
    // the instant the dialog appears lands on a disabled button.
    const confirm = await screen.findByTestId('tx-ledger-delete-confirm')
    await vi.waitFor(() => expect(confirm).toBeEnabled())
    confirm.click()

    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(listCalls).toBeGreaterThan(1)
    await vi.waitFor(() => expect(screen.queryByTestId('tx-ledger-delete')).toBeNull())
  })
})

// Deleting a deposit a recurring saving feeds unlinks that saving on the way out
// (ON DELETE SET NULL) and says nothing (#655). The plan then stops routing
// money into a book while its monthly line still reads healthy. The delete stays
// allowed — it is the user's deposit — but the confirm dialog is the last moment
// they can decide knowing that, so it names the savings at stake.
describe('TransactionLedgerSheet — deleting a deposit a recurring saving feeds', () => {
  const tx = {
    transaction_id: 'd1', asset_type: 'bank', investment_date: '2026-06-01',
    amount_vnd: 10_000_000, transaction_type: 'investment',
    savings_goals: { goal_name: 'House' },
  }

  const mockWithSavings = (savings: unknown[]) => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('recurring-savings')) return Promise.resolve({ ok: true, json: async () => ({ savings }) })
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [tx], total: 1 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  }

  it('names the saving that would lose its link', async () => {
    mockWithSavings([{ saving_id: 'rs1', name: 'VCB Savings', linked_deposit_tx_id: 'd1' }])
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    const warning = await screen.findByTestId('tx-delete-unlinks-savings')
    expect(warning.textContent).toContain('VCB Savings')
  })

  it('stays quiet when the savings point at other deposits', async () => {
    mockWithSavings([{ saving_id: 'rs1', name: 'VCB Savings', linked_deposit_tx_id: 'other-tx' }])
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    await screen.findByTestId('tx-ledger-delete-confirm')
    expect(screen.queryByTestId('tx-delete-unlinks-savings')).toBeNull()
  })

  // The warning is advisory: if the lookup fails there is still a delete to
  // perform, and blocking it would turn a missing sentence into a dead button.
  it('still offers the delete when the lookup fails', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('recurring-savings')) return Promise.reject(new Error('offline'))
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [tx], total: 1 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    expect(await screen.findByTestId('tx-ledger-delete-confirm')).toBeInTheDocument()
    expect(screen.queryByTestId('tx-delete-unlinks-savings')).toBeNull()
  })

  // Only a bank deposit can carry a recurring link at all — the link validator
  // accepts nothing else. Asking about a fund, gold or a withdrawal buys a
  // guaranteed-empty answer and, now that Delete waits for it, a delay on every
  // unrelated deletion.
  it('does not ask about a holding that could never carry a link', async () => {
    const fund = { ...tx, transaction_id: 'f1', asset_type: 'fund' }
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [fund], total: 1 }) })
      if (url.includes('recurring-savings')) return new Promise(() => {})  // never answers
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()

    // Enabled straight away: a hung lookup cannot be what it is waiting on,
    // because it was never started.
    expect(await screen.findByTestId('tx-ledger-delete-confirm')).toBeEnabled()
    const asked = (global.fetch as ReturnType<typeof vi.fn>).mock.calls
      .some((c) => String(c[0]).includes('recurring-savings'))
    expect(asked).toBe(false)
  })

  it('skips a bank withdrawal too, which no link can point at', async () => {
    const withdrawal = { ...tx, transaction_id: 'w1', transaction_type: 'withdrawal' }
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [withdrawal], total: 1 }) })
      if (url.includes('recurring-savings')) return new Promise(() => {})
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    expect(await screen.findByTestId('tx-ledger-delete-confirm')).toBeEnabled()
  })

  // A warning that arrives after the user has confirmed is not a warning. The
  // dialog opens the instant the button is pressed, so on a slow lookup the
  // Delete button would be live with nothing shown next to it — the exact
  // outcome this change exists to prevent.
  it('does not accept a confirmation until the lookup has settled', async () => {
    let release: (v: unknown) => void = () => {}
    const pending = new Promise((resolve) => { release = resolve })
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('recurring-savings')) return pending
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [tx], total: 1 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const del = await screen.findByTestId('tx-ledger-delete')
    del.click()
    const confirm = await screen.findByTestId('tx-ledger-delete-confirm')
    expect(confirm).toBeDisabled()

    release({ ok: true, json: async () => ({ savings: [{ saving_id: 'rs1', name: 'VCB Savings', linked_deposit_tx_id: 'd1' }] }) })
    await screen.findByTestId('tx-delete-unlinks-savings')
    await vi.waitFor(() => expect(screen.getByTestId('tx-ledger-delete-confirm')).toBeEnabled())
  })

  // Cancel one dialog, open another, and the first lookup lands late: without a
  // check that it still describes the transaction on screen, the second deposit
  // gets told it funds savings that belong to the first.
  it('drops a lookup that no longer describes the open dialog', async () => {
    const second = { ...tx, transaction_id: 'd2' }
    let release: (v: unknown) => void = () => {}
    const pending = new Promise((resolve) => { release = resolve })
    let lookups = 0
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('recurring-savings')) {
        lookups += 1
        return lookups === 1 ? pending : Promise.resolve({ ok: true, json: async () => ({ savings: [] }) })
      }
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [tx, second], total: 2 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)

    const rows = await screen.findAllByTestId('tx-ledger-delete')
    rows[0].click()                                   // d1 — lookup hangs
    await screen.findByTestId('tx-ledger-delete-confirm')
    screen.getByText('cancel').click()
    await vi.waitFor(() => expect(screen.queryByTestId('tx-ledger-delete-confirm')).toBeNull())

    rows[1].click()                                   // d2 — lookup answers empty
    await vi.waitFor(() => expect(screen.getByTestId('tx-ledger-delete-confirm')).toBeEnabled())

    // d1's answer arrives now, naming a saving that has nothing to do with d2.
    // Awaiting the very promise the component is suspended on hands its
    // continuation to the microtask queue before the assertion runs — the test
    // above proves a late answer does reach the dialog, so a silent one here is
    // the guard working rather than nothing having happened yet.
    release({ ok: true, json: async () => ({ savings: [{ saving_id: 'rs1', name: 'VCB Savings', linked_deposit_tx_id: 'd1' }] }) })
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('tx-delete-unlinks-savings')).toBeNull()
  })
})

// A transaction that belongs to a finished goal stays editable for its notes
// (#650) — but the goal picker only lists ACTIVE goals, so the row's own goal
// had no option to select and the controlled select fell back to showing
// "No goal". The form still held the completed id and would send it back on
// save, so the screen contradicted what was stored. The row's own goal must be
// shown (and locked), while other finished goals stay out as targets.
describe('TransactionLedgerSheet — editing a transaction under a finished goal', () => {
  const goals = [
    { goal_id: 'g-active', goal_name: 'Emergency', completed_at: null },
    { goal_id: 'g-done', goal_name: 'House', completed_at: '2026-08-01T00:00:00Z' },
    { goal_id: 'g-other-done', goal_name: 'Car', completed_at: '2026-07-01T00:00:00Z' },
  ]
  // Stock is the asset type the ledger edits in its OWN inline form; every other
  // type is handed to AddTransactionSheet (which has its own picker, tested there).
  const tx = {
    transaction_id: 't1', asset_type: 'stock', investment_date: '2026-06-01',
    amount_vnd: 10_000_000, transaction_type: 'deposit', goal_id: 'g-done',
    savings_goals: { goal_name: 'House' },
  }

  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [tx], total: 1 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  })

  it('shows the finished goal it is filed under instead of "No goal"', async () => {
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)
    ;(await screen.findByRole('button', { name: 'edit' })).click()

    const select = await screen.findByTestId('ledger-goal-select')
    expect((select as HTMLSelectElement).value).toBe('g-done')
    expect(within(select).getByRole('option', { name: 'House' })).toBeDisabled()
  })

  it('still refuses every other finished goal as a destination', async () => {
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)
    ;(await screen.findByRole('button', { name: 'edit' })).click()

    const select = await screen.findByTestId('ledger-goal-select')
    expect(within(select).getByRole('option', { name: 'Emergency' })).toBeEnabled()
    expect(within(select).queryByRole('option', { name: 'Car' })).toBeNull()
  })

  it('refuses a maturity that is not after the deposit date, without a request (#927)', async () => {
    render(<TransactionLedgerSheet open desktop locale="en" onClose={() => {}} />)
    ;(await screen.findByRole('button', { name: 'edit' })).click()
    const form = await screen.findByRole('dialog', { name: 'editTitle' })
    fireEvent.click(within(form).getByRole('button', { name: /bank/i }))
    const maturity = [...form.querySelectorAll('input[type="date"]')].at(-1)!
    fireEvent.change(maturity, { target: { value: '2026-06-01' } })
    fireEvent.click(within(form).getByRole('button', { name: 'save' }))

    expect(await within(form).findByText('maturityNotAfterDeposit')).toBeInTheDocument()
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)
  })

  it('says in Vietnamese, under the date, that a future date was refused', async () => {
    const list = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => init?.method === 'PUT'
      ? Promise.resolve({ ok: false, status: 400, json: async () => ({ error: 'Investment date cannot be in the future.' }) } as Response)
      : list(url, init))
    render(<TransactionLedgerSheet open desktop locale="vi" onClose={() => {}} />)
    ;(await screen.findByRole('button', { name: 'edit' })).click()
    const form = await screen.findByRole('dialog', { name: 'editTitle' })
    fireEvent.click(within(form).getByRole('button', { name: 'save' }))
    const alert = await within(form).findByRole('alert')
    expect(alert).toHaveTextContent('Ngày giao dịch không được ở tương lai.')
    expect(alert.parentElement).toContainElement(within(form).getByLabelText('colDate'))
  })
})


// #705: a recorded withdrawal had NO edit affordance at all — the row offered
// only delete — so a mistyped "số tiền nhận được" (the cash the bank actually
// paid, stored as the withdrawal's amount_vnd) could only be fixed by deleting
// the withdrawal and recording it again. The edit is deliberately narrow: the
// cash received, the date and the notes. Principal withdrawn, the parent holding
// and the asset type are what the withdrawal *claims* against its source — the
// DB invariants measure those — so they stay out of this form.
describe('TransactionLedgerSheet — a recorded withdrawal can have its received amount corrected (#705)', () => {
  const base = {
    asset_type: 'bank', investment_date: '2026-06-01', amount_vnd: 10_000_000,
    savings_goals: { goal_name: 'House' },
  }
  const withdrawTx = { ...base, transaction_id: 'w1', transaction_type: 'withdrawal', notes: 'early close' }
  const heldTx = { ...base, transaction_id: 'h1', transaction_type: 'withdrawal', held_for_merge: true }

  let putCalls: { url: string; body: Record<string, unknown> }[]

  function mockTxs(list: unknown[]) {
    putCalls = []
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        putCalls.push({ url, body: JSON.parse(String(init.body)) })
        return Promise.resolve({ ok: true, json: async () => ({}) })
      }
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: list, total: list.length }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })
  }

  const props = { open: true, desktop: true, locale: 'en', onClose: vi.fn() }

  it('opens a received-amount form prefilled from the row and PUTs only the fields it owns', async () => {
    mockTxs([withdrawTx])
    render(<TransactionLedgerSheet {...props} />)

    const edit = await screen.findByTestId('tx-ledger-withdraw-edit')
    edit.click()

    const received = await screen.findByTestId('withdraw-received-input') as HTMLInputElement
    expect(received.value).toBe('10.000.000')

    fireEvent.change(received, { target: { value: '9.750.000' } })
    screen.getByTestId('withdraw-edit-save').click()

    await vi.waitFor(() => expect(putCalls).toHaveLength(1))
    expect(putCalls[0].url).toBe('/api/v1/investment-transactions/w1')
    expect(putCalls[0].body).toEqual({
      amount_vnd: 9_750_000,
      investment_date: '2026-06-01',
      notes: 'early close',
    })
  })

  it('a fund sale can be read whole against its confirmation', async () => {
    mockTxs([{ ...withdrawTx, asset_type: 'fund', funds: { id: 'f1', name: 'VESAF', nav: 30_000 }, amount_vnd: 9_990_000, tax_vnd: 10_000, fee_vnd: null, principal_withdrawn: 9_000_000, unit_price: 31_240, units_estimated: true }])
    render(<TransactionLedgerSheet {...props} />)
    // All of it can be read against the confirmation, on a wide screen too.
    fireEvent.click(await screen.findByTestId('tx-ledger-open'))
    const detail = await screen.findByTestId('tx-detail')
    for (const text of ['navAtSale31.240', 'lblStatusestimated', 'tax10.000', 'principalOut9.000.000', 'gainOut+990.000']) expect(detail).toHaveTextContent(text)
    fireEvent.keyDown(document, { key: 'Escape' })
  })

  it('a sale by quantity, or one that paid for another asset, opens the form that keeps every figure in step', async () => {
    for (const extra of [{ units_withdrawn: 1, asset_type: 'gold' }, { moved_to_fund_tx_id: 'p1' }]) {
      mockTxs([{ ...withdrawTx, ...extra }])
      const { unmount } = render(<TransactionLedgerSheet {...props} />)
      fireEvent.click(await screen.findByTestId('tx-ledger-withdraw-edit'))
      await vi.waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/v1/investment-transactions/w1/sale'))
      expect(screen.queryByTestId('withdraw-received-input')).toBeNull()
      unmount()
    }
  })

  it('money moved inside: deleting either half asks about the whole move, never about one transaction', async () => {
    const sale = { ...withdrawTx, transaction_id: 's1', moved_to_fund_tx_id: 'p1' }
    const buy = { ...base, transaction_id: 'p1', transaction_type: 'investment' }
    for (const [list, paid, asked] of [[[sale], [], 's1'], [[buy], [sale], 'p1']] as const) {
      mockTxs(list as never)
      const answers = global.fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>
      const fetchMock = vi.fn((url: string, init?: RequestInit) => (url.includes('paid_for=')
        ? Promise.resolve({ ok: true, json: async () => ({ transactions: paid }) }) : url.endsWith('/sale') ? new Promise(() => {}) : answers(url, init)))
      global.fetch = fetchMock as never
      const { unmount } = render(<TransactionLedgerSheet {...props} />)
      fireEvent.click(await screen.findByTestId('tx-ledger-delete'))
      expect(await screen.findByRole('dialog', { name: 'title' })).toBeInTheDocument()
      expect(fetchMock).toHaveBeenCalledWith(`/api/v1/investment-transactions/${asked}/sale`)
      expect(screen.queryByRole('dialog', { name: 'deleteTitle' })).toBeNull()
      unmount()
    }
  })

  it('a purchase that could not be checked is not offered for deletion', async () => {
    mockTxs([{ ...base, transaction_id: 'p1', transaction_type: 'investment' }])
    const answers = global.fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>
    global.fetch = vi.fn((url: string, init?: RequestInit) => (url.includes('paid_for=') ? Promise.reject(new Error('offline')) : answers(url, init))) as never
    render(<TransactionLedgerSheet {...props} />)
    fireEvent.click(await screen.findByTestId('tx-ledger-delete'))
    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith('network'))
    expect(screen.queryByTestId('tx-ledger-delete-confirm')).toBeNull()
  })

  it('answers the save click with a loader and a busy label, not a still button', async () => {
    // Reported from the running app: "Sửa Giao dịch Rút" sat there unchanged
    // for the whole PUT — no loader, no label change, nothing to say the click
    // had landed.
    putCalls = []
    let release: (v: unknown) => void = () => {}
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return new Promise((resolve) => { release = resolve })
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [] }) })
      if (url.includes('investment-transactions')) return Promise.resolve({ ok: true, json: async () => ({ transactions: [withdrawTx], total: 1 }) })
      return Promise.resolve({ ok: true, json: async () => ({}) })
    })

    const { container } = render(<TransactionLedgerSheet {...props} />)
    ;(await screen.findByTestId('tx-ledger-withdraw-edit')).click()
    await screen.findByTestId('withdraw-received-input')

    const save = screen.getByTestId('withdraw-edit-save')
    save.click()

    await vi.waitFor(() => expect(container.querySelectorAll('.cairn-loader .stone')).toHaveLength(3))
    expect(save).toHaveAttribute('aria-busy', 'true')
    // The intl stub echoes keys, so the resting label is 'save' and the busy
    // one 'saving' — the swap itself is what this pins down.
    expect(save).toHaveTextContent('saving')
    expect(save).toBeDisabled()

    release({ ok: true, json: async () => ({}) })
  })

  // #342: a deposit settled with "count toward goal progress" OFF and then
  // re-deposited into the same goal (one deposit split into two) is counted on
  // the goal bar twice. The flag is the user's to correct, here, beside the
  // received amount.
  const goalWithdrawTx = { ...withdrawTx, transaction_id: 'w2', goal_id: 'g1', affects_progress: false }

  it('shows the progress flag of a goal withdrawal as it was recorded', async () => {
    mockTxs([goalWithdrawTx])
    render(<TransactionLedgerSheet {...props} />)
    ;(await screen.findByTestId('tx-ledger-withdraw-edit')).click()

    const toggle = await screen.findByTestId('affects-progress-switch')
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it('sends the corrected flag with the save', async () => {
    mockTxs([goalWithdrawTx])
    render(<TransactionLedgerSheet {...props} />)
    ;(await screen.findByTestId('tx-ledger-withdraw-edit')).click()

    const toggle = await screen.findByTestId('affects-progress-switch')
    toggle.click()
    await vi.waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
    screen.getByTestId('withdraw-edit-save').click()

    await vi.waitFor(() => expect(putCalls).toHaveLength(1))
    expect(putCalls[0].url).toBe('/api/v1/investment-transactions/w2')
    expect(putCalls[0].body).toMatchObject({ affects_progress: true })
  })

  it('offers no progress flag on a withdrawal outside any goal — there is no bar to count it', async () => {
    mockTxs([withdrawTx])
    render(<TransactionLedgerSheet {...props} />)
    ;(await screen.findByTestId('tx-ledger-withdraw-edit')).click()

    await screen.findByTestId('withdraw-received-input')
    expect(screen.queryByTestId('affects-progress-switch')).toBeNull()
  })

  it('leaves a held-for-merge settlement uneditable — its cash is a claim on the merge pool', async () => {
    mockTxs([heldTx])
    render(<TransactionLedgerSheet {...props} />)

    await screen.findByTestId('tx-ledger-row')
    expect(screen.queryByTestId('tx-ledger-withdraw-edit')).toBeNull()
  })
})

// The preview used to call any row it could read valid, and drop the ones it
// could not without a word (#822).
describe('TransactionLedgerSheet — the Excel preview accounts for every pasted row', () => {
  it('excel-report-bad-rows', async () => {
    const posted: { transactions: { investment_date: string }[] }[] = []
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posted.push(JSON.parse(init.body as string))
        return Promise.resolve({ ok: true, json: async () => ({ inserted: 1, errors: [] }) })
      }
      if (url.includes('savings-goals')) return Promise.resolve({ ok: true, json: async () => ({ goals: [] }) })
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [{ id: 'f1', name: 'Fund', code: 'F' }] }) })
      return Promise.resolve({ ok: true, json: async () => ({ transactions: [], total: 0 }) })
    })
    render(<TransactionLedgerSheet open desktop locale="vi" onClose={() => {}} />)

    fireEvent.click(await screen.findByTestId('tx-ledger-import'))
    fireEvent.change(screen.getByPlaceholderText(/7\/2023/), {
      target: {
        value: [
          'Tháng\tTiền chuyển\tTiền khớp\tNAV\tCCQ',
          '7/2023\t1.000.000\t\t86.000,00\t11,51', // 1% off: a fee
          '8/2023\t1.000.000\t\t86.000,00\t10,00', // 16% off
          '9/2023\t1.000.000\t11,51', // two columns short
          '10/2023\t1000000\t\t86000\t1.151', // could be either style
        ].join('\n'),
      },
    })

    // Every pasted line is counted and shown, in the order it was pasted.
    expect(screen.getByText('importPreview:{"valid":1,"total":5}')).toBeInTheDocument()
    const rows = screen.getAllByTestId('import-preview-row')
    expect(rows).toHaveLength(5)
    const reasons = ['importError_header', '✓', 'importError_mismatch', 'importError_tooFewColumns', 'importError_ambiguousNumber']
    reasons.forEach((reason, i) => expect(within(rows[i]).getByText(reason)).toBeInTheDocument())
    for (const key of reasons.filter((r) => r !== '✓')) {
      expect(viMessages.transactions).toHaveProperty(key)
      expect(enMessages.transactions).toHaveProperty(key)
    }
    // What was pasted stays visible, so the row can be found in the sheet.
    expect(rows[3]).toHaveTextContent('9/2023')
    expect(rows[4]).toHaveTextContent('1.151')

    // Only the good row is sent, once it is known not to be a repeat (#906).
    fireEvent.change(screen.getByDisplayValue('selectFund'), { target: { value: 'f1' } })
    fireEvent.click(await screen.findByText('importCount:{"count":1}'))
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].transactions.map((tx) => tx.investment_date)).toEqual(['2023-07-01'])
  })

  it('offers an example that itself passes the check', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ goals: [], funds: [], transactions: [], total: 0 }) })
    render(<TransactionLedgerSheet open desktop locale="vi" onClose={() => {}} />)
    fireEvent.click(await screen.findByTestId('tx-ledger-import'))
    const box = screen.getByPlaceholderText(/7\/2023/) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: box.placeholder } })
    expect(screen.getByText('importPreview:{"valid":2,"total":2}')).toBeInTheDocument()
  })
  // Pasting a table a second time used to record every purchase again, and
  // everything landed outside any goal (#906).
  it('import-goal-and-duplicates', async () => {
    const recorded = (i: number, over = {}) => ({
      transaction_id: `r${i}`, transaction_type: 'investment', asset_type: 'fund', fund_id: 'f1',
      investment_date: '2023-07-20', amount_vnd: 1_000 + i, units: 1, unit_price: 1000, notes: null, ...over,
    })
    // Two pages of purchases in the range; the one that matters is on the second.
    const history = [...Array.from({ length: 1000 }, (_, i) => recorded(i)), recorded(1000, { investment_date: '2023-07-01', amount_vnd: 1_000_000, units: 11.51 })]
    const posted: { goal_id: string | null; transactions: { investment_date: string }[] }[] = []
    const lookups: URLSearchParams[] = []
    let refusal: object | null = { error: 'nope', code: 'goal_completed' }
    let lookupFails = true
    const removed: string[] = []
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        removed.push(url.split('/').at(-1)!)
        return Promise.resolve({ ok: true, json: async () => ({}) })
      }
      if (init?.method === 'POST') {
        posted.push(JSON.parse(init.body as string))
        return Promise.resolve({ ok: !refusal, json: async () => refusal ?? { inserted: 3, ids: ['n1', 'n2', 'n3'], errors: [] } })
      }
      if (url.includes('savings-goals')) {
        return Promise.resolve({ ok: true, json: async () => ({ goals: [
          { goal_id: 'g1', goal_name: 'House' }, { goal_id: 'g2', goal_name: 'Done', completed_at: '2023-01-01' },
        ] }) })
      }
      if (url.includes('/api/funds')) return Promise.resolve({ ok: true, json: async () => ({ funds: [{ id: 'f1', name: 'Fund', code: 'F' }] }) })
      const params = new URL(url, 'http://x').searchParams
      if (params.get('fund_id')) {
        lookups.push(params)
        const page = Number(params.get('page'))
        return Promise.resolve({ ok: !lookupFails, json: async () => ({ transactions: history.slice((page - 1) * 1000, page * 1000), total: 1001 }) })
      }
      return Promise.resolve({ ok: true, json: async () => ({ transactions: [], total: 0 }) })
    })
    render(<TransactionLedgerSheet open desktop locale="vi" onClose={() => {}} />)
    fireEvent.click(await screen.findByTestId('tx-ledger-import'))
    const goalPicker = screen.getByLabelText('importGoal')
    await within(goalPicker).findByRole('option', { name: 'House' })
    expect(within(goalPicker).queryByRole('option', { name: 'Done' })).toBeNull()
    fireEvent.change(goalPicker, { target: { value: 'g1' } })
    fireEvent.change(screen.getByLabelText('assetFund'), { target: { value: 'f1' } })
    fireEvent.change(screen.getByPlaceholderText(/7\/2023/), {
      target: {
        value: [
          '7/2023\t1.000.000\t\t86.000,00\t11,51', // recorded before
          '8/2023\t1.000.000\t\t86.000,00\t11,51',
          '8/2023\t1.000.000\t\t86.000,00\t11,51', // the row above again
          '9/2023\t2.000.000\t\t86.000,00\t23,02',
        ].join('\n'),
      },
    })

    // Nothing can be imported while it is unknown what is already there.
    const retry = await screen.findByTestId('load-error')
    expect(screen.getByText('importCount:{"count":3}').closest('button')).toBeDisabled()
    lookupFails = false
    fireEvent.click(within(retry).getByRole('button'))

    await screen.findByText('importDuplicate_ledger')
    expect(lookups.at(-1)!.get('from_date')).toBe('2023-07-01')
    expect(lookups.at(-1)!.get('to_date')).toBe('2023-09-01')
    const rows = screen.getAllByTestId('import-preview-row')
    const ticks = () => rows.map((r) => (within(r).getByRole('checkbox') as HTMLInputElement).checked)
    expect(ticks()).toEqual([false, true, false, true])
    expect(within(rows[0]).getByText('importDuplicate_ledger')).toBeInTheDocument()
    expect(within(rows[2]).getByText('importDuplicate_paste')).toBeInTheDocument()

    expect(screen.getByTestId('import-total')).toHaveTextContent('"count":2')
    expect(screen.getByTestId('import-total')).toHaveTextContent('3.000.000')

    // Two equal purchases in one day do happen: the user can still take the row.
    fireEvent.click(within(rows[2]).getByRole('checkbox'))
    fireEvent.click(screen.getByText('importCount:{"count":3}'))
    // The server has the last word on the goal, and its refusal is said out loud.
    expect(await screen.findByText('importGoalFinished')).toBeInTheDocument()
    refusal = null
    fireEvent.click(await screen.findByText('importCount:{"count":3}'))
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].goal_id).toBe('g1')
    expect(posted[1].transactions.map((tx) => tx.investment_date)).toEqual(['2023-08-01', '2023-08-01', '2023-09-01'])
    await vi.waitFor(() => expect(screen.queryByLabelText('importGoal')).toBeNull())

    // The whole paste can be taken back at once, and only that paste.
    const { action } = toastSuccess.mock.calls.at(-1)![1] as { action: { onClick: () => Promise<void> } }
    await act(() => action.onClick())
    expect(removed).toEqual(['n1', 'n2', 'n3'])
    expect(toastSuccess).toHaveBeenLastCalledWith('importUndone:{"count":3}')
  })
})

describe('TransactionLedgerSheet — on a phone', () => {
  const buy = (id: string, date: string) => ({
    transaction_id: id, asset_type: 'fund', transaction_type: 'investment', investment_date: date, amount_vnd: 1_000_000, fund_id: 'f1',
    units: 50, unit_price: 20_000, funds: { id: 'f1', name: 'Quỹ đầu tư trái phiếu có tên rất dài', nav: 20_000 }, savings_goals: { goal_name: 'House' },
  })
  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => url.includes('/api/funds') ? { funds: [{ id: 'f1', code: 'ABC', name: 'x', nav: 1 }] }
        : url.includes('savings-goals') ? { goals: [] }
        : { transactions: [buy('a', '2026-06-02'), buy('b', '2026-06-02'), buy('c', '2026-06-01')], total: 3 },
    }))
  })
  const props = { open: true, locale: 'en', onClose: vi.fn() }

  it('groups by day and titles a fund by its code', async () => {
    render(<TransactionLedgerSheet {...props} />)
    await screen.findAllByText('ABC')
    const days = screen.getAllByTestId('tx-ledger-day')
    expect(days.map((d) => within(d).getAllByTestId('tx-ledger-row').length)).toEqual([2, 1])
  })

  it('keeps edit and delete out of the row and in its detail', async () => {
    render(<TransactionLedgerSheet {...props} />)
    await screen.findAllByText('ABC')
    expect(screen.queryByTestId('tx-ledger-delete')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByTestId('tx-ledger-row')[0])
    const detail = await screen.findByTestId('tx-detail')
    expect(within(detail).getByText(/tên rất dài/)).toBeInTheDocument()
    expect(within(detail).getByText('edit')).toBeInTheDocument()
    expect(within(detail).getByText('delete')).toBeInTheDocument()
  })

  it('folds the filters away until asked for', async () => {
    render(<TransactionLedgerSheet {...props} />)
    await screen.findAllByText('ABC')
    expect(document.querySelector('input[type=date]')).toBeNull()
    fireEvent.click(screen.getByTestId('tx-ledger-filters'))
    expect(document.querySelectorAll('input[type=date]')).toHaveLength(2)
  })
})

// Opened from a plan line: only its transactions, under its own name (brief 7, §4).
describe('TransactionLedgerSheet — scoped to one plan line', () => {
  it('asks only for that line, says so in the title, and offers no filters', async () => {
    const fetchMock = vi.fn((url: string) => Promise.resolve({ ok: true, json: async () => (String(url).includes('investment-transactions') ? { transactions: [], total: 0 } : { goals: [], funds: [] }) }))
    global.fetch = fetchMock as unknown as typeof fetch
    render(<TransactionLedgerSheet open desktop locale="vi" onClose={vi.fn()} scope={{ title: 'Techcombank · tháng 12/2026', params: { recurring_saving_id: 's-1' }, empty: 'Chưa có giao dịch nào' }} />)
    expect(await screen.findByText('Chưa có giao dịch nào')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Techcombank · tháng 12/2026' })).toBeInTheDocument()
    const asked = fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('investment-transactions'))
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every((u) => u.includes('recurring_saving_id=s-1'))).toBe(true)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })
})

// With nothing recorded, the empty state is the one place to start from (final polish).
describe('TransactionLedgerSheet — one place to start from', () => {
  const tx = { transaction_id: 'x1', asset_type: 'gold', investment_date: '2026-06-01', amount_vnd: 1_000_000, transaction_type: 'investment', savings_goals: null }
  let rows: object[]
  const show = (desktop: boolean) => {
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') { rows = []; return Promise.resolve({ ok: true, json: async () => ({}) }) }
      const list = url.includes('from_date') || url.includes('asset_type') ? [] : rows
      const body = url.includes('paid_for') ? { transactions: [] } : url.includes('investment-transactions') ? { transactions: list, total: list.length } : { goals: [], funds: [] }
      return Promise.resolve({ ok: true, json: async () => body })
    })
    render(<TransactionLedgerSheet open desktop={desktop} locale="vi" onClose={() => {}} />)
  }

  it.each([true, false])('offers each action once, adding first (desktop: %s)', async (desktop) => {
    rows = []
    show(desktop)
    // Not even while it is asked: nothing appears only to go away.
    expect(screen.queryByTestId('tx-ledger-add')).toBeNull()
    const empty = await screen.findByTestId('tx-ledger-empty')
    expect(within(empty).getAllByRole('button').map((b) => b.textContent)).toEqual(['addTitle', 'import'])
    expect(within(empty).getByTestId('tx-ledger-add')).toHaveClass('primary')
    expect(screen.getAllByTestId('tx-ledger-add')).toHaveLength(1)
    expect(screen.getAllByTestId('tx-ledger-import')).toHaveLength(1)
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('goes from the list to the empty state with the last one deleted', async () => {
    rows = [tx]
    show(true)
    fireEvent.click(await screen.findByTestId('tx-ledger-delete'))
    expect(screen.queryByTestId('tx-ledger-empty')).toBeNull()
    expect(screen.getByTestId('tx-ledger-add')).toBeInTheDocument()
    const yes = await screen.findByTestId('tx-ledger-delete-confirm')
    await vi.waitFor(() => expect(yes).toBeEnabled())
    fireEvent.click(yes)
    expect(await screen.findByTestId('tx-ledger-empty')).toBeInTheDocument()
    expect(screen.getAllByTestId('tx-ledger-add')).toHaveLength(1)
  })

  it('a filter that finds nothing is not an empty ledger', async () => {
    rows = [tx]
    show(true)
    await screen.findByTestId('tx-ledger-delete')
    fireEvent.change(screen.getByLabelText('lblAsset'), { target: { value: 'fund' } })
    expect(await screen.findByText('noMatch')).toBeInTheDocument()
    expect(screen.queryByTestId('tx-ledger-empty')).toBeNull()
    expect(screen.getByRole('button', { name: 'reset' })).toBeInTheDocument()
    expect(screen.getByTestId('tx-ledger-add')).toBeInTheDocument()
  })
})
