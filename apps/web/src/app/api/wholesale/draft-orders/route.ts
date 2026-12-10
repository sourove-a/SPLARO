import { NextResponse } from 'next/server'
import { getServerApiBaseUrl } from '@splaro/config'
import { getSessionToken, sessionHeaders } from '@/lib/server/api-auth'
import { forwardApiResponse } from '@/lib/server/api-wholesale'
import { getTrustedClientIp } from '@/lib/server/client-ip'

const STORE_ID = process.env.NEXT_PUBLIC_STORE_ID ?? 'splaro'
const MAX_LINES = 100

type LineInput = { variantId?: unknown; quantity?: unknown }

/**
 * Buyer submits an order request. The API reprices every line from the
 * company's catalogs and enforces quantity rules — nothing priced here is trusted.
 */
export async function POST(request: Request) {
  const sessionToken = await getSessionToken()
  if (!sessionToken) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    locationId?: unknown
    lines?: unknown
    poNumber?: unknown
    note?: unknown
  } | null
  const rawLines = Array.isArray(body?.lines) ? (body.lines as LineInput[]) : []
  const lines = rawLines
    .slice(0, MAX_LINES)
    .filter(
      (line): line is { variantId: string; quantity: number } =>
        typeof line?.variantId === 'string' &&
        typeof line.quantity === 'number' &&
        Number.isInteger(line.quantity) &&
        line.quantity > 0,
    )
    .map((line) => ({ variantId: line.variantId, quantity: line.quantity }))
  if (lines.length === 0) {
    return NextResponse.json({ error: 'Add at least one product quantity' }, { status: 400 })
  }

  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined
  const payload = {
    lines,
    ...(text(body?.locationId, 64) ? { locationId: text(body?.locationId, 64) } : {}),
    ...(text(body?.poNumber, 60) ? { poNumber: text(body?.poNumber, 60) } : {}),
    ...(text(body?.note, 1000) ? { note: text(body?.note, 1000) } : {}),
  }

  try {
    const res = await fetch(
      `${getServerApiBaseUrl()}/storefront/wholesale/draft-orders?storeId=${encodeURIComponent(STORE_ID)}`,
      {
        method: 'POST',
        headers: sessionHeaders(sessionToken, getTrustedClientIp(request)),
        body: JSON.stringify(payload),
        cache: 'no-store',
      },
    )
    return forwardApiResponse(res)
  } catch {
    return NextResponse.json({ error: 'Wholesale service is unavailable right now' }, { status: 502 })
  }
}
