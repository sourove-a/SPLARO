import { getServerApiBaseUrl } from '@splaro/config'
import { fetchWithTimeout, isCiOrProductionBuild } from '@/lib/server/build-safe-fetch'
import { upstreamFetchTimeoutMs } from '@/lib/server/fetch-timeouts'

const STORE_ID = process.env.NEXT_PUBLIC_STORE_ID ?? 'splaro'

export interface HeroBanner {
  id: string
  title?: string | null
  subtitle?: string | null
  image: string
  /** Lighter media (image or video) served to mobile viewports. */
  mobileImage?: string | null
  /** Hero crop centre set in admin, 0–1 from the left / top. Null = centre. */
  focalX?: number | null
  focalY?: number | null
  linkUrl?: string | null
  sortOrder: number
}

export async function fetchHeroBanners(): Promise<HeroBanner[]> {
  if (isCiOrProductionBuild()) {
    return []
  }

  const base = getServerApiBaseUrl()
  const url = `${base}/storefront/banners?storeId=${encodeURIComponent(STORE_ID)}`

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(url, {
        // 'storefront-banners' matches the tag the API pushes on banner writes
        // (revalidateStorefrontWeb) so hide/add reflects immediately.
        next: {
          revalidate: process.env.NODE_ENV === 'development' ? 0 : 15,
          tags: ['hero-banners', 'storefront-banners'],
        },
        timeoutMs: upstreamFetchTimeoutMs(),
      })
      if (!res?.ok) continue
      const data = (await res.json()) as { banners?: HeroBanner[] }
      return data.banners?.filter((banner) => banner.image?.trim()) ?? []
    } catch {
      /* retry once */
    }
  }

  return []
}
