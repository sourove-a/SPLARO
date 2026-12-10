import { NextResponse } from 'next/server'

/**
 * Turns a Nest response into the BFF's `{ error }` shape, keeping the upstream
 * status (401 signed out, 403 not a company buyer, 400 quantity rule, 429 throttle)
 * so the buyer portal can tell those cases apart instead of seeing a generic 502.
 */
export async function forwardApiResponse(res: Response): Promise<NextResponse> {
  const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (res.ok) return NextResponse.json(payload ?? {}, { status: res.status })

  const message = payload?.message
  const error = Array.isArray(message)
    ? message.join(', ')
    : typeof message === 'string'
      ? message
      : typeof payload?.error === 'string'
        ? payload.error
        : 'Wholesale service is unavailable right now'
  const headers: Record<string, string> = {}
  const retryAfter = res.headers.get('retry-after')
  if (retryAfter) headers['Retry-After'] = retryAfter
  return NextResponse.json({ error }, { status: res.status, headers })
}
