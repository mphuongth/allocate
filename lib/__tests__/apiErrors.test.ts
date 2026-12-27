import { describe, it, expect } from 'vitest'
import { apiErrorText } from '../apiErrors'

describe('apiErrorText', () => {
  it('says a refused future date in the language of the screen', () => {
    for (const what of ['Investment', 'Withdrawal', 'Contribution', 'The merge']) {
      const error = `${what} date cannot be in the future.`
      expect(apiErrorText(error, true)).toBe('Ngày giao dịch không được ở tương lai.')
      expect(apiErrorText(error, false)).toBe(error)
    }
  })

  it('leaves everything else alone', () => {
    expect(apiErrorText('Something else', true)).toBe('Something else')
    expect(apiErrorText(undefined, true)).toBeUndefined()
  })
})
