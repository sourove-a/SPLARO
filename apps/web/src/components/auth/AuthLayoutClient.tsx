'use client'

import { Suspense, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { AuthExperience } from '@/components/auth/AuthExperience'
import { AuthExperienceErrorBoundary } from '@/components/auth/AuthExperienceErrorBoundary'
import { AuthShell } from '@/components/auth/AuthShell'
import { AuthCardSkeleton } from '@/components/auth/AuthSkeleton'

/** Auth routes that render their own page instead of the sign-in / sign-up panel. */
const STANDALONE_PATHS = ['/forgot-password', '/reset-password', '/verify-email']

function isStandalonePath(pathname: string): boolean {
  return STANDALONE_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

export function AuthLayoutClient({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const standalone = isStandalonePath(pathname)

  // GoogleOAuthProvider lives in root Providers (AuthGoogleProvider) —
  // do not nest a second GIS instance here (One Tap + login button share one).
  return (
    <AuthShell>
      {standalone ? (
        children
      ) : (
        <AuthExperienceErrorBoundary>
          <Suspense fallback={<AuthCardSkeleton label="Loading account" />}>
            <AuthExperience />
          </Suspense>
        </AuthExperienceErrorBoundary>
      )}
    </AuthShell>
  )
}
