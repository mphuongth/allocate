'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarPlus } from 'lucide-react'
import { toast } from 'sonner'
import DialogShell from '@/components/ui/DialogShell'
import RecurringSavingForm, { useLinkTargets } from '@/app/(app)/planning/components/RecurringSavingForm'
import { todayIso } from '@/lib/dates'
import { SHEET_FILL } from '@/components/ui/sheetFill'

const TITLE_ID = 'goal-recurring-saving-title'

/** "Add recurring saving" on a goal: the button, and Planning's own form with the goal filled in (#913). */
export default function GoalRecurringSaving({ goalId, goalName, isVi, sheet, onSaved }: {
  goalId: string
  goalName: string
  isVi: boolean
  /** Bottom sheet (mobile) rather than a centred modal. */
  sheet?: boolean
  onSaved: () => void
}) {
  const [open, setOpen] = useState(false)
  const goal = { goal_id: goalId, goal_name: goalName }
  const label = isVi ? 'Thêm khoản tiết kiệm định kỳ' : 'Add recurring saving'
  return (
    <>
      <button
        data-testid="goal-add-recurring"
        onClick={() => setOpen(true)}
        className="cn-btn"
        style={{ width: '100%', justifyContent: 'center', gap: 7, marginBottom: sheet ? 16 : 0 }}
      >
        <CalendarPlus size={15} strokeWidth={2} />
        {label}
      </button>
      {/* On the body: inside the goal sheet it would sit under the mobile tab bar. */}
      {open && createPortal(
        <DialogShell
          onClose={() => setOpen(false)}
          labelledBy={TITLE_ID}
          overlayStyle={{ zIndex: 200, ...(sheet ? { alignItems: 'flex-end' } : { padding: 24 }) }}
          panelStyle={{
            width: '100%', maxWidth: 460, maxHeight: sheet ? '90dvh' : 'calc(100vh - 48px)', overflowY: 'auto',
            boxSizing: 'border-box', background: 'var(--c-card)',
            borderRadius: sheet ? '20px 20px 0 0' : 16, boxShadow: sheet ? SHEET_FILL : undefined, padding: sheet ? '20px 16px 32px' : 20,
          }}
        >
          <h2 id={TITLE_ID} style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700, color: 'var(--c-ink)' }}>{label}</h2>
          <NewSaving goal={goal} onSaved={() => { onSaved(); setOpen(false) }} onCancel={() => setOpen(false)} />
        </DialogShell>,
        document.body,
      )}
    </>
  )
}

function NewSaving({ goal, onSaved, onCancel }: { goal: { goal_id: string; goal_name: string }; onSaved: () => void; onCancel: () => void }) {
  const deposits = useLinkTargets()
  return (
    <RecurringSavingForm
      goals={[goal]} goal={goal} viewedMonth={todayIso().slice(0, 7)} deposits={deposits}
      onToast={(msg) => toast.success(msg)} onSaved={onSaved} onCancel={onCancel}
    />
  )
}
