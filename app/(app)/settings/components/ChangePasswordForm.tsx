'use client'

import { useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import PasswordInput from '@/components/ui/PasswordInput'
import PendingButton from '@/components/ui/PendingButton'
import { MIN_PASSWORD_LENGTH, passwordFailure } from '@/app/auth/passwordRules'

const SESSION_GONE = 'sessionExpired'

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, fontWeight: 600, textTransform: 'uppercase',
  letterSpacing: '0.06em', color: 'var(--c-muted)', marginBottom: 6,
}

/**
 * Change the password. Returns a key of the `auth` messages when it failed.
 *
 * Supabase only checks the current password itself when the project asks for it,
 * so it is checked here first by signing in with it — on a throwaway client that
 * stores nothing, leaving this browser's own session alone. Without the check,
 * anyone at an unlocked screen could take the account over.
 */
async function changePassword(email: string, current: string, next: string): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  const supabase = createBrowserClient(url, key)
  const verifier = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'password-check' },
  })

  try {
    const { data: verified, error: refused } = await verifier.auth.signInWithPassword({ email, password: current })
    if (refused) {
      return refused.code === 'invalid_credentials' ? 'currentPasswordWrong' : passwordFailure(refused, SESSION_GONE)
    }
    // Every tab shares one session: it may belong to another account by now.
    const { data } = await supabase.auth.getSession()
    if (!data.session || data.session.user.id !== verified.user?.id) return SESSION_GONE

    const { error } = await supabase.auth.updateUser({ password: next, current_password: current })
    return error ? passwordFailure(error, SESSION_GONE) : null
  } catch {
    return 'cannotConnect'
  } finally {
    // Ends only the session the check opened.
    verifier.auth.signOut({ scope: 'local' }).catch(() => {})
  }
}

export default function ChangePasswordForm({ email, idPrefix, onClose }: {
  email: string
  /** Both settings views are mounted at once, so ids need telling apart. */
  idPrefix: string
  onClose: () => void
}) {
  const t = useTranslations('settings')
  const tAuth = useTranslations('auth')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!current) return setError('currentPasswordMissing')
    if (next.length < MIN_PASSWORD_LENGTH) return setError('passwordTooShort')

    setError(null)
    setSaving(true)
    const failure = await changePassword(email, current, next)
    setSaving(false)
    if (failure) return setError(failure)
    toast.success(t('passwordChanged'))
    onClose()
  }

  return (
    <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: 14 }}>
      {/* Tells a password manager which saved login to update. */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <div>
        <label htmlFor={`${idPrefix}-current-password`} style={labelStyle}>{tAuth('currentPasswordLabel')}</label>
        <PasswordInput
          id={`${idPrefix}-current-password`}
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-new-password`} style={labelStyle}>{tAuth('newPasswordLabel')}</label>
        <PasswordInput
          id={`${idPrefix}-new-password`}
          autoComplete="new-password"
          required
          aria-describedby={`${idPrefix}-new-password-hint`}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <p id={`${idPrefix}-new-password-hint`} style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
          {tAuth('passwordHint')}
        </p>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{tAuth(error)}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          onClick={onClose}
          className="cn-btn"
          style={{ flex: 1, justifyContent: 'center', minHeight: 44 }}
        >
          {t('cancel')}
        </button>
        <PendingButton
          type="submit"
          pending={saving}
          pendingLabel={tAuth('savingPassword')}
          className="cn-btn primary"
          style={{ flex: 2, justifyContent: 'center', minHeight: 44 }}
        >
          {tAuth('savePassword')}
        </PendingButton>
      </div>
    </form>
  )
}
