'use client'

import { useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { useCloseOnScroll } from '@/components/ui/useDialogA11y'
import { TrashIcon } from './planningIcons'

// The menu beside the month's income. Deleting the plan used to be a bare trash
// icon there, which read as "delete this income" while it removes the month's
// whole plan — so the action now says its name (#866).
export default function PlanMenu({ isVI, touch, onDelete }: {
  isVI: boolean
  /** The phone layout: a 44px target. */
  touch?: boolean
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, right: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  useCloseOnScroll(open, () => setOpen(false))

  function toggle() {
    const r = btnRef.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 4, right: window.innerWidth - r.right })
    setOpen(!open)
  }

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggle}
        aria-label={isVI ? 'Tuỳ chọn kế hoạch' : 'Plan options'}
        aria-haspopup="menu"
        aria-expanded={open}
        style={{ ...(touch ? { minWidth: 44, minHeight: 44 } : { padding: 6 }), border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <MoreHorizontal size={touch ? 16 : 15} />
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
          <div role="menu" style={{ position: 'fixed', top: pos.top, right: pos.right, zIndex: 51, background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 8, boxShadow: 'var(--shadow-pop)', minWidth: 170, overflow: 'hidden' }}>
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false)
                // This item unmounts with the menu; the confirmation gives focus
                // back to whatever holds it when it opens.
                btnRef.current?.focus()
                onDelete()
              }}
              style={{ width: '100%', minHeight: touch ? 44 : undefined, textAlign: 'left', padding: '10px 12px', fontSize: touch ? 13 : 12, background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-neg)', display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <TrashIcon size={14} />
              {isVI ? 'Xóa kế hoạch' : 'Delete plan'}
            </button>
          </div>
        </>
      )}
    </>
  )
}
