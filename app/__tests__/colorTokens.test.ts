// The colour system, checked as numbers: WCAG AA is 4.5:1 for text and 3:1 for the
// edge of a control or a chart mark. Read from globals.css, so a token cannot be
// lightened until it stops being readable.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as landing from '@/features/landing/landingSample'

const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')
const light = css.slice(css.indexOf(':root {'), css.indexOf('@theme inline'))
const tokens = Object.fromEntries([...light.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]))

const darkCss = css.slice(css.indexOf('\n.dark {'), css.indexOf('}', css.indexOf('\n.dark {')))
const dark = Object.fromEntries([...darkCss.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]))

const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const token = (name: string) => {
  expect(tokens[name], `--${name} is not a hex colour in :root`).toBeDefined()
  return tokens[name]
}
const ratio = (a: string, b: string) => contrast(token(a), token(b))

const SURFACES = ['c-canvas', 'c-card', 'c-card-2']
const ASSETS = ['c-accent-fund', 'c-accent-bank', 'c-fund-gold', 'c-accent-insurance', 'c-accent-stock', 'c-fund-etf', 'c-accent-debt']

describe('colour tokens — text (4.5:1)', () => {
  it.each(['c-ink', 'c-ink-2', 'c-muted', 'c-muted-2', 'c-navy', 'c-pos', 'c-neg', 'c-warn', ...ASSETS].flatMap((t) => SURFACES.map((s) => [t, s])))(
    '%s reads on %s', (text, surface) => expect(ratio(text, surface)).toBeGreaterThanOrEqual(4.5))

  it.each([
    ['c-pos', 'c-pos-tint'], ['c-neg', 'c-neg-tint'], ['c-warn', 'c-warn-tint'], ['c-navy', 'c-navy-tint'],
    ['c-muted', 'c-navy-tint'], ['c-muted', 'c-warn-tint'], ['c-muted', 'c-neg-tint'], ['c-muted', 'c-pos-tint'],
    ['c-flow', 'c-flow-tint'], ['c-fund-equity', 'c-fund-equity-bg'], ['c-fund-debt', 'c-fund-debt-bg'],
    ['c-fund-balanced', 'c-fund-balanced-bg'], ['c-fund-gold', 'c-fund-gold-bg'], ['c-fund-etf', 'c-fund-etf-bg'],
    ['c-disabled-ink', 'c-disabled'],
  ])('%s reads on its tint %s', (text, surface) => expect(ratio(text, surface)).toBeGreaterThanOrEqual(4.5))

  it.each(['c-btn-primary', 'c-btn-primary-hover', 'c-pos-fill', 'c-neg-fill', 'c-warn-fill'])(
    'white reads on %s', (fill) => expect(contrast('#ffffff', token(fill))).toBeGreaterThanOrEqual(4.5))

  it.each(['c-on-navy-muted', 'c-on-navy-pos', 'c-on-navy-neg'])(
    '%s reads on navy', (text) => expect(ratio(text, 'c-btn-primary')).toBeGreaterThanOrEqual(4.5))
})

describe('colour tokens — controls and charts (3:1)', () => {
  it.each(SURFACES)('a field border stands out on %s', (s) => expect(ratio('c-field-line', s)).toBeGreaterThanOrEqual(3))
  it.each(['fund', 'fixed', 'insurance', 'other'])('the %s share is visible on the navy card', (k) =>
    expect(ratio(`c-on-navy-${k}`, 'c-btn-primary')).toBeGreaterThanOrEqual(3))
})

describe('colour tokens — one meaning each', () => {
  it('no asset colour doubles as a warning, a loss or a gain', () => {
    const signals = ['c-pos', 'c-neg', 'c-warn'].map(token)
    for (const a of [...ASSETS, 'c-accent-fixed', 'c-accent-other']) expect(signals, a).not.toContain(token(a))
  })
  it('every asset type has its own colour', () => {
    expect(new Set(ASSETS.map(token)).size).toBe(ASSETS.length)
  })
  it('the landing page, which is light in both modes, uses the same values', () => {
    const same = { NAVY: 'c-navy', LINE: 'c-line', CANVAS: 'c-canvas', NAVY_TINT: 'c-navy-tint', POS: 'c-pos', POS_TINT: 'c-pos-tint', MUTED: 'c-muted', INK: 'c-ink', INK_2: 'c-ink-2' }
    for (const [name, t] of Object.entries(same)) expect((landing as Record<string, unknown>)[name], name).toBe(token(t))
  })
})

describe('dark mode — progress, main actions and focus', () => {
  const d = (name: string) => {
    expect(dark[name], `--${name} has no value of its own in .dark`).toBeDefined()
    return dark[name]
  }
  it.each(['c-track', 'c-track-soft'])('the part done stands out on the %s', (track) => {
    expect(contrast(d('c-progress'), d(track))).toBeGreaterThanOrEqual(3)
    expect(contrast(d('c-pos'), d(track))).toBeGreaterThanOrEqual(3)
  })
  it.each(SURFACES)('the main button, its focus ring and a selection stand out on %s', (s) => {
    expect(contrast(d('c-btn-primary'), d(s))).toBeGreaterThanOrEqual(3)
    expect(contrast(d('c-navy'), d(s))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(d('c-field-line'), d(s))).toBeGreaterThanOrEqual(3)
    expect(contrast(d('c-muted'), d(s))).toBeGreaterThanOrEqual(4.5)
  })
  it.each(['c-btn-primary', 'c-btn-primary-hover', 'c-accent-fund'])('text on %s reads', (fill) =>
    expect(contrast(d('c-btn-ink'), d(fill))).toBeGreaterThanOrEqual(4.5))
  it('a selected chip reads on its tint', () => expect(contrast(d('c-navy'), d('c-navy-tint'))).toBeGreaterThanOrEqual(4.5))
  it('light mode keeps navy with white text, and its own tracks', () => {
    expect([token('c-btn-primary'), token('c-btn-ink'), token('c-progress'), token('c-panel')]).toEqual(['#122b45', '#ffffff', '#122b45', '#122b45'])
    expect([token('c-track'), token('c-track-soft')]).toEqual([token('c-line'), token('c-card-2')])
  })
})
