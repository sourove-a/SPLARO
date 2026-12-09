'use client'

import { useLayoutEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { SplaroBrandLogo } from '@/components/brand/SplaroBrandLogo'
import { safeClientNavigate } from '@/lib/navigation/safe-client-navigate'
import { captureAuthReturnPath, clearAuthReturnPath, getAuthReturnPath } from '@/lib/auth/auth-return'
import { useAuthStore } from '@/store/authStore'

interface AuthShellProps {
  children: ReactNode
  hideSkipLink?: boolean
}

export function AuthShell({ children, hideSkipLink = false }: AuthShellProps) {
  const router = useRouter()
  const signOut = useAuthStore((s) => s.signOut)
  const [skipCheckoutLink, setSkipCheckoutLink] = useState(hideSkipLink)
  const [returnPath, setReturnPath] = useState('/')

  useLayoutEffect(() => {
    document.body.classList.add('auth-page')
    captureAuthReturnPath()
    setReturnPath(getAuthReturnPath())
    return () => document.body.classList.remove('auth-page')
  }, [])

  useLayoutEffect(() => {
    if (hideSkipLink) {
      setSkipCheckoutLink(true)
      return
    }
    const next = new URLSearchParams(window.location.search).get('next')
    setSkipCheckoutLink(next === '/checkout')
  }, [hideSkipLink])

  /**
   * Incomplete Google signup leaves a half session (cookie + needsPhone, no Customer).
   * Clear it on leave so account/checkout don't look "broken."
   */
  const clearIncompleteGoogleSession = async () => {
    const user = useAuthStore.getState().user
    if (user?.needsPhone) {
      await signOut()
    }
  }

  /** Leave auth with SPA navigation; hard reload creates visible flash. */
  const leaveAuth = () => {
    void (async () => {
      await clearIncompleteGoogleSession()
      const dest = returnPath || '/'
      clearAuthReturnPath()
      safeClientNavigate(router, dest, 'replace')
    })()
  }

  return (
    <main id="main-content" className="auth-shell" tabIndex={-1} data-lenis-prevent>
      {/* Plain button — framer motion wrappers were swallowing Close clicks. */}
      <header className="auth-topbar">
        <div className="auth-shell__logo">
          <SplaroBrandLogo href="/" tone="dark" size="footer" priority />
        </div>
        <button
          type="button"
          onClick={leaveAuth}
          className="auth-topbar__close"
          aria-label={returnPath === '/' ? 'Close and go home' : 'Close and go back'}
        >
          <X className="h-5 w-5" strokeWidth={2} aria-hidden />
        </button>
      </header>

      <div className="auth-shell__inner">
        {children}

        {skipCheckoutLink ? null : (
          <Link href="/" className="auth-skip-link" onClick={() => clearAuthReturnPath()}>
            Continue without signing in
          </Link>
        )}
      </div>
    </main>
  )
}
