import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import enMessages from '../../../../messages/en.json'
import viMessages from '../../../../messages/vi.json'
import ImportForm from '../ImportForm'

// Real messages, in both languages: the template's header is what tells the
// columns apart once it is pasted back.
it('excel-template-and-mapping', async () => {
  const posted: { transactions: object[] }[] = []
  const lookups: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') posted.push(JSON.parse(init.body as string))
    else lookups.push(url)
    return { ok: true, json: async () => ({ transactions: [], total: 0, errors: [] }) }
  }))
  const files: Blob[] = []
  URL.createObjectURL = (blob) => { files.push(blob as Blob); return 'blob:x' }
  URL.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const readTemplate = async () => new TextDecoder('utf-16le').decode(await files.at(-1)!.arrayBuffer())

  for (const [locale, messages] of [['vi', viMessages], ['en', enMessages]] as const) {
    posted.length = 0
    const t = messages.transactions
    const onImported = vi.fn()
    const { unmount } = render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <ImportForm funds={[]} goals={[]} locale={locale} onCancel={() => {}} onImported={onImported} />
      </NextIntlClientProvider>,
    )
    const paste = (value: string) => fireEvent.change(screen.getByLabelText(t.pasteFromExcel), { target: { value } })
    const submit = async () => {
      const button = await screen.findByRole('button', { name: locale === 'vi' ? 'Nhập 1 giao dịch' : 'Import 1 transaction' })
      await waitFor(() => expect(button).toBeEnabled())
      const before = posted.length
      fireEvent.click(button)
      await waitFor(() => expect(posted).toHaveLength(before + 1))
      await waitFor(() => expect(onImported).toHaveBeenCalledTimes(before + 1))
    }

    // A deposit: download the template, fill it in, paste all of it back.
    fireEvent.change(screen.getByLabelText(t.importKind), { target: { value: 'bank' } })
    fireEvent.click(screen.getByRole('button', { name: t.importTemplate }))
    const template = await readTemplate()
    expect(template).toContain(t.importField_maturity)
    paste(template)
    await submit()
    expect(posted[0].transactions).toEqual([
      { asset_type: 'bank', investment_date: '2026-01-15', amount_vnd: 50_000_000, interest_rate: 6, expiry_date: '2026-07-15', notes: 'Vietcombank' },
    ])
    expect(lookups.at(-1)).toContain('asset_type=bank')

    // Gold, from a table of the user's own: another order, a column too many.
    fireEvent.change(screen.getByLabelText(t.importKind), { target: { value: 'gold' } })
    paste('2\tx\t15.000.000\t30.000.000\t15/01/2026')
    for (const [column, field] of [[5, 'date'], [4, 'amount'], [3, 'price'], [1, 'units'], [2, '']]) {
      fireEvent.change(screen.getByLabelText(new RegExp(`(Cột|Column) ${column}:`)), { target: { value: field } })
    }
    await submit()
    expect(posted[1].transactions).toEqual([
      { asset_type: 'gold', investment_date: '2026-01-15', amount_vnd: 30_000_000, unit_price: 15_000_000, units: 2, notes: null },
    ])
    unmount()
  }
})
