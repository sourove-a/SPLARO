'use client'

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react'
import Image, { type ImageProps } from 'next/image'
import { PRODUCT_IMAGE_PLACEHOLDER } from '@/lib/assets/brand'
import {
  IMAGE_BLUR_PLACEHOLDER,
  IMAGE_QUALITY,
  IMAGE_SIZES,
  mobileImageProfile,
  nextSmallerVariantWidth,
  optimizeImageSrc,
  productVariantWidth,
  withProductVariantWidth,
  type ImageProfile,
} from '@/lib/assets/image-optimize'
import { useMobileViewport, useMounted } from '@/lib/hooks/use-mobile-viewport'
import { cn } from '@/lib/utils/cn'

type StorefrontImageProps = Omit<ImageProps, 'src' | 'placeholder' | 'blurDataURL'> & {
  src: string
  profile?: ImageProfile
  withBlur?: boolean
  fit?: 'contain' | 'cover'
  /** Allow Pexels/Unsplash sources (hero/editorial backdrops) — blocked by default for product imagery. */
  allowStockMedia?: boolean
  /**
   * Soft entrance once the photo has decoded: fade in while settling from a
   * slight zoom (see `.sf-image[data-sf-reveal]` in motion-language.css).
   * Only `fill` images take part, and never decorative `aria-hidden` layers
   * (hover crossfades own their opacity). Default on.
   */
  reveal?: boolean
}

type RevealPhase = 'idle' | 'pending' | 'shown'

/** How long `shown` keeps its entrance transition before handing back to the component's own. */
const REVEAL_SETTLE_MS = 1200

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * Flips once the first wave of hydrated images has committed. An image that
 * was server-rendered may already be painting when React attaches, so hiding
 * it would flash — those only reveal when they are still lazily waiting. An
 * image mounted after that (client navigation, quick view, a new grid page)
 * has never been on screen, so it can always reveal.
 */
let hydratedOnce = false

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function StorefrontImage({
  src,
  profile = 'card',
  quality,
  sizes,
  withBlur = true,
  fit,
  className,
  alt,
  allowStockMedia,
  priority,
  fetchPriority,
  reveal = true,
  onLoad,
  ...rest
}: StorefrontImageProps) {
  const isMobile = useMobileViewport()
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [clientMounted] = useState(() => hydratedOnce)
  const [revealPhase, setRevealPhase] = useState<RevealPhase>('idle')
  const revealEnabled =
    reveal && Boolean(rest.fill) && !rest['aria-hidden'] && (clientMounted || !priority)
  const mounted = useMounted()
  // Mobile-first until mount proves desktop — premium LCP (never start at 1920/900).
  const effectiveProfile =
    !mounted || isMobile ? mobileImageProfile(profile) : profile
  const requestedSrc = optimizeImageSrc(
    src,
    effectiveProfile,
    undefined,
    allowStockMedia ? { allowStockMedia: true } : undefined,
  )
  const [failed, setFailed] = useState(false)
  /*
   * The upload pipeline writes only the widths a master can fill, so a profile
   * can ask for a variant that was never generated. Falling straight to the
   * brand placeholder turned that 404 into a blank card; step down the ladder
   * instead and only give up once no narrower sibling is left.
   */
  const [fallbackWidth, setFallbackWidth] = useState<number | null>(null)
  const [triedRaw, setTriedRaw] = useState(false)
  const optimizedSrc = triedRaw
    ? src
    : fallbackWidth === null
      ? requestedSrc
      : withProductVariantWidth(requestedSrc, fallbackWidth)
  const activeWidth = triedRaw ? null : productVariantWidth(optimizedSrc)

  useEffect(() => {
    setFailed(false)
    setFallbackWidth(null)
    setTriedRaw(false)
  }, [requestedSrc, src])

  const handleError = () => {
    // Never leave a broken photo hidden; a retried src re-arms the reveal itself.
    setRevealPhase('idle')
    const smaller = activeWidth === null ? null : nextSmallerVariantWidth(activeWidth)
    if (smaller !== null) {
      setFallbackWidth(smaller)
    } else if (!triedRaw && src && optimizedSrc !== src) {
      // Fall back to original raw src before giving up
      setTriedRaw(true)
    } else {
      setFailed(true)
    }
  }

  useIsoLayoutEffect(() => {
    hydratedOnce = true
    const img = imgRef.current
    if (!revealEnabled || !img || prefersReducedMotion()) {
      setRevealPhase('idle')
      return
    }
    // Already decoded (cache, or painted before hydration) — show as is.
    setRevealPhase(img.complete && img.naturalWidth > 0 ? 'idle' : 'pending')
  }, [optimizedSrc, failed, revealEnabled])

  useEffect(() => {
    if (revealPhase !== 'shown') return
    const timer = window.setTimeout(() => setRevealPhase('idle'), REVEAL_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [revealPhase])

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    onLoad?.(event)
    setRevealPhase((phase) => (phase === 'pending' ? 'shown' : phase))
  }

  const useBlur = withBlur && (rest.fill !== undefined || (rest.width !== undefined && rest.height !== undefined))
  let priorityProps: Pick<ImageProps, 'priority' | 'fetchPriority'> = {}

  if (priority) {
    priorityProps = {
      priority: true,
      fetchPriority: fetchPriority ?? 'high',
    }
  } else if (fetchPriority) {
    priorityProps = { fetchPriority }
  }

  const sizeMap: Record<ImageProfile, string> = {
    card: IMAGE_SIZES.card,
    cardMobile: IMAGE_SIZES.cardMobile,
    gallery: IMAGE_SIZES.gallery,
    galleryMobile: IMAGE_SIZES.galleryMobile,
    hero: IMAGE_SIZES.hero,
    heroMobile: IMAGE_SIZES.heroMobile,
    thumb: IMAGE_SIZES.thumb,
    tile: IMAGE_SIZES.tile,
    lightbox: IMAGE_SIZES.lightbox,
  }

  return (
    <Image
      src={failed ? PRODUCT_IMAGE_PLACEHOLDER : optimizedSrc}
      ref={imgRef}
      alt={alt}
      onError={handleError}
      onLoad={handleLoad}
      {...(revealPhase !== 'idle' ? { 'data-sf-reveal': revealPhase } : {})}
      sizes={sizes ?? sizeMap[effectiveProfile]}
      quality={quality ?? IMAGE_QUALITY[effectiveProfile]}
      className={cn(
        'sf-image',
        fit === 'cover' && 'sf-image--cover',
        fit === 'contain' && 'sf-image--contain',
        className,
      )}
      {...priorityProps}
      {...(useBlur ? { placeholder: 'blur' as const, blurDataURL: IMAGE_BLUR_PLACEHOLDER } : {})}
      {...rest}
    />
  )
}

