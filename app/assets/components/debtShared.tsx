'use client'

import type { CSSProperties, ReactNode } from 'react'
import { X } from 'lucide-react'
import DialogShell from '@/components/ui/DialogShell'
import { iconHit } from './iconHit'
import type { DebtData } from '@/features/dashboard/contracts'
import { SHEET_FILL } from '@/components/ui/sheetFill'

// Shared bits of the debts UI: status colour and label key, the date format the
// rest of the dashboard shows (dd/mm/yyyy), and the dialog chrome.

export const DEBT_STATUS_COLOR: Record<DebtData['status'], string> = {
  on_track: 'var(--c-pos)',
  due_soon: 'var(--c-warn)',
  overdue: 'var(--c-neg)',
  paid_off: 'var(--c-muted)',
}

export const DEBT_STATUS_KEY = {
  on_track: 'statusOnTrack',
  due_soon: 'statusDueSoon',
  overdue: 'statusOverdue',
  paid_off: 'statusPaidOff',
} as const

/** A plain YYYY-MM-DD date as dd/mm/yyyy, or a YYYY-MM month as mm/yyyy — no Date object, so no zone shift. */
export function fmtIsoDate(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('/')
}

// The dashboard's dialog chrome (AddInsuranceMemberModal, CreateGoalSheet, …):
// a centred modal on desktop, a bottom sheet with a drag handle on a phone.
const DESKTOP_OVERLAY: CSSProperties = { zIndex: 200, padding: 24, backdropFilter: 'blur(2px)' }
const DESKTOP_PANEL: CSSProperties = {
  width: '100%', maxWidth: 440, maxHeight: 'calc(100vh - 48px)',
  background: 'var(--c-card)', borderRadius: 16,
  boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
  display: 'flex', flexDirection: 'column', overflow: 'hidden',
}
const SHEET_OVERLAY: CSSProperties = {
  zIndex: 200, alignItems: 'flex-end', background: 'rgba(15, 23, 42, 0.45)',
  animation: 'fade-in 180ms ease',
}
const SHEET_PANEL: CSSProperties = {
  width: '100%', maxWidth: 480, maxHeight: '90dvh',
  background: 'var(--c-card)', borderTopLeftRadius: 20, borderTopRightRadius: 20,
  display: 'flex', flexDirection: 'column', overflow: 'hidden',
  animation: 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
  boxShadow: `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.12)`,
}

/**
 * A debt dialog: DialogShell (focus, Escape, semantics) with the chrome every
 * other dashboard dialog wears for the viewport it is on. Rendered only while
 * open.
 */
export function DebtDialog({ desktop, titleId, title, closeLabel, onClose, dismissOnClickAway, gap, children }: {
  desktop: boolean
  titleId: string
  title: string
  closeLabel: string
  onClose: () => void
  /** False while a write is in flight, so a stray tap cannot discard it. */
  dismissOnClickAway: boolean
  gap: number
  children: ReactNode
}) {
  return (
    <DialogShell onClose={onClose} labelledBy={titleId} dismissOnClickAway={dismissOnClickAway}
      overlayStyle={desktop ? DESKTOP_OVERLAY : SHEET_OVERLAY} panelStyle={desktop ? DESKTOP_PANEL : SHEET_PANEL}>
      {!desktop && (
        <div data-testid="debt-sheet-handle" style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />
      )}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexShrink: 0,
        ...(desktop ? { padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)' } : { padding: '0 16px 12px' }),
      }}>
        <h3 id={titleId} style={{
          margin: 0, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.3, color: 'var(--c-ink)',
          ...(desktop ? { fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' } : { fontSize: 17, fontWeight: 600 }),
        }}>
          {title}
        </h3>
        <button type="button" onClick={onClose} aria-label={closeLabel} className="cn-btn ghost" style={{ ...iconHit, padding: 6, flexShrink: 0 }}>
          <X size={18} />
        </button>
      </div>
      <div style={{
        // A focused field stops above the sticky footer, not under it.
        overflowY: 'auto', scrollPaddingBottom: 84, display: 'grid', gap,
        ...(desktop ? { padding: '18px 20px' } : { flex: 1, overflowX: 'hidden', overscrollBehavior: 'contain', padding: '4px 16px 32px' }),
      }}>
        {children}
      </div>
    </DialogShell>
  )
}

/** A dialog's buttons, held at its bottom edge over the padding of the scrolling body. */
export const dialogFooter = (desktop: boolean): CSSProperties => ({
  minHeight: desktop ? undefined : 67, position: 'sticky', bottom: desktop ? -18 : -32, marginBottom: desktop ? -18 : -32, zIndex: 1,
  padding: `10px 0 ${desktop ? '16px' : 'calc(12px + env(safe-area-inset-bottom, 0px))'}`,
  background: 'var(--c-card)', borderTop: '1px solid var(--c-line)',
})

export function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <label htmlFor={id} style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>
        {label}
      </label>
      {children}
      {hint && <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{hint}</span>}
    </div>
  )
}
