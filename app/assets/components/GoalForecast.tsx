'use client'

import { useState } from 'react'
import { Target } from 'lucide-react'
import { fmt, fmtCompact } from '@/lib/formatters'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { fmtProgressPct } from '@/lib/goalProgress'
import { AT_RISK_FROM, forecastVnd, perMonthVnd, plannedMonthly, statusFor, type GoalStatus } from '@/lib/goalForecast'
import { progressCredit } from '@/lib/withdrawalProgress'
import type { GoalInflationOutlook } from '@/lib/inflation'
import type { GoalData } from '@/features/dashboard/contracts'
import { ASSUMED_MONTHS, computeGoalCalculator, isGoalOverdue } from './goalDetailModel'
import { ProgressGatherNote } from './goalDetailShared'
import GoalPriceBasis, { calculatorGoal, type PriceBasis } from './GoalPriceBasis'
import GoalAssumedDeadline from './GoalAssumedDeadline'
import GoalStatusBadge from './GoalStatusBadge'

const ymLabel = (ym: string) => ym.split('-').reverse().join('/')

/**
 * The forecast tab of a goal, on both surfaces. It opens on what the plan pays into
 * the goal every month; another amount is only tried out here and never saved.
 */
export default function GoalForecast({ goal, inflation, isVi }: {
  goal: GoalData
  inflation: GoalInflationOutlook | null
  isVi: boolean
}) {
  const locale = isVi ? 'vi' : 'en'
  // null: not touched, so the field follows the plan — also when the plan changes.
  const [typed, setTyped] = useState<string | null>(null)
  const [priceBasis, setPriceBasis] = useState<PriceBasis>('today')
  const [assumedMonths, setAssumedMonths] = useState(ASSUMED_MONTHS)

  const lines = goal.plannedLines
  const planned = plannedMonthly(lines ?? [])
  const input = typed ?? (planned > 0 ? String(planned) : '')
  const monthly = Math.max(0, Number(input) || 0)
  const simulating = typed !== null && lines !== undefined && monthly !== planned

  const priced = calculatorGoal(goal, inflation, priceBasis)
  // Progress, not value: money withdrawn without counting against the goal still counts.
  const current = goal.progressValue ?? goal.currentValue
  const { remaining, monthsLeft: rawMonths, neededPerMonth, minPerMonth, monthsToGoal, projectedDate } = computeGoalCalculator(priced, monthly, assumedMonths)
  const target = priced.targetAmount
  const overdue = isGoalOverdue(goal)
  const reached = !!target && remaining <= 0
  const monthsLeft = overdue ? 0 : rawMonths
  const projected = goal.currentValue + monthly * monthsLeft
  const difference = target ? projected - target : 0
  // See goalOutlook: a bar filled by money already withdrawn has no status.
  const status: GoalStatus | null = !target ? null : reached ? 'reached' : !goal.targetDate || (goal.progressPercentage ?? 0) >= 100 ? null : overdue ? 'behind' : statusFor(projected, target)
  const extra = perMonthVnd(neededPerMonth - monthly)
  const late = monthsToGoal !== null && goal.targetDate && !overdue ? monthsToGoal - monthsLeft : null
  // The projection keeps paying to the deadline; a line that ends before it will not.
  const endsEarly = simulating || !goal.targetDate ? [] : (lines ?? []).filter((l) => l.until && l.until < goal.targetDate!.slice(0, 7))

  const row = (label: string, value: string, color = 'var(--c-ink)') => ({ label, value, color })
  const rows = !target ? [] : [
    row(isVi ? 'Tiến độ hiện tại' : 'Progress today', `${fmt(current)} · ${fmtProgressPct((current / target) * 100, isVi)}`),
    ...(reached ? [] : [
      row(isVi ? 'Còn thiếu hiện nay' : 'Still needed today', fmt(remaining)),
      row(goal.targetDate ? (isVi ? 'Tháng còn lại' : 'Months left') : (isVi ? 'Thời gian giả định' : 'Assumed period'), isVi ? `${monthsLeft} tháng` : `${monthsLeft} months`),
      ...(overdue ? [] : [
        row(goal.targetDate ? (isVi ? 'Giá trị dự kiến tại hạn' : 'Projected at the deadline') : (isVi ? `Dự kiến sau ${monthsLeft} tháng` : `Projected after ${monthsLeft} months`), fmt(forecastVnd(projected))),
        difference < 0
          ? row(isVi ? 'Thiếu so với mục tiêu' : 'Short of the target', fmt(forecastVnd(-difference)), 'var(--c-neg)')
          : row(isVi ? 'Dư so với mục tiêu' : 'Above the target', fmt(forecastVnd(difference)), 'var(--c-pos)'),
        row(isVi ? 'Cần góp mỗi tháng' : 'Needed per month', fmt(minPerMonth)),
        ...(extra > 0 ? [row(isVi ? 'Cần góp thêm mỗi tháng' : 'More needed per month', fmt(extra), 'var(--c-neg)')] : []),
      ]),
    ]),
  ]

  return (
    <div data-testid="goal-forecast" style={{ display: 'grid', gap: 12 }}>
      <GoalPriceBasis targetAmount={goal.targetAmount} outlook={inflation} value={priceBasis} onChange={setPriceBasis} isVi={isVi} />
      {!goal.targetDate && goal.targetAmount && !reached && <GoalAssumedDeadline value={assumedMonths} onChange={setAssumedMonths} isVi={isVi} />}

      {!reached && (
        <div>
          <label htmlFor="goal-forecast-monthly" style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
            {isVi ? 'Nếu tôi đóng góp mỗi tháng' : 'If I contribute per month'}
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <div data-field style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-field)', border: '1px solid var(--c-field-line)', borderRadius: 10, minWidth: 0 }}>
              <input
                id="goal-forecast-monthly"
                type="text" inputMode="numeric" placeholder="0"
                value={formatIntVN(input)}
                onChange={(e) => setTyped(parseIntVN(e.target.value))}
                style={{ width: '100%', minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 700, fontFamily: 'inherit', background: 'transparent', color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}
              />
              <span style={{ fontSize: 14, color: 'var(--c-muted)', flexShrink: 0 }}>₫</span>
            </div>
            {neededPerMonth > 0 && !overdue && (
              <button type="button" onClick={() => setTyped(String(minPerMonth))}
                style={{ flexShrink: 0, minHeight: 44, padding: '8px 10px', background: 'var(--c-navy-tint)', color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)', borderRadius: 10, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>
                {isVi ? 'Tối thiểu' : 'Min'}
              </button>
            )}
          </div>
          {lines && (
            <p data-testid="goal-forecast-source" style={{ margin: '8px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
              {simulating
                ? (isVi ? `Đang mô phỏng, không lưu. Kế hoạch thật vẫn là ${fmt(planned)}/tháng.` : `Trying this out; nothing is saved. Your plan is still ${fmt(planned)} a month.`)
                : planned > 0
                  ? `${isVi ? 'Theo kế hoạch định kỳ' : 'From your recurring plan'}: ${lines.map((l) => `${l.name} ${fmtCompact(l.amount, locale)}`).join(' + ')}.`
                  : (isVi ? 'Kế hoạch chưa có khoản góp định kỳ nào cho mục tiêu này.' : 'Your plan has no recurring contribution to this goal.')}
              {simulating && (
                <>
                  {' '}
                  <button type="button" onClick={() => setTyped(null)} style={{ padding: '6px 0', border: 'none', background: 'none', color: 'var(--c-navy)', fontWeight: 600, fontSize: 12, fontFamily: 'inherit', cursor: 'pointer' }}>
                    {isVi ? 'Dùng lại số theo kế hoạch' : 'Back to the plan'}
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      )}

      {target && (monthly > 0 || lines || reached) ? (
        <>
          {(status || projectedDate || overdue || monthly === 0) && (
            <div data-testid="goal-forecast-result" style={{ padding: 14, borderRadius: 12, background: 'var(--c-card-2)', border: '1px solid var(--c-line)' }}>
              {status && <GoalStatusBadge status={status} isVi={isVi} style={{ marginBottom: reached ? 0 : 10 }} />}
              {!reached && (
                <>
                  <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--c-muted)', marginBottom: 4 }}>
                    {isVi ? 'Dự kiến hoàn thành' : 'Projected completion'}
                  </div>
                  {projectedDate && monthsToGoal !== null ? (
                    <>
                      <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.025em', color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}>
                        {projectedDate.toLocaleDateString(isVi ? 'vi-VN' : 'en-GB', { month: 'long', year: 'numeric' })}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 4 }}>
                        {isVi ? `Sau ${monthsToGoal} tháng` : `In ${monthsToGoal} ${monthsToGoal === 1 ? 'month' : 'months'}`}
                        {late !== null && (late > 0
                          ? (isVi ? ` · ${late} tháng trễ hạn` : ` · ${late} ${late === 1 ? 'month' : 'months'} late`)
                          : late === 0 ? (isVi ? ' · đúng hạn' : ' · on time')
                            : (isVi ? ` · ${-late} tháng sớm hơn` : ` · ${-late} ${late === -1 ? 'month' : 'months'} early`))}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 13, color: 'var(--c-ink-2)' }}>
                      {isVi ? 'Chưa xác định được vì chưa có khoản góp hằng tháng.' : 'Unknown: nothing goes in each month.'}
                    </div>
                  )}
                  {overdue && (
                    <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--c-neg)' }}>
                      {isVi ? 'Đã qua thời hạn. Hãy sửa mục tiêu để đặt thời hạn mới.' : 'The deadline has passed. Edit the goal to set a new one.'}
                    </p>
                  )}
                  {priceBasis === 'future' && inflation && (
                    <p data-testid="goal-forecast-price-note" style={{ margin: '8px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
                      {isVi
                        ? `Ngày này dựa trên mức giá cố định tại hạn mục tiêu (${fmt(target)}). Nếu hoàn thành sau hạn, giá có thể còn cao hơn.`
                        : `This date uses the price fixed at the goal's deadline (${fmt(target)}). If you finish later, the price may be higher still.`}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          <dl style={{ margin: 0, border: '1px solid var(--c-line)', borderRadius: 10, overflow: 'hidden' }}>
            {rows.map((r, i) => (
              <div key={r.label} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '2px 12px', padding: '9px 12px', borderTop: i ? '1px solid var(--c-line)' : 'none', background: 'var(--c-card)' }}>
                <dt style={{ fontSize: 12, color: 'var(--c-muted)' }}>{r.label}</dt>
                <dd style={{ margin: 0, fontSize: 13, fontWeight: 700, color: r.color, fontVariantNumeric: 'tabular-nums' }}>{r.value}</dd>
              </div>
            ))}
          </dl>

          {!reached && progressCredit(goal.currentValue, goal.progressValue) > 0 && (
            <ProgressGatherNote amount={progressCredit(goal.currentValue, goal.progressValue)} isVi={isVi} />
          )}
          {endsEarly.map((l) => (
            <p key={l.name} style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-warn)' }}>
              {isVi
                ? `${l.name} dừng sau ${ymLabel(l.until!)}, trước hạn mục tiêu. Dự báo này giả định bạn vẫn góp đều đến hạn.`
                : `${l.name} stops after ${ymLabel(l.until!)}, before the deadline. This forecast assumes you keep paying until then.`}
            </p>
          ))}
          {!reached && (
            <details data-testid="goal-forecast-method" style={{ fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.55 }}>
              <summary style={{ cursor: 'pointer', minHeight: 32, lineHeight: '32px', fontWeight: 600 }}>
                {isVi ? 'Giả định lợi suất 0%. Xem cách tính' : 'Assumes a 0% return. How it works'}
              </summary>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18, listStyle: 'disc', display: 'grid', gap: 4 }}>
                <li>{isVi ? 'Giá trị dự kiến = giá trị hiện tại + số góp mỗi tháng × số tháng còn lại. Chưa tính lãi hay lỗ. Đây là kịch bản giả định, không phải cam kết lợi nhuận.' : "Projected = today's value + monthly amount × months left. No gain or loss is counted. It is a what-if, not a promised return."}</li>
                {goal.targetDate && <li>{isVi
                  ? `Đúng tiến độ: đạt đủ mục tiêu tại hạn. Có nguy cơ chậm: đạt từ ${AT_RISK_FROM * 100}% đến dưới 100%. Chậm tiến độ: dưới ${AT_RISK_FROM * 100}%, hoặc đã quá hạn.`
                  : `On track: the full target by the deadline. At risk: ${AT_RISK_FROM * 100}% up to 100%. Behind: under ${AT_RISK_FROM * 100}%, or past the deadline.`}</li>}
                <li>{isVi
                  ? (priceBasis === 'future' ? 'Lạm phát đã nằm trong giá tương lai và chỉ được tính một lần.' : 'Đang tính theo giá hôm nay, chưa gồm lạm phát.')
                  : (priceBasis === 'future' ? 'Inflation is already in the future price and counted once.' : "Uses today's prices; inflation is not included.")}</li>
              </ul>
            </details>
          )}
        </>
      ) : target ? (
        <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--c-muted)' }}>
          <Target size={28} color="var(--c-line-strong)" />
          <p style={{ margin: '8px 0 0', fontSize: 12 }}>{isVi ? 'Nhập số tiền để xem dự báo' : 'Enter an amount to see your projection'}</p>
        </div>
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)', textAlign: 'center', padding: '8px 0' }}>
          {isVi ? 'Đặt mục tiêu để xem dự báo thời gian.' : 'Set a target amount to see projected completion date.'}
        </p>
      )}
    </div>
  )
}
