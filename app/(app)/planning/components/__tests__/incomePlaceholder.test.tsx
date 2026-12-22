import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SalarySheet } from '../planningSheets'

let locale = 'vi'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => locale }))

describe('income field — example amount (#834)', () => {
  it('follows the language', () => {
    for (const [l, text] of [['vi', 'VD: 45.000.000'], ['en', 'e.g. 45.000.000']]) {
      locale = l
      const { unmount } = render(
        <SalarySheet open onClose={() => {}} plan={null} month={5} year={2026}
          onPlanCreated={() => {}} onIncomeSaved={() => {}} onToast={() => {}} />,
      )
      expect(screen.getByPlaceholderText(text)).toBeInTheDocument()
      unmount()
    }
  })
})
