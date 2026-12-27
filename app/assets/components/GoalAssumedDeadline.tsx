'use client'

const CHOICES = [6, 12, 24, 36, 60]

/**
 * A goal with no deadline still needs a period to divide by. The calculator used
 * 12 months without saying so; this says it, and lets the user try another one.
 * It only drives the calculator — the goal itself gets no deadline from it.
 */
export default function GoalAssumedDeadline({ value, onChange, isVi }: {
  value: number
  onChange: (months: number) => void
  isVi: boolean
}) {
  return (
    <div data-testid="goal-assumed-deadline" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--c-card-2)', border: '1px solid var(--c-line)' }}>
      <p id="assumed-deadline-label" style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-ink-2)' }}>
        {isVi
          ? `Mục tiêu chưa có thời hạn. Đang giả định ${value} tháng để tính. Giả định này không được lưu.`
          : `This goal has no deadline. Assuming ${value} months for the estimate. The assumption is not saved.`}
      </p>
      <div role="group" aria-labelledby="assumed-deadline-label" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {CHOICES.map((m) => (
          <button
            key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}
            style={{
              minHeight: 36, padding: '4px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
              border: '1px solid var(--c-line)',
              background: value === m ? 'var(--c-btn-primary)' : 'var(--c-card)',
              color: value === m ? 'var(--c-btn-ink)' : 'var(--c-muted)',
            }}
          >
            {isVi ? `${m} tháng` : `${m} months`}
          </button>
        ))}
      </div>
    </div>
  )
}
