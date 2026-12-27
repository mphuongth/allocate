import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import DateInput from '../DateInput'

const shown = (c: HTMLElement) => c.querySelector('[data-date-text]')?.getAttribute('data-date-text')

describe('DateInput', () => {
  it('reads day first whatever the browser prints, and keeps the ISO value', () => {
    const onChange = vi.fn((e: React.ChangeEvent<HTMLInputElement>) => e.target.value)
    const { container, rerender } = render(<DateInput aria-label="d" value="2027-04-25" onChange={onChange} />)
    expect(shown(container)).toBe('25/04/2027')
    expect(screen.getByLabelText('d')).toHaveValue('2027-04-25')
    fireEvent.change(screen.getByLabelText('d'), { target: { value: '2027-05-01' } })
    expect(onChange.mock.results[0].value).toBe('2027-05-01')

    rerender(<DateInput aria-label="d" type="month" value="2026-12" onChange={onChange} />)
    expect(shown(container)).toBe('12/2026')
    rerender(<DateInput aria-label="d" type="month" value="" onChange={onChange} />)
    expect(shown(container)).toBe('mm/yyyy')
  })

  it('uncovers the native segments only while typing', () => {
    const { container } = render(<DateInput aria-label="d" value="2027-04-25" onChange={() => {}} />)
    const field = screen.getByLabelText('d')
    fireEvent.keyDown(field, { key: 'Tab' })
    expect(shown(container)).toBe('25/04/2027')
    fireEvent.keyDown(field, { key: '2' })
    expect(shown(container)).toBeUndefined()
    fireEvent.blur(field)
    expect(shown(container)).toBe('25/04/2027')
  })
})
