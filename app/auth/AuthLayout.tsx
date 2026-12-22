import Link from 'next/link'

// Shared layout for auth pages (login / signup).
// Mobile (issue #243): full-bleed screen — brand pinned top-left, large hero
// heading, form flush to the top. Desktop: centered single-column card with the
// Cairn logo above. The responsive switch lives in the scoped <style> below so
// the page components can stay styling-light.

const authStyles = `
.cn-auth-root {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--c-canvas);
  padding: 74px 24px 24px;
}
.cn-auth-col {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 28px;
  flex: 1;
}
.cn-auth-brand {
  display: flex;
  align-items: center;
  align-self: flex-start;
  gap: 10px;
  text-decoration: none;
}
.cn-auth-wordmark {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--c-navy);
}
.cn-auth-card {
  width: 100%;
}
/* On mobile the form sits directly on the canvas (no card), so the inputs take
   a card-colored fill + stronger border to stand out — matching the prototype.
   Without this they'd be canvas-on-canvas and look invisible. */
.cn-auth-card .cn-input {
  background: var(--c-card);
  border-color: var(--c-line-strong);
}
.cn-auth-title {
  margin: 0 0 8px;
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.025em;
  line-height: 1.15;
  color: var(--c-ink);
}
.cn-auth-sub {
  margin: 0 0 28px;
  font-size: 14px;
  color: var(--c-muted);
}
.cn-auth-alt {
  margin: 0;
  /* Pin the "Don't have an account? Sign up" line to the bottom of the screen
     on mobile (the prototype puts the form in a flex:1 region above it). */
  margin-top: auto;
  font-size: 13px;
  color: var(--c-muted);
  text-align: center;
}

@media (min-width: 640px) {
  .cn-auth-root {
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .cn-auth-col {
    max-width: 380px;
    gap: 20px;
    align-items: center;
    flex: none;
  }
  .cn-auth-brand {
    align-self: center;
    margin-bottom: 8px;
  }
  .cn-auth-wordmark {
    font-size: 22px;
    letter-spacing: -0.03em;
  }
  .cn-auth-card {
    background: var(--c-card);
    border: 1px solid var(--c-line);
    border-radius: var(--r-card);
    box-shadow: var(--shadow-card);
    padding: 28px 24px;
  }
  /* Desktop: the form sits inside a white card, so inputs revert to the canvas
     fill (the default) to stay distinct from the card surface. */
  .cn-auth-card .cn-input {
    background: var(--c-canvas);
    border-color: var(--c-line);
  }
  .cn-auth-title {
    margin-bottom: 4px;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .cn-auth-sub {
    margin-bottom: 22px;
    font-size: 13px;
  }
  /* Desktop: form is a centered card, so the toggle sits directly under it. */
  .cn-auth-alt {
    margin-top: 0;
  }
}
`

function CairnMark({ size = 32, testId }: { size?: number; testId?: string }) {
  const h = Math.round(size * 0.85)
  return (
    <svg width={size} height={h} viewBox="110 180 283 240" xmlns="http://www.w3.org/2000/svg" style={{ flexShrink: 0 }} data-testid={testId}>
      <rect x="111.872" y="359.936" width="280.064" height="57.856" rx="24.3" fill="#3B5A82"/>
      <rect x="152.064" y="293.888" width="220.16" height="50.176" rx="21.07" fill="#163A61"/>
      <rect x="163.84" y="233.984" width="167.936" height="44.032" rx="18.49" fill="#10B981"/>
      <rect x="208.128" y="181.76" width="103.936" height="35.84" rx="15.05" fill="#0F2A4A"/>
    </svg>
  )
}

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="cn-auth-root">
      <style dangerouslySetInnerHTML={{ __html: authStyles }} />
      <div className="cn-auth-col">
        {/* Cairn logo — the way back to the landing page */}
        <Link href="/" className="cn-auth-brand">
          <CairnMark size={32} testId="brand-mark" />
          <span className="cn-auth-wordmark">Cairn</span>
        </Link>

        {children}
      </div>
    </div>
  )
}
