'use client'

import type { ReactNode } from 'react'
import type { DebtData } from '@/features/dashboard/contracts'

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

/** A plain YYYY-MM-DD date as dd/mm/yyyy — no Date object, so no zone shift. */
export function fmtIsoDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export const DIALOG_PANEL = {
  width: '100%', maxWidth: 440, maxHeight: 'calc(100vh - 48px)',
  background: 'var(--c-card)', borderRadius: 16,
  boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
  display: 'flex', flexDirection: 'column', overflow: 'hidden',
} as const

export const DIALOG_OVERLAY = { zIndex: 200, padding: 24, backdropFilter: 'blur(2px)' } as const

export function DialogHeader({ id, title, closeLabel, onClose }: {
  id: string; title: string; closeLabel: string; onClose: () => void
}) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
      padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0,
    }}>
      <h3 id={id} style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {title}
      </h3>
      <button type="button" onClick={onClose} aria-label={closeLabel} className="cn-btn ghost" style={{ padding: 6 }}>
        ×
      </button>
    </div>
  )
}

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
