'use client'

import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus } from 'lucide-react'
import { CreateGoalSheet } from './CreateGoalSheet'

/**
 * "No goals yet" inside an assign dialog, with the way out: create one here and
 * come back to the same holding, instead of closing and starting over.
 */
export default function NoGoalsYet({ isVI, desktop, onCreated }: {
  isVI: boolean
  desktop?: boolean
  onCreated: (goalId: string) => void
}) {
  const [open, setOpen] = useState(false)
  // Handed over on close, not on save: the caller reloads and unmounts this, which
  // would cut off the sheet while it still adds the goal to the plan.
  const created = useRef<string | null>(null)
  return (
    <div style={{ textAlign: 'center', padding: '20px 0' }}>
      <p style={{ color: 'var(--c-muted)', fontSize: 14, margin: '0 0 12px', lineHeight: 1.5 }}>
        {isVI ? 'Chưa có mục tiêu nào. Tạo một mục tiêu để gán khoản này vào.' : 'No goals yet. Create one to assign this holding to.'}
      </p>
      <button type="button" data-testid="assign-create-goal" onClick={() => setOpen(true)} className="cn-btn primary" style={{ gap: 6 }}>
        <Plus size={14} strokeWidth={2.4} />
        {isVI ? 'Tạo mục tiêu' : 'Create goal'}
      </button>
      {/* On the body and above: the assign dialog stays open underneath. */}
      {open && createPortal(
        <div style={{ position: 'relative', zIndex: 300 }}>
          <CreateGoalSheet
            open desktop={desktop}
            onCreated={(id) => { created.current = id }}
            onSuccess={() => {}}
            onClose={() => { setOpen(false); if (created.current) onCreated(created.current) }}
          />
        </div>,
        document.body,
      )}
    </div>
  )
}
