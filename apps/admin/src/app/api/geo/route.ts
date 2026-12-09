import { NextResponse } from 'next/server'

import { getAdminSessionToken } from '@/lib/auth/server-session'

/**
 * Resolve an IP to a place name.
 *
 * Server-side on purpose: a customer's IP is their data, so it leaves from our
 * host rather than from an operator's browser, and the lookup is cached so one
 * address is never sent twice in a day.
 *
 * The provider only ever receives the address — no customer, order or admin
 * identity goes with it.
 *
 * Signed-in admins only. The middleware does not cover `/api`, so without this
 * check anyone on the internet could spend our lookups.
 */
const PROVIDER = 'https://ipwho.is'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const LOOKUP_TIMEOUT_MS = 4000
/** Enough for a day of profiles, small enough never to matter to the process. */
const CACHE_MAX = 500

interface GeoResult {
  label: string | null
  city?: string
  region?: string
  country?: string
}

const cache = new Map<string, { at: number; result: GeoResult }>()

/** A LAN or loopback address has no public location to look up. */
function isPrivateAddress(ip: string): boolean {
  if (ip === '::1' || ip === '127.0.0.1' || ip.startsWith('127.')) return true
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true
  // Unique-local and link-local IPv6.
  if (/^f[cd]/i.test(ip) || /^fe80:/i.test(ip)) return true
  return false
}

function isPlausibleAddress(ip: string): boolean {
  if (ip.length > 45) return false
  return /^[0-9a-fA-F.:]+$/.test(ip)
}

export async function GET(request: Request) {
  if (!(await getAdminSessionToken())) {
    return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  }

  const ip = new URL(request.url).searchParams.get('ip')?.trim() ?? ''

  if (!ip || !isPlausibleAddress(ip)) {
    return NextResponse.json({ label: null, reason: 'invalid' } satisfies GeoResult & { reason: string })
  }
  if (isPrivateAddress(ip)) {
    return NextResponse.json({ label: 'Local network' } satisfies GeoResult)
  }

  const hit = cache.get(ip)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.result)
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
    const res = await fetch(`${PROVIDER}/${encodeURIComponent(ip)}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
    clearTimeout(timer)

    if (!res.ok) return NextResponse.json({ label: null } satisfies GeoResult)

    const data = (await res.json()) as {
      success?: boolean
      city?: string
      region?: string
      country?: string
    }
    if (data.success === false) return NextResponse.json({ label: null } satisfies GeoResult)

    const parts = [data.city, data.region, data.country].filter(
      (part): part is string => Boolean(part && part.trim()),
    )
    // De-duplicate "Dhaka, Dhaka, Bangladesh" down to "Dhaka, Bangladesh".
    const unique = parts.filter((part, i) => parts.indexOf(part) === i)
    const result: GeoResult = {
      label: unique.length > 0 ? unique.join(', ') : null,
      ...(data.city ? { city: data.city } : {}),
      ...(data.region ? { region: data.region } : {}),
      ...(data.country ? { country: data.country } : {}),
    }
    // A Map keeps insertion order, so the first key is the oldest lookup.
    cache.delete(ip)
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(ip, { at: Date.now(), result })
    return NextResponse.json(result)
  } catch {
    // A lookup that fails is a missing label, never a broken profile.
    return NextResponse.json({ label: null } satisfies GeoResult)
  }
}
