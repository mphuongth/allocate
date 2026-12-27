import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { LandingLangToggle } from '@/features/landing/LandingLangToggle'

const SECTIONS = {
  privacy: ['Stored', 'Use', 'Services', 'Browser', 'Delete'],
  terms: ['Advice', 'Prices', 'Money', 'Account'],
} as const

type LegalPageName = keyof typeof SECTIONS

export async function legalMetadata(page: LegalPageName): Promise<Metadata> {
  const t = await getTranslations('legal')
  // The site-wide metadata names `/` as the canonical page of everything.
  return { title: t(`${page}Title`), description: t(`${page}Intro`), alternates: { canonical: `/${page}` } }
}

/** The privacy policy or the terms: short public text, readable signed out. */
export async function LegalPage({ page }: { page: LegalPageName }) {
  const t = await getTranslations('legal')
  const other = page === 'privacy' ? 'terms' : 'privacy'

  return (
    <div style={{ minHeight: '100vh', background: 'var(--c-canvas)', color: 'var(--c-ink)' }}>
      <header style={{ background: 'var(--c-btn-primary)' }}>
        <div style={{ maxWidth: 720, margin: '0 auto', padding: '12px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Link href="/" style={{ padding: '6px 0', fontSize: 18, fontWeight: 700, color: '#fff', textDecoration: 'none' }}>Cairn</Link>
          <LandingLangToggle />
        </div>
      </header>
      <main style={{ maxWidth: 720, margin: '0 auto', padding: '32px 20px 56px', fontSize: 16, lineHeight: 1.65 }}>
        <h1 style={{ margin: '0 0 12px', fontSize: 28, fontWeight: 700, lineHeight: 1.25 }}>{t(`${page}Title`)}</h1>
        <p style={{ margin: 0 }}>{t(`${page}Intro`)}</p>
        {SECTIONS[page].map((section) => (
          <section key={section} style={{ marginTop: 28 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 600 }}>{t(`${page}${section}Title`)}</h2>
            <p style={{ margin: 0 }}>{t(`${page}${section}Body`)}</p>
          </section>
        ))}
        <p style={{ margin: '36px 0 0', paddingTop: 20, borderTop: '1px solid var(--c-line)' }}>
          <Link href={`/${other}`} style={{ color: 'var(--c-navy)', fontWeight: 600 }}>{t(`${other}Title`)}</Link>
        </p>
      </main>
    </div>
  )
}
