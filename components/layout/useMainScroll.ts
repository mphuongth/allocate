'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'

/** How long a page may still be loading before its old position is given up on. */
const RESTORE_MS = 3000

/**
 * The scroll position of <main>, one per route. <main> outlives the page inside it,
 * so without this a new screen opened as far down as the last one was. A screen now
 * opens at its top; only Back and Forward return to where it was left. Dialogs do
 * not change the route, so they leave the position alone.
 */
export function useMainScroll(pathname: string) {
  const ref = useRef<HTMLElement>(null)
  const positions = useRef(new Map<string, number>())
  const shown = useRef(pathname)
  const returning = useRef(false)

  useEffect(() => {
    // Not every popstate changes the page: a dialog closed with Back does not.
    const onPop = () => { returning.current = window.location.pathname !== shown.current }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useLayoutEffect(() => {
    const main = ref.current
    if (!main) return
    const moved = shown.current !== pathname
    shown.current = pathname
    let stop = () => {}
    if (moved) {
      const target = returning.current ? positions.current.get(pathname) ?? 0 : 0
      returning.current = false
      main.scrollTop = target
      // The page may still be a short skeleton: try again as it grows, until it
      // fits, the user scrolls, or it has taken too long.
      if (target > 0 && main.scrollTop < target) {
        const timer = setInterval(() => {
          main.scrollTop = target
          if (main.scrollTop >= target - 1) stop()
        }, 100)
        const giveUp = setTimeout(() => stop(), RESTORE_MS)
        const events = ['touchstart', 'wheel', 'keydown'] as const
        const byUser = () => stop()
        events.forEach((e) => main.addEventListener(e, byUser, { passive: true }))
        stop = () => {
          clearInterval(timer)
          clearTimeout(giveUp)
          events.forEach((e) => main.removeEventListener(e, byUser))
        }
      }
    }
    const onScroll = () => { positions.current.set(pathname, main.scrollTop) }
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => { stop(); main.removeEventListener('scroll', onScroll) }
  }, [pathname])

  return ref
}
