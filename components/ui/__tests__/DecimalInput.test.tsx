import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import DecimalInput from '../DecimalInput'

// The field as a form uses it: the value it reports comes straight back.
function Field({ initial = '', ...props }: { initial?: string; rate?: boolean }) {
  const [value, setValue] = useState(initial)
  return <><DecimalInput {...props} value={value} onChange={setValue} /><output>{value}</output></>
}
const box = () => screen.getByRole('textbox') as HTMLInputElement
const value = () => document.querySelector('output:not([data-reading])')!.textContent
const reading = () => screen.queryByTestId('decimal-reading')?.textContent ?? null
const change = (text: string) => fireEvent.change(box(), { target: { value: text } })
const type = (keys: string) => { for (const key of keys) change(box().value + key) }
const backspace = () => change(box().value.slice(0, -1))
const enter = {
  typed: type,
  pasted: change,
}

describe('DecimalInput (VN)', () => {
  it('displays the canonical decimal in VN form', () => {
    render(<DecimalInput value="25219.5" onChange={() => {}} />)
    expect(box().value).toBe('25.219,5')
  })

  it('groups a whole number with dots', () => {
    render(<DecimalInput value="20000" onChange={() => {}} />)
    expect(box().value).toBe('20.000')
  })

  it('accepts a comma from the mobile keypad as the decimal separator', () => {
    const onChange = vi.fn()
    render(<DecimalInput value="20000" onChange={onChange} />)
    change('20.000,5')
    expect(onChange).toHaveBeenCalledWith('20000.5')
  })

  it('uses a decimal input mode', () => {
    render(<DecimalInput value="" onChange={() => {}} />)
    expect(box().getAttribute('inputmode')).toBe('decimal')
  })
})

// #898: every dot was dropped as grouping, so typing 5.5 saved 55.
describe('DecimalInput — a dot the user writes', () => {
  it('decimal-dot-not-dropped', () => {
    render(<Field />)
    type('5.5')
    expect(value()).toBe('5.5')
    // The field answers with the comma it means, not with 55.
    expect(box().value).toBe('5,5')
  })

  describe.each(['typed', 'pasted'] as const)('%s', (how) => {
    it.each([
      ['5.5', '5.5'], ['5,5', '5.5'],
      ['0.1', '0.1'], ['0,1', '0.1'],
      ['0.125', '0.125'],            // nobody groups a zero
      ['25.219,5', '25219.5'],
      ['1.234.567', '1234567'],
      ['22215.12', '22215.12'],
      ['450.2512', '450.2512'],      // four digits are not a thousands group
      // Two readings, one rule: a dot before exactly three digits groups
      // thousands, as in every number this app writes.
      ['25.219', '25219'],
    ])('%s is %s', (text, expected) => {
      render(<Field />)
      enter[how](text)
      expect(value()).toBe(expected)
    })
  })

  it('reads a pasted 22,215.12 the way it was written', () => {
    render(<Field />)
    change('22,215.12')
    expect(value()).toBe('22215.12')
  })

  it('starts from zero when the separator comes first', () => {
    render(<Field />)
    type(',5')
    expect(value()).toBe('0.5')
  })

  it('says which number it took when there were two readings', () => {
    render(<Field />)
    type('25.21')
    expect(reading()).toBeNull()
    type('9')
    expect(reading()).toBe('= 25219')
    // The way out: a comma is always the decimal.
    change('25,219')
    expect(value()).toBe('25.219')
    expect(reading()).toBeNull()
  })

  it('does not take its own grouping dots for the user\'s', () => {
    render(<Field initial="1234" />)
    expect(box().value).toBe('1.234')
    backspace()
    expect(value()).toBe('123')
    type('45')
    expect(value()).toBe('12345')
    expect(box().value).toBe('12.345')
    expect(reading()).toBeNull()
  })

  it('takes a dot after a grouped number as the decimal', () => {
    render(<Field />)
    type('25219.5')
    expect(value()).toBe('25219.5')
    expect(box().value).toBe('25.219,5')
    backspace(); backspace()
    expect(value()).toBe('25219')
  })

  it('adds a dot in the middle of a number', () => {
    render(<Field initial="55" />)
    change('5.5')
    expect(value()).toBe('5.5')
  })

  it('replaces what was there, whatever it was', () => {
    render(<Field initial="5000" />)
    change('5.5')
    expect(value()).toBe('5.5')
  })

  it('ignores a second separator', () => {
    render(<Field initial="1.5" />)
    change('1,5.')
    expect(value()).toBe('1.5')
  })

  it('always reads a dot as the decimal in a rate, which has no thousands', () => {
    render(<Field rate />)
    type('5.125')
    expect(value()).toBe('5.125')
    expect(reading()).toBeNull()
    change('6.375')
    expect(value()).toBe('6.375')
  })
})
