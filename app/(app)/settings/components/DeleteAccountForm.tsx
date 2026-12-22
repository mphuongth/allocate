'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import PendingButton from '@/components/ui/PendingButton'

export default function DeleteAccountForm({ email, idPrefix, deleting, onDelete, onClose }: {
  email: string
  /** Both settings views are mounted at once, so ids need telling apart. */
  idPrefix: string
  deleting: boolean
  /** Resolves to a key of the `settings` messages when it failed. */
  onDelete: (confirm: string) => Promise<string | null>
  onClose: () => void
}) {
  const t = useTranslations('settings')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const matches = email !== '' && typed.trim().toLowerCase() === email.toLowerCase()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!matches || deleting) return
    setError(null)
    setError(await onDelete(typed.trim()))
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14, fontSize: 13, lineHeight: 1.55, color: 'var(--c-ink)' }}>
      <p style={{ margin: 0 }}>{t('deleteAccountLoses')}</p>
      <p style={{ margin: 0, fontWeight: 600, color: 'var(--c-neg)' }}>{t('deleteAccountFinal')}</p>
      <div>
        <label htmlFor={`${idPrefix}-delete-confirm`} style={{ display: 'block', marginBottom: 6, overflowWrap: 'anywhere' }}>
          {t('deleteAccountTypeEmail', { email })}
        </label>
        <input
          id={`${idPrefix}-delete-confirm`}
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="cn-input"
        />
      </div>
      {error && <p role="alert" style={{ margin: 0, color: 'var(--c-neg)' }}>{t(error)}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          onClick={onClose}
          disabled={deleting}
          className="cn-btn"
          style={{ flex: 1, justifyContent: 'center', minHeight: 44 }}
        >
          {t('cancel')}
        </button>
        <PendingButton
          type="submit"
          pending={deleting}
          pendingLabel={t('deletingAccount')}
          disabled={!matches}
          className="cn-btn"
          style={{
            flex: 2, justifyContent: 'center', minHeight: 44, fontWeight: 600,
            background: 'var(--c-neg-fill)', borderColor: 'var(--c-neg-fill)', color: '#fff',
          }}
        >
          {t('deleteAccountConfirm')}
        </PendingButton>
      </div>
    </form>
  )
}
