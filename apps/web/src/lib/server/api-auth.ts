import type { NextResponse } from 'next/server'
import { getServerApiBaseUrl } from '@splaro/config'
import { cookies } from 'next/headers'
import { fetchWithTimeout } from '@/lib/server/build-safe-fetch'
import { upstreamFetchTimeoutMs } from '@/lib/server/fetch-timeouts'

const STORE_ID = process.env.NEXT_PUBLIC_STORE_ID ?? 'splaro'

export const SESSION_COOKIE = 'splaro_session'
export const PHONE_ACCESS_COOKIE = 'splaro_phone_access'

export interface ApiAuthUser {
  id: string
  name: string
  email: string
  phone: string
  customerId?: string
  avatar?: string | null
  phoneVerified?: boolean
  emailVerified: boolean
  loyaltyTier?: string
  needsPhone?: boolean
}

function apiUrl(path: string): string {
  const base = getServerApiBaseUrl()
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

export async function getSessionToken(): Promise<string | undefined> {
  const cookieStore = await cookies()
  return cookieStore.get(SESSION_COOKIE)?.value
}

export async function getPhoneAccessToken(): Promise<string | undefined> {
  const cookieStore = await cookies()
  return cookieStore.get(PHONE_ACCESS_COOKIE)?.value
}

export function sessionHeaders(
  sessionToken?: string,
  clientIp?: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }
  if (sessionToken) headers['x-splaro-session'] = sessionToken
  // Nest @Throttle keys by req.ip — without this, every BFF call shares 127.0.0.1
  // and a busy storefront can lock out the whole site.
  if (clientIp) {
    headers['X-Forwarded-For'] = clientIp
    headers['X-Real-IP'] = clientIp
  }
  return headers
}

export async function apiAuthSignup(
  input: {
    name: string
    email: string
    /** Left out when signing up by email — the phone step asks for it next. */
    phone?: string
    password: string
  },
  clientIp?: string | null,
): Promise<{ sessionToken: string; user: ApiAuthUser } | { error: string; status?: number }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/signup?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(undefined, clientIp),
      body: JSON.stringify(input),
      cache: 'no-store',
      timeoutMs: upstreamFetchTimeoutMs(),
    },
  )
  if (!res) {
    return { error: 'Signup service timed out — try again.', status: 503 }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] }
    const message = Array.isArray(body.message) ? body.message[0] : body.message
    return { error: message ?? 'Could not create account', status: res.status }
  }
  const payload = (await res.json()) as {
    sessionToken?: string
    user?: ApiAuthUser
  }
  if (!payload.sessionToken || !payload.user) {
    return { error: 'Signup failed — invalid server response', status: 502 }
  }
  return { sessionToken: payload.sessionToken, user: payload.user }
}

export type ApiAccountKind = 'new' | 'password' | 'google' | 'no-password' | 'phone-only'

/** Which sign-in screen an email or phone number leads to. */
export async function apiAuthLookup(
  identifier: string,
  clientIp?: string | null,
): Promise<{ account: ApiAccountKind } | { error: string; status: number }> {
  const res = await fetchWithTimeout(apiUrl('/storefront/auth/lookup'), {
    method: 'POST',
    headers: sessionHeaders(undefined, clientIp),
    body: JSON.stringify({ identifier }),
    cache: 'no-store',
    timeoutMs: upstreamFetchTimeoutMs(),
  })
  if (!res) return { error: 'Sign-in service timed out — try again.', status: 503 }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] }
    const message = Array.isArray(body.message) ? body.message[0] : body.message
    return {
      error:
        res.status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : (message ?? 'Could not check that account. Try again.'),
      status: res.status,
    }
  }
  const payload = (await res.json().catch(() => ({}))) as { account?: ApiAccountKind }
  const kinds: ApiAccountKind[] = ['new', 'password', 'google', 'no-password', 'phone-only']
  if (!payload.account || !kinds.includes(payload.account)) {
    return { error: 'Could not check that account. Try again.', status: 502 }
  }
  return { account: payload.account }
}

/** Nest holds the client secret: it trades Google's one-time code for an ID token. */
export async function apiExchangeGoogleCode(
  input: { code: string; redirectUri: string; codeVerifier: string },
  clientIp?: string | null,
): Promise<{ credential: string } | { error: string; status: number }> {
  const res = await fetchWithTimeout(apiUrl('/storefront/auth/google/code'), {
    method: 'POST',
    headers: sessionHeaders(undefined, clientIp),
    body: JSON.stringify(input),
    cache: 'no-store',
    timeoutMs: upstreamFetchTimeoutMs(),
  })
  if (!res) return { error: 'Google sign-in timed out — try again.', status: 503 }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Google sign-in failed', status: res.status }
  }
  const payload = (await res.json().catch(() => ({}))) as { credential?: string }
  if (!payload.credential) return { error: 'Google sign-in failed', status: 502 }
  return { credential: payload.credential }
}

export async function apiAuthGoogle(
  credential: string,
  clientIp?: string | null,
): Promise<
  | {
      sessionToken: string
      user: ApiAuthUser
      needsPhone: boolean
      isNewUser: boolean
    }
  | { error: string }
> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/google?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(undefined, clientIp),
      body: JSON.stringify({ credential }),
      cache: 'no-store',
      timeoutMs: upstreamFetchTimeoutMs(),
    },
  )
  if (!res) {
    return { error: 'Google sign-in timed out — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Google sign-in failed' }
  }
  const payload = (await res.json()) as {
    sessionToken?: string
    user?: ApiAuthUser
    needsPhone?: boolean
    isNewUser?: boolean
  }
  if (!payload.sessionToken || !payload.user) {
    return { error: 'Google sign-in failed' }
  }
  return {
    sessionToken: payload.sessionToken,
    user: payload.user,
    needsPhone: Boolean(payload.needsPhone),
    // Nest sets this only when the request created the User row, so the welcome
    // screen follows the account's age rather than which tab was on screen.
    isNewUser: Boolean(payload.isNewUser),
  }
}

export async function apiCompletePhone(
  sessionToken: string,
  input: { phone: string; code?: string },
  clientIp?: string | null,
): Promise<{ user: ApiAuthUser } | { error: string; code?: string }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/complete-phone?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(sessionToken, clientIp),
      body: JSON.stringify(input),
      cache: 'no-store',
    },
  )
  if (!res) {
    return { error: 'Could not save phone — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string }
    return {
      error: body.message ?? 'Could not complete signup',
      ...(body.code ? { code: body.code } : {}),
    }
  }
  const payload = (await res.json()) as { user?: ApiAuthUser }
  if (!payload.user) {
    return { error: 'Could not complete signup' }
  }
  return { user: payload.user }
}

export async function apiAuthLogin(
  input: {
    email: string
    password: string
  },
  clientIp?: string | null,
): Promise<{ sessionToken: string; user: ApiAuthUser } | { error: string }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/login?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(undefined, clientIp),
      body: JSON.stringify(input),
      cache: 'no-store',
      timeoutMs: upstreamFetchTimeoutMs(),
    },
  )
  if (!res) {
    return { error: 'Login service timed out — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] }
    const message = Array.isArray(body.message) ? body.message[0] : body.message
    return { error: message ?? 'Invalid email or password' }
  }
  const payload = (await res.json()) as {
    sessionToken?: string
    user?: ApiAuthUser
  }
  if (!payload.sessionToken || !payload.user) {
    return { error: 'Login failed' }
  }
  return { sessionToken: payload.sessionToken, user: payload.user }
}

export async function apiAuthMe(
  sessionToken: string,
): Promise<ApiAuthUser | null> {
  const res = await fetchWithTimeout(apiUrl('/storefront/auth/me'), {
    headers: sessionHeaders(sessionToken),
    cache: 'no-store',
  })
  if (!res || !res.ok) return null
  const payload = (await res.json()) as { user?: ApiAuthUser }
  return payload.user ?? null
}

export async function apiSendEmailVerification(
  sessionToken: string,
): Promise<{ success: true; message: string; expiresIn: number } | { error: string; status: number }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/email-verification/send?storeId=${encodeURIComponent(STORE_ID)}`),
    { method: 'POST', headers: sessionHeaders(sessionToken), cache: 'no-store' },
  )
  if (!res) return { error: 'Verification email timed out — try again.', status: 503 }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Could not send verification email', status: res.status }
  }
  return (await res.json()) as { success: true; message: string; expiresIn: number }
}

export async function apiConfirmEmailVerification(
  token: string,
): Promise<{ success: true; email: string } | { error: string; status: number }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/email-verification/confirm?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
    },
  )
  if (!res) return { error: 'Email verification timed out — try again.', status: 503 }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Invalid or expired verification link', status: res.status }
  }
  return (await res.json()) as { success: true; email: string }
}

export async function apiVerifyEmail(
  sessionToken: string,
  code: string,
): Promise<{ success: true; user: ApiAuthUser } | { error: string; status: number }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/email-verification/verify?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(sessionToken),
      body: JSON.stringify({ code }),
      cache: 'no-store',
    },
  )
  if (!res) return { error: 'Email verification timed out — try again.', status: 503 }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Could not verify email', status: res.status }
  }
  return (await res.json()) as { success: true; user: ApiAuthUser }
}

export async function apiAuthLogout(sessionToken: string): Promise<void> {
  await fetchWithTimeout(apiUrl('/storefront/auth/logout'), {
    method: 'POST',
    headers: sessionHeaders(sessionToken),
    cache: 'no-store',
  }).catch(() => undefined)
}

export async function apiForgotPassword(
  email: string,
  clientIp?: string | null,
): Promise<{ success: true; message: string; devToken?: string } | { error: string; status?: number }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/forgot-password?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(undefined, clientIp),
      body: JSON.stringify({ email }),
      cache: 'no-store',
      timeoutMs: upstreamFetchTimeoutMs(),
    },
  )
  if (!res) {
    return { error: 'Password reset service timed out — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] }
    const raw = body.message
    const message = (Array.isArray(raw) ? raw[0] : raw)?.trim() || 'Could not process password reset'
    return { error: message, status: res.status }
  }
  return (await res.json()) as { success: true; message: string; devToken?: string }
}

export async function apiResetPassword(
  token: string,
  password: string,
  clientIp?: string | null,
): Promise<
  | { success: true; message: string; sessionToken: string; user: ApiAuthUser }
  | { error: string }
> {
  const res = await fetchWithTimeout(apiUrl('/storefront/auth/reset-password'), {
    method: 'POST',
    headers: sessionHeaders(undefined, clientIp),
    body: JSON.stringify({ token, password }),
    cache: 'no-store',
  })
  if (!res) {
    return { error: 'Password reset service timed out — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Invalid or expired reset token' }
  }
  const payload = (await res.json()) as {
    success?: true
    message?: string
    sessionToken?: string
    user?: ApiAuthUser
  }
  if (!payload.sessionToken || !payload.user) {
    return { error: 'Password reset failed — invalid server response' }
  }
  return {
    success: true,
    message: payload.message ?? 'Password updated',
    sessionToken: payload.sessionToken,
    user: payload.user,
  }
}

export async function apiSendOtp(
  phone: string,
  clientIp?: string | null,
): Promise<{
  sent: boolean
  devCode?: string
  error?: string
}> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/otp/send?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(undefined, clientIp),
      body: JSON.stringify({ phone }),
      cache: 'no-store',
    },
  )
  if (!res) {
    return { sent: false, error: 'OTP service timed out — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { sent: false, error: body.message ?? 'Could not send code' }
  }
  return (await res.json()) as { sent: boolean; devCode?: string }
}

export async function apiVerifyOtp(
  phone: string,
  code: string,
  clientIp?: string | null,
): Promise<{ phoneAccessToken: string; expiresAt: string } | { error: string }> {
  const res = await fetchWithTimeout(
    apiUrl(`/storefront/auth/otp/verify?storeId=${encodeURIComponent(STORE_ID)}`),
    {
      method: 'POST',
      headers: sessionHeaders(undefined, clientIp),
      body: JSON.stringify({ phone, code }),
      cache: 'no-store',
    },
  )
  if (!res) {
    return { error: 'Verification service timed out — try again.' }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return { error: body.message ?? 'Invalid code' }
  }
  const payload = (await res.json()) as {
    phoneAccessToken?: string
    expiresAt?: string
  }
  if (!payload.phoneAccessToken || !payload.expiresAt) {
    return { error: 'Verification failed' }
  }
  return {
    phoneAccessToken: payload.phoneAccessToken,
    expiresAt: payload.expiresAt,
  }
}

export async function apiTrackOrders(
  phone: string,
  opts?: { sessionToken?: string; phoneAccessToken?: string; invoice?: string },
): Promise<
  | { orders: Record<string, unknown>[] }
  | { error: string; status: number; requiresOtp?: boolean }
> {
  const headers = sessionHeaders(opts?.sessionToken)
  if (opts?.phoneAccessToken) {
    headers['x-splaro-phone-access'] = opts.phoneAccessToken
  }

  const params = new URLSearchParams({ storeId: STORE_ID })
  if (phone.trim()) params.set('phone', phone.trim())
  if (opts?.invoice?.trim()) params.set('invoice', opts.invoice.trim())

  const res = await fetchWithTimeout(
    apiUrl(`/storefront/orders/track?${params.toString()}`),
    { headers, cache: 'no-store', timeoutMs: upstreamFetchTimeoutMs() },
  )
  if (!res) {
    return { error: 'Order lookup timed out — try again.', status: 503 }
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    return {
      error: body.message ?? 'Could not load orders',
      status: res.status,
      requiresOtp: res.status === 401,
    }
  }
  const payload = (await res.json()) as { orders?: Record<string, unknown>[] }
  return { orders: payload.orders ?? [] }
}

export async function apiSearchProducts(
  q: string,
  limit = 24,
): Promise<Record<string, unknown>[]> {
  const res = await fetchWithTimeout(
    apiUrl(
      `/storefront/search?storeId=${encodeURIComponent(STORE_ID)}&q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
    { headers: { Accept: 'application/json' }, cache: 'no-store' },
  )
  if (!res) {
    throw new Error('Search API timed out')
  }
  if (!res.ok) {
    throw new Error(`Search API ${res.status}`)
  }
  const payload = (await res.json()) as { products?: Record<string, unknown>[] }
  return payload.products ?? []
}

export type SearchSuggestProduct = {
  id: string
  name: string
  slug: string
  image?: string | null
  price?: number
  compareAtPrice?: number | null
}

/** Autocomplete — Nest `GET /search/suggest` (Prisma name match + popular terms). */
export async function apiSearchSuggest(
  q: string,
  limit = 8,
): Promise<{ products: SearchSuggestProduct[]; popularTerms: string[] }> {
  const res = await fetchWithTimeout(
    apiUrl(
      `/search/suggest?storeId=${encodeURIComponent(STORE_ID)}&q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
    { headers: { Accept: 'application/json' }, cache: 'no-store' },
  )
  if (!res) {
    throw new Error('Suggest API timed out')
  }
  if (!res.ok) {
    throw new Error(`Suggest API ${res.status}`)
  }
  const payload = (await res.json()) as {
    products?: SearchSuggestProduct[]
    popularTerms?: string[]
  }
  return {
    products: payload.products ?? [],
    popularTerms: payload.popularTerms ?? [],
  }
}

export function attachSessionCookie(
  response: NextResponse,
  sessionToken: string,
): NextResponse {
  response.cookies.set(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
    // Prefer retention across browser restarts on supporting clients.
    priority: 'high',
  })
  return response
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  })
  return response
}

export function attachPhoneAccessCookie(
  response: NextResponse,
  token: string,
  expiresAt: string,
): NextResponse {
  const maxAge = Math.max(
    60,
    Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000),
  )
  response.cookies.set(PHONE_ACCESS_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  })
  return response
}
