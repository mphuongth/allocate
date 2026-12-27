export default function OfflinePage() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/cairn-icon.svg"
          alt="Cairn logo"
          width={64}
          height={64}
          className="mx-auto mb-6 h-16 w-16 rounded-2xl"
        />
        <h1 className="text-2xl font-bold text-[var(--c-ink)] mb-2">
          You&apos;re offline
        </h1>
        <p className="text-[var(--c-muted)] mb-8">
          This page isn&apos;t available offline. Pages you&apos;ve already visited can still be
          viewed — go back or wait until you&apos;re connected.
        </p>
        <a
          href="/dashboard"
          className="inline-flex items-center px-5 py-2.5 bg-[var(--c-btn-primary)] hover:bg-[var(--c-btn-primary-hover)] text-[var(--c-btn-ink)] text-sm font-medium rounded-lg transition-colors"
        >
          Go back
        </a>
      </div>
    </div>
  )
}
