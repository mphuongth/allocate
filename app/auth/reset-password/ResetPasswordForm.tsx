'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { isAuthRetryableFetchError, isAuthSessionMissingError, type AuthError } from '@supabase/supabase-js'
import { useTranslations } from 'next-intl'
import { Eye, EyeOff } from 'lucide-react'
import PendingButton from '@/components/ui/PendingButton'
import { announceCacheOwner } from '@/lib/clientCache'
import { RECOVERY_COOKIE, RESET_PASSWORD_PATH } from '../recovery'

const MIN_LENGTH = 8

function failureMessage(error: AuthError): string {
  if (isAuthSessionMissingError(error) || error.status === 401 || error.status === 403) return 'resetLinkInvalid'
  if (isAuthRetryableFetchError(error)) return 'cannotConnect'
  if (error.status === 429) return 'tooManyRequests'
  if (error.code === 'same_password') return 'passwordSameAsOld'
  if (error.code === 'weak_password') return 'passwordTooWeak'
  return 'cannotUpdatePassword'
}

export function ResetPasswordForm({ userId, email }: { userId: string; email: string }) {
  const t = useTranslations('auth')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  // A key of the `auth` messages, so the dead-link case can offer a new link.
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // The callback signed this account in with a server redirect, so nothing has
  // told the service worker yet. Until it knows, a failed request can be
  // answered from the previous account's cached pages (#565).
  useEffect(() => {
    announceCacheOwner(userId).catch(() => {})
  }, [userId])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < MIN_LENGTH) {
      setError('passwordTooShort')
      return
    }

    setSaving(true)
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )
    try {
      // Every tab shares one session. If another tab has signed in as someone
      // else since this page opened, saving would change *their* password.
      const { data } = await supabase.auth.getSession()
      if (data.session?.user.id !== userId) {
        setError('resetLinkInvalid')
        setSaving(false)
        return
      }

      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setError(failureMessage(error))
        setSaving(false)
        return
      }
    } catch {
      setError('cannotConnect')
      setSaving(false)
      return
    }

    // The link has done its job; the page must not open again on this session.
    document.cookie = `${RECOVERY_COOKIE}=; path=${RESET_PASSWORD_PATH}; max-age=0`
    // Same hand-over and full-page navigation as the login form.
    await announceCacheOwner(userId).catch(() => {})
    window.location.assign('/dashboard')
  }

  return (
    <div data-testid="auth-card" className="cn-auth-card">
      <h1 className="cn-auth-title">{t('resetTitle')}</h1>
      <p className="cn-auth-sub">{t('resetSubtitle', { email })}</p>

      {error && (
        <div role="alert" style={{
          marginBottom: 16,
          padding: '10px 12px',
          background: 'rgba(220,38,38,0.08)',
          color: '#dc2626',
          fontSize: 13,
          borderRadius: 9,
          border: '1px solid rgba(220,38,38,0.2)',
        }}>
          <span>{t(error)}</span>
          {error === 'resetLinkInvalid' && (
            <>
              {' '}
              <Link href="/auth/forgot-password" style={{ color: 'inherit', fontWeight: 600 }}>{t('requestNewLink')}</Link>
            </>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gap: 6 }}>
          <label
            htmlFor="new-password"
            style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.02em', textTransform: 'uppercase', color: 'var(--c-muted)' }}
          >
            {t('newPasswordLabel')}
          </label>
          <div style={{ position: 'relative' }}>
            <input
              id="new-password"
              type={showPassword ? 'text' : 'password'}
              name="new-password"
              autoComplete="new-password"
              required
              minLength={MIN_LENGTH}
              aria-describedby="new-password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="cn-input"
              style={{ paddingRight: 40 }}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              style={{
                position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                color: 'var(--c-muted)', display: 'flex',
              }}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p id="new-password-hint" style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)' }}>{t('passwordHint')}</p>
        </div>

        <PendingButton
          type="submit"
          pending={saving}
          pendingLabel={t('savingPassword')}
          className="cn-btn primary"
          style={{ width: '100%', padding: '13px 16px', marginTop: 18, fontSize: 14, fontWeight: 600 }}
        >
          {t('savePassword')}
        </PendingButton>
      </form>
    </div>
  )
}
