import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'

// jsdom has no safe area, so this pins the source: a sheet added without the fill
// shows the tab labels under it again. The real proof is an iPhone Home Screen app.
const read = (file: string) => readFileSync(file, 'utf8')
const count = (text: string, part: RegExp) => (text.match(part) ?? []).length

describe('bottom sheets on an iPhone', () => {
  it('all paint past their own bottom edge, over the tab bar', () => {
    const sheets = ['app', 'components']
      .flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f}`))
      .filter((f) => f.endsWith('.tsx') && !f.includes('__tests__') && read(f).includes("'slide-up 220ms"))
    expect(sheets.length).toBeGreaterThan(10)
    expect(sheets.filter((f) => count(read(f), /boxShadow:[^\n]*SHEET_FILL|: `[^`\n]*\$\{SHEET_FILL\}[^`\n]*`/g) < count(read(f), /'slide-up 220ms/g))).toEqual([])
  })

  it.each(['GoalRecurringSaving', 'InsuranceDetailSheet', 'TransactionHistorySheet'])('%s does too', (name) => {
    expect(read(`app/assets/components/${name}.tsx`)).toMatch(/boxShadow:.*_FILL/)
  })
})
