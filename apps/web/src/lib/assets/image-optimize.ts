import { PRODUCT_IMAGE_PLACEHOLDER } from '@/lib/assets/brand'
import { sanitizeRemoteImageUrl } from '@/lib/assets/images'

/** Warm light canvas (#f2efea) shown while a photo loads. Was solid black, which
 *  painted every loading card and gallery as a black box. */
export const IMAGE_BLUR_PLACEHOLDER =
  'data:image/jpeg;base64,/9j/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAIAAoDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKyAJP/Z'

export const IMAGE_QUALITY = {
  card: 86,
  cardMobile: 82,
  gallery: 90,
  galleryMobile: 86,
  /** Was 92 @1920 — LCP killer on Contabo (Next image optimizer off).
   *  Keep preferred q=65–80 for heroes; cards stay sharper (86). */
  hero: 80,
  heroMobile: 72,
  thumb: 82,
  /** Category tiles and menu heroes render 260–320px — a card-width fetch is 3x too big. */
  tile: 78,
  lightbox: 92,
} as const

export const IMAGE_SIZES = {
  card: '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw',
  cardMobile: '(max-width: 640px) 50vw, 33vw',
  gallery: '(max-width: 1024px) 100vw, 55vw',
  galleryMobile: '100vw',
  hero: '100vw',
  heroMobile: '100vw',
  thumb: '72px',
  tile: '(max-width: 767px) 72vw, (max-width: 1279px) 28vw, 22vw',
  collection: '(max-width: 768px) 50vw, 25vw',
  lightbox: 'min(100vw, 1400px)',
} as const

export type ImageProfile = keyof typeof IMAGE_QUALITY

const REMOTE_WIDTH: Record<ImageProfile, number> = {
  // Shop grid renders cards ~286-396px (4-col, max-width 1720px) — 720 covers
  // 2x DPI at typical widths without re-fetching a near-full 900-1000px photo.
  card: 720,
  cardMobile: 480,
  // Rendered at 267px desktop / ~72vw mobile. 480 covers 2x DPI on a phone and
  // still beats the 900px original these images ship with by ~3.5x in bytes.
  tile: 480,
  gallery: 1200,
  galleryMobile: 828,
  hero: 1600,
  heroMobile: 828,
  thumb: 160,
  lightbox: 1600,
}

/**
 * Widths the admin upload pipeline writes, widest first. It only emits a width
 * the source can actually fill, so a 1200px master has no `.w1600.` sibling —
 * asking for one 404s. `nextSmallerVariantWidth` walks back down this ladder.
 */
export const PRODUCT_VARIANT_WIDTHS = [1600, 1200, 828, 480, 160] as const

/** Prebuilt product pipeline widths (admin upload). */
const PRODUCT_VARIANT_WIDTH: Record<ImageProfile, number> = {
  thumb: 160,
  tile: 480,
  cardMobile: 480,
  card: 828,
  galleryMobile: 828,
  gallery: 1200,
  heroMobile: 828,
  hero: 1600,
  /* Matches `gallery`, so opening the lightbox reuses the variant the page has
     already fetched — instant, and it exists for every master the pipeline
     accepts (1600 only exists for masters wider than 1600). */
  lightbox: 1200,
}

/*
 * Sized variants live beside the master in whichever folder the upload landed
 * in — `products`, the per-department `products-men` … folders, and `media`
 * for library uploads. Matching only `products/` meant every variant the
 * pipeline had already written for the other folders was ignored and the
 * full-size master was served instead.
 */
const PRODUCT_VARIANT_RE =
  /\/uploads\/(products(?:-[a-z0-9-]+)?|media)\/([^/]+)\.w(\d+)\.(webp|avif)(?:\?.*)?$/i

function productPipelinePathOnly(url: string): string {
  if (!url.startsWith('http')) return url
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}

/**
 * Map `/uploads/products/{id}.w1200.webp` → sibling size for the render profile.
 * Legacy single-file uploads (no `.wN.`) pass through unchanged.
 */
export function pickProductUploadVariant(
  url: string,
  profile: ImageProfile = 'card',
  format: 'webp' | 'avif' = 'webp',
): string {
  const match = productPipelinePathOnly(url).match(PRODUCT_VARIANT_RE)
  if (!match) return url
  const folder = match[1]
  const id = match[2]
  const target = PRODUCT_VARIANT_WIDTH[profile] ?? 1200
  return `/uploads/${folder}/${id}.w${target}.${format}`
}

/** Width baked into a pipeline variant URL, or null when it isn't one. */
export function productVariantWidth(url: string): number | null {
  const match = productPipelinePathOnly(url).match(PRODUCT_VARIANT_RE)
  if (!match) return null
  const width = Number(match[3])
  return Number.isFinite(width) ? width : null
}

/** Same pipeline variant at an explicit width — used to step down after a 404. */
export function withProductVariantWidth(
  url: string,
  width: number,
  format: 'webp' | 'avif' = 'webp',
): string {
  const match = productPipelinePathOnly(url).match(PRODUCT_VARIANT_RE)
  if (!match) return url
  return `/uploads/${match[1]}/${match[2]}.w${width}.${format}`
}

/** Next narrower width the pipeline could have written, or null at the bottom. */
export function nextSmallerVariantWidth(width: number): number | null {
  return PRODUCT_VARIANT_WIDTHS.find((candidate) => candidate < width) ?? null
}

/** True when URL is a Phase-1 product pipeline variant (webp/avif sized file). */
export function isProductPipelineSrc(url: string | null | undefined): boolean {
  if (!url) return false
  return PRODUCT_VARIANT_RE.test(productPipelinePathOnly(url))
}

export function mobileImageProfile(profile: ImageProfile): ImageProfile {
  if (profile === 'hero') return 'heroMobile'
  if (profile === 'card') return 'cardMobile'
  if (profile === 'gallery') return 'galleryMobile'
  /* Phones show the gallery at the 828 variant; asking the lightbox for 1200
     there started a second, slow download and the lightbox opened black. Reuse
     the file the gallery already has so it opens instantly. */
  if (profile === 'lightbox') return 'galleryMobile'
  return profile
}

function isOptimizableRemote(url: string): boolean {
  return (
    url.includes('images.unsplash.com') ||
    url.includes('cdn.splaro.com') ||
    url.includes('placehold.co')
  )
}

/** Normalize remote URLs for sharper, lighter delivery. Local product pipeline picks sibling sizes. */
export function optimizeImageSrc(
  url: string | null | undefined,
  profile: ImageProfile = 'card',
  fallback: string = PRODUCT_IMAGE_PLACEHOLDER,
  opts?: { allowStockMedia?: boolean },
): string {
  const sanitized = sanitizeRemoteImageUrl(url, fallback, opts)
  if (!sanitized) return sanitized

  // Product pipeline variants — works for absolute or path-only URLs.
  const pathOnly = productPipelinePathOnly(sanitized)

  if (PRODUCT_VARIANT_RE.test(pathOnly)) {
    return sanitizeRemoteImageUrl(
      pickProductUploadVariant(pathOnly, profile, 'webp'),
      fallback,
      opts,
    )
  }

  if (sanitized.startsWith('/') || sanitized.startsWith('data:')) {
    return sanitized
  }

  const width = REMOTE_WIDTH[profile]
  const quality = IMAGE_QUALITY[profile]

  // Aarong media CDN: request only the width we render instead of the stored 1920px original.
  if (sanitized.includes('media.aarong.com')) {
    try {
      const parsed = new URL(sanitized)
      parsed.searchParams.set('width', String(width))
      parsed.searchParams.set('height', '')
      parsed.searchParams.set('optimize', 'high')
      return parsed.toString()
    } catch {
      return sanitized
    }
  }

  if (!isOptimizableRemote(sanitized)) return sanitized

  const base = sanitized.split('?')[0]!
  return `${base}?w=${width}&q=${quality}&auto=format&fit=max`
}
