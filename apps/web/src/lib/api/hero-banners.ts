import type { HeroBanner } from '@/lib/api/banners'
import { canonicalizeHeroMediaUrl, isHeroVideoUrl } from '@splaro/config'
import { preferLocalHeroSrc } from '@/lib/assets/hero-cdn'

function sanitizeHeroBanner(banner: HeroBanner): HeroBanner {
  const image = canonicalizeHeroMediaUrl(banner.image?.trim() || '')
  if (!image) return banner
  const withCanonical = image === banner.image ? banner : { ...banner, image }
  if (isHeroVideoUrl(image)) return withCanonical
  return { ...withCanonical, image: preferLocalHeroSrc(image) }
}

export function resolveHeroBanners(apiBanners: HeroBanner[]): HeroBanner[] {
  return apiBanners
    .filter((banner) => banner.image?.trim())
    .map((banner) => sanitizeHeroBanner(banner))
}

/**
 * Inline style that holds the hero crop on the admin's focal point. The hero is
 * a tall full-width box, so a wide banner gets cropped; a banner with words on
 * one side keeps them only if the crop (and the 1.1× zoom) centre there.
 * `undefined` keeps the stylesheet's centre crop — how slides without a focal
 * point have always rendered.
 */
export function heroFocalStyle(
  banner: Pick<HeroBanner, 'focalX' | 'focalY'> | undefined,
): { objectPosition: string; transformOrigin: string } | undefined {
  const x = banner?.focalX
  const y = banner?.focalY
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return undefined
  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  const position = `${(clamp(x) * 100).toFixed(1)}% ${(clamp(y) * 100).toFixed(1)}%`
  return { objectPosition: position, transformOrigin: position }
}

/** Merchant copy only — never invent SPLARO / luxury fallback lines. */
export function heroSlideCopy(banner: Pick<HeroBanner, 'title' | 'subtitle' | 'linkUrl'>) {
  return {
    title: banner.title?.trim() ?? '',
    subtitle: banner.subtitle?.trim() ?? '',
    href: banner.linkUrl?.trim() ?? '',
  }
}
