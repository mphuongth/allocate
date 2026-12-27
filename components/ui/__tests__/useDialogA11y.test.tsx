import { useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useDialogA11y } from '../useDialogA11y'

function Dialog({ autoFocus, onClose }: { autoFocus: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogA11y(ref, true, onClose)
  return (
    <div role="dialog" ref={ref}>
      <button>Close</button>
      <input aria-label="Name" autoFocus={autoFocus} />
    </div>
  )
}

function Page({ autoFocus }: { autoFocus: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>New goal</button>
      {open && <Dialog autoFocus={autoFocus} onClose={() => setOpen(false)} />}
    </>
  )
}

describe('useDialogA11y — focus goes back to what opened the dialog', () => {
  it.each([
    ['focus starts on the first control', false, () => screen.getByText('Close')],
    ['a field takes focus itself on open', true, () => screen.getByLabelText('Name')],
  ])('%s', (_, autoFocus, first) => {
    render(<Page autoFocus={autoFocus} />)
    const opener = screen.getByText('New goal')
    opener.focus()
    fireEvent.click(opener)
    expect(first()).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })
})
