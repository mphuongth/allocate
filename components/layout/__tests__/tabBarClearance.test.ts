import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// The tab bar is ~62px and its "+" stands 12px above it, so a page needs
// more than 74px under its last line, plus whatever lifts the bar on an iPhone.
// It had 80px, and the "+" sat on "NAV cập nhật … trước". jsdom has no layout, so
// this pins the numbers.
const NEEDED = 62 + 12

describe('room under a page for the mobile tab bar', () => {
  it.each([
    ['components/layout/AuthenticatedLayout.tsx', /pb-\[calc\((\d+)px\+var\(--tab-lift\)\)\]/],
    ['app/assets/components/GoalDetailSheet.tsx', /padding: '12px 16px calc\((\d+)px \+ var\(--tab-lift\)\)'/],
  ])('%s clears the whole "+" button', (file, padding) => {
    const px = Number(readFileSync(file, 'utf8').match(padding)?.[1])
    expect(px).toBeGreaterThanOrEqual(NEEDED + 16)
  })
})
