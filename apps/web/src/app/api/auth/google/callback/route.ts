import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { apiAuthGoogle, apiExchangeGoogleCode, attachSessionCookie } from '@/lib/server/api-auth'
import { getTrustedClientIp } from '@/lib/server/client-ip'
import { getClientKey, rateLimit } from '@/lib/server/rate-limit'
import {
  GOOGLE_OAUTH_RETURN_COOKIE,
  sanitizeGoogleReturnPath,
} from '@/lib/auth/google-oauth-return'
import { buildSignupPhonePath } from '@/lib/auth/signup-phone-path'
import { resolvePostAuthDestination } from '@/lib/auth/post-auth-destination'
import { resolvePublicWebOrigin } from '@/lib/server/public-web-origin'
import { resolveGoogleLoginUri } from '@/lib/auth/google-login-uri'
import {
  GOOGLE_OAUTH_FLOW_COOKIE,
  parseGoogleOAuthFlow,
  type GoogleOAuthErrorCode,
} from '@/lib/server/google-oauth-code'

/**
 * Two ways in:
 * - GET  — our own "Continue with Google" button (authorization code + PKCE,
 *          started by /api/auth/google/start).
 * - POST — legacy GIS `ux_mode=redirect` posting an ID token (form-urlencoded).
 */
function redirectTo(request: Request, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, resolvePublicWebOrigin(request)))
}

function clearFlowCookie(response: NextResponse): NextResponse {
  response.cookies.set(GOOGLE_OAUTH_FLOW_COOKIE, '', { path: '/api/auth/google', maxAge: 0 })
  return response
}

function failGet(request: Request, code: GoogleOAuthErrorCode, next: string): NextResponse {
  const query = new URLSearchParams({ google_error: code })
  if (next && next !== '/account') query.set('next', next)
  return clearFlowCookie(redirectTo(request, `/login?${query.toString()}`))
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')?.trim() ?? ''
  const state = url.searchParams.get('state')?.trim() ?? ''
  const googleError = url.searchParams.get('error')?.trim() ?? ''

  // Opened directly, or an old bookmark — nothing to finish.
  if (!code && !state && !googleError) return redirectTo(request, '/login')

  const cookieStore = await cookies()
  const flow = parseGoogleOAuthFlow(cookieStore.get(GOOGLE_OAUTH_FLOW_COOKIE)?.value)
  const nextPath = flow?.next ?? '/account'

  // Shopper closed the chooser or pressed Cancel on Google's screen.
  if (googleError) {
    return failGet(request, googleError === 'access_denied' ? 'cancelled' : '1', nextPath)
  }
  if (!flow || !state || state !== flow.state || !code) {
    return failGet(request, 'csrf', nextPath)
  }

  const limit = await rateLimit(getClientKey(request, 'auth-google-callback'), 10, 60_000)
  if (!limit.ok) return failGet(request, 'rate', nextPath)

  const clientIp = getTrustedClientIp(request)
  const exchanged = await apiExchangeGoogleCode(
    {
      code,
      redirectUri: resolveGoogleLoginUri(resolvePublicWebOrigin(request)),
      codeVerifier: flow.verifier,
    },
    clientIp,
  )
  if ('error' in exchanged) {
    return failGet(request, exchanged.status === 503 ? 'config' : '1', nextPath)
  }

  const result = await apiAuthGoogle(exchanged.credential, clientIp)
  if ('error' in result) return failGet(request, '1', nextPath)

  const destination =
    result.needsPhone || result.user.needsPhone
      ? buildSignupPhonePath(nextPath)
      : resolvePostAuthDestination(nextPath, result.isNewUser ? 'signup' : 'login')

  const response = clearFlowCookie(redirectTo(request, destination))
  response.headers.set('Cache-Control', 'no-store')
  return attachSessionCookie(response, result.sessionToken)
}

export async function POST(request: Request) {
  const limit = await rateLimit(getClientKey(request, 'auth-google-callback'), 10, 60_000)
  if (!limit.ok) {
    return redirectTo(request, '/login?google_error=rate')
  }

  let credential = ''
  let bodyCsrf = ''
  try {
    const form = await request.formData()
    credential = String(form.get('credential') ?? '').trim()
    bodyCsrf = String(form.get('g_csrf_token') ?? '').trim()
  } catch {
    return redirectTo(request, '/login?google_error=1')
  }

  const cookieStore = await cookies()
  const cookieCsrf = cookieStore.get('g_csrf_token')?.value?.trim() ?? ''
  if (!credential || !bodyCsrf || !cookieCsrf || bodyCsrf !== cookieCsrf) {
    return redirectTo(request, '/login?google_error=csrf')
  }

  const returnRaw = cookieStore.get(GOOGLE_OAUTH_RETURN_COOKIE)?.value
  const nextPath = sanitizeGoogleReturnPath(
    returnRaw ? decodeURIComponent(returnRaw) : '/account',
  )

  const result = await apiAuthGoogle(credential, getTrustedClientIp(request))
  if ('error' in result) {
    const response = redirectTo(
      request,
      `/login?google_error=1&next=${encodeURIComponent(nextPath)}`,
    )
    response.cookies.set(GOOGLE_OAUTH_RETURN_COOKIE, '', { path: '/', maxAge: 0 })
    return response
  }

  const destination =
    result.needsPhone || result.user.needsPhone
      ? buildSignupPhonePath(nextPath)
      : resolvePostAuthDestination(nextPath, result.isNewUser ? 'signup' : 'login')

  const response = redirectTo(request, destination)
  response.cookies.set(GOOGLE_OAUTH_RETURN_COOKIE, '', { path: '/', maxAge: 0 })
  return attachSessionCookie(response, result.sessionToken)
}
