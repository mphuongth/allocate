import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const MIN_PX = 11

// Overview, Planning, Funds and everything opened from them live in these
// folders. Left out on purpose:
// - features/landing: a picture of the app, not the app.
// - components/report: a PDF, measured in points on A4 paper.
const FOLDERS = ['app', 'components', 'features']
const SKIP = /(^|\/)(__tests__|node_modules|api)\/|^features\/landing\/|^components\/report\//

// Text that carries no information of its own. One entry per file and size,
// with the number of places, so a new small label next to an old one still fails.
const ALLOWED: Record<string, { count: number; why: string }> = {
  'components/navigation/MobileBottomTabs.tsx 9.5px': { count: 1, why: 'count inside the 15px badge dot; the link says it in words' },
  'components/navigation/Sidebar.tsx 9.5px': { count: 1, why: 'the same badge dot in the desktop sidebar' },
  'app/(app)/funds/components/DesktopFundLibraryView.tsx 0.34px': { count: 1, why: 'a share of the icon size: two initials of the code written beside the icon' },
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (SKIP.test(relative(ROOT, path) + (e.isDirectory() ? '/' : ''))) return []
    if (e.isDirectory()) return files(path)
    return /\.(tsx?|css)$/.test(e.name) ? [path] : []
  })
}

/** Every font size below the minimum that a source text sets, in px. */
function smallSizes(source: string): number[] {
  const values = [
    // fontSize: 10 · fontSize: desktop ? 10 : 12 · fontSize="9" · fontSize={9}
    ...[...source.matchAll(/fontSize\s*[:=]\s*([^,}\n]+)/g)].map((m) => m[1]),
    // font-size: 10px · text-[10px] · font: '600 10px …'
    ...[...source.matchAll(/font-size\s*:\s*([^;}\n]+)/g)].map((m) => m[1]),
    ...[...source.matchAll(/text-\[([\d.]+(?:px|rem))\]/g)].map((m) => m[1]),
    ...[...source.matchAll(/\bfont\s*:\s*['"`]([^'"`\n]+)/g)].map((m) => (m[1].match(/[\d.]+(?:px|rem)/g) ?? []).join(' ')),
  ]
  return values.flatMap((value) =>
    [...value.matchAll(/(?<![\w.#-])(\d*\.?\d+)(px|rem|em|vw|%)?/g)]
      .filter((m) => !['vw', '%', 'em'].includes(m[2]))
      .map((m) => Number(m[1]) * (m[2] === 'rem' ? 16 : 1))
      .filter((px) => px > 0 && px < MIN_PX),
  )
}

describe('text size', () => {
  it('mobile-text-min-size', () => {
    // The scan sees every way a size is written here.
    for (const [source, px] of [
      ['fontSize: 10,', 10], ['fontSize: d ? 9.5 : 12,', 9.5], ['fontSize="9"', 9], ['fontSize={8}', 8],
      ['font-size: 8px;', 8], ['text-[10px]', 10], ['text-[0.6rem]', 9.6], ["font: '600 10px X'", 10],
    ] as const) expect(smallSizes(source), source).toEqual([px])
    expect(smallSizes("fontSize: 11, fontSize: 'clamp(16px, 5.3vw, 20px)', text-[13px]")).toEqual([])

    const found: Record<string, number> = {}
    for (const path of FOLDERS.flatMap((f) => files(join(ROOT, f)))) {
      for (const px of smallSizes(readFileSync(path, 'utf8'))) {
        const key = `${relative(ROOT, path)} ${px}px`
        found[key] = (found[key] ?? 0) + 1
      }
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([k, v]) => [k, v.count])))
  })
})
