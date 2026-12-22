import { fmt } from '@/lib/formatters'
import { labelStyle } from './planningManagerShell'

const monthName = (ym: string, isVI: boolean) => {
  const [y, m] = ym.split('-').map(Number)
  return isVI ? `tháng ${m}/${y}` : `${String(m).padStart(2, '0')}/${y}`
}

interface Props {
  isVI: boolean
  viewedMonth: string
  oldAmount: number
  /** The saving's own first and last month, '' when open. */
  from: string
  to: string
  scope: 'from' | 'all'
  /** Null when the two choices would come to the same thing. */
  onScopeChange: ((scope: 'from' | 'all') => void) | null
}

/** Which months a recurring saving's new amount applies to, said before saving. */
export default function AmountScopeField({ isVI, viewedMonth, oldAmount, from, to, scope, onScopeChange }: Props) {
  const viewed = monthName(viewedMonth, isVI)
  const until = to ? (isVI ? ` đến ${monthName(to, isVI)}` : ` to ${monthName(to, isVI)}`) : (isVI ? ' trở đi' : ' onwards')
  const affected = scope === 'from'
    ? (isVI
      ? `Đổi từ ${viewed}${until}. Kế hoạch các tháng trước vẫn giữ ${fmt(oldAmount)}. Tháng trước nào chưa có kế hoạch thì sẽ lấy số mới khi bạn tạo.`
      : `Changes from ${viewed}${until}. Plans of earlier months keep ${fmt(oldAmount)}. An earlier month with no plan yet takes the new amount once you create it.`)
    : (isVI
      ? `Đổi ${from ? `từ ${monthName(from, isVI)}${until}` : `mọi tháng${to ? until : ''}`}, kể cả tháng đã qua. Giá trị mục tiêu và tài sản ròng có thể đổi theo.`
      : `Changes ${from ? `from ${monthName(from, isVI)}${until}` : `every month${to ? until : ''}`}, past months included. Goal values and net worth may change with it.`)
  const choices = [
    { v: 'from' as const, l: isVI ? `Từ ${viewed}` : `From ${viewed}` },
    { v: 'all' as const, l: isVI ? 'Mọi tháng' : 'Every month' },
  ]
  return (
    <fieldset data-testid="rs-amount-scope" style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ ...labelStyle, padding: 0 }}>{isVI ? 'Áp dụng số tiền mới' : 'Apply the new amount'}</legend>
      {onScopeChange && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px' }}>
          {choices.map((c) => (
            <label key={c.v} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, fontSize: 14, color: 'var(--c-ink)', cursor: 'pointer' }}>
              <input type="radio" name="rs-amount-scope" checked={scope === c.v} onChange={() => onScopeChange(c.v)} />
              {c.l}
            </label>
          ))}
        </div>
      )}
      <p role="status" style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
        {affected}{' '}
        {isVI ? 'Tháng đã ghi nhận hoặc đã có số riêng thì không đổi.' : 'Months already recorded, or with their own amount, do not change.'}
      </p>
    </fieldset>
  )
}
