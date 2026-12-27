'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { X, Mountain, Home, Shield, ShoppingCart, Target } from 'lucide-react'
import { toast } from 'sonner'
import { iconHit } from './iconHit'
import { fmt, fmtCompact } from '@/lib/formatters'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import PendingButton from '@/components/ui/PendingButton'
import { useDialogMount, useResetOnOpen } from '@/components/ui/useDialogMount'
import { addMonths, isPastYm, monthsUntilYm, todayIso } from '@/lib/dates'
import { bustPlanCaches } from '@/features/planning/planCache'
import { newRecurringSaving, postRecurringSaving } from '@/features/planning/recurringSaving'
import { clickAway } from '@/components/ui/clickAway'
import { useKeyboardViewport } from '@/components/ui/useKeyboardViewport'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import DateInput from '@/components/ui/DateInput'

interface Props {
  open: boolean
  onClose: () => void
  onSuccess: () => void
  /** The new goal's id, for a caller that wants to use it right away. */
  onCreated?: (goalId: string) => void
  desktop?: boolean
}

const GOAL_ICONS = [
  { v: 'mountains', Icon: Mountain, label: 'iconRetirement' },
  { v: 'home',      Icon: Home,     label: 'iconHouse' },
  { v: 'shield',    Icon: Shield,   label: 'iconEmergency' },
  { v: 'cart',      Icon: ShoppingCart, label: 'iconPurchase' },
  { v: 'target',    Icon: Target,   label: 'iconOther' },
] as const

/** Common targets, one tap each: the field itself starts empty. */
const TARGET_SUGGESTIONS = [50_000_000, 100_000_000, 500_000_000, 1_000_000_000]

export function CreateGoalSheet({ open, onClose, onSuccess, onCreated, desktop }: Props) {
  const tg = useTranslations('goals')
  const tc = useTranslations('common')
  const tx = useTranslations('addTx')

  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [icon, setIcon] = useState<typeof GOAL_ICONS[number]['v']>('target')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [targetError, setTargetError] = useState(false)
  const uid = useId()
  const locale = useLocale()
  const [addToPlan, setAddToPlan] = useState(false)
  // The goal, once saved, while its line in the plan is not (#842).
  const [created, setCreated] = useState<{ goal_id: string; goal_name: string } | null>(null)
  const openRef = useRef(open)
  useEffect(() => { openRef.current = open }, [open])
  const mounted = useDialogMount(open)
  const dialogRef = useRef<HTMLDivElement>(null)
  // A tap beside the sheet, Escape or ✕ is easy to do by accident; with something
  // typed it asks first. "Cancel" says what it does and needs no second question.
  const [asking, setAsking] = useState(false)
  const leave = () => {
    if (saving) return
    if (!created && !asking && (name.trim() || target || targetDate)) setAsking(true)
    else onClose()
  }
  useDialogA11y(dialogRef, open, leave)
  const keyboard = useKeyboardViewport(open && !desktop)

  // The form used to be wiped after the exit animation finished; clearing it on
  // the way back in is equivalent to the user and doesn't need its own timer.
  useResetOnOpen(open, () => {
    setName('')
    setTarget('')
    setTargetDate('')
    setIcon('target')
    setSaving(false)
    setError('')
    setTargetError(false)
    setAddToPlan(false)
    setCreated(null)
    setAsking(false)
  })

  const perMonth = (() => {
    const amount = Number(target)
    if (!amount || !targetDate || isPastYm(targetDate)) return null
    return Math.round(amount / monthsUntilYm(targetDate))
  })()
  const months = targetDate ? monthsUntilYm(targetDate) : null
  // Exactly the months the amount was split over, so the payments add up to the target.
  const planUntil = addMonths(todayIso(), (months ?? 1) - 1).slice(0, 7)

  async function saveToPlan(goal: { goal_id: string; goal_name: string }): Promise<boolean> {
    try {
      if (created) {
        // A lost answer looks like a failure: add nothing the first try already added.
        const res = await fetch('/api/v1/recurring-savings')
        if (!res.ok) return false
        const { savings } = await res.json() as { savings: { goal_id: string | null }[] }
        if (savings.some((s) => s.goal_id === goal.goal_id)) { bustPlanCaches(); return true }
      }
      const res = await postRecurringSaving({
        ...newRecurringSaving(goal), amount_vnd: String(perMonth), effective_to: planUntil,
      })
      return res.ok
    } catch { return false }
  }

  // The goal is saved by now, whatever happens here: refresh either way, and on a
  // failure keep the sheet to say so and try only this part again.
  async function finishWithPlan(goal: { goal_id: string; goal_name: string }) {
    const added = await saveToPlan(goal)
    onSuccess()
    if (added) { if (openRef.current) onClose(); return }
    if (openRef.current) setCreated(goal)
    else toast.error(tg('planAddFailed'))
  }

  async function handleRetry() {
    if (!created) return
    setSaving(true)
    await finishWithPlan(created)
    setSaving(false)
  }

  async function handleSave() {
    if (!name.trim()) { setError(tg('nameRequired')); return }
    setError('')
    if (!(Number(target) > 0)) { setTargetError(true); document.getElementById(`${uid}-target`)?.focus(); return }
    if (targetDate && isPastYm(targetDate)) { setError(tg('targetDatePast')); return }
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/v1/savings-goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal_name: name.trim(),
          target_amount: Number(target),
          target_date: targetDate || null,
          icon,
        }),
      })
      if (!res.ok) {
        const { error: apiError } = await res.json()
        setError(apiError ?? tc('error'))
      } else {
        bustPlanCaches() // the plan lists goals too
        const goal = await res.json()
        if (goal?.goal_id) onCreated?.(goal.goal_id)
        if (addToPlan && perMonth) {
          await finishWithPlan(goal)
        } else {
          onClose()
          onSuccess()
        }
      }
    } catch {
      setError(tc('error'))
    }
    setSaving(false)
  }

  if (desktop ? !open : !mounted) return null

  const formContent = (
        <form id={`${uid}-form`} onSubmit={(e) => { e.preventDefault(); if (created) handleRetry(); else handleSave() }}>
          {created && <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--c-ink)' }}>{tg('planAddFailed')}</p>}
          {!created && <div style={{ display: 'grid', gap: 16 }}>
            {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{error}</p>}

            {/* Name */}
            <div>
              <label htmlFor={`${uid}-name`} style={{ display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6 }}>
                {tg('nameLabelSheet')}
              </label>
              <input
                id={`${uid}-name`}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tg('namePlaceholderSheet')}
                autoFocus
                style={{
                  width: '100%', boxSizing: 'border-box',
                  padding: '10px 12px', fontSize: 16,
                  background: 'var(--c-field)', border: '1px solid var(--c-field-line)',
                  borderRadius: 10, color: 'var(--c-ink)', fontFamily: 'inherit',
                  outline: 'none',
                }}
              />
            </div>

            {/* Target amount */}
            <div>
              <label htmlFor={`${uid}-target`} style={{ display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6 }}>
                {tg('targetLabelSheet')}
              </label>
              <input
                type="text"
                inputMode="numeric"
                id={`${uid}-target`}
                value={formatIntVN(target)}
                onChange={(e) => { setTarget(parseIntVN(e.target.value)); setTargetError(false) }}
                placeholder={tg('targetAmountPlaceholder')}
                {...(targetError ? { 'aria-invalid': true, 'aria-describedby': `${uid}-target-error` } : null)}
                style={{
                  width: '100%', boxSizing: 'border-box',
                  padding: '10px 12px', fontSize: 16, fontVariantNumeric: 'tabular-nums',
                  background: 'var(--c-field)', border: '1px solid var(--c-field-line)',
                  borderRadius: 10, color: 'var(--c-ink)', fontFamily: 'inherit',
                  outline: 'none',
                }}
              />
              {targetError && <p id={`${uid}-target-error`} role="alert" style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--c-neg)' }}>{tg('targetRequired')}</p>}
              <div role="group" aria-label={tg('targetSuggestions')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {TARGET_SUGGESTIONS.map((amount) => (
                  <button key={amount} type="button" className="cn-btn" aria-pressed={Number(target) === amount} onClick={() => { setTarget(String(amount)); setTargetError(false) }}
                    style={{ padding: '6px 10px', fontSize: 12, minHeight: 32, ...(Number(target) === amount ? { borderColor: 'var(--c-navy)', color: 'var(--c-navy)' } : null) }}>
                    {fmtCompact(amount, locale)}
                  </button>
                ))}
              </div>
            </div>

            {/* Target date */}
            <div>
              <label htmlFor={`${uid}-date`} style={{ display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6 }}>
                {tg('targetDateLabelSheet')}
              </label>
              <DateInput
                id={`${uid}-date`}
                type="month"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                style={{
                  width: '100%', boxSizing: 'border-box',
                  padding: '10px 12px', fontSize: 16,
                  background: 'var(--c-field)', border: '1px solid var(--c-field-line)',
                  borderRadius: 10, color: 'var(--c-ink)', fontFamily: 'inherit',
                  outline: 'none',
                }}
              />
            </div>

            {/* Live save-per-month */}
            {perMonth !== null && (
              <div data-testid="save-per-month" style={{
                background: 'var(--c-navy-tint)', border: '1px solid var(--c-navy-tint)',
                borderRadius: 10, padding: '10px 14px',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-navy)' }}>
                    {tg('savePerMonth')}
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--c-navy)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {fmt(perMonth)} / {tg('month')}
                  </div>
                </div>
                <span style={{
                  background: 'var(--c-card)', borderRadius: 999,
                  padding: '3px 10px', fontSize: 12, fontWeight: 500,
                  color: 'var(--c-navy)',
                }}>
                  {tg('monthsCount', { n: months ?? 0 })}
                </span>
              </div>
            )}

            {perMonth !== null && perMonth > 0 && (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14, color: 'var(--c-ink)', cursor: 'pointer' }}>
                <input type="checkbox" checked={addToPlan} onChange={(e) => setAddToPlan(e.target.checked)} style={{ width: 18, height: 18, margin: '1px 0 0', flexShrink: 0 }} />
                <span>
                  {tg('addToPlan')}
                  <span style={{ display: 'block', fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)', marginTop: 2 }}>
                    {tg('addToPlanHint', { amount: fmt(perMonth), until: planUntil.split('-').reverse().join('/') })}
                  </span>
                </span>
              </label>
            )}

            {/* Icon picker */}
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6 }}>
                {tg('iconLabel')}
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                {GOAL_ICONS.map(({ v, Icon: IconComponent, label }) => {
                  const active = icon === v
                  return (
                    <button
                      key={v}
                      type="button"
                      data-testid={`goal-icon-btn-${v}`}
                      onClick={() => setIcon(v)}
                      title={tg(label)}
                      aria-label={tg(label)}
                      aria-pressed={active}
                      style={{
                        width: 44, height: 44, borderRadius: 10,
                        background: active ? 'var(--c-btn-primary)' : 'var(--c-card-2)',
                        color: active ? 'var(--c-btn-ink)' : 'var(--c-muted)',
                        border: `1px solid ${active ? 'var(--c-navy)' : 'var(--c-line)'}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
                        transition: 'background 120ms, border-color 120ms, color 120ms',
                      }}
                    >
                      <IconComponent size={18} strokeWidth={1.8} />
                    </button>
                  )
                })}
              </div>
            </div>
          </div>}

        </form>
  )

  // Outside the scrolling body, so Save is in reach however long the form is.
  const footerPad = desktop ? '12px 20px 16px' : '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))'
  const footer = asking ? (
    <div role="alertdialog" aria-labelledby={`${uid}-discard`} style={{ flexShrink: 0, display: 'grid', gap: 10, borderTop: '1px solid var(--c-line)', padding: footerPad }}>
      <p id={`${uid}-discard`} style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{tx('discardTitle')}</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onClose} className="cn-btn" style={{ flex: 1, justifyContent: 'center', minHeight: 44, color: 'var(--c-neg)' }}>{tx('discard')}</button>
        <button type="button" autoFocus onClick={() => setAsking(false)} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', minHeight: 44 }}>{tx('keepEditing')}</button>
      </div>
    </div>
  ) : (
          <div data-testid="goal-form-footer" style={{ flexShrink: 0, display: 'flex', gap: 8, borderTop: '1px solid var(--c-line)', padding: footerPad }}>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              style={{
                flex: 1, padding: '11px 0', borderRadius: 10,
                background: 'transparent', border: '1px solid var(--c-line)',
                color: 'var(--c-ink)', fontSize: 14, fontWeight: 500,
                cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              {created ? tg('closeBtn') : tc('cancel')}
            </button>
            <PendingButton
              type="submit"
              form={`${uid}-form`}
              pending={saving}
              pendingLabel={tc('saving')}
              style={{
                flex: 2, padding: '11px 0', borderRadius: 10,
                background: 'var(--c-btn-primary)', border: '1px solid var(--c-btn-primary)',
                color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 500,
                cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              }}
            >
              {created ? tg('planAddRetry') : tg('createBtn')}
            </PendingButton>
          </div>
  )

  if (desktop) {
    return (
      <div
        // A selection dragged out of the panel releases here; that is not a
        // click-away, and it used to close the sheet mid-edit.
        {...clickAway(leave)}
        style={{
          position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', zIndex: 200,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
          animation: 'fade-in 150ms ease', backdropFilter: 'blur(2px)',
        }}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '100%', maxWidth: 460, maxHeight: 'calc(100vh - 48px)',
            background: 'var(--c-card)', borderRadius: 16,
            boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
            display: 'flex', flexDirection: 'column',
            animation: 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)', overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{tg('newGoalTitle')}</h3>
            <button onClick={leave} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }} aria-label={tc('close')}><X size={18} /></button>
          </div>
          <div style={{ flex: 1, padding: '18px 20px', overflowY: 'auto' }}>
            {formContent}
          </div>
          {footer}
        </div>
      </div>
    )
  }

  return (
    <div
      // A selection dragged out of the panel releases here; that is not a
      // click-away, and it used to close the sheet mid-edit.
      {...clickAway(leave)}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(15, 23, 42, 0.45)',
        zIndex: 100,
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        animation: open ? 'fade-in 180ms ease' : 'fade-out 180ms ease forwards',
        pointerEvents: open ? 'auto' : 'none',
        ...(keyboard ? { inset: `${keyboard.top}px 0 auto 0`, height: keyboard.height } : null),
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 480, maxHeight: keyboard ? '100%' : '90dvh',
          background: 'var(--c-card)',
          borderTopLeftRadius: 20, borderTopRightRadius: 20,
          display: 'flex', flexDirection: 'column',
          animation: open ? 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'slide-down 180ms ease forwards',
          boxShadow: `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.12)`,
        }}
      >
        {/* Drag handle */}
        <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />

        {/* Header — pinned, sits outside the scrollable body */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 20px', flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--c-ink)' }}>{tg('newGoalTitle')}</h3>
          <button
            onClick={leave}
            style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }}
            aria-label={tc('cancel')}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable form body */}
        <div style={{ flex: 1, overflowY: 'auto', overscrollBehavior: 'contain', padding: '0 16px 20px' }}>
          {formContent}
        </div>
        {footer}
      </div>
    </div>
  )
}
