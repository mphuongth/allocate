'use client'

import { useState, type ComponentPropsWithRef } from 'react'

type Props = Omit<ComponentPropsWithRef<'input'>, 'type' | 'value'> & { type?: 'date' | 'month'; value: string }

const EMPTY = { date: 'dd/mm/yyyy', month: 'mm/yyyy' }

/**
 * A native date or month field that always reads day first: 25/04/2027, 12/2026.
 *
 * The browser prints a native field in its own language, whatever the app's is, so
 * the same date read 04/25/2027 on one machine and 25/04/2027 on another. The
 * field stays native — its picker, its ISO value, its label — and only what it
 * prints is covered. Typing with a keyboard shows the browser's own segments,
 * since those are what the keys fill in.
 */
export default function DateInput({ type = 'date', value, className = '', style, onBlur, onClick, onKeyDown, ...rest }: Props) {
  const [typing, setTyping] = useState(false)
  const text = value.split('-').reverse().join('/')
  return (
    <span style={{ display: 'grid', width: '100%', minWidth: 0 }}>
      <input
        {...rest}
        type={type}
        value={value}
        className={`${className}${typing ? '' : ' cn-date-covered'}`}
        style={{ ...style, gridArea: '1 / 1', minWidth: 0 }}
        onKeyDown={(e) => {
          if (/^(\d|Arrow.*|Backspace|Delete)$/.test(e.key)) setTyping(true)
          onKeyDown?.(e)
        }}
        onBlur={(e) => { setTyping(false); onBlur?.(e) }}
        onClick={(e) => {
          // With the segments covered, a click anywhere has to open the calendar.
          if (!typing && window.matchMedia?.('(pointer: fine)').matches) {
            try { e.currentTarget.showPicker?.() } catch { /* not allowed here: the field still takes typing */ }
          }
          onClick?.(e)
        }}
      />
      {!typing && (
        <span
          aria-hidden
          data-date-text={text || EMPTY[type]}
          className={`${className} cn-date-text`}
          style={{ ...style, gridArea: '1 / 1', ...(text ? null : { color: 'var(--c-muted)' }) }}
        />
      )}
    </span>
  )
}
