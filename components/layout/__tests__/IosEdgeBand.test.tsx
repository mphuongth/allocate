import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from '@testing-library/react'
import IosEdgeBand from '../IosEdgeBand'

// iPadOS 26 draws a "glass" blur over the status bar and ~40pt below it in a
// Home Screen web app — reported here as the page title ("TỔNG QUAN") reading
// smeared while everything under it was sharp. WebKit skips the glass when the
// element 4px below the middle of the top edge is position:fixed/sticky, spans
// ≥ 90% of the viewport, is taller than 10px and has a plain background colour
// (it then fills the edge with that colour). The app had none: its headers are
// in-flow, and with the sidebar open they span ~73% of an iPad in portrait.
//
// The band is that element. It paints nothing (background-clip: text with no
// text), never takes a tap, and exists only in standalone display mode. The
// browser has no layout or display-mode in jsdom, so this pins the markup and
// the stylesheet rule; the real proof is a Home Screen app on an iPad.
const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')

describe('IosEdgeBand', () => {
  it('renders one hidden-from-assistive-tech band', () => {
    const { container } = render(<IosEdgeBand />)
    const band = container.querySelector('.ios-edge-band')
    expect(band).not.toBeNull()
    expect(band).toHaveAttribute('aria-hidden', 'true')
  })

  it('is shown only in standalone mode, with the shape WebKit looks for', () => {
    expect(css).toMatch(/\.ios-edge-band\s*\{\s*display:\s*none;?\s*\}/)
    const rule = css.match(/@media \(display-mode: standalone\)\s*\{\s*\.ios-edge-band\s*\{([^}]*)\}/)
    expect(rule).not.toBeNull()
    const body = rule![1]
    expect(body).toMatch(/position:\s*fixed/)
    expect(body).toMatch(/top:\s*0/)
    expect(body).toMatch(/left:\s*0/)
    expect(body).toMatch(/right:\s*0/)
    const height = Number(body.match(/height:\s*(\d+)px/)?.[1])
    expect(height).toBeGreaterThan(10)
    expect(body).toMatch(/background-color:\s*var\(--c-canvas\)/)
    expect(body).toMatch(/background-clip:\s*text/)
    expect(body).toMatch(/pointer-events:\s*none/)
    expect(body).not.toMatch(/backdrop-filter/)
  })
})

// The header used --c-canvas (#0a0a0a in dark mode) while the app shell under it
// used Tailwind's gray-950 (#030712, a navy black), so in dark mode the header
// read as a lighter grey strip over a bluer page. The shell now uses the canvas
// token in both themes.
describe('app shell background', () => {
  it('uses the canvas token in dark mode too, not gray-950', () => {
    for (const f of ['components/layout/AuthenticatedLayout.tsx', 'app/layout.tsx']) {
      expect(readFileSync(join(process.cwd(), f), 'utf8')).not.toMatch(/dark:bg-gray-950/)
    }
  })
})
