'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StorefrontImage } from '@/components/ui/StorefrontImage'
import { useReducedMotion } from '@/lib/motion/react'
import Link from 'next/link'
import type { HeroBanner } from '@/lib/api/banners'
import { heroFocalStyle, heroSlideCopy } from '@/lib/api/hero-banners'
import { LiquidGlassNavButton } from '@/components/ui/LiquidGlass/LiquidGlassNavButton'
import { cn } from '@/lib/utils/cn'
import {
  classifyHeroMedia,
  isDirectVideoUrl,
  isHeroVideoUrl,
  normalizeHeroVideoUrl,
  pexelsVideoPosterUrl,
  youtubeEmbedUrl,
  youtubePosterUrl,
  vimeoEmbedUrl,
  vimeoPosterUrl,
} from '@splaro/config'
import { optimizeImageSrc } from '@/lib/assets/image-optimize'
import { preferLocalHeroSrc, resolveLocalHeroVariants } from '@/lib/assets/hero-cdn'
import { isConfirmedSoftwareRenderer, isWindowsOS } from '@/lib/earth/globe-performance'
import { useMobileViewport, isMobileViewport, useMounted } from '@/lib/hooks/use-mobile-viewport'

const SLIDE_DURATION_MS = 7500
/** Opt-out: NEXT_PUBLIC_HERO_AUTOPLAY=0 — default on for premium auto-advance. */
const HERO_AUTOPLAY_ENABLED =
  process.env.NEXT_PUBLIC_HERO_AUTOPLAY?.trim() !== '0' &&
  process.env.NEXT_PUBLIC_HERO_AUTOPLAY?.trim().toLowerCase() !== 'false'
// Must match --hero-swipe in globals.css — this is the lock window that blocks
// re-triggering a transition mid-animation. Kept snappy (was 2000ms, felt janky).
const SWIPE_MS = 520

type SlideDirection = 'forward' | 'backward'

function slideDirection(from: number, to: number, total: number): SlideDirection {
  if (from === to || total <= 1) return 'forward'
  const forward = (to - from + total) % total
  const backward = (from - to + total) % total
  return forward <= backward ? 'forward' : 'backward'
}

export interface HeroSlide {
  id: string
  image: string
  /** Optional mobile asset for viewports ≤ 768px; 16:9 preserves full desktop framing. */
  mobileImage?: string
  video?: string
  /** Lighter rendition served to viewports ≤ 768px. */
  videoMobile?: string
  /** Crop centre the admin picked; undefined = the stylesheet's centre crop. */
  focal?: { objectPosition: string; transformOrigin: string }
  youtubeId?: string
  vimeoId?: string
  eyebrow: string
  title: string
  subtitle: string
  primaryHref: string
  primaryLabel: string
  secondaryHref: string
  secondaryLabel: string
}

/** Same-origin WebP when available; else Unsplash/CDN at sane width (never force 1920). */
function heroImageSrc(url: string): string {
  const trimmed = url.trim()
  if (!trimmed || isHeroVideoUrl(trimmed)) return trimmed
  const local = preferLocalHeroSrc(trimmed)
  if (local.startsWith('/')) return local
  return optimizeImageSrc(local, 'hero', local, { allowStockMedia: true })
}

function isBrandLogoPoster(url: string) {
  const trimmed = url.trim()
  // The generic product placeholder (grey bag icon) reads as broken imagery in
  // a full-bleed hero — treat it like "no poster" so the premium gradient shows.
  return (
    /splaro-logo-(white|dark)\.svg/i.test(trimmed) ||
    /placeholder-product\.(jpg|jpeg|png|svg|webp)/i.test(trimmed)
  )
}

function isLightweightHeroVideo(url: string): boolean {
  return /sd_\d+|_\d{3,4}_360_|_640_360_/i.test(url)
}

/** Ordered lightweight-first renditions — HD-first stalled paint and felt like a dead slider. */
function heroVideoSources(slide: HeroSlide, _mobile = false, _lightweight = false): string[] {
  const urls: string[] = []
  if (slide.videoMobile?.trim()) urls.push(slide.videoMobile.trim())
  if (slide.video?.trim()) {
    const normalized = normalizeHeroVideoUrl(slide.video.trim())
    if (normalized.videoMobile) urls.push(normalized.videoMobile)
    urls.push(normalized.video)
  }
  return [...new Set(urls.filter(Boolean))]
}

function resolveSlideVideo(media: string) {
  const classified = classifyHeroMedia(media)
  if (classified.youtubeId) return { youtubeId: classified.youtubeId }
  if (classified.vimeoId) return { vimeoId: classified.vimeoId }
  if (isDirectVideoUrl(media)) return normalizeHeroVideoUrl(media)
  return {}
}

function resolveSlidePoster(media: string, index: number, banner: HeroBanner) {
  const classified = classifyHeroMedia(media)
  if (classified.kind === 'image') return heroImageSrc(media)

  const mobilePoster = banner.mobileImage?.trim()
  if (mobilePoster && !isHeroVideoUrl(mobilePoster)) return heroImageSrc(mobilePoster)

  if (classified.youtubeId) return youtubePosterUrl(classified.youtubeId)
  if (classified.vimeoId) return vimeoPosterUrl(classified.vimeoId)
  const pexelsPoster = classified.poster ?? pexelsVideoPosterUrl(media)
  if (pexelsPoster) return pexelsPoster
  return ''
}

function mapBannerToSlide(banner: HeroBanner, index: number): HeroSlide {
  const media = banner.image?.trim() || ''
  const mobileMedia = banner.mobileImage?.trim() || ''
  const copy = heroSlideCopy(banner)
  const poster = resolveSlidePoster(media, index, banner)
  const videoConfig = resolveSlideVideo(media)
  const focal = heroFocalStyle(banner)

  return {
    id: banner.id,
    image: poster,
    ...(focal ? { focal } : {}),
    ...(!isHeroVideoUrl(mobileMedia) && mobileMedia
      ? { mobileImage: heroImageSrc(mobileMedia) }
      : {}),
    ...videoConfig,
    eyebrow: '',
    title: copy.title,
    subtitle: copy.subtitle,
    primaryHref: copy.href,
    primaryLabel: '',
    secondaryHref: copy.href,
    secondaryLabel: '',
  }
}

interface HeroSliderProps {
  initialBanners?: HeroBanner[]
}

const HERO_MEDIA_STYLE = {
  objectFit: 'cover' as const,
  objectPosition: 'center center',
}

function heroMediaStyle(focal: HeroSlide['focal']) {
  return focal ? { ...HERO_MEDIA_STYLE, ...focal } : HERO_MEDIA_STYLE
}

function youtubeCommand(win: Window | null, func: string, args: unknown[] = []) {
  if (!win) return
  win.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
}

/**
 * Ambient YouTube backdrop.
 *
 * `controls=0` hides the control bar but not the paused overlay — YouTube draws
 * its own prev / play / next buttons in the middle of the player the moment the
 * video is not playing, and the middle is exactly what the hero shows. Overscan
 * cannot push centred chrome out of frame, so the embed is revealed only while
 * frames are actually painting: on pause, end, or an autoplay refusal it is
 * hidden again and the poster takes over while playback is retried.
 */
function YouTubeAmbientEmbed({
  videoId,
  src,
  ready,
  active,
  onReady,
  onStall,
}: {
  videoId: string
  src: string
  ready: boolean
  active: boolean
  onReady: () => void
  onStall: () => void
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)

  const keepPlaying = useCallback(() => {
    const win = frameRef.current?.contentWindow ?? null
    youtubeCommand(win, 'mute')
    youtubeCommand(win, 'playVideo')
  }, [])

  useEffect(() => {
    if (!active) return
    const onMessage = (event: MessageEvent) => {
      if (typeof event.origin !== 'string' || !event.origin.includes('youtube')) return
      let payload: { event?: string; info?: number | { playerState?: number } } | null = null
      try {
        payload =
          typeof event.data === 'string'
            ? (JSON.parse(event.data) as { event?: string; info?: number | { playerState?: number } })
            : null
      } catch {
        return
      }
      if (!payload) return
      if (payload.event === 'onReady' || payload.event === 'initialDelivery') {
        keepPlaying()
        return
      }
      const state =
        typeof payload.info === 'number' ? payload.info : payload.info?.playerState
      // 1 playing — reveal the video now that frames are actively painting
      if (state === 1) {
        onReady()
      }
      // 0 ended · 2 paused · -1 unstarted — YouTube is drawing its overlay over
      // the hero right now. Hide the embed behind the poster first, then ask it
      // to resume; the reveal comes back on the next state 1.
      if (state === 0 || state === 2 || state === -1) {
        onStall()
        keepPlaying()
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [active, keepPlaying, onReady, onStall])

  useEffect(() => {
    if (!active) return
    keepPlaying()
    const timer = setInterval(keepPlaying, 3000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') keepPlaying()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, keepPlaying, src])

  return (
    <div
      className={cn('hero-bg-video hero-bg-embed', ready && active && 'hero-bg-video--ready')}
      aria-hidden={!active}
    >
      <iframe
        ref={frameRef}
        src={src}
        title=""
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        loading="eager"
        referrerPolicy="strict-origin-when-cross-origin"
        tabIndex={-1}
        onLoad={() => {
          keepPlaying()
          frameRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'listening', id: videoId }),
            '*',
          )
          setTimeout(() => {
            onReady()
            keepPlaying()
          }, 1500)
        }}
      />
    </div>
  )
}

function useAllowHeroVideo(): boolean {
  // Default false — phones must not flash a <video> before the gate resolves.
  const [allow, setAllow] = useState(false)

  useLayoutEffect(() => {
    const sync = () => {
      const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
        .connection
      const saveData = conn?.saveData === true
      const slowLink = conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g'
      /** Low-power / save-data lite profile — images only. Re-check when data-perf flips. */
      const lite = document.documentElement.getAttribute('data-perf') === 'lite'
      const isWin = isWindowsOS()
      // A *confirmed* software rasterizer (SwiftShader/llvmpipe/RDP basic
      // driver) cannot composite hero video smoothly. This deliberately does
      // NOT use isSoftwareRenderer(): that returns true whenever WebGL is
      // merely unavailable, which is common on Windows with hardware
      // acceleration disabled or a blocklisted driver — machines that decode
      // H.264 perfectly well. Gating on it left every such Windows user
      // looking at a still poster.
      const softwareRenderer = isConfirmedSoftwareRenderer()
      // GlobalDeviceUx sets data-perf=lite for all touch UIs — that must NOT kill hero video.
      // Mobile/tablet/Windows play via lightweight chain; save-data, 2G, or software rendering stay off.
      const isTouchUi =
        window.matchMedia('(max-width: 1023px)').matches ||
        window.matchMedia('(pointer: coarse)').matches
      // Windows boot uses the lite paint profile for glass/scroll safety. That
      // profile must not disable video on hardware-accelerated Windows; Windows
      // receives the 540p rendition below instead of the 12.8MB HD source.
      const liteBlocksVideo = lite && !isTouchUi && !isWin
      setAllow(!saveData && !slowLink && !liteBlocksVideo && !softwareRenderer)
    }

    sync()
    const html = document.documentElement
    const observer = new MutationObserver((records) => {
      if (records.some((r) => r.type === 'attributes' && r.attributeName === 'data-perf')) sync()
    })
    observer.observe(html, { attributes: true, attributeFilter: ['data-perf'] })
    window.addEventListener('orientationchange', sync)
    return () => {
      observer.disconnect()
      window.removeEventListener('orientationchange', sync)
    }
  }, [])

  return allow
}

function warmHeroSlideMedia(slides: HeroSlide[], eagerOnly?: Set<number>) {
  if (typeof window === 'undefined') return
  const mobile = isMobileViewport()

  const warmImage = (slide: HeroSlide) => {
    if (slide.image.trim() && !isBrandLogoPoster(slide.image)) {
      if (mobile && slide.mobileImage?.trim()) {
        const img = new window.Image()
        img.decoding = 'async'
        img.src = slide.mobileImage
        return
      }
      const local = resolveLocalHeroVariants(slide.image)
      const img = new window.Image()
      img.decoding = 'async'
      img.src = local ? (mobile ? local.mobile : local.desktop) : optimizeImageSrc(slide.image, 'hero')
    }
  }

  const warmDeferred = () => {
    slides.forEach((slide, i) => {
      if (eagerOnly?.has(i)) return
      warmImage(slide)
    })
  }

  if (eagerOnly && eagerOnly.size > 0) {
    for (const i of eagerOnly) {
      const slide = slides[i]
      if (slide) warmImage(slide)
    }
    // Windows / lite: skip warming every remaining hero — ANGLE + decode stutters scroll.
    const isWin = /Windows/i.test(navigator.userAgent || '')
    const lite = document.documentElement.getAttribute('data-perf') === 'lite'
    if (mobile || isWin || lite) return

    const schedule =
      typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback
        : (cb: () => void) => window.setTimeout(cb, 2000)
    schedule(warmDeferred)
    return
  }

  slides.forEach(warmImage)
}

const warmedHeroVideos = new Set<string>()

function warmHeroVideo(url: string) {
  if (typeof window === 'undefined' || !url) return
  // Never warm multi-MB HD — that raced the visible <video> and slowed first paint.
  if (!isLightweightHeroVideo(url)) return
  if (warmedHeroVideos.has(url)) return
  warmedHeroVideos.add(url)
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.muted = true
  video.playsInline = true
  video.src = url
  video.load()
}

function HeroStaticBackdrop({
  src,
  mobileSrc,
  priority,
  eager,
  focal,
}: {
  src: string
  mobileSrc?: string | undefined
  priority: boolean
  eager?: boolean
  focal?: HeroSlide['focal']
}) {
  const [failed, setFailed] = useState(false)
  const mediaStyle = heroMediaStyle(focal)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (!src.trim() || isBrandLogoPoster(src) || failed) {
    return <div className="hero-bg-fallback" aria-hidden />
  }

  if (mobileSrc?.trim() && !isBrandLogoPoster(mobileSrc)) {
    return (
      <picture>
        <source media="(max-width: 768px)" srcSet={mobileSrc} />
        <img
          src={src}
          alt=""
          className="hero-bg-image"
          width={1600}
          height={900}
          sizes="100vw"
          fetchPriority={priority ? 'high' : 'auto'}
          loading={priority || eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          style={mediaStyle}
          onError={() => setFailed(true)}
        />
      </picture>
    )
  }

  const local = resolveLocalHeroVariants(src)
  if (local) {
    return (
      <picture>
        <source media="(max-width: 768px)" srcSet={local.mobile} type="image/webp" />
        <img
          src={local.desktop}
          alt=""
          className="hero-bg-image"
          width={1600}
          height={900}
          sizes="100vw"
          fetchPriority={priority ? 'high' : 'auto'}
          loading={priority || eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          style={mediaStyle}
          onError={() => setFailed(true)}
        />
      </picture>
    )
  }

  return (
    <StorefrontImage
      src={src}
      alt=""
      profile="hero"
      fill
      priority={priority}
      loading={priority || eager ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      className="hero-bg-image"
      withBlur={false}
      reveal={false}
      style={mediaStyle}
      draggable={false}
      allowStockMedia
      onError={() => setFailed(true)}
    />
  )
}

function HeroBackground({
  slide,
  isActive,
  playbackActive = isActive,
  priority,
  allowVideo,
}: {
  slide: HeroSlide
  isActive: boolean
  playbackActive?: boolean
  priority: boolean
  allowVideo: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [videoFailed, setVideoFailed] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const [sourceIndex, setSourceIndex] = useState(0)
  /** Mount <video> as soon as the slide is active — no idle defer (owner: zero lag). */
  const [videoUnlocked, setVideoUnlocked] = useState(false)
  const isMobile = useMobileViewport()
  const mounted = useMounted()
  const mobileActive = mounted && isMobile
  const windowsActive = mounted && isWindowsOS()
  const sourceChain = useMemo(
    () => heroVideoSources(slide, mobileActive, windowsActive),
    [slide, mobileActive, windowsActive],
  )
  const videoSrc = sourceChain[sourceIndex]
  const embedSrc = slide.youtubeId
    ? youtubeEmbedUrl(slide.youtubeId, typeof window === 'undefined' ? undefined : window.location.origin)
    : slide.vimeoId
      ? vimeoEmbedUrl(slide.vimeoId)
      : null
  const posterCandidate = mobileActive && slide.mobileImage?.trim() ? slide.mobileImage : slide.image
  const poster =
    posterCandidate.trim() && !isBrandLogoPoster(posterCandidate) ? posterCandidate : undefined

  useLayoutEffect(() => {
    if (!allowVideo || !isActive) {
      setVideoUnlocked(false)
      return
    }
    // Instant unlock before paint — poster still covers until video ready.
    setVideoUnlocked(true)
  }, [allowVideo, isActive, slide.id])

  const mountEmbed = Boolean(mounted && embedSrc && allowVideo && videoUnlocked && isActive)
  const mountVideo = Boolean(
    mounted &&
      videoSrc &&
      !embedSrc &&
      !videoFailed &&
      allowVideo &&
      videoUnlocked &&
      // Only the active slide mounts <video> — never decode current+next HD clips together.
      isActive,
  )

  useEffect(() => {
    setVideoFailed(false)
    setVideoReady(false)
    setSourceIndex(0)
  }, [slide.id, mobileActive])

  const failUnlessAborted = (err: unknown) => {
    // AbortError: superseded load/play. NotAllowedError: Chrome autoplay gate —
    // stay on poster until a user gesture retries (handlers below); do not mark failed.
    if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'NotAllowedError'))
      return
    setVideoFailed(true)
  }

  const markVideoReady = useCallback(() => {
    setVideoReady(true)
  }, [])

  /** Paused / ended embed — fall back to the poster rather than show its chrome. */
  const markVideoStalled = useCallback(() => {
    setVideoReady(false)
  }, [])

  const tryPlay = useCallback(() => {
    const video = videoRef.current
    if (!video || !playbackActive || !mountVideo) return
    // Chrome requires the muted flag as a property before play(), not only the attribute.
    video.muted = true
    video.defaultMuted = true
    void video.play().catch(failUnlessAborted)
  }, [playbackActive, mountVideo])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !videoSrc || videoFailed || !mountVideo) return

    if (playbackActive) {
      // Only kick a fresh load from HAVE_NOTHING. Chrome + preload=metadata often
      // parks at HAVE_METADATA; treating that as "not enough" and calling load()
      // again aborts the buffer mid-flight — Edge/Firefox still play, Chrome stays
      // on the still poster forever.
      if (video.readyState === HTMLMediaElement.HAVE_NOTHING) {
        video.load()
      }
      tryPlay()
      return
    }

    video.pause()
  }, [playbackActive, videoSrc, videoFailed, mountVideo, tryPlay])

  // If the remote clip stalls, drop it fast — poster is already painted; don't burn bandwidth.
  useEffect(() => {
    if (!mountVideo || !playbackActive || videoFailed || videoReady) return
    const timer = window.setTimeout(() => {
      const video = videoRef.current
      if (!video) return
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return
      try {
        video.pause()
        video.removeAttribute('src')
        video.load()
      } catch {
        /* ignore */
      }
      setVideoFailed(true)
    }, 4500)
    return () => window.clearTimeout(timer)
  }, [mountVideo, playbackActive, videoFailed, videoReady, videoSrc])

  useEffect(() => {
    if (!mountVideo || !playbackActive) return

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && playbackActive) tryPlay()
    }

    const onUserGesture = () => tryPlay()

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('touchstart', onUserGesture, { capture: true, passive: true })
    window.addEventListener('scroll', onUserGesture, { capture: true, passive: true })
    window.addEventListener('pointerdown', onUserGesture, { capture: true, passive: true })

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('touchstart', onUserGesture, { capture: true })
      window.removeEventListener('scroll', onUserGesture, { capture: true })
      window.removeEventListener('pointerdown', onUserGesture, { capture: true })
    }
  }, [mountVideo, playbackActive, tryPlay])

  const onVideoError = () => {
    const next = sourceIndex + 1
    if (next < sourceChain.length) {
      setSourceIndex(next)
      setVideoReady(false)
      return
    }
    setVideoFailed(true)
  }

  return (
    <>
      <HeroStaticBackdrop
        src={slide.image}
        mobileSrc={slide.mobileImage}
        priority={priority}
        eager={isActive}
        focal={slide.focal}
      />
      {mountEmbed && embedSrc && slide.youtubeId ? (
        <YouTubeAmbientEmbed
          videoId={slide.youtubeId}
          src={embedSrc}
          ready={videoReady && isActive}
          active={isActive}
          onReady={markVideoReady}
          onStall={markVideoStalled}
        />
      ) : mountEmbed && embedSrc ? (
        <div
          className={cn('hero-bg-video hero-bg-embed', videoReady && isActive && 'hero-bg-video--ready')}
          aria-hidden={!isActive}
        >
          <iframe
            src={embedSrc}
            title=""
            allow="autoplay; encrypted-media"
            loading="eager"
            referrerPolicy="strict-origin-when-cross-origin"
            tabIndex={-1}
            onLoad={markVideoReady}
          />
        </div>
      ) : null}
      {mountVideo ? (
        <video
          key={videoSrc}
          ref={videoRef}
          className={cn('hero-bg-video', videoReady && isActive && 'hero-bg-video--ready')}
          style={heroMediaStyle(slide.focal)}
          muted
          loop
          playsInline
          autoPlay
          /* SD: auto. HD fallback: metadata only — full HD preload was the home-page lag. */
          preload={videoSrc && isLightweightHeroVideo(videoSrc) ? 'auto' : 'metadata'}
          disablePictureInPicture
          controls={false}
          {...(poster ? { poster } : {})}
          aria-hidden={!isActive}
          /* Direct src (no <source type>) — Chrome is stricter about declared MIME
             mismatches than Edge/Firefox sniffing. */
          src={videoSrc}
          onLoadedData={markVideoReady}
          onPlaying={markVideoReady}
          onCanPlay={(event) => {
            markVideoReady()
            if (!playbackActive) return
            const el = event.currentTarget
            el.muted = true
            void el.play().catch(failUnlessAborted)
          }}
          onError={onVideoError}
        />
      ) : null}
    </>
  )
}

export function HeroSlider({ initialBanners = [] }: HeroSliderProps) {
  const reducedMotion = useReducedMotion() === true
  const slides = useMemo(() => initialBanners.map(mapBannerToSlide), [initialBanners])
  const slidesSignature = useMemo(
    () => slides.map((s) => `${s.id}:${s.image}:${s.title}:${s.subtitle}`).join('|'),
    [slides],
  )

  const [index, setIndex] = useState(0)
  const [exitIndex, setExitIndex] = useState<number | null>(null)
  const [direction, setDirection] = useState<SlideDirection>('forward')
  const [paused, setPaused] = useState(false)
  const [inViewport, setInViewport] = useState(true)
  const [tabVisible, setTabVisible] = useState(true)
  const [ready, setReady] = useState(false)
  const [interacted, setInteracted] = useState(false)
  const allowVideo = useAllowHeroVideo()
  const heroRef = useRef<HTMLElement>(null)
  const sliderActive = inViewport && tabVisible
  const indexRef = useRef(index)
  const exitTimerRef = useRef<number | undefined>(undefined)
  const autoplayTimeoutRef = useRef<number | undefined>(undefined)
  const transitioningRef = useRef(false)
  const pendingIndexRef = useRef<number | null>(null)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const suppressSlideClickRef = useRef(false)
  const prefersHoverPauseRef = useRef(true)
  const slide = slides[Math.min(index, Math.max(slides.length - 1, 0))]
  const isTransitioning = exitIndex !== null

  indexRef.current = index

  const clearAutoplayTimer = useCallback(() => {
    window.clearTimeout(autoplayTimeoutRef.current)
    autoplayTimeoutRef.current = undefined
  }, [])

  const transitionToRef = useRef<(next: number) => void>(() => {})

  const resetAutoplayTimer = useCallback(() => {
    clearAutoplayTimer()
    if (
      !HERO_AUTOPLAY_ENABLED ||
      reducedMotion ||
      paused ||
      !sliderActive ||
      slides.length <= 1
    ) return
    // Single timeout (not interval) — restarts cleanly after manual next/prev/dot.
    autoplayTimeoutRef.current = window.setTimeout(() => {
      transitionToRef.current((indexRef.current + 1) % slides.length)
    }, SLIDE_DURATION_MS)
  }, [clearAutoplayTimer, paused, reducedMotion, sliderActive, slides.length])

  const transitionTo = useCallback(
    (next: number) => {
      if (!slides.length) return
      const normalized = ((next % slides.length) + slides.length) % slides.length
      const current = indexRef.current

      if (transitioningRef.current) {
        pendingIndexRef.current = normalized
        return
      }
      if (normalized === current) return

      transitioningRef.current = true
      pendingIndexRef.current = null
      setInteracted(true)
      setDirection(slideDirection(current, normalized, slides.length))
      setExitIndex(current)
      setIndex(normalized)
      resetAutoplayTimer()

      window.clearTimeout(exitTimerRef.current)
      exitTimerRef.current = window.setTimeout(() => {
        setExitIndex(null)
        transitioningRef.current = false

        const pending = pendingIndexRef.current
        pendingIndexRef.current = null
        if (pending !== null && pending !== indexRef.current) {
          window.requestAnimationFrame(() => transitionToRef.current(pending))
        }
      }, SWIPE_MS)
    },
    [resetAutoplayTimer, slides.length],
  )

  transitionToRef.current = transitionTo

  const goTo = useCallback(
    (next: number) => {
      transitionTo(next)
    },
    [transitionTo],
  )

  const goPrev = useCallback(() => {
    transitionTo(indexRef.current - 1)
  }, [transitionTo])

  const goNext = useCallback(() => {
    transitionTo(indexRef.current + 1)
  }, [transitionTo])

  useEffect(() => {
    setReady(true)
    // Windows desktop often parks the cursor on the hero without meaning to pause —
    // hover-pause made autoplay look “stuck” vs Mac. Keep hover-pause on Mac/others.
    const isWin = /Windows/i.test(navigator.userAgent || '')
    prefersHoverPauseRef.current =
      !isWin && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  }, [])

  useEffect(() => {
    const el = heroRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => setInViewport(entry?.isIntersecting ?? false),
      { threshold: 0.05, rootMargin: '0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [slides.length])

  useEffect(() => {
    const onTabVisibility = () => setTabVisible(!document.hidden)
    document.addEventListener('visibilitychange', onTabVisibility)
    return () => document.removeEventListener('visibilitychange', onTabVisibility)
  }, [])

  useEffect(() => {
    if (!slides.length) return
    // Eager: slide 0 + next only. Windows/lite skip idle-warm of the rest (see warmHeroSlideMedia).
    const eager = new Set([0, slides.length > 1 ? 1 : 0])
    warmHeroSlideMedia(slides, eager)
    const first = slides[0]
    if (!first) return
    const firstSources = heroVideoSources(first, isMobileViewport(), isWindowsOS())
    const firstVideo = firstSources[0] ?? first.video ?? ''
    if (firstVideo && allowVideo && !reducedMotion) warmHeroVideo(firstVideo)
  }, [slidesSignature, slides, allowVideo, reducedMotion])

  useEffect(() => {
    if (!slides.length) return
    const nextIndex = (index + 1) % slides.length
    // Images only for next-slide warm — never prefetch another remote mp4 while current plays.
    warmHeroSlideMedia(slides, new Set([index, nextIndex]))
  }, [index, slides])

  useEffect(() => {
    setIndex(0)
    setExitIndex(null)
    setDirection('forward')
    transitioningRef.current = false
    pendingIndexRef.current = null
  }, [slidesSignature])

  useEffect(() => {
    return () => {
      window.clearTimeout(exitTimerRef.current)
      clearAutoplayTimer()
    }
  }, [clearAutoplayTimer])

  // `index` in deps: one-shot timeout must reschedule after every advance (auto or manual).
  useEffect(() => {
    resetAutoplayTimer()
    return clearAutoplayTimer
  }, [resetAutoplayTimer, clearAutoplayTimer, index])

  const onTouchStart = useCallback((event: React.TouchEvent) => {
    suppressSlideClickRef.current = false
    setPaused(true)
    setInteracted(true)
    const touch = event.touches[0]
    if (!touch) return
    touchStartRef.current = { x: touch.clientX, y: touch.clientY }
  }, [])

  const resumeAfterTouch = useCallback(() => {
    touchStartRef.current = null
    setPaused(false)
  }, [])

  const onTouchEnd = useCallback(
    (event: React.TouchEvent) => {
      const start = touchStartRef.current
      const touch = event.changedTouches[0]
      touchStartRef.current = null
      // Resume autoplay after swipe/tap — must not stay paused forever.
      setPaused(false)
      if (!start || !touch || slides.length <= 1) return

      const deltaX = touch.clientX - start.x
      const deltaY = touch.clientY - start.y
      if (Math.abs(deltaX) < 36 || Math.abs(deltaX) < Math.abs(deltaY) * 1.05) return

      // A completed swipe must never also activate the slide link.
      suppressSlideClickRef.current = true
      window.setTimeout(() => {
        suppressSlideClickRef.current = false
      }, 500)
      setInteracted(true)
      if (deltaX < 0) goNext()
      else goPrev()
    },
    [goNext, goPrev, slides.length],
  )

  const onTouchCancel = useCallback(() => {
    resumeAfterTouch()
  }, [resumeAfterTouch])

  const onPointerCancel = useCallback(() => {
    resumeAfterTouch()
  }, [resumeAfterTouch])

  if (!slides.length || !slide) {
    return null
  }

  const progressPaused = paused || !sliderActive

  return (
    <section
      ref={heroRef}
      className="home-hero-slider"
      data-section="hero"
      data-slider-ready={ready ? 'true' : undefined}
      {...(interacted ? { 'data-slider-interacted': 'true' } : {})}
      data-direction={direction}
      {...(isTransitioning ? { 'data-transitioning': 'true' } : {})}
      aria-label="Hero carousel"
      aria-roledescription="carousel"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
      onPointerCancel={onPointerCancel}
      onMouseEnter={() => {
        if (prefersHoverPauseRef.current) setPaused(true)
      }}
      onMouseLeave={() => {
        if (prefersHoverPauseRef.current) setPaused(false)
      }}
    >
      <div className="home-hero-slider__stage">
        {slides.map((item, slideIndex) => {
          const isActive = slideIndex === index
          const isExiting = slideIndex === exitIndex
          const hasCopy = Boolean(item.title || item.subtitle)
          const media = (
            <>
              <div className="hero-slide__media">
                <div className="hero-slide__media-shell">
                  <HeroBackground
                    slide={item}
                    isActive={isActive}
                    playbackActive={isActive && sliderActive}
                    priority={slideIndex === 0}
                    allowVideo={allowVideo && !reducedMotion}
                  />
                </div>
              </div>
              <div className="hero-overlay" aria-hidden />
              {hasCopy ? (
                <div className="hero-content">
                  {item.title ? (
                    isActive ? (
                      <h1>{item.title}</h1>
                    ) : (
                      <p className="hero-title" aria-hidden="true">
                        {item.title}
                      </p>
                    )
                  ) : null}
                  {item.subtitle ? <p className="hero-subtitle">{item.subtitle}</p> : null}
                </div>
              ) : null}
            </>
          )

          return (
            <article
              key={item.id}
              className="hero-slide"
              data-active={isActive ? 'true' : 'false'}
              data-hero-copy={hasCopy ? 'on' : 'none'}
              {...(isExiting ? { 'data-exiting': 'true' } : {})}
              aria-hidden={!isActive}
              style={{ pointerEvents: isActive && !isTransitioning ? 'auto' : 'none' }}
            >
              {item.primaryHref ? (
                <Link
                  href={item.primaryHref}
                  className="hero-slide__link"
                  aria-label={item.title ? `${item.title} — explore collection` : 'Hero slide'}
                  tabIndex={isActive ? 0 : -1}
                  onClick={(event) => {
                    if (!suppressSlideClickRef.current) return
                    event.preventDefault()
                  }}
                >
                  {media}
                </Link>
              ) : (
                <div className="hero-slide__link">{media}</div>
              )}
            </article>
          )
        })}
      </div>

      {/* Gated on `ready`. The markup is server-rendered, so on a cold first
          visit these arrows are on screen and look pressable for the seconds it
          takes the bundle to arrive and hydrate — and a press in that window
          does nothing at all. Reporting that honestly is the difference between
          "still loading" and "this site is broken". */}
      {slides.length > 1 ? (
        <div className="hero-slide-arrows home-hero-slider__arrows" data-ready={ready ? 'true' : 'false'}>
          <LiquidGlassNavButton
            direction="left"
            size="lg"
            variant="glass-dark"
            overlay
            disabled={!ready}
            aria-label={ready ? 'Previous slide' : 'Slideshow still loading'}
            onClick={goPrev}
          />
          <LiquidGlassNavButton
            direction="right"
            size="lg"
            variant="glass-dark"
            overlay
            disabled={!ready}
            aria-label={ready ? 'Next slide' : 'Slideshow still loading'}
            onClick={goNext}
          />
        </div>
      ) : null}

      {slides.length > 1 ? (
        <div className="hero-slider-controls" data-ready={ready ? 'true' : 'false'}>
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={i === index ? 'hero-dot active' : 'hero-dot'}
              onClick={() => goTo(i)}
              disabled={!ready}
              aria-label={ready ? `Go to slide ${i + 1}` : 'Slideshow still loading'}
              aria-current={i === index ? 'true' : undefined}
            />
          ))}
          <div className="hero-progress" aria-hidden>
            <div
              key={`progress-${index}`}
              className={cn('hero-progress-fill', progressPaused && 'hero-progress-fill--paused')}
            />
          </div>
        </div>
      ) : null}
    </section>
  )
}
