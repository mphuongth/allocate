'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { useCloseOnScroll } from './useDialogA11y'

export type Term = 'dca' | 'nav' | 'ccq'

const WIDTH = 260

/**
 * An investing term that explains itself when clicked, tapped or activated with
 * Enter/Space (#851). It is a button, so never put it inside another button or
 * a <label>. The bubble is portalled: the tables, cards and sheets it opens from
 * clip their overflow.
 */
export default function TermHint({ term, style }: { term: Term; style?: React.CSSProperties }) {
  const t = useTranslations('terms')
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const id = useId()
  const open = pos !== null
  useCloseOnScroll(open, () => setPos(null))

  useEffect(() => {
    if (!open) return
    // On window, so it runs before the document listener of the dialog
    // underneath: Escape closes the bubble, not the form.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setPos(null)
    }
    const onPress = (e: Event) => {
      if (!btnRef.current?.contains(e.target as Node)) setPos(null)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPress, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPress, true)
    }
  }, [open])

  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation()
    if (open) { setPos(null); return }
    const r = e.currentTarget.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8))
    setPos(r.bottom + 120 > window.innerHeight
      ? { left, bottom: window.innerHeight - r.top + 6 }
      : { left, top: r.bottom + 6 })
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        onBlur={() => setPos(null)}
        aria-label={t('explain', { term: t(term) })}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        className="hit-44"
        style={{
          padding: 0, border: 'none', background: 'none', color: 'inherit',
          font: 'inherit', letterSpacing: 'inherit', cursor: 'pointer',
          textDecoration: 'underline dotted', textUnderlineOffset: 3,
          ...style,
        }}
      >
        {t(term)}
      </button>
      {open && createPortal(
        <div
          id={id}
          role="tooltip"
          style={{
            position: 'fixed', ...pos, width: WIDTH, zIndex: 400,
            padding: '10px 12px', borderRadius: 10,
            background: 'var(--c-card)', border: '1px solid var(--c-line)',
            boxShadow: '0 6px 20px rgba(15,23,42,0.16)',
            fontSize: 13, lineHeight: 1.45, color: 'var(--c-ink)',
          }}
        >
          {t(`${term}Hint`)}
        </div>,
        document.body,
      )}
    </>
  )
}

/** The terms a screen uses, on one line. */
export function TermHints({ terms }: { terms: Term[] }) {
  const t = useTranslations('terms')
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 28, fontSize: 12, color: 'var(--c-muted)' }}>
      <span style={{ marginRight: -16 }}>{t('title')}</span>
      {terms.map((term) => <TermHint key={term} term={term} />)}
    </div>
  )
}
