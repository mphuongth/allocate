import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

// Reads the real tokens from globals.css, so a colour cannot drift below WCAG AA
// (4.5:1) on any surface its text sits on.

const root = path.resolve(__dirname, '..')
const css = readFileSync(path.join(root, 'app/globals.css'), 'utf8')

type Theme = 'light' | 'dark'
type Rgb = [number, number, number]

const block = (selector: string) => css.split(`\n${selector} {`)[1].split('\n}')[0]
const declarations = (selector: string) =>
  Object.fromEntries([...block(selector).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]))
const light = declarations(':root')
const tokens: Record<Theme, Record<string, string>> = { light, dark: { ...light, ...declarations('.dark') } }

function parse(value: string): { rgb: Rgb; alpha: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (hex) return { rgb: [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb, alpha: 1 }
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value)
  if (!rgba) throw new Error(`Unsupported colour: ${value}`)
  return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: Number(rgba[4]) }
}

function over(value: string, under: Rgb): Rgb {
  const { rgb, alpha } = parse(value)
  return rgb.map((c, i) => c * alpha + under[i] * (1 - alpha)) as Rgb
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Every "token on surface" pair below 4.5:1, bare surfaces and tints laid over them. */
function failures(theme: Theme, names: string[]): string[] {
  const t = tokens[theme]
  const out: string[] = []
  for (const name of names) {
    for (const surface of ['--c-canvas', '--c-card', '--c-card-2']) {
      const base = parse(t[surface]).rgb
      for (const tint of [null, '--c-pos-tint', '--c-neg-tint', '--c-warn-tint', '--c-navy-tint']) {
        const ratio = contrast(parse(t[name]).rgb, tint ? over(t[tint], base) : base)
        if (ratio < 4.5) out.push(`${name} on ${tint ? `${tint} over ` : ''}${surface}: ${ratio.toFixed(2)}`)
      }
    }
  }
  return out
}

function sources(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(file)
    return e.name.endsWith('.tsx') ? [file] : []
  })
}

describe('theme colours', () => {
  it('dark-mode-contrast: gains and losses are readable and the scrollbar is dark', () => {
    expect(failures('dark', ['--c-pos', '--c-neg', '--c-warn'])).toEqual([])
    // Scrollbars follow the page's color-scheme.
    expect(block('.dark')).toMatch(/^\s*color-scheme:\s*dark;/m)

    // White text needs the opposite: a fill that stays deep in both themes.
    const white: Rgb = [255, 255, 255]
    for (const fill of ['--c-pos-fill', '--c-neg-fill', '--c-warn-fill']) {
      expect(contrast(white, parse(tokens.dark[fill] ?? '#ffffff').rgb), fill).toBeGreaterThanOrEqual(4.5)
    }
    const whiteOnTextColour = ['app', 'components', 'features'].flatMap(sources).flatMap((file) =>
      [...readFileSync(path.join(root, file), 'utf8').matchAll(/style=\{\{([\s\S]*?)\}\}/g)]
        .map((m) => m[1])
        .filter((s) => /background:([^\n]*?var\(--c-(pos|neg|warn)[,)]|[^,\n]*var\(--c-navy\))/.test(s) && /[^-\w]color:[^\n]*#fff/.test(s))
        .map(() => file))
    expect(whiteOnTextColour).toEqual([])
  })

  it('muted-text-contrast: secondary text is readable in both themes', () => {
    const muted = ['--c-muted', '--c-muted-2']
    expect({ light: failures('light', muted), dark: failures('dark', muted) }).toEqual({ light: [], dark: [] })
    // The "not chosen yet" badge puts it on the divider colour.
    for (const { '--c-muted': text, '--c-line': line } of [tokens.light, tokens.dark]) {
      expect(contrast(parse(text).rgb, parse(line).rgb)).toBeGreaterThanOrEqual(4.5)
    }

    // Fading a muted label further takes it back below the line.
    const faded = ['app', 'components', 'features'].flatMap(sources).filter((file) =>
      /color: 'var\(--c-muted(-2)?\)'[^\n]*<span style=\{\{ opacity: 0\./.test(readFileSync(path.join(root, file), 'utf8')))
    expect(faded).toEqual([])
  })
})
