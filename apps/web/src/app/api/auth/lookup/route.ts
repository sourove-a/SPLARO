import { NextResponse } from 'next/server'
import { apiAuthLookup } from '@/lib/server/api-auth'
import { getTrustedClientIp } from '@/lib/server/client-ip'
import { getClientKey, rateLimit } from '@/lib/server/rate-limit'

/** Sign in, step one: does this email or phone already have an account, and how does it sign in? */
export async function POST(request: Request) {
  const limit = await rateLimit(getClientKey(request, 'auth-lookup'), 20, 60_000)
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'Too many attempts. Wait a minute and try again.', retryAfter: limit.retryAfter },
      { status: 429 },
    )
  }

  let body: { identifier?: string }
  try {
    body = (await request.json()) as { identifier?: string }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const identifier = body.identifier?.trim() ?? ''
  if (identifier.length < 3 || identifier.length > 160) {
    return NextResponse.json({ error: 'Enter a phone number or email.' }, { status: 400 })
  }

  const result = await apiAuthLookup(identifier, getTrustedClientIp(request))
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: result.status >= 400 ? result.status : 502 })
  }
  return NextResponse.json({ account: result.account }, { status: 200 })
}
