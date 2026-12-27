import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider, createTranslator } from 'next-intl'
import viMessages from '../../../../messages/vi.json'
import { fundUnitRule } from '@/lib/fundUnits'
import { BuyFundFields, buySummary } from '../addTransactionForms'
import { readPurchase } from '../addTransactionModel'

const noop = vi.fn()
const fund = { nav: 28_000, nav_updated_at: null }

function show(code: string, amount: string, units = '') {
  const unitRule = fundUnitRule({ code })
  const purchase = readPurchase({ amount, units, nav: '', selectedFundNav: fund.nav, fee: '', feeIncluded: false, unitRule })
  return render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      <BuyFundFields
        fund={fund} amount={amount} units={units} nav="" navConfirmed={false} fee="" feeIncluded={false} purchase={purchase} rule={unitRule}
        setAmount={noop} setUnits={noop} setNav={noop} setFee={noop} setFeeIncluded={noop}
      />
    </NextIntlClientProvider>,
  )
}

describe('the units a purchase works out', () => {
  it('uses the fund’s own rule and says whose it is', () => {
    show('VCBF-BCF', '50000000')
    expect(screen.getByTestId('buy-units-input')).toHaveValue('1.785,71')
    expect(screen.getByTestId('buy-units-rule')).toHaveTextContent('2 số lẻ, làm tròn xuống, theo công ty quản lý quỹ')
  })

  it('admits when it has no rule from the fund', () => {
    show('VESAF', '2800000')
    expect(screen.getByTestId('buy-units-input')).toHaveValue('100,00')
    expect(screen.getByTestId('buy-units-rule')).toHaveTextContent('Cairn chưa có quy tắc riêng của quỹ này')
  })

  it('leaves the units the user entered alone, however fine', () => {
    show('VESAF', '2800000', '100.1234')
    expect(screen.getByTestId('buy-units-input')).toHaveValue('100,1234')
    expect(screen.queryByTestId('buy-units-rule')).toBeNull()
  })

  it('tells an estimate from the units read off a confirmation', () => {
    const t = createTranslator({ locale: 'vi', messages: viMessages, namespace: 'addTx' }) as never
    const unitRule = fundUnitRule({ code: 'VESAF' })
    const row = (units: string, navConfirmed: boolean) => buySummary({
      assetType: 'fund', purchase: readPurchase({ amount: '2800000', units, nav: '', selectedFundNav: 28_000, fee: '', feeIncluded: false, unitRule }),
      unitRule, unitsTyped: units !== '', navConfirmed, fee: 0, nav: 28_000, goldUnit: 'chi', goldQty: '', goldPrice: '', bankAmount: 0, rate: '', maturity: '',
    }, t, true)!.rows.at(-1)
    expect(row('', false)).toEqual({ label: 'Số CCQ (tạm tính)', value: '100,00 CCQ' })
    expect(row('', true)).toEqual({ label: 'Số CCQ (tính từ NAV khớp lệnh)', value: '100,00 CCQ' })
    expect(row('99.87', false)).toEqual({ label: 'Số CCQ (bạn nhập)', value: '99,87 CCQ' })
  })
})
