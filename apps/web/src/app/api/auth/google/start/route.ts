import { NextResponse } from 'next/server'
import { resolveGoogleLoginUri } from '@/lib/auth/google-login-uri'
import { resolvePublicWebOrigin } from '@/lib/server/public-web-origin'
import { getClientKey, rateLimit } from '@/lib/server/rate-limit'
import {
  GOOGLE_OAUTH_FLOW_COOKIE,
  GOOGLE_OAUTH_FLOW_MAX_AGE_S,
  buildGoogleAuthorizeUrl,
  createGoogleOAuthFlow,
  resolveStorefrontGoogleClientId,
  serializeGoogleOAuthFlow,
} from '@/lib/server/google-oauth-code'

function firstHeader(value: string | null): string {
  return value?.split(',')[0]?.trim() ?? ''
}

function loginWithError(origin: string, code: string, next: string | null): NextResponse {
  const query = new URLSearchParams({ google_error: code })
  if (next) query.set('next', next)
  return NextResponse.redirect(new URL(`/login?${query.toString()}`, origin))
}

/**
 * "Continue with Google" lands here (a plain link — no Google script on our page).
 * Remembers state + PKCE verifier in a short cookie, then hands over to Google.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const next = url.searchParams.get('next')
  const origin = resolvePublicWebOrigin(request)
  const redirectUri = resolveGoogleLoginUri(origin)
  const callbackHost = new URL(redirectUri).host

  // The cookie must be set on the host Google returns to. www.splaro.co is served
  // as-is but the callback is pinned to splaro.co, so hop there first (once).
  const requestHost = firstHeader(request.headers.get('x-forwarded-host')) || firstHeader(request.headers.get('host'))
  const requestHostname = requestHost.replace(/:\d+$/, '').toLowerCase()
  if (requestHostname === 'www.splaro.co' && callbackHost === 'splaro.co' && !url.searchParams.has('hop')) {
    const hop = new URL('/api/auth/google/start', `https://${callbackHost}`)
    url.searchParams.forEach((value, key) => hop.searchParams.set(key, value))
    hop.searchParams.set('hop', '1')
    return NextResponse.redirect(hop)
  }

  const limit = await rateLimit(getClientKey(request, 'auth-google-start'), 20, 60_000)
  if (!limit.ok) return loginWithError(origin, 'rate', next)

  const clientId = resolveStorefrontGoogleClientId()
  if (!clientId) return loginWithError(origin, 'config', next)

  const flow = createGoogleOAuthFlow(next)
  const hint = url.searchParams.get('hint') ?? undefined
  const response = NextResponse.redirect(
    buildGoogleAuthorizeUrl({ clientId, redirectUri, flow, ...(hint ? { loginHint: hint } : {}) }),
  )
  response.cookies.set(GOOGLE_OAUTH_FLOW_COOKIE, serializeGoogleOAuthFlow(flow), {
    httpOnly: true,
    sameSite: 'lax',
    secure: redirectUri.startsWith('https://'),
    path: '/api/auth/google',
    maxAge: GOOGLE_OAUTH_FLOW_MAX_AGE_S,
  })
  response.headers.set('Cache-Control', 'no-store')
  return response
}
