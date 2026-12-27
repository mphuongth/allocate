'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { WifiOff } from 'lucide-react'
import { useLocale } from 'next-intl'

const RECONNECTED_MS = 3000

// navigator.onLine is browser state this component doesn't own, which is exactly
// what useSyncExternalStore is for. Seeding it with setIsOnline(navigator.onLine)
// inside an effect was the set-state-in-effect shape (#537) — and it also meant
// the first paint always claimed "online", so a page loaded while offline showed
// nothing until an effect corrected it a frame later.
function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

const getSnapshot = () => navigator.onLine
// There is no navigator during SSR. "Online" matches what the markup assumed
// before, so hydration sees the same empty banner it always did.
const getServerSnapshot = () => true

export default function OfflineBanner() {
  const isVi = useLocale() === 'vi'
  const isOnline = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const [showReconnected, setShowReconnected] = useState(false)
  const [wasOffline, setWasOffline] = useState(false)

  // The reconnected notice depends on a *transition*, which a snapshot can't
  // express — so the previous value is tracked in state and compared during
  // render (React's documented way to adjust state when an input changes).
  const [prevOnline, setPrevOnline] = useState(isOnline)
  if (prevOnline !== isOnline) {
    setPrevOnline(isOnline)
    if (!isOnline) setWasOffline(true)
    // Only announce a reconnection that actually followed a drop.
    else if (wasOffline) setShowReconnected(true)
  }

  useEffect(() => {
    if (!showReconnected) return
    const t = setTimeout(() => setShowReconnected(false), RECONNECTED_MS)
    return () => clearTimeout(t)
  }, [showReconnected])

  if (isOnline && !showReconnected) return null

  return (
    <div
      role="status"
      aria-live="polite"
      // In the page's flow on a phone: at the bottom it covered the tab bar for as
      // long as the phone was offline (#945).
      className={`shrink-0 md:fixed md:bottom-0 md:inset-x-0 md:z-50 px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium transition-colors ${
        isOnline ? 'bg-[var(--c-pos-fill)] text-white' : 'bg-[var(--c-btn-primary)] text-white'
      }`}
    >
      {isOnline ? (
        <span>{isVi ? 'Đã có mạng trở lại' : 'Back online'}</span>
      ) : (
        <>
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isVi ? 'Bạn đang ngoại tuyến — đang xem dữ liệu đã lưu' : 'You’re offline — viewing cached data'}</span>
        </>
      )}
    </div>
  )
}
