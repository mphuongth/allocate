import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import AddTransactionSheet from '../AddTransactionSheet'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }))

const posts: { url: string; body: Record<string, unknown> }[] = []
let owned: object[] = []
let supported: object[] | null = []
let txFails = false
let fundRefusal: object | null = null

beforeEach(() => {
  posts.length = 0
  owned = []
  supported = [{ code: 'DCDS', nav: 100_000 }, { code: 'VESAF', nav: 30_000 }]
  txFails = false
  fundRefusal = null
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body })
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string)
      posts.push({ url, body })
      if (url === '/api/funds' && fundRefusal) return json(fundRefusal, false)
      if (url === '/api/funds') return json({ id: 'created', ...body })
      return txFails ? json({ error: 'try again' }, false) : json({})
    }
    if (url === '/api/funds/supported') return supported ? json({ funds: supported }) : json({}, false)
    if (url === '/api/funds') return json({ funds: owned })
    if (url.includes('savings-goals')) return json({ goals: [] })
    return json([])
  }))
})

const save = () => fireEvent.click(screen.getByTestId('addtx-submit'))
const amount = () => screen.getByTestId('buy-amount-input')

describe('AddTransactionSheet — the first purchase of a fund not added yet (#843)', () => {
  it('pick-fund-from-supported-list', async () => {
    const onSaved = vi.fn()
    render(<AddTransactionSheet open desktop onClose={() => {}} onSaved={onSaved} />)

    // An empty library asks which fund, right here.
    const picker = await screen.findByLabelText('newFundCode')
    await within(picker).findByRole('option', { name: 'DCDS' })
    fireEvent.change(picker, { target: { value: 'DCDS' } })
    fireEvent.change(amount(), { target: { value: '5000000' } })

    // Its price is filled in; its type is the user's to say.
    expect(screen.getByTestId('buy-fund-nav-input')).toHaveValue('100.000')
    save()
    expect(screen.getByTestId('field-error-fundType')).toBeInTheDocument()
    expect(posts).toEqual([])
    fireEvent.change(screen.getByLabelText('newFundType'), { target: { value: 'equity' } })

    // The fund is created, then the purchase. A purchase that fails and is tried
    // again must not create the fund a second time.
    txFails = true
    save()
    expect(await screen.findByText('try again')).toBeInTheDocument()
    txFails = false
    await waitFor(() => expect(screen.getByTestId('addtx-submit')).toBeEnabled())
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(posts.map((p) => p.url)).toEqual(['/api/funds', '/api/v1/investment-transactions', '/api/v1/investment-transactions'])
    expect(posts[0].body).toEqual({ name: 'DCDS', code: 'DCDS', fund_type: 'equity', nav: 100_000, nav_auto_sync: true })
    for (const { body } of posts.slice(1)) {
      expect(body).toMatchObject({ asset_type: 'fund', fund_id: 'created', amount_vnd: 5_000_000, unit_price: 100_000, units: 50 })
    }
  })

  it('lets the fund be typed in when the list cannot be loaded', async () => {
    supported = null
    render(<AddTransactionSheet open desktop={false} onClose={() => {}} />)
    await screen.findByText(/newFundListFailed/)
    fireEvent.change(screen.getByLabelText('newFundCode'), { target: { value: 'abc' } })
    fireEvent.change(screen.getByLabelText('newFundType'), { target: { value: 'debt' } })
    fireEvent.change(amount(), { target: { value: '1000000' } })
    save()
    // Nothing knows its price, so the user has to say it.
    expect(screen.getByTestId('field-error-nav')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('buy-fund-nav-input'), { target: { value: '20000' } })
    save()
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[0].body).toEqual({ name: 'ABC', code: 'ABC', fund_type: 'debt', nav: 20_000, nav_auto_sync: false })
    expect(posts[1].body).toMatchObject({ fund_id: 'created', unit_price: 20_000, units: 50 })
  })

  it('offers another fund beside the ones already added', async () => {
    owned = [{ id: 'f1', name: 'Mine', code: 'MINE', nav: 10_000 }]
    render(<AddTransactionSheet open desktop onClose={() => {}} />)
    await screen.findByRole('option', { name: /Mine/ })
    expect(screen.queryByLabelText('newFundCode')).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: 'fundAdd' }))
    expect(await screen.findByLabelText('newFundCode')).toBeInTheDocument()
    // The other fund's price does not stay behind.
    expect(screen.getByTestId('buy-fund-nav-input')).toHaveValue('')
  })

  it('says why the fund was refused in the user’s language, and records nothing', async () => {
    fundRefusal = { error: 'English from the server', code: 'fund_code_unpriceable' }
    render(<AddTransactionSheet open desktop onClose={() => {}} />)
    const picker = await screen.findByLabelText('newFundCode')
    await within(picker).findByRole('option', { name: 'DCDS' })
    fireEvent.change(picker, { target: { value: 'DCDS' } })
    fireEvent.change(screen.getByLabelText('newFundType'), { target: { value: 'equity' } })
    fireEvent.change(amount(), { target: { value: '5000000' } })
    save()
    expect(await screen.findByText('codeUnpriceable')).toBeInTheDocument()
    expect(posts.map((p) => p.url)).toEqual(['/api/funds'])
  })
})
