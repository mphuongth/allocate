'use client'

import { useEffect, useState } from 'react'

/** Browser chrome sliding away also changes the height; a keyboard takes far more. */
const KEYBOARD_MIN_HEIGHT = 120

/**
 * The part of the screen left above an open on-screen keyboard, or null while
 * there is none. Phones draw the keyboard OVER a fixed element instead of
 * shrinking it, so a bottom sheet's footer ends up underneath (#908).
 */
export function useKeyboardViewport(active: boolean): { top: number; height: number } | null {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return
    const measure = () => {
      // Zoomed in, the visual viewport is small without any keyboard.
      const open = vv.scale === 1 && window.innerHeight - vv.height > KEYBOARD_MIN_HEIGHT
      setArea(open ? { top: vv.offsetTop, height: vv.height } : null)
    }
    vv.addEventListener('resize', measure)
    vv.addEventListener('scroll', measure)
    return () => {
      vv.removeEventListener('resize', measure)
      vv.removeEventListener('scroll', measure)
      setArea(null)
    }
  }, [active])
  return area
}
