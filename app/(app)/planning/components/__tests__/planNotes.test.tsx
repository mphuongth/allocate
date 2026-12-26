import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FixedSplitNote } from '../planNotes'

it('splits the fixed total into living costs and debt, which add up to it', () => {
  render(<FixedSplitNote living={28_400_000} debt={7_465_512} isVI />)
  expect(screen.getByTestId('fixed-split')).toHaveTextContent(/^Gồm sinh hoạt 28\.400\.000\s₫ \+ trả nợ 7\.465\.512\s₫$/)
})
