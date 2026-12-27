import { describe, it, expect, vi } from 'vitest'
import type { ComponentProps, ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import viMessages from '../../messages/vi.json'
import Breadcrumb from '@/components/navigation/Breadcrumb'
import MobileBottomTabs from '@/components/navigation/MobileBottomTabs'
import Sidebar from '@/components/navigation/Sidebar'
import { NavigationProvider } from '@/components/navigation/NavigationContext'
import { BuyBankFields, BuyFundFields } from '../assets/components/addTransactionForms'
import AssetPicker from '../assets/components/AssetPicker'
import { MoveToFundSection } from '../assets/components/maturityResolveMoveToFund'
import { fundUnitRule } from '@/lib/fundUnits'

vi.mock('next/navigation', () => ({ usePathname: () => '/funds' }))
vi.mock('@/components/navigation/useMaturingDepositsCount', () => ({ useMaturingDepositsCount: () => 0 }))

const noop = () => {}

function renderVi(node: ReactElement) {
  return render(
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      {node}
    </NextIntlClientProvider>,
  )
}

// A goal can be called "Quỹ khẩn cấp", so a bare "Quỹ" does not say which kind
// of fund a menu or a form means (#850).
describe('Vietnamese wording for investment funds', () => {
  it('fund-wording-consistent', () => {
    const bank = {
      banks: [], bankCode: '', bankAmount: '', rate: '', maturity: '', topUpLockDays: '',
      depositType: 'term', date: '2026-01-01', targetFundId: '', funds: [{ id: 'f', name: 'A', code: 'A', nav: 1 }],
      setBankCode: noop, setDepositType: noop, setBankAmount: noop, setRate: noop, setMaturity: noop,
      setTopUpLockDays: noop, setTargetFundId: noop, inputStyle: {}, labelStyle: {},
    } as unknown as ComponentProps<typeof BuyBankFields>
    const buy = {
      fund: undefined, amount: '', units: '', nav: '', navConfirmed: false, fee: '', feeIncluded: false, rule: fundUnitRule({}),
      purchase: { amount: null, units: null, total: null, unitsAreCalculated: false, amountIsCalculated: false },
      setAmount: noop, setUnits: noop, setNav: noop, setFee: noop, setFeeIncluded: noop,
    } satisfies ComponentProps<typeof BuyFundFields>

    const { unmount } = renderVi(
      <NavigationProvider userName="A">
        <Sidebar email="" initials="A" />
        <MobileBottomTabs onAdd={noop} onTransactions={noop} />
        <Breadcrumb />
      </NavigationProvider>,
    )
    // Desktop menu, phone tab bar, page title.
    expect(screen.getAllByRole('link', { name: 'Quỹ đầu tư' })).toHaveLength(2)
    expect(screen.getByText('Quỹ đầu tư', { selector: '[aria-current="page"]:not(a)' })).toBeInTheDocument()
    unmount()

    renderVi(
      <>
        <AssetPicker field="fund" label={viMessages.addTx.pickFund} options={[]} value="" onChange={noop} />
        <BuyFundFields {...buy} />
        <BuyBankFields {...bank} />
        <MoveToFundSection isVi funds={[]} fundId="" setFundId={noop} received="" setReceived={noop} nav="" setNav={noop} units={null} />
      </>,
    )
    expect(screen.getByText('Quỹ đầu tư đã mua')).toBeInTheDocument()
    expect(screen.getByLabelText('Quỹ đầu tư nhận tiền (khi không gửi lại)')).toBeInTheDocument()
    expect(screen.getByLabelText('Quỹ đầu tư nhận tiền')).toBeInTheDocument()
    expect(JSON.stringify(viMessages)).not.toMatch(/quỹ đích/i)
  })
})
