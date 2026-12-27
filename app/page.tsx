import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getTranslations } from 'next-intl/server'
import { ScrollRevealInit } from '@/components/layout/ScrollRevealInit'
import { LandingLangToggle } from '@/features/landing/LandingLangToggle'
import { LandingAppMockup } from '@/features/landing/LandingAppMockup'
import { LandingPhoneMockup } from '@/features/landing/LandingPhoneMockup'
import { LandingPlanMockup } from '@/features/landing/LandingPlanMockup'
import { LandingProductTour } from '@/features/landing/LandingProductTour'
import { samplePrices } from '@/lib/priceSource'
import { NAVY, NAVY_TINT, LINE, CANVAS, POS, POS_TINT, MUTED, INK, INK_2 } from '@/features/landing/landingSample'

function CairnLogo({ width = 26, height = 22 }: { width?: number; height?: number }) {
  return (
    <svg width={width} height={height} viewBox="110 180 283 240" xmlns="http://www.w3.org/2000/svg">
      <rect x="111.872" y="359.936" width="280.064" height="57.856" rx="24.3" fill="#3B5A82"/>
      <rect x="152.064" y="293.888" width="220.16" height="50.176" rx="21.07" fill="#163A61"/>
      <rect x="163.84" y="233.984" width="167.936" height="44.032" rx="18.49" fill="#10B981"/>
      <rect x="208.128" y="181.76" width="103.936" height="35.84" rx="15.05" fill="#F8FAFC"/>
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12l5 5L20 7"/>
    </svg>
  )
}

const LANDING_RESPONSIVE_CSS = `
/* Horizontal overflow guard — use overflow-x:clip instead of hidden so
   the sticky <nav> still pins. overflow:hidden creates a scroll container
   which can make position:sticky stop working in iOS Safari and some
   Chrome configurations. clip clips without creating a scroll context. */
html, body { overflow-x: clip; }

/* A section reached from the nav stops below the sticky bar. */
.lp-root section[id] { scroll-margin-top: 58px; }

.lp-text-link {
  display: inline-flex; align-items: center; gap: 5px; min-height: 40px; padding: 0 4px;
  font-size: 13.5px; font-weight: 500; color: rgba(255,255,255,0.82);
  text-decoration: underline; text-decoration-color: rgba(255,255,255,0.35); text-underline-offset: 4px;
}
.lp-text-link:hover { color: #fff; }

/* What a tour picture covers once it is there: the box is never blank meanwhile. */
.lp-tour-frame picture {
  display: block; aspect-ratio: 1440 / 900;
  background: linear-gradient(100deg, #f0eee7 40%, #f7f6f2 50%, #f0eee7 60%) 0 0 / 300% 100%;
  animation: lp-loading 1.4s linear 20;
}
@keyframes lp-loading { from { background-position: 100% 0; } to { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .lp-tour-frame picture { animation: none; } }

/* ── One line each, whatever the language ───────────────────────────────── */
.lp-nav-links > a, .lp-nav-login, .lp-nav-signup { white-space: nowrap; }

/* ── Responsive: tablet ─────────────────────────────────────────────────── */
@media (max-width: 960px) {
  .lp-nav-inner,
  .lp-hero-inner,
  .lp-tour-inner,
  .lp-features-grid,
  .lp-steps,
  .lp-spotlight-inner,
  .lp-cta-inner,
  .lp-footer-inner { padding-left: 32px !important; padding-right: 32px !important; }

  .lp-nav-links { gap: 14px !important; }
  .lp-nav-links > a { font-size: 12.5px !important; }

  .lp-hero-inner {
    grid-template-columns: minmax(0, 1fr) !important;
    gap: 40px !important;
    padding-top: 56px !important;
    align-items: stretch !important;
  }
  .lp-hero-copy { padding-bottom: 0 !important; text-align: left !important; min-width: 0 !important; }
  .lp-hero-h1 { font-size: 48px !important; }
  .lp-mockup-wrap { justify-content: center !important; min-width: 0 !important; }
  .lp-mockup { width: 100% !important; max-width: 560px !important; flex-shrink: 1 !important; }

  .lp-features-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
  .lp-steps { grid-template-columns: minmax(0, 1fr) !important; gap: 40px !important; }
  .lp-step { padding: 0 !important; border-right: none !important; border-bottom: 1px solid #e3e1d9 !important; padding-bottom: 32px !important; }
  .lp-step:last-child { border-bottom: none !important; padding-bottom: 0 !important; }

  .lp-spotlight-inner { grid-template-columns: minmax(0, 1fr) !important; gap: 48px !important; }
  .lp-spotlight-copy { max-width: none !important; }
}

@media (max-width: 860px) {
  .lp-nav-inner { padding: 0 20px !important; }
  .lp-nav-links { gap: 11px !important; }
  .lp-nav-login, .lp-nav-signup { padding: 7px 11px !important; }
}

@media (max-width: 760px) {
  /* Nav — the section links take a slim row of their own under brand + lang + login */
  .lp-nav-inner { height: auto !important; flex-wrap: wrap !important; padding: 9px 18px 0 !important; }
  .lp-nav-links {
    order: 3 !important; width: 100% !important; gap: 4px !important;
    justify-content: space-between !important; overflow-x: auto !important; scrollbar-width: none;
  }
  .lp-nav-links::-webkit-scrollbar { display: none; }
  .lp-nav-links > a { padding: 10px 0 !important; font-size: 12px !important; white-space: nowrap !important; }
  .lp-root section[id] { scroll-margin-top: 82px; }
}

/* ── Responsive: phone ──────────────────────────────────────────────────── */
@media (max-width: 640px) {
  .lp-nav-actions { gap: 6px !important; flex-shrink: 0 !important; }
  /* Both auth buttons get the smaller mobile padding so Vietnamese labels
     (Đăng nhập / Đăng ký) fit cleanly next to the language toggle. */
  .lp-nav-login,
  .lp-nav-signup {
    padding: 6px 10px !important;
    font-size: 12px !important;
    white-space: nowrap !important;
  }
  .lp-logo { flex-shrink: 0 !important; }
  .lp-logo-wordmark { font-size: 17px !important; }

  /* Hero — denser, full-width */
  .lp-hero { padding-top: 0 !important; }
  .lp-hero-inner {
    grid-template-columns: 1fr !important;
    gap: 32px !important;
    padding: 40px 20px 0 !important;
  }
  .lp-eyebrow { font-size: 11px !important; margin-bottom: 16px !important; }
  .lp-hero-h1 {
    font-size: 36px !important;
    letter-spacing: -0.035em !important;
    line-height: 1.08 !important;
    margin-bottom: 16px !important;
  }
  .lp-hero-sub {
    font-size: 15px !important;
    line-height: 1.55 !important;
    margin-bottom: 26px !important;
    max-width: none !important;
  }
  .lp-hero-ctas { gap: 8px !important; flex-wrap: wrap !important; }
  .lp-hero-ctas > a:not(.lp-text-link) { min-height: 44px !important; }
  .lp-hero-ctas > .lp-text-link { flex-basis: 100% !important; }
  .lp-hero-ctas > a { flex: 1 !important; justify-content: center !important; min-width: 140px !important; }

  /* Mockup — the phone layout, at sizes that can be read without zooming (#910) */
  .lp-mockup-wrap { width: 100% !important; }
  .lp-mockup { display: none !important; }
  .lp-phone-mockup { display: block !important; }

  /* Product tour — tabs stay on one scrollable row rather than wrapping to two,
     which would push the screenshot below the fold on a phone. */
  .lp-tour-inner { padding: 0 20px !important; }
  .lp-tour-tabs {
    flex-wrap: nowrap !important;
    overflow-x: auto !important;
    justify-content: flex-start !important;
    margin-bottom: 20px !important;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    scroll-behavior: smooth;
    --l: 0px; --r: 0px;
    -webkit-mask-image: linear-gradient(to right, transparent, #000 var(--l), #000 calc(100% - var(--r)), transparent);
    mask-image: linear-gradient(to right, transparent, #000 var(--l), #000 calc(100% - var(--r)), transparent);
  }
  .lp-tour-tabs[data-more~="left"] { --l: 36px; }
  .lp-tour-tabs[data-more~="right"] { --r: 36px; }
  .lp-tour-tabs::-webkit-scrollbar { display: none; }
  .lp-tour-tab { padding: 7px 12px !important; min-height: 44px; flex-shrink: 0; font-size: 12.5px !important; }
  .lp-tour-caption { font-size: 13.5px !important; margin-top: 18px !important; }

  /* Below this width the <picture> in LandingProductTour swaps to the app's real mobile
     capture (the breakpoints are kept in sync — see MOBILE_BP there). A desktop browser
     chrome bar wrapped around a phone screenshot reads as a mistake, so it goes; the
     frame becomes a plain rounded card sized to the portrait shot. */
  .lp-tour-chrome { display: none !important; }
  .lp-tour-frame {
    border-radius: 14px !important;
    max-width: 320px !important;
    margin: 0 auto !important;
  }
  .lp-tour-shot, .lp-tour-frame picture { aspect-ratio: 390 / 844 !important; }

  /* Section headers */
  .lp-tour,
  .lp-features,
  .lp-how,
  .lp-spotlight { padding: 64px 0 !important; }
  .lp-section-h2 { font-size: 30px !important; letter-spacing: -0.035em !important; }
  .lp-section-lead { font-size: 14.5px !important; }
  .lp-section-header { margin-bottom: 36px !important; }

  /* Features — single column */
  .lp-features-grid {
    grid-template-columns: 1fr !important;
    gap: 12px !important;
    padding: 0 20px !important;
  }
  .lp-feat { padding: 22px 20px !important; }
  .lp-feat-title { font-size: 14.5px !important; }
  .lp-feat-body { font-size: 13px !important; }

  /* How — single column already from tablet */
  .lp-steps { padding: 0 20px !important; gap: 28px !important; }
  .lp-step-num { font-size: 40px !important; margin-bottom: 12px !important; }
  .lp-step-title { font-size: 16px !important; }
  .lp-step-body { font-size: 13.5px !important; }

  /* Spotlight — stack */
  .lp-spotlight-inner { padding: 0 20px !important; gap: 36px !important; }
  .lp-spotlight-copy p { font-size: 14px !important; margin-bottom: 22px !important; }

  /* CTA */
  .lp-cta { padding: 72px 0 !important; }
  .lp-cta-inner { padding: 0 20px !important; }
  .lp-cta-h2 { font-size: 32px !important; letter-spacing: -0.035em !important; }
  .lp-cta-sub { font-size: 14.5px !important; margin-bottom: 28px !important; }
  .lp-cta-btns { flex-direction: column !important; gap: 8px !important; }
  .lp-cta-btns > a { min-height: 44px !important; width: 100% !important; justify-content: center !important; }

  /* Footer */
  .lp-footer { padding: 22px 0 !important; }
  .lp-footer-inner {
    padding: 0 20px !important;
    flex-direction: column !important;
    align-items: flex-start !important;
    gap: 10px !important;
  }
}

/* ── Responsive: nav on narrow phones ───────────────────────────────────────
   In Vietnamese the logo, the toggle and both buttons need 376px at the sizes
   above, and the overflow is clipped rather than scrollable (#901). */
@media (max-width: 400px) {
  .lp-nav-inner { padding: 9px 14px 0 !important; }
  .lp-nav-actions { gap: 4px !important; }
  .lp-nav-login,
  .lp-nav-signup { padding: 6px 8px !important; }
  .lp-lang-toggle { margin-right: 0 !important; }
  .lp-lang-toggle > button { padding: 5px 8px !important; }
  .lp-logo { gap: 6px !important; }
}

@media (max-width: 340px) {
  .lp-nav-inner { padding: 9px 12px 0 !important; }
  .lp-nav-login,
  .lp-nav-signup { padding: 6px 5px !important; font-size: 11px !important; }
  .lp-lang-toggle > button { padding: 5px 6px !important; }
  .lp-logo-wordmark { font-size: 15px !important; }
  .lp-nav-links > a { font-size: 11px !important; }
}

/* ── Responsive: small phone polish ─────────────────────────────────────── */
@media (max-width: 380px) {
  .lp-hero-h1 { font-size: 32px !important; }
  .lp-section-h2 { font-size: 26px !important; }
  .lp-cta-h2 { font-size: 28px !important; }
}
`

export default async function HomePage() {
  const supabase = await createSupabaseServerClient()
  // An Auth outage throws (lib/supabase-server.ts). On the public front door,
  // not knowing who the visitor is just means showing them the page.
  const user = await supabase.auth.getUser().then(({ data }) => data.user, () => null)
  if (user) redirect('/dashboard')

  const t = await getTranslations('landing')
  const tLegal = await getTranslations('legal')

  const features = [
    {
      iconBg: NAVY_TINT,
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={NAVY} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="#0F2A4A"/></svg>,
      title: t('feat1Title'),
      body: t('feat1Body'),
    },
    {
      iconBg: POS_TINT,
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={POS} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18M8 3v4M16 3v4"/></svg>,
      title: t('feat2Title'),
      body: t('feat2Body'),
    },
    {
      iconBg: '#ebf0f7',
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2f5f9e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 16v-5M12 16V9M16 16v-3"/></svg>,
      title: t('feat3Title'),
      body: t(samplePrices() ? 'feat3BodySample' : 'feat3Body'),
    },
    {
      iconBg: '#f7f1df',
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#786618" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8M14 7h7v7"/></svg>,
      title: t('feat4Title'),
      body: t('feat4Body'),
    },
    {
      iconBg: '#f1eef7',
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#5d4391" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V6z"/></svg>,
      title: t('feat5Title'),
      body: t('feat5Body'),
    },
    {
      iconBg: '#f0eee7',
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={INK_2} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v12M7 11l5 5 5-5M5 20h14"/></svg>,
      title: t('feat6Title'),
      body: t('feat6Body'),
    },
  ]

  const steps = [
    { num: t('step1Num'), title: t('step1Title'), body: t('step1Body') },
    { num: t('step2Num'), title: t('step2Title'), body: t('step2Body') },
    { num: t('step3Num'), title: t('step3Title'), body: t('step3Body') },
  ]

  const checks = [t('check1'), t('check2'), t('check3'), t('check4')]

  return (
    <>
      <ScrollRevealInit />
      <div className="lp-root" style={{ fontFamily: "'Be Vietnam Pro', -apple-system, sans-serif", background: CANVAS }}>
        <style dangerouslySetInnerHTML={{ __html: LANDING_RESPONSIVE_CSS }} />

        {/* ── Nav ───────────────────────────────────────────────────────────── */}
        <nav className="lp-nav" style={{ position: 'sticky', top: 0, zIndex: 200, background: NAVY, borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <div className="lp-nav-inner" style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px', height: 58, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Link href="/" className="lp-logo" style={{ display: 'flex', alignItems: 'center', gap: 9, textDecoration: 'none' }}>
              <CairnLogo width={26} height={22} />
              <span className="lp-logo-wordmark" style={{ fontSize: 19, fontWeight: 700, color: '#fff', letterSpacing: '-0.03em' }}>Cairn</span>
            </Link>
            <div className="lp-nav-links" style={{ display: 'flex', gap: 28 }}>
              {[['#tour', t('navTour')], ['#features', t('navFeatures')], ['#how', t('navHow')], ['#plan', t('navPlan')]].map(([href, label]) => (
                <a key={href} href={href} style={{ fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.75)', textDecoration: 'none' }}
                  className="hover:!text-white transition-colors duration-150">{label}</a>
              ))}
            </div>
            <div className="lp-nav-actions" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <LandingLangToggle />
              <Link href="/auth/login"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.09)', color: 'rgba(255,255,255,0.82)', fontSize: 13, fontWeight: 500, padding: '7px 16px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.14)', textDecoration: 'none' }}
                className="lp-nav-login hit-44 hover:!bg-white/[0.15] transition-colors duration-150">
                {t('loginLink')}
              </Link>
              <Link href="/auth/signup"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', color: NAVY, fontSize: 13, fontWeight: 600, padding: '7px 16px', borderRadius: 10, border: 'none', textDecoration: 'none' }}
                className="lp-nav-signup hit-44 hover:opacity-90 transition-opacity duration-150">
                {t('signupLink')}
              </Link>
            </div>
          </div>
        </nav>

        {/* ── Hero ──────────────────────────────────────────────────────────── */}
        <section className="lp-hero" style={{ background: NAVY, backgroundImage: 'radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px)', backgroundSize: '28px 28px', paddingTop: 88, overflow: 'hidden' }}>
          <div className="lp-hero-inner" style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px', display: 'grid', gridTemplateColumns: '1fr 1fr', alignItems: 'flex-end', gap: 56 }}>
            {/* Copy */}
            <div className="lp-hero-copy" style={{ paddingBottom: 80 }}>
              <div className="lp-eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.75)', marginBottom: 22 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#8fd3b6', display: 'block', flexShrink: 0 }}/>
                {t('eyebrow')}
              </div>
              <h1 className="lp-hero-h1" style={{ margin: '0 0 18px', fontSize: 58, fontWeight: 700, color: '#fff', letterSpacing: '-0.04em', lineHeight: 1.06 }}>
                {t('heroH1')}
              </h1>
              <p className="lp-hero-sub" style={{ margin: '0 0 36px', fontSize: 17, color: 'rgba(255,255,255,0.75)', lineHeight: 1.65, maxWidth: 430 }}>
                {t('heroSub')}
              </p>
              <div className="lp-hero-ctas" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <Link href="/auth/signup"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', color: NAVY, fontSize: 13.5, fontWeight: 600, padding: '9px 16px', borderRadius: 10, border: 'none', textDecoration: 'none', whiteSpace: 'nowrap' }}
                  className="hover:opacity-90 transition-opacity duration-150">
                  {t('heroCta1')}
                </Link>
                {process.env.NEXT_PUBLIC_DEMO_URL && (
                  <a href={process.env.NEXT_PUBLIC_DEMO_URL} data-testid="landing-demo"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.09)', color: '#fff', fontSize: 13.5, fontWeight: 600, padding: '9px 16px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.14)', textDecoration: 'none', whiteSpace: 'nowrap' }}
                    className="hover:!bg-white/[0.15] transition-colors duration-150">
                    {t('demoCta')}
                  </a>
                )}
                <a href="#how" className="lp-text-link">{t('heroCta2')}</a>
              </div>
              <p className="lp-trust" style={{ margin: '18px 0 0', fontSize: 12.5, lineHeight: 1.6, color: 'rgba(255,255,255,0.7)', maxWidth: 430 }}>{t('trustNote')}</p>
            </div>

            {/* App mockup — a still of the real Overview screen, built from the same i18n
                keys and money formatter the app itself uses (see LandingAppMockup). */}
            <div className="lp-mockup-wrap" style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end' }}>
              <LandingAppMockup />
              <LandingPhoneMockup />
            </div>
          </div>
        </section>

        {/* ── Product tour ────────────────────────────────────────────────────────
            Real screenshots of the running app, one per screen. Sits directly under the
            hero and keeps the navy backdrop so hero + tour read as one product block —
            and so the light app UI in the captures pops off the page. */}
        <LandingProductTour />

        {/* ── Features ────────────────────────────────────────────────────────── */}
        <section id="features" className="lp-features" style={{ padding: '96px 0', background: CANVAS }}>
          <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px' }}>
            <div className="reveal lp-section-header" style={{ textAlign: 'center', marginBottom: 52 }}>
              <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: NAVY, marginBottom: 10 }}>{t('featuresKicker')}</div>
              <h2 className="lp-section-h2" style={{ fontSize: 40, fontWeight: 700, color: INK, letterSpacing: '-0.038em', lineHeight: 1.1, margin: '0 0 14px' }}>{t('featuresH2')}</h2>
              <p className="lp-section-lead" style={{ fontSize: 16, color: MUTED, lineHeight: 1.65, maxWidth: 500, margin: '0 auto' }}>{t('featuresLead')}</p>
            </div>
          </div>
          <div className="lp-features-grid" style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 18 }}>
            {features.map((f, i) => (
              <div key={i} className={`reveal reveal-delay-${i + 1} lp-feat`}
                style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: '26px 24px', boxShadow: '0 1px 0 rgba(18,43,69,0.04), 0 1px 2px rgba(18,43,69,0.05)', display: 'flex', flexDirection: 'column', gap: 0, transition: 'box-shadow 200ms, transform 200ms' }}
                onMouseEnter={undefined}>
                <div style={{ width: 42, height: 42, borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', background: f.iconBg, marginBottom: 14, flexShrink: 0 }}>
                  {f.icon}
                </div>
                <h3 className="lp-feat-title" style={{ fontSize: 15, fontWeight: 700, color: INK, letterSpacing: '-0.02em', margin: '0 0 7px' }}>{f.title}</h3>
                <p className="lp-feat-body" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6, margin: 0 }}>{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────────────────────────── */}
        <section id="how" className="lp-how" style={{ padding: '96px 0', background: '#fff', borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
          <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px' }}>
            <div className="reveal lp-section-header" style={{ textAlign: 'center', marginBottom: 52 }}>
              <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: NAVY, marginBottom: 10 }}>{t('howKicker')}</div>
              <h2 className="lp-section-h2" style={{ fontSize: 40, fontWeight: 700, color: INK, letterSpacing: '-0.038em', lineHeight: 1.1, margin: '0 0 14px' }}>{t('howH2')}</h2>
              <p className="lp-section-lead" style={{ fontSize: 16, color: MUTED, lineHeight: 1.65, maxWidth: 500, margin: '0 auto' }}>{t('howLead')}</p>
            </div>
          </div>
          <div className="lp-steps" style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {steps.map((s, i) => (
              <div key={i} className={`reveal reveal-delay-${i + 1} lp-step`}
                style={{ padding: '0 48px', borderRight: i < 2 ? `1px solid ${LINE}` : 'none', paddingLeft: i === 0 ? 0 : undefined }}>
                <div className="lp-step-num" style={{ fontSize: 52, fontWeight: 700, letterSpacing: '-0.05em', color: '#86837a', lineHeight: 1, marginBottom: 18 }}>{s.num}</div>
                <h3 className="lp-step-title" style={{ fontSize: 17, fontWeight: 700, color: INK, letterSpacing: '-0.02em', margin: '0 0 9px' }}>{s.title}</h3>
                <p className="lp-step-body" style={{ fontSize: 14, color: MUTED, lineHeight: 1.65, margin: 0 }}>{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Monthly plan spotlight ──────────────────────────────────────────── */}
        <section id="plan" className="lp-spotlight" style={{ padding: '96px 0', background: CANVAS, borderBottom: `1px solid ${LINE}` }}>
          <div className="lp-spotlight-inner" style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 72, alignItems: 'center' }}>
            {/* Copy */}
            <div className="reveal lp-spotlight-copy" style={{ maxWidth: 440 }}>
              <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: NAVY, marginBottom: 10 }}>{t('spotlightKicker')}</div>
              <h2 className="lp-section-h2" style={{ fontSize: 40, fontWeight: 700, color: INK, letterSpacing: '-0.038em', lineHeight: 1.1, margin: '0 0 14px', textAlign: 'left' }}>{t('spotlightH2')}</h2>
              <p style={{ fontSize: 15, color: MUTED, lineHeight: 1.7, margin: '0 0 28px' }}>{t('spotlightBody')}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {checks.map((c, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <div style={{ width: 20, height: 20, borderRadius: 10, background: POS_TINT, color: POS, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1 }}>
                      <CheckIcon />
                    </div>
                    <span style={{ fontSize: 13.5, color: INK_2, lineHeight: 1.5 }}>{c}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Plan mockup — a still of the real Monthly plan screen (see LandingPlanMockup) */}
            <div className="reveal reveal-delay-2">
              <LandingPlanMockup />
            </div>
          </div>
        </section>

        {/* ── CTA ─────────────────────────────────────────────────────────────── */}
        <section className="lp-cta" style={{ background: NAVY, padding: '100px 0', backgroundImage: 'radial-gradient(rgba(255,255,255,0.025) 1px, transparent 1px)', backgroundSize: '28px 28px' }}>
          <div className="lp-cta-inner" style={{ maxWidth: 600, margin: '0 auto', padding: '0 48px', textAlign: 'center' }}>
            <div className="reveal" style={{ display: 'flex', justifyContent: 'center', marginBottom: 28 }}>
              <CairnLogo width={58} height={49} />
            </div>
            <h2 className="reveal lp-cta-h2" style={{ fontSize: 44, fontWeight: 700, color: '#fff', letterSpacing: '-0.04em', lineHeight: 1.1, margin: '0 0 16px' }}>{t('ctaH2')}</h2>
            <p className="reveal reveal-delay-1 lp-cta-sub" style={{ fontSize: 16, color: 'rgba(255,255,255,0.75)', lineHeight: 1.65, margin: '0 0 38px' }}>{t('ctaSub')}</p>
            <div className="reveal reveal-delay-2 lp-cta-btns" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
              <Link href="/auth/signup"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', color: NAVY, fontSize: 13.5, fontWeight: 600, padding: '9px 20px', borderRadius: 10, border: 'none', textDecoration: 'none', whiteSpace: 'nowrap' }}
                className="hover:opacity-90 transition-opacity duration-150">
                {t('ctaCta1')}
              </Link>
              {process.env.NEXT_PUBLIC_DEMO_URL && (
                <a href={process.env.NEXT_PUBLIC_DEMO_URL} data-testid="landing-demo-bottom"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.09)', color: '#fff', fontSize: 13.5, fontWeight: 600, padding: '9px 20px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.14)', textDecoration: 'none', whiteSpace: 'nowrap' }}
                  className="hover:!bg-white/[0.15] transition-colors duration-150">
                  {t('demoCta')}
                </a>
              )}
              {/* Goes to the tour, where the product is on display — never to the login form. */}
              <a href="#tour" className="lp-text-link">{t('ctaCta2')}</a>
            </div>
          </div>
        </section>

        {/* ── Footer ──────────────────────────────────────────────────────────── */}
        <footer className="lp-footer" style={{ background: '#081b30', padding: '28px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <div className="lp-footer-inner" style={{ maxWidth: 1120, margin: '0 auto', padding: '0 48px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="lp-footer-brand" style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span style={{ opacity: 0.45 }}><CairnLogo width={22} height={19} /></span>
              <span className="lp-footer-copy" style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.75)' }}>{t('footerCopy')}</span>
            </div>
            <nav aria-label={tLegal('linksLabel')} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
              <Link href="/privacy" style={{ padding: '6px 0', fontSize: 12.5, color: 'rgba(255,255,255,0.75)' }}>{tLegal('privacyTitle')}</Link>
              <Link href="/terms" style={{ padding: '6px 0', fontSize: 12.5, color: 'rgba(255,255,255,0.75)' }}>{tLegal('termsTitle')}</Link>
            </nav>
          </div>
        </footer>

      </div>
    </>
  )
}
