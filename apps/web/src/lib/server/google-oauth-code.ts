import { createHash, randomBytes } from 'node:crypto'
import { sanitizeGoogleReturnPath } from '@/lib/auth/google-oauth-return'

/**
 * Google sign-in from our own button: OAuth 2.0 authorization-code flow with PKCE.
 *
 *   /api/auth/google/start    → sets this cookie, 302 to accounts.google.com
 *   /api/auth/google/callback → checks `state`, Nest trades the code (it holds the
 *                               client secret) for an ID token, then signs in
 *
 * Google comes back with a top-level GET, so a Lax cookie rides along — unlike the
 * old GIS redirect, which POSTed cross-site and needed SameSite=None.
 */
export const GOOGLE_OAUTH_FLOW_COOKIE = 'splaro_google_flow'
export const GOOGLE_OAUTH_FLOW_MAX_AGE_S = 600

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth'

export interface GoogleOAuthFlow {
  state: string
  verifier: string
  next: string
}

function base64url(buffer: Buffer): string {
  return buffer.toString('base64url')
}

export function createGoogleOAuthFlow(nextRaw: string | null): GoogleOAuthFlow {
  return {
    state: base64url(randomBytes(24)),
    // 64 random bytes → 86 chars, inside PKCE's 43–128.
    verifier: base64url(randomBytes(64)),
    next: sanitizeGoogleReturnPath(nextRaw),
  }
}

export function serializeGoogleOAuthFlow(flow: GoogleOAuthFlow): string {
  return Buffer.from(JSON.stringify(flow), 'utf8').toString('base64url')
}

export function parseGoogleOAuthFlow(raw: string | undefined): GoogleOAuthFlow | null {
  if (!raw) return null
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<GoogleOAuthFlow>
    if (
      typeof value.state !== 'string' ||
      typeof value.verifier !== 'string' ||
      value.state.length < 16 ||
      value.verifier.length < 43 ||
      value.verifier.length > 128
    ) {
      return null
    }
    return {
      state: value.state,
      verifier: value.verifier,
      next: sanitizeGoogleReturnPath(typeof value.next === 'string' ? value.next : null),
    }
  } catch {
    return null
  }
}

export function buildGoogleAuthorizeUrl(input: {
  clientId: string
  redirectUri: string
  flow: GoogleOAuthFlow
  loginHint?: string
}): string {
  const challenge = base64url(createHash('sha256').update(input.flow.verifier).digest())
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: input.flow.state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // Always show the account chooser — a shared phone must not silently reuse
    // whoever signed in to Google last.
    prompt: 'select_account',
    include_granted_scopes: 'true',
  })
  const hint = input.loginHint?.trim()
  if (hint && hint.includes('@') && hint.length <= 160) params.set('login_hint', hint)
  return `${AUTHORIZE_URL}?${params.toString()}`
}

/** Same client id the button used to hand GIS — public by design. */
export function resolveStorefrontGoogleClientId(): string {
  return (
    process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID?.trim() ||
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ||
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() ||
    ''
  )
}

/** Error codes the login page knows how to word (`?google_error=`). */
export type GoogleOAuthErrorCode = 'rate' | 'csrf' | 'cancelled' | 'config' | '1'
