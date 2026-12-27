'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useRef, useState, Suspense } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { isAuthRetryableFetchError, type AuthError } from '@supabase/supabase-js'
import { useTranslations } from 'next-intl'
import { AuthLayout } from '../AuthLayout'
import PendingButton from '@/components/ui/PendingButton'
import { RECOVERY_CALLBACK_PATH } from '../recovery'

const fieldLabelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: '0.02em',
  textTransform: 'uppercase',
  color: 'var(--c-muted)',
}

// Supabase refuses a second email to one address inside this window.
const RESEND_WINDOW_MS = 60_000

/**
 * The failures that say nothing about the address, so they can be shown.
 *
 * Everything else reads as "sent". Supabase answers an unknown address with a
 * plain success, and only goes on to the per-address email limit or the mail
 * server for one that has an account — so naming those failures would tell a
 * stranger who is registered here. A 504 is on that side of the line too: it is
 * what a slow mail server looks like.
 */
function visibleFailure(error: AuthError | null): 'tooManyRequests' | 'cannotConnect' | null {
  if (error?.code === 'over_request_rate_limit') return 'tooManyRequests'
  if (isAuthRetryableFetchError(error) && error.status !== 504) return 'cannotConnect'
  return null
}

function ForgotPasswordForm() {
  const t = useTranslations('auth')
  const deadLink = useSearchParams().get('error') === 'link'

  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(deadLink ? t('resetLinkInvalid') : null)
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const lastSent = useRef<{ email: string; at: number } | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    const address = email.trim().toLowerCase()
    // Asking again this soon would be refused, and the SDK answers a refusal by
    // deleting the key that the link already in the inbox needs to work.
    const last = lastSent.current
    if (last?.email === address && Date.now() - last.at < RESEND_WINDOW_MS) {
      setSent(true)
      return
    }

    setLoading(true)
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}${RECOVERY_CALLBACK_PATH}`,
      })
      const failure = visibleFailure(error)
      if (failure) {
        setError(t(failure))
        return
      }
      lastSent.current = { email: address, at: Date.now() }
      setSent(true)
    } catch {
      setError(t('cannotConnect'))
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <div data-testid="auth-card" className="cn-auth-card" style={{ textAlign: 'center' }}>
        <h1 className="cn-auth-title" style={{ marginBottom: 12 }}>{t('checkEmailTitle')}</h1>
        <p role="status" className="cn-auth-sub" style={{ marginBottom: 24 }}>{t('resetSentMessage', { email: email.trim() })}</p>
        <button type="button" className="cn-btn" onClick={() => setSent(false)} style={{ width: '100%', padding: '11px 16px', fontSize: 14 }}>
          {t('resetSendAgain')}
        </button>
      </div>
    )
  }

  return (
    <div data-testid="auth-card" className="cn-auth-card">
      <h1 className="cn-auth-title">{t('forgotTitle')}</h1>
      <p className="cn-auth-sub">{t('forgotSubtitle')}</p>

      {error && (
        <div role="alert" style={{
          marginBottom: 16,
          padding: '10px 12px',
          background: 'var(--c-neg-tint)',
          color: 'var(--c-neg)',
          fontSize: 13,
          borderRadius: 9,
          border: '1px solid color-mix(in srgb, var(--c-neg) 25%, transparent)',
        }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor="email" style={fieldLabelStyle}>{t('emailLabel')}</label>
          <input
            id="email"
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="cn-input"
          />
        </div>

        <PendingButton
          type="submit"
          pending={loading}
          pendingLabel={t('sendingResetLink')}
          className="cn-btn primary"
          style={{ width: '100%', padding: '13px 16px', marginTop: 18, fontSize: 14, fontWeight: 600 }}
        >
          {t('sendResetLink')}
        </PendingButton>
      </form>
    </div>
  )
}

export default function ForgotPasswordPage() {
  const t = useTranslations('auth')
  return (
    <AuthLayout>
      <Suspense fallback={null}>
        <ForgotPasswordForm />
      </Suspense>
      <p className="cn-auth-alt">
        <Link href="/auth/login" style={{ color: 'var(--c-navy)', fontWeight: 600, textDecoration: 'none' }}>
          {t('goToLogin')}
        </Link>
      </p>
    </AuthLayout>
  )
}
