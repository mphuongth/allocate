'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { clearAppCaches } from '@/lib/clientCache'
import { cancelSelfSignOut, markSelfSignOut } from '@/lib/sessionExpiry'

const LINK = 'inline-flex items-center min-h-[36px] md:min-h-0 font-semibold underline underline-offset-2 disabled:opacity-60'

/** Shown only to the sample account (NEXT_PUBLIC_DEMO_EMAIL): what this is, and the two ways out. */
export default function DemoBanner({ email }: { email: string }) {
  const t = useTranslations('nav')
  const tSettings = useTranslations('settings')
  const router = useRouter()
  const [leaving, setLeaving] = useState(false)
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

  return (
    <aside aria-label={t('demoLabel')} data-testid="demo-banner"
      className="shrink-0 px-4 pt-1.5 md:py-1.5 flex flex-wrap items-center justify-center gap-x-4 text-[11.5px] md:text-xs leading-snug"
      style={{ background: 'var(--c-navy-tint)', color: 'var(--c-navy)', borderBottom: '1px solid var(--c-line)' }}>
      <span>{t('demoText')}</span>
      <span className="flex flex-wrap gap-x-4">
        <button type="button" className={LINK} disabled={leaving} onClick={() => leaveTo('/auth/signup')}>{t('demoSignup')}</button>
        <button type="button" className={LINK} disabled={leaving} onClick={() => leaveTo('/')}>{t('demoBack')}</button>
      </span>
    </aside>
  )
}
