'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { SyncPill } from '@/components/ui/SyncPill'

interface Props {
  /** A save is on its way to the figures below. */
  updating: boolean
  error: string
  onRetry: () => void
}

/** What the Overview says about its own figures: catching up, or failed to. */
export default function OverviewNotice({ updating, error, onRetry }: Props) {
  const t = useTranslations('dashboard')
  const tc = useTranslations('common')
  const box = useRef<HTMLDivElement>(null)

  // Saving from the bottom of the page (Debts, Lent money) leaves this out of
  // sight above, and the reload would seem to have done nothing.
  useEffect(() => {
    if (error) box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])

  return (
    <>
      <SyncPill label={t('updatingFigures')} show={updating} />
      {error && (
        <div
          ref={box}
          role="alert"
          className="mb-6 flex items-center justify-between"
          style={{ padding: 16, background: 'var(--c-neg-tint)', border: '1px solid var(--c-neg)', borderRadius: 12, scrollMarginTop: 80 }}
        >
          <p className="text-sm" style={{ color: 'var(--c-neg)', margin: 0 }}>{error}</p>
          <button onClick={onRetry} className="text-sm font-medium hover:underline ml-4" style={{ color: 'var(--c-neg)', flexShrink: 0 }}>{tc('tryAgain')}</button>
        </div>
      )}
    </>
  )
}
