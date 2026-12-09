/** Placeholder with the sign-in step's rhythm, so nothing jumps on arrival. */
export function AuthCardSkeleton({ label }: { label: string }) {
  return (
    <div className="auth-card auth-card--loading" role="status" aria-busy="true" aria-label={label}>
      <span className="auth-skeleton auth-skeleton--title" />
      <span className="auth-skeleton" />
      <span className="auth-skeleton auth-skeleton--pill" />
    </div>
  )
}

/** Full-page placeholder used while the auth route or its client chunk is still loading. */
export function AuthShellSkeleton() {
  return (
    <main className="auth-shell" tabIndex={-1}>
      <div className="auth-topbar" aria-hidden="true" />
      <div className="auth-shell__inner">
        <AuthCardSkeleton label="Loading sign in" />
      </div>
    </main>
  )
}
