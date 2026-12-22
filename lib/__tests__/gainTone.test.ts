import { describe, it, expect } from 'vitest'
import { gainTone } from '../gainTone'

describe('gainTone (#833)', () => {
  it('is neutral exactly when the percentage prints as 0.00%', () => {
    for (const pct of [0, -0, 0.001, -0.001]) {
      expect(gainTone(pct)).toEqual({ color: 'var(--c-muted)', background: 'var(--c-card-2)' })
    }
    expect(gainTone(-0.01).color).toBe('var(--c-neg)')
    expect(gainTone(0.01).color).toBe('var(--c-pos)')
  })
})
