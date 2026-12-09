'use client'

import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils/cn'
import { useAuthGoogleBridge } from '@/components/auth/auth-google-bridge'
import { useStorefrontAuthConfig } from '@/hooks/useStorefrontAuthConfig'
import { useGoogleOAuthOriginEligibility } from '@/hooks/useGoogleOAuthOriginEligibility'
import {
  copyTextToClipboard,
  detectInAppBrowser,
  openInExternalBrowser,
  type InAppBrowserInfo,
} from '@/lib/auth/in-app-browser'

const BAKED_GOOGLE =
  process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID?.trim() ||
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ||
  ''

/** Google's four-colour "G" — the mark their branding rules ask a custom button to carry. */
function GoogleMark() {
  return (
    <svg className="auth-google-button__mark" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/**
 * "Continue with Google" in SPLARO's own button — no Google iframe, so it takes
 * the page's type, size and language like every other control.
 *
 * It is a plain link to /api/auth/google/start, which runs the authorization-code
 * flow (PKCE) and comes back through /api/auth/google/callback. Nothing here
 * waits on a Google script, so the button is usable the moment it paints.
 */
export function AuthGoogleGlassFooter({
  placement = 'in-card',
  hint,
  divider = true,
}: {
  placement?: 'in-card'
  /** Email to pre-select in Google's account chooser. */
  hint?: string
  /** "or" rule above the button — off when Google is the only way forward. */
  divider?: boolean
}) {
  const [inApp, setInApp] = useState<InAppBrowserInfo | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const searchParams = useSearchParams()
  const {
    googleSignInEnabled,
    googleClientId: runtimeGoogleClientId,
    loaded: configLoaded,
  } = useStorefrontAuthConfig()
  const { step, googleError } = useAuthGoogleBridge()
  const googleClientId = runtimeGoogleClientId || BAKED_GOOGLE
  const configured = Boolean(googleClientId)
  const originEligible = useGoogleOAuthOriginEligibility()

  useEffect(() => {
    setInApp(detectInAppBrowser())
    // Back from Google's screen restores this page from the back/forward cache
    // exactly as it was left — spinner included. Put the button back.
    const onPageShow = () => setLeaving(false)
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  const handleOpenBrowser = useCallback(() => {
    openInExternalBrowser(window.location.href)
  }, [])

  const handleCopyLink = useCallback(async () => {
    const ok = await copyTextToClipboard(window.location.href)
    setCopied(ok)
    if (ok) window.setTimeout(() => setCopied(false), 2500)
  }, [])

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // One trip to Google at a time — a second tap would start a second flow
    // and overwrite the first one's state cookie.
    if (leaving) {
      event.preventDefault()
      return
    }
    setLeaving(true)
  }

  if (step === 'google-phone') return null
  // Hide ONLY when config confirms disabled AND no client id exists (baked or runtime).
  // Never unmount a visible button — flash-then-vanish is worse than a brief loading state.
  if (configLoaded && !googleSignInEnabled && !googleClientId) return null

  // Loopback whose callback is not registered with Google yet: say so instead of
  // sending the shopper to Google's redirect_uri_mismatch page.
  const localBlocked = configured && originEligible === false
  // Google refuses sign-in inside WhatsApp / Instagram / Telegram WebViews.
  const blockedByInApp = Boolean(inApp?.inApp)
  const showGoogle = configured && originEligible !== false && !blockedByInApp

  const startQuery = new URLSearchParams({ next: searchParams.get('next') || '/account' })
  if (hint?.includes('@')) startQuery.set('hint', hint.trim())
  const startHref = `/api/auth/google/start?${startQuery.toString()}`

  const appLabel = inApp?.label ?? 'this app'

  return (
    <div
      className={cn(
        'auth-google-glass-footer',
        placement === 'in-card' && 'auth-google-glass-footer--in-card',
      )}
    >
      {divider ? (
        <div className="auth-google__divider" aria-hidden>
          <span />
          <span>or</span>
          <span />
        </div>
      ) : null}

      {googleError ? (
        <p className="auth-google-glass__error" role="alert">
          {googleError}
        </p>
      ) : null}

      {localBlocked ? (
        <p className="auth-google-glass__hint">
          Google sign-in is available on{' '}
          <a href="https://splaro.co/login" className="auth-google-glass__hint-link">
            splaro.co
          </a>
          . To use it here, open{' '}
          <a href="http://127.0.0.1:3000/login" className="auth-google-glass__hint-link">
            http://127.0.0.1:3000
          </a>
          , register its callback in Google Cloud, then set{' '}
          <code className="auth-google-glass__hint-code">NEXT_PUBLIC_GOOGLE_OAUTH_LOCAL_ENABLED=true</code>.
        </p>
      ) : null}

      {blockedByInApp && configured && !localBlocked ? (
        <div className="auth-google-inapp" role="status">
          <p className="auth-google-inapp__title">Open in Safari or Chrome</p>
          <p className="auth-google-inapp__body">
            Google doesn&apos;t work inside {appLabel}. Open this page in your phone browser, then
            continue with Google.
          </p>
          <p className="auth-google-inapp__body auth-google-inapp__body--bn" lang="bn">
            {appLabel}-এর ভিতরে Google কাজ করে না। Safari বা Chrome-এ খুলে Continue with Google
            চাপুন।
          </p>
          <button
            type="button"
            className="auth-google-inapp__cta"
            onClick={handleOpenBrowser}
          >
            <ExternalLink className="auth-google-inapp__cta-icon" strokeWidth={2.2} aria-hidden />
            Open in Safari / Chrome
          </button>
          <button type="button" className="auth-google-inapp__copy" onClick={() => void handleCopyLink()}>
            {copied ? 'Link copied · লিংক কপি হয়েছে' : 'Copy link · লিংক কপি করুন'}
          </button>
        </div>
      ) : null}

      {showGoogle ? (
        <a
          href={startHref}
          className="auth-secondary auth-google-button"
          onClick={handleClick}
          aria-busy={leaving || undefined}
          aria-disabled={leaving || undefined}
          data-leaving={leaving ? '' : undefined}
        >
          {leaving ? (
            <Loader2 className="auth-google-button__mark auth-submit__spinner" strokeWidth={2.2} aria-hidden />
          ) : (
            <GoogleMark />
          )}
          <span>{leaving ? 'Opening Google…' : 'Continue with Google'}</span>
        </a>
      ) : null}

      {!configured ? (
        <p className="auth-google-glass__error">Google sign-in is not configured yet.</p>
      ) : null}
    </div>
  )
}
