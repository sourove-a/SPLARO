/** Card-shaped placeholder — same rhythm as the sign-in form, so nothing jumps on arrival. */
export function AuthCardSkeleton({ label }: { label: string }) {
  return (
    <div className="auth-card auth-card--loading" role="status" aria-busy="true" aria-label={label}>
      <span className="auth-skeleton auth-skeleton--tabs" />
      <span className="auth-skeleton auth-skeleton--title" />
      <span className="auth-skeleton auth-skeleton--line" />
      <span className="auth-skeleton auth-skeleton--field" />
      <span className="auth-skeleton auth-skeleton--field" />
      <span className="auth-skeleton auth-skeleton--submit" />
    </div>
  )
}

/** Full-page placeholder used while the auth route or its client chunk is still loading. */
export function AuthShellSkeleton() {
  return (
    <main className="auth-shell" tabIndex={-1}>
      <div className="auth-topbar" aria-hidden="true" />
      <div className="auth-shell__inner">
        <div className="auth-glass-panel">
          <AuthCardSkeleton label="Loading sign in" />
        </div>
      </div>
    </main>
  )
}
