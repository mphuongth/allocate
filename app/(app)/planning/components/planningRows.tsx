'use client'

// A line of the mobile plan's fixed, insurance and debt sections. Prop-driven and
// layout-only — the view owns the data and the actions.
import { useState, useRef } from 'react'
import { Check, MoreHorizontal, RefreshCw, X } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import { useCloseOnScroll } from '@/components/ui/useDialogA11y'
import { EditIcon } from './planningIcons'

export function PlanLineItem({
  primary, secondary, amount, muted, overridden, last, isVI, when, readOnly,
  onSkip, onRestore, onOverride,
}: {
  primary: string
  secondary?: React.ReactNode
  amount: number
  muted?: boolean
  overridden?: boolean
  last?: boolean
  isVI: boolean
  /** The month on screen (planModel's monthPhrase). */
  when: string
  // No skip/override menu: a line edited somewhere else (a debt's installment).
  // A spacer keeps its amount in line with the rows that do have the menu.
  readOnly?: boolean
  onSkip?: () => void
  onRestore?: () => void
  onOverride?: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  useCloseOnScroll(menuOpen, () => setMenuOpen(false))

  function openMenu() {
    if (btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect()
      setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
    }
    setMenuOpen(true)
  }

  return (
    <div style={{
      padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8,
      borderBottom: last ? 'none' : '1px solid var(--c-line)',
    }}>
      <div style={{ flex: 1, minWidth: 0, opacity: muted ? 0.55 : 1 }}>
        <div style={{
          fontSize: 13, fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere',
          textDecoration: muted ? 'line-through' : 'none', color: 'var(--c-ink)',
        }}>
          {primary}
        </div>
        {secondary && (
          <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1 }}>{secondary}</div>
        )}
      </div>
      <span style={{
        fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        color: muted ? 'var(--c-muted)' : 'var(--c-ink)',
        textDecoration: muted ? 'line-through' : 'none',
        opacity: muted ? 0.55 : 1,
      }}>
        {fmt(muted ? 0 : amount)}
      </span>
      {/* Kebab menu — dropdown uses position:fixed to escape overflow:hidden on BudgetSection */}
      {readOnly ? <span aria-hidden style={{ minWidth: 44 }} /> : <button
        ref={btnRef}
        onClick={() => menuOpen ? setMenuOpen(false) : openMenu()}
        aria-label={isVI ? 'Tùy chọn khác' : 'More options'}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        style={{ minWidth: 44, minHeight: 44, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <MoreHorizontal size={14} color="var(--c-muted)" />
      </button>}
      {menuOpen && (
        <>
          <div onClick={() => setMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
          <div role="menu" style={{
            position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 51,
            background: 'var(--c-card)', border: '1px solid var(--c-line)',
            borderRadius: 8, boxShadow: 'var(--shadow-pop)',
            minWidth: 170, overflow: 'hidden',
          }}>
            {muted ? (
              <button
                role="menuitem"
                onClick={() => { onRestore?.(); setMenuOpen(false) }}
                style={{ width: '100%', textAlign: 'left', padding: '10px 12px', fontSize: 12, background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)', display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <Check size={14} color="var(--c-muted)" />
                {isVI ? `Tính lại ${when}` : `Include ${when}`}
              </button>
            ) : (
              <>
                <button
                  role="menuitem"
                  onClick={() => { onOverride?.(); setMenuOpen(false) }}
                  style={{ width: '100%', textAlign: 'left', padding: '10px 12px', fontSize: 12, background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--c-line)' }}
                >
                  <EditIcon size={14} color="var(--c-muted)" />
                  {isVI ? `Điều chỉnh riêng ${when}` : `Change ${when} only`}
                </button>
                {overridden && onRestore && (
                  <button
                    role="menuitem"
                    onClick={() => { onRestore(); setMenuOpen(false) }}
                    style={{ width: '100%', textAlign: 'left', padding: '10px 12px', fontSize: 12, background: 'transparent', border: 'none', borderBottom: '1px solid var(--c-line)', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)', display: 'flex', alignItems: 'center', gap: 8 }}
                  >
                    <RefreshCw size={14} color="var(--c-muted)" />
                    {isVI ? 'Khôi phục mức mặc định' : 'Restore default'}
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={() => { onSkip?.(); setMenuOpen(false) }}
                  style={{ width: '100%', textAlign: 'left', padding: '10px 12px', fontSize: 12, background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-neg)', display: 'flex', alignItems: 'center', gap: 8 }}
                >
                  <X size={14} color="var(--c-neg)" />
                  {isVI ? `Bỏ qua ${when}` : `Skip ${when}`}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
