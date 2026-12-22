import { describe, it, expect } from 'vitest'
import { useRef } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import viMessages from '../../../messages/vi.json'
import { TermHints } from '../TermHint'
import { useDialogA11y } from '../useDialogA11y'

function Sheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogA11y(ref, true, onClose)
  return <div ref={ref} role="dialog"><TermHints terms={['dca', 'nav', 'ccq']} /></div>
}

describe('TermHint', () => {
  it('explain-dca-nav-ccq', async () => {
    const user = userEvent.setup()
    let closed = 0
    render(
      <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
        <Sheet onClose={() => { closed++ }} />
      </NextIntlClientProvider>,
    )
    const cases = [
      ['DCA', /đầu tư một số tiền bằng nhau vào mỗi kỳ/],
      ['NAV', /giá của một chứng chỉ quỹ/],
      ['CCQ', /đơn vị bạn sở hữu/],
    ] as const
    for (const [term, meaning] of cases) {
      const word = screen.getByRole('button', { name: `${term}, xem giải thích` })
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

      // Mouse, and a press elsewhere to close.
      await user.click(word)
      expect(screen.getByRole('tooltip')).toHaveTextContent(meaning)
      expect(word).toHaveAccessibleDescription(meaning)
      await user.click(document.body)
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

      // Touch, and a second tap to close.
      await user.pointer({ keys: '[TouchA]', target: word })
      expect(screen.getByRole('tooltip')).toHaveTextContent(meaning)
      await user.pointer({ keys: '[TouchA]', target: word })
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

      // Keyboard. Escape closes the explanation and leaves the sheet open.
      for (const key of ['{Enter}', ' ']) {
        word.focus()
        await user.keyboard(key)
        expect(screen.getByRole('tooltip')).toHaveTextContent(meaning)
        await user.keyboard('{Escape}')
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
        expect(word).toHaveFocus()
      }
    }
    expect(closed).toBe(0)
  })
})
