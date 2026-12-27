import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/vi.json'
import BankSelect from '../BankSelect'

const BANKS = [{ code: 'TCB', name: 'Techcombank' }, { code: 'VCB', name: 'Vietcombank' }, { code: 'TPB', name: 'TPBank' }, { code: 'NAB', name: 'Nam Á Bank' }]
const show = () => {
  const onChange = vi.fn()
  render(<NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh"><BankSelect banks={BANKS} value="" onChange={onChange} /></NextIntlClientProvider>)
  return onChange
}

describe('BankSelect', () => {
  it('still chooses from the native list', async () => {
    const onChange = show()
    await userEvent.selectOptions(screen.getByLabelText('Ngân hàng'), 'VCB')
    expect(onChange).toHaveBeenCalledWith('VCB')
  })

  it.each([['tcb', 'Techcombank', 'TCB'], ['nam a', 'Nam Á Bank', 'NAB']])('finds "%s" by code or by name without accents', async (typed, name, code) => {
    const onChange = show()
    await userEvent.click(screen.getByRole('button', { name: 'Tìm ngân hàng' }))
    await userEvent.type(screen.getByRole('searchbox'), typed)
    await userEvent.click(screen.getByRole('button', { name }))
    expect(onChange).toHaveBeenCalledWith(code)
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('takes the first match on Enter, and says when there is none', async () => {
    const onChange = show()
    await userEvent.click(screen.getByRole('button', { name: 'Tìm ngân hàng' }))
    await userEvent.type(screen.getByRole('searchbox'), 'zzz')
    expect(screen.getByText('Không tìm thấy ngân hàng này')).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'viet{Enter}')
    expect(onChange).toHaveBeenCalledWith('VCB')
  })
})
