'use client'

import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useManagedTimeout } from '@/components/ui/useManagedTimeout'
import { SAVE_FLASH_MS } from '@/features/settings/settingsOptions'

// One percentage the user chooses for themselves, stored in user_settings and
// saved through /api/v1/user-settings — the inflation assumption and the
// deposit renew-or-move threshold share it.
//
// An EMPTY field is the honest default state: "I have not chosen", which every
// reader answers with the app default (shown as the placeholder). A typed 0 is a
// different answer and is stored as 0. The card must never collapse the two,
// which is why the draft is a string and only converted at the point of saving.
//
// A save sends only this card's field. The route upserts just the fields it is
// given, so saving one setting never clears the other.

// Shared with the route's validator and the column's CHECK constraint. A UI that
// let a rejected value through would turn a typo into a toast about a 400.
const MAX_RATE_PCT = 100

/** The draft as a number, or null for "not chosen" — undefined when unusable. */
function parseDraft(draft: string): number | null | undefined {
  const trimmed = draft.trim()
  if (trimmed === '') return null
  // A Vietnamese keyboard types 4,5 for four and a half.
  const n = Number(trimmed.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > MAX_RATE_PCT) return undefined
  return n
}

type PercentSettingField = 'inflation_rate_pct' | 'renew_min_rate_pct'

interface Props {
  field: PercentSettingField
  inputId: string
  Icon: ComponentType<{ size?: number }>
  label: string
  unit: string
  defaultPct: number
  saveLabel: string
  saveFailed: string
  rangeError: string
  hint: ReactNode
  hintTestId: string
}

export default function PercentSettingCard({
  field, inputId, Icon, label, unit, defaultPct, saveLabel, saveFailed, rangeError, hint, hintTestId,
}: Props) {
  const t = useTranslations('settings')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const scheduleFlashReset = useManagedTimeout()

  useEffect(() => {
    let cancelled = false
    fetch('/api/v1/user-settings', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(res => {
        // A failed read leaves the field empty rather than blocking the page:
        // the assumption is commentary, and the app default still applies.
        if (!cancelled && res?.[field] != null) setDraft(String(res[field]))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [field])

  const parsed = parseDraft(draft)
  const invalid = parsed === undefined

  const save = useCallback(async () => {
    const value = parseDraft(draft)
    if (value === undefined) return
    setSaving(true)
    try {
      const res = await fetch('/api/v1/user-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      })
      if (!res.ok) throw new Error('save failed')
      setSaved(true)
      scheduleFlashReset(() => setSaved(false), SAVE_FLASH_MS)
    } catch {
      toast.error(saveFailed)
    } finally {
      setSaving(false)
    }
  }, [draft, field, saveFailed, scheduleFlashReset])

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--c-navy-tint)', color: 'var(--c-navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon size={15} />
        </div>
        <label htmlFor={inputId} style={{ flex: '1 1 60px', fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>
          {label}
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            id={inputId}
            // Both layouts are in the page, so the id alone can point at the hidden one.
            aria-label={label}
            type="text"
            inputMode="decimal"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder={String(defaultPct)}
            aria-invalid={invalid}
            style={{
              // 16px, not the 13px the row's other text uses: iOS Safari zooms
              // the viewport on a focused field below 16px and never zooms back
              // out (#265). The width grows with it so the value still fits.
              width: 76, padding: '7px 10px', textAlign: 'right',
              background: 'var(--c-field)', color: 'var(--c-ink)',
              border: `1px solid ${invalid ? 'var(--c-neg)' : 'var(--c-field-line)'}`,
              borderRadius: 8, fontSize: 16, fontWeight: 600,
              fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums', outline: 'none',
            }}
          />
          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{unit}</span>
        </div>
        <button
          onClick={save}
          disabled={invalid || saving}
          // Named apart from the page's other Saves (profile, the other
          // assumption): "Save" alone leaves a screen reader without a way to tell them
          // apart. The visible label stays short.
          aria-label={saveLabel}
          style={{ marginLeft: 'auto',
            padding: '7px 14px', fontSize: 12, fontWeight: 600,
            background: 'var(--c-btn-primary)', border: 'none', borderRadius: 8,
            color: 'var(--c-btn-ink)', cursor: invalid || saving ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit', opacity: invalid || saving ? 0.6 : 1, transition: 'opacity 150ms',
          }}
        >
          {t('save')}
        </button>
      </div>

      {saved && (
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-pos)' }}>{t('saved')}</div>
      )}
      {invalid && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{rangeError}</div>
      )}

      <p data-testid={hintTestId} style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>
        {hint}
      </p>
    </div>
  )
}
