'use client'

import type { CSSProperties, ReactNode } from 'react'
import { useId } from 'react'
import DialogShell from '@/components/ui/DialogShell'
import PendingButton from '@/components/ui/PendingButton'
import { SHEET_FILL } from '@/components/ui/sheetFill'

const cancelBtn: CSSProperties = {
  flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid var(--c-line)',
  background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 500,
  cursor: 'pointer', fontFamily: 'inherit',
}

// The delete confirmation of both planning managers (#689) and the savings
// challenge (#869) — the one overlay there where a misfire destroys data.
//
// It was ~62 duplicated lines per manager, differing only in the title, the
// description and the test-id prefix. Keeping one copy is also what makes the
// #688 dialog contract hold for both: focus, Escape, the trap and the semantics
// are inherited from DialogShell here, once, instead of being wired twice and
// remembered twice.
export default function DeleteConfirm({
  variant,
  testIdPrefix,
  title,
  description,
  extra,
  cancelLabel,
  confirmLabel,
  deletingLabel,
  deleting,
  onCancel,
  onConfirm,
}: {
  variant: 'modal' | 'sheet'
  /** 'fe' or 'rs' — keeps each feature's existing test ids. */
  testIdPrefix: string
  title: string
  description: ReactNode
  /** Anything a feature must say before destroying the row. Unused today — the
   *  seam exists so sharing the shell never becomes the reason a manager cannot
   *  warn about something specific to it. */
  extra?: ReactNode
  cancelLabel: string
  confirmLabel: string
  /** Shown on the confirm button while the delete is in flight. */
  deletingLabel: string
  deleting: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const titleId = useId()

  const body = (
    <>
      <div style={{ fontSize: 13, color: 'var(--c-muted)' }}>{description}</div>
      {extra}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onCancel} style={cancelBtn}>{cancelLabel}</button>
        {/* Keeps its red while deleting so the loader stays legible — a destructive
            action in flight has to look like it is happening, not like it went
            nowhere and wants pressing again. */}
        <PendingButton
          pending={deleting}
          pendingLabel={deletingLabel}
          data-testid={`${testIdPrefix}-delete-confirm`}
          onClick={onConfirm}
          style={{ flex: 2, padding: '10px 0', borderRadius: 10, border: 'none', background: 'var(--c-neg-fill)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: deleting ? 'default' : 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
        >
          {confirmLabel}
        </PendingButton>
      </div>
    </>
  )

  // A delete in flight owns the overlay: a stray click outside must not hide the
  // confirmation while the request is still going.
  const shared = {
    onClose: onCancel,
    dismissOnClickAway: !deleting,
    labelledBy: titleId,
    overlayProps: { 'data-testid': `${testIdPrefix}-delete-overlay` },
  }

  if (variant === 'sheet') {
    // Bottom-anchored so it sits on the phone frame (mirroring the mobile plan's
    // other bottom sheets) instead of floating mid-screen.
    return (
      <DialogShell
        {...shared}
        overlayStyle={{ zIndex: 300, alignItems: 'flex-end' }}
        panelStyle={{ width: '100%', background: 'var(--c-card)', borderRadius: '16px 16px 0 0', paddingBottom: 'env(safe-area-inset-bottom,0)', boxShadow: SHEET_FILL, animation: 'slide-up 220ms cubic-bezier(0.2,0.8,0.2,1)' }}
      >
        <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '8px auto 0' }} />
        <div style={{ padding: '14px 16px 0' }}>
          <p id={titleId} style={{ fontWeight: 700, fontSize: 16, color: 'var(--c-ink)', margin: '0 0 16px' }}>{title}</p>
        </div>
        <div style={{ padding: '0 16px 24px', display: 'grid', gap: 16 }}>{body}</div>
      </DialogShell>
    )
  }

  return (
    <DialogShell
      {...shared}
      overlayStyle={{ zIndex: 300, padding: 24 }}
      panelStyle={{ width: 360, maxWidth: '100%', background: 'var(--c-card)', borderRadius: 14, padding: 20, boxShadow: '0 20px 50px rgba(15,23,42,0.25)', display: 'grid', gap: 16 }}
    >
      <div id={titleId} style={{ fontSize: 15, fontWeight: 700, color: 'var(--c-ink)' }}>{title}</div>
      {body}
    </DialogShell>
  )
}
