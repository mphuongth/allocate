'use client'

import React, { useState } from 'react'
import { formatDecimalVN, hasTwoReadings, parseDecimalVN } from '@/lib/numberFormat'

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: string
  onChange: (raw: string) => void
  /** A percentage: it has no thousands, so a dot is always the decimal. */
  rate?: boolean
}

/** The one character that turns `from` into `to`, or null for any larger change. */
function singleEdit(from: string, to: string): { at: number; inserted: string } | null {
  if (Math.abs(from.length - to.length) !== 1) return null
  const [short, long] = from.length < to.length ? [from, to] : [to, from]
  let at = 0
  while (at < short.length && short[at] === long[at]) at++
  if (short.slice(at) !== long.slice(at + 1)) return null
  return { at, inserted: long === to ? to[at] : '' }
}

/**
 * A decimal field that reads both "5,5" and "5.5" (#898).
 *
 * It regroups the number after every key, so the text always holds dots nobody
 * typed. `written` is what the user did write, kept from their first dot on, so
 * that typing a number and pasting it give the same result.
 */
export default function DecimalInput({ value, onChange, rate = false, ...props }: Props) {
  const [written, setWritten] = useState<{ text: string; value: string } | null>(null)
  const shown = formatDecimalVN(value)
  // Only while the value is still the one that text gave: a form can change it too.
  const current = written?.value === value ? written.text : null

  function read(next: string): string {
    const edit = singleEdit(shown, next)
    // Replaced or pasted: every separator in it is the user's.
    if (!edit) return next
    const atEnd = edit.at === Math.min(shown.length, next.length)
    if (current !== null && atEnd) return edit.inserted ? current + edit.inserted : current.slice(0, -1)
    // The other dots are ours. They go, and a new one is the user's.
    const ours = (s: string) => s.replace(/\./g, '')
    if (edit.inserted !== '.') return ours(next)
    if (shown.includes(',')) return ours(next)
    return `${ours(next.slice(0, edit.at))}.${ours(next.slice(edit.at + 1))}`
  }

  function handleChange(next: string) {
    const text = read(next)
    // The separator typed first: a decimal is coming.
    const parsed = /^[.,]$/.test(text) ? '0.' : parseDecimalVN(text, { rate })
    setWritten(text.includes('.') ? { text, value: parsed } : null)
    onChange(parsed)
  }

  return (
    <>
      <input
        {...props}
        type="text"
        inputMode="decimal"
        value={shown}
        onChange={(e) => handleChange(e.target.value)}
      />
      {/* On screen "25.219" looks the same whichever way it was meant, so say it
          without separators. The full basis puts it on a line of its own where
          the field sits in a (wrapping) row. */}
      {!rate && current !== null && hasTwoReadings(current) && (
        <output data-testid="decimal-reading" data-reading style={{ display: 'block', flexBasis: '100%', order: 1, fontSize: 11, color: 'var(--c-muted)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
          = {value}
        </output>
      )}
    </>
  )
}
