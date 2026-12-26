import { fmt } from '@/lib/formatters'

// What a new month starts with, and what deleting one takes away: said before either happens.

const box = { margin: 0, fontSize: 12, lineHeight: 1.5 } as const
const list = { margin: '2px 0 0', paddingLeft: 18 } as const

/** The two parts of the fixed total. Together they are the total, so neither is counted again. */
export function FixedSplitNote({ living, debt, isVI }: { living: number; debt: number; isVI: boolean }) {
  return (
    <p data-testid="fixed-split" style={{ ...box, padding: '9px 14px', color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
      {isVI ? `Gồm sinh hoạt ${fmt(living)} + trả nợ ${fmt(debt)}` : `Living costs ${fmt(living)} + debt repayment ${fmt(debt)}`}
    </p>
  )
}

export function NewPlanNote({ isVI }: { isVI: boolean }) {
  return (
    <div data-testid="new-plan-note" style={{ ...box, textAlign: 'left', color: 'var(--c-muted)' }}>
      {isVI ? 'Kế hoạch mới gồm sẵn:' : 'The new plan starts with:'}
      <ul style={list}>
        <li>{isVI ? 'tiết kiệm và DCA định kỳ còn hiệu lực trong tháng' : 'the recurring savings and DCA active that month'}</li>
        <li>{isVI ? 'chi phí cố định, trả nợ đến hạn và khoản để dành cho bảo hiểm' : 'fixed expenses, debt due and the insurance set-aside'}</li>
      </ul>
      <p style={{ margin: '6px 0 0' }}>
        {isVI ? 'Không chép từ tháng trước: khoản khác, số tiền điều chỉnh riêng và tiền đã góp.' : 'Not copied from the month before: one-off items, that month’s own amounts and money already in.'}
      </p>
    </div>
  )
}

export function DeletePlanNote({ month, isVI }: { month: string; isVI: boolean }) {
  return (
    <div data-testid="delete-plan-note" style={{ display: 'grid', gap: 10, fontSize: 13, lineHeight: 1.5 }}>
      <div style={{ padding: '12px 14px', background: 'var(--c-neg-tint)', color: 'var(--c-neg)', borderRadius: 10 }}>
        <b>{isVI ? `Sẽ xoá khỏi ${month}:` : `Deleted from ${month}:`}</b>
        <ul style={list}>
          <li>{isVI ? 'thu nhập đã nhập' : 'the income'}</li>
          <li>{isVI ? 'các khoản khác' : 'the one-off items'}</li>
          <li>{isVI ? 'số tiền điều chỉnh riêng và các khoản đã bỏ qua' : 'its own amounts and skipped items'}</li>
        </ul>
      </div>
      <div style={{ padding: '12px 14px', background: 'var(--c-card-2)', borderRadius: 10 }}>
        <b>{isVI ? 'Vẫn giữ:' : 'Kept:'}</b>
        <ul style={list}>
          <li>{isVI ? 'mọi giao dịch đã ghi nhận, sổ tiết kiệm và tài sản' : 'every recorded transaction, deposit and holding'}</li>
          <li>{isVI ? 'tiết kiệm định kỳ, DCA, chi phí cố định, bảo hiểm và khoản nợ' : 'recurring savings, DCA, fixed expenses, insurance and debts'}</li>
          <li>{isVI ? 'kế hoạch của các tháng khác' : 'the plans of other months'}</li>
        </ul>
      </div>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Không hoàn tác được.' : 'This cannot be undone.'}</p>
    </div>
  )
}
