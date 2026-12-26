import { fmt } from '@/lib/formatters'
import { percentText, type monthPlan } from '@/features/planning/goalPlan'

/**
 * Under the month's figures: how much of the goal plan is really in, and what each
 * figure stands for. "Contributed" is recorded transactions only, never the plan.
 */
export default function PlanOverview({ totals, savedNote, isVI, pad }: {
  totals: ReturnType<typeof monthPlan>
  /** What the savings share counts (savedPercentNote). */
  savedNote: string
  isVI: boolean
  /** Side padding of the figures above. */
  pad: number
}) {
  const label = { fontSize: 11, color: 'var(--c-muted)' } as const
  const value = { fontSize: 14, fontWeight: 700, marginTop: 2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const
  return (
    <div style={{ gridColumn: '1 / -1', background: 'var(--c-card)', padding: `10px ${pad}px 12px`, display: 'grid', gap: 8 }}>
      {(totals.planned > 0 || totals.contributed > 0) && (
        <div data-testid="planning-progress" data-contributed={totals.contributed} data-missing={totals.missing} style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 28px' }}>
            <div><div style={label}>{isVI ? 'Đã góp' : 'Contributed'}</div><div style={{ ...value, color: 'var(--c-pos)' }}>{fmt(totals.contributed)}</div></div>
            <div><div style={label}>{isVI ? 'Còn cần góp' : 'Still to contribute'}</div><div style={{ ...value, color: totals.missing > 0 ? 'var(--c-warn)' : 'var(--c-ink)' }}>{fmt(totals.missing)}</div></div>
          </div>
          {totals.planned > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div role="progressbar" aria-label={isVI ? 'Tiến độ góp cho mục tiêu' : 'Goal contributions'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(totals.pct)}
              style={{ flex: 1, height: 6, borderRadius: 999, background: 'var(--c-line)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${totals.pct}%`, borderRadius: 999, background: totals.missing > 0 ? 'var(--c-btn-primary)' : 'var(--c-pos)', transition: 'width 200ms' }} />
            </div>
            <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{percentText(totals.pct, isVI)}</span>
          </div>}
        </div>
      )}
      <details style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
        <summary style={{ cursor: 'pointer', padding: '4px 0' }}>{isVI ? 'Các con số này được tính thế nào?' : 'How are these figures worked out?'}</summary>
        <ul style={{ margin: '4px 0 0', paddingLeft: 18, display: 'grid', gap: 4 }}>
          {(isVI ? [
            'Phân bổ dự kiến: kế hoạch dùng thu nhập, chưa phải tiền đã chuyển.',
            'Đã góp: các giao dịch đã ghi nhận cho mục tiêu.',
            'Còn cần góp: phần kế hoạch của mục tiêu chưa thực hiện, cộng theo từng khoản. Góp vượt ở khoản này không bù cho khoản khác.',
            'Còn lại: thu nhập trừ tổng phân bổ. Đây không phải số dư tài khoản.',
            `Tỷ lệ tiết kiệm: ${savedNote}. Có tính cả khoản để dành cho bảo hiểm.`,
          ] : [
            'Allocated: how the income is planned, not money already moved.',
            'Contributed: transactions recorded for your goals.',
            'Still to contribute: what the goal plan still misses, item by item. Going beyond one item does not cover another.',
            'Remaining: income minus the total allocated. It is not a bank balance.',
            `Saved %: ${savedNote}. The insurance set-aside is counted.`,
          ]).map((x) => <li key={x}>{x}</li>)}
        </ul>
      </details>
    </div>
  )
}
