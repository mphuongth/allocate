'use client'

// A line of the desktop plan's fixed and insurance tables, with its menu. Prop-driven
// and layout-only — DesktopPlanningView owns the data and the actions.
import { useState, useRef } from 'react'
import { Check, MoreHorizontal, RefreshCw, X } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import { useCloseOnScroll } from '@/components/ui/useDialogA11y'
import { EditIcon } from './planningIcons'

function MenuBtn({ icon, label, onClick, danger, noBorder }: {
  icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean; noBorder?: boolean
}) {
  return (
    <button role="menuitem" onClick={onClick} style={{ width: '100%', textAlign: 'left', padding: '10px 12px', fontSize: 12, background: 'transparent', border: 'none', borderBottom: noBorder ? 'none' : '1px solid var(--c-line)', cursor: 'pointer', fontFamily: 'inherit', color: danger ? 'var(--c-neg)' : 'var(--c-ink)', display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ color: danger ? 'var(--c-neg)' : 'var(--c-muted)' }}>{icon}</span>
      {label}
    </button>
  )
}

export function DPlanRow({ primary, secondary, amount, relationship, defaultAmount, muted, last, isVI, when, readOnly, onSkip, onRestore, onOverride }: {
  primary: string; secondary?: React.ReactNode; amount: number; relationship?: string; defaultAmount?: number; muted?: boolean
  last?: boolean; isVI: boolean
  /** The month on screen (planModel's monthPhrase). */
  when: string
  // No skip/override menu: a line edited somewhere else (a debt's installment).
  // The cell stays so the amount column lines up with its neighbours.
  readOnly?: boolean
  onSkip?: () => void; onRestore?: () => void; onOverride?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  useCloseOnScroll(open, () => setOpen(false))

  function openMenu() {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setMenuPos({ top: r.bottom + 4, right: window.innerWidth - r.right })
    }
    setOpen(true)
  }

  return (
    <tr style={{ borderBottom: last ? 'none' : '1px solid var(--c-line)', background: 'var(--c-card)', opacity: muted ? 0.5 : 1 }}>
      <td style={{ padding: '11px 16px', verticalAlign: 'middle' }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-ink)', textDecoration: muted ? 'line-through' : 'none' }}>{primary}</div>
        {secondary && <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1 }}>{secondary}</div>}
      </td>
      {relationship != null && (
        <td style={{ padding: '11px 12px', verticalAlign: 'middle', fontSize: 12, color: 'var(--c-muted)' }}>{relationship}</td>
      )}
      {defaultAmount != null && (
        <td style={{ padding: '11px 12px', textAlign: 'right', verticalAlign: 'middle' }}>
          <span style={{ fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>{fmt(defaultAmount)}</span>
        </td>
      )}
      <td style={{ padding: '11px 12px', textAlign: 'right', verticalAlign: 'middle' }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: muted ? 'var(--c-muted)' : 'var(--c-ink)', textDecoration: muted ? 'line-through' : 'none', fontVariantNumeric: 'tabular-nums' }}>
          {fmt(amount)}
        </span>
      </td>
      <td style={{ padding: '11px 8px 11px 4px', textAlign: 'right', verticalAlign: 'middle', width: 36 }}>
        {!readOnly && <button ref={btnRef} onClick={() => open ? setOpen(false) : openMenu()} aria-label={isVI ? 'Tùy chọn khác' : 'More options'} aria-haspopup="menu" aria-expanded={open} style={{ padding: 5, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex' }}>
          <MoreHorizontal size={14} />
        </button>}
        {open && (
          <>
            <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 5 }} />
            <div role="menu" style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 6, background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 8, boxShadow: '0 6px 20px rgba(15,23,42,0.12)', minWidth: 170, overflow: 'hidden' }}>
              {muted ? (
                <MenuBtn icon={<Check size={13} />} label={isVI ? `Tính lại ${when}` : `Include ${when}`} onClick={() => { onRestore?.(); setOpen(false) }} noBorder />
              ) : (
                <>
                  <MenuBtn icon={<EditIcon size={13} />} label={isVI ? `Điều chỉnh riêng ${when}` : `Change ${when} only`} onClick={() => { onOverride?.(); setOpen(false) }} />
                  {onRestore && <MenuBtn icon={<RefreshCw size={13} />} label={isVI ? 'Khôi phục mức mặc định' : 'Restore default'} onClick={() => { onRestore(); setOpen(false) }} />}
                  <MenuBtn icon={<X size={13} />} label={isVI ? `Bỏ qua ${when}` : `Skip ${when}`} onClick={() => { onSkip?.(); setOpen(false) }} danger noBorder />
                </>
              )}
            </div>
          </>
        )}
      </td>
    </tr>
  )
}
