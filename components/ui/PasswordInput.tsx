'use client'

import { useState, type InputHTMLAttributes } from 'react'
import { useTranslations } from 'next-intl'
import { Eye, EyeOff } from 'lucide-react'

/** A password field with its show/hide button. The label and hints stay with the caller. */
export default function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'style'>) {
  const t = useTranslations('auth')
  const [shown, setShown] = useState(false)

  return (
    <div style={{ position: 'relative' }}>
      <input
        placeholder="••••••••"
        className="cn-input"
        {...props}
        type={shown ? 'text' : 'password'}
        style={{ paddingRight: 44 }}
      />
      <button
        type="button"
        aria-label={shown ? t('concealInput') : t('revealInput')}
        onClick={() => setShown((v) => !v)}
        style={{
          position: 'absolute', right: 0, top: 0, bottom: 0, width: 40,
          background: 'none', border: 'none', padding: 0, cursor: 'pointer',
          color: 'var(--c-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )
}
