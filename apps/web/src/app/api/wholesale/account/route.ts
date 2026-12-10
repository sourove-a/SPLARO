import { NextResponse } from 'next/server'
import { getServerApiBaseUrl } from '@splaro/config'
import { getSessionToken, sessionHeaders } from '@/lib/server/api-auth'
import { forwardApiResponse } from '@/lib/server/api-wholesale'
import { getTrustedClientIp } from '@/lib/server/client-ip'

const STORE_ID = process.env.NEXT_PUBLIC_STORE_ID ?? 'splaro'

/**
 * Signed-in buyer's company, terms, catalog prices and recent requests/orders.
 * Signed-out is a normal state on /wholesale, so it answers 200 `{ signedIn: false }`
 * instead of a 401 that every visitor's console would log as an error.
 */
export async function GET(request: Request) {
  const sessionToken = await getSessionToken()
  if (!sessionToken) return NextResponse.json({ signedIn: false })

  const incoming = new URL(request.url).searchParams
  const query = new URLSearchParams({ storeId: STORE_ID })
  const locationId = incoming.get('locationId')?.trim()
  const search = incoming.get('search')?.trim()
  if (locationId) query.set('locationId', locationId.slice(0, 64))
  if (search) query.set('search', search.slice(0, 80))

  try {
    const res = await fetch(`${getServerApiBaseUrl()}/storefront/wholesale/account?${query}`, {
      headers: sessionHeaders(sessionToken, getTrustedClientIp(request)),
      cache: 'no-store',
    })
    if (res.status === 401) return NextResponse.json({ signedIn: false })
    return forwardApiResponse(res)
  } catch {
    return NextResponse.json({ error: 'Wholesale service is unavailable right now' }, { status: 502 })
  }
}
