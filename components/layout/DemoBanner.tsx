'use client'

import { useState, useSyncExternalStore } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { clearAppCaches } from '@/lib/clientCache'
import { cancelSelfSignOut, markSelfSignOut } from '@/lib/sessionExpiry'

const LINK = 'inline-flex items-center min-h-[36px] md:min-h-0 font-semibold underline underline-offset-2 disabled:opacity-60'

const SEEN = 'cairn-demo-seen'
let seenBefore: boolean | null = null
/** Whether an earlier visit showed the banner in full. Asked once per page load. */
function readSeen(): boolean {
  if (seenBefore === null) {
    try {
      seenBefore = localStorage.getItem(SEEN) === '1'
      localStorage.setItem(SEEN, '1')
    } catch { seenBefore = false }
  }
  return seenBefore
}
const never = () => () => {}

/** Shown only to the sample account (NEXT_PUBLIC_DEMO_EMAIL): what this is, and the two ways out.
 * In full the first time; on a phone one line after that, never gone. */
export default function DemoBanner({ email }: { email: string }) {
  const t = useTranslations('nav')
  const tSettings = useTranslations('settings')
  const router = useRouter()
  const [leaving, setLeaving] = useState(false)
  const path = usePathname()
  const [firstPath] = useState(path)
  const seen = useSyncExternalStore(never, readSeen, () => false)
  const [open, setOpen] = useState<boolean | null>(null)
  const full = open ?? (!seen && path === firstPath)
  if (!process.env.NEXT_PUBLIC_DEMO_EMAIL || email !== process.env.NEXT_PUBLIC_DEMO_EMAIL) return null

  // Both ways out end the sample session and drop what it cached, so a new
  // account starts with nothing from it. 'local': other visitors stay in.
  async function leaveTo(path: string) {
    setLeaving(true)
    markSelfSignOut()
    const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) {
      cancelSelfSignOut()
      toast.error(tSettings('signOutFailed'))
      setLeaving(false)
      return
    }
    await clearAppCaches()
    router.push(path)
  }

  const both = (key: 'demoSignup' | 'demoBack') => (
    <><span className="md:hidden">{t(`${key}Short`)}</span><span className="hidden md:inline">{t(key)}</span></>
  )

  return (
    <aside aria-label={t('demoLabel')} data-testid="demo-banner"
      className="shrink-0 px-4 md:py-1.5 flex flex-wrap items-center justify-center gap-x-4 text-[11.5px] md:text-xs leading-snug"
      style={{ background: 'var(--c-navy-tint)', color: 'var(--c-navy)', borderBottom: '1px solid var(--c-line)' }}>
      <span className={`${full ? 'hidden' : 'flex'} md:hidden w-full items-center justify-between`}>
        <strong className="font-semibold">{t('demoShort')}</strong>
        <button type="button" className={`${LINK} hit-44`} aria-expanded={false} onClick={() => setOpen(true)}>{t('demoMore')}</button>
      </span>
      <span className={`${full ? 'pt-1.5' : 'hidden'} md:inline md:pt-0`}><span className="md:hidden">{t('demoTextShort')}</span><span className="hidden md:inline">{t('demoText')}</span></span>
      <span className={`${full ? 'flex' : 'hidden'} md:flex flex-wrap gap-x-4 whitespace-nowrap`}>
        <button type="button" className={LINK} disabled={leaving} aria-label={t('demoSignup')} onClick={() => leaveTo('/auth/signup')}>{both('demoSignup')}</button>
        <button type="button" className={LINK} disabled={leaving} aria-label={t('demoBack')} onClick={() => leaveTo('/')}>{both('demoBack')}</button>
        <button type="button" className={`${LINK} md:hidden`} onClick={() => setOpen(false)}>{t('demoLess')}</button>
      </span>
    </aside>
  )
}
