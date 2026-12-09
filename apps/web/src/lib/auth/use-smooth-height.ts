'use client'

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * Eases an element between the heights of two views when `viewKey` changes.
 *
 * Uses the Web Animations API instead of an inline height: the element stays
 * `height: auto` throughout, so a cancelled or throttled animation can never
 * leave the card clipped or blank.
 */
export function useSmoothHeight(
  ref: RefObject<HTMLElement | null>,
  viewKey: string,
  enabled: boolean,
): void {
  const settledHeight = useRef<number | null>(null)
  const running = useRef<Animation | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      // Mid-flight sizes are the animation's own; only remember resting ones.
      if (running.current?.playState !== 'running') settledHeight.current = el.offsetHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])

  useIsoLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = settledHeight.current
    const to = el.offsetHeight
    settledHeight.current = to
    if (!enabled || from === null || Math.abs(from - to) < 2 || !el.animate) return

    const animation = el.animate(
      [
        { height: `${from}px`, overflowY: 'clip' },
        { height: `${to}px`, overflowY: 'clip' },
      ],
      { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
    running.current = animation
    return () => animation.cancel()
    // `enabled` flips once after hydration; that alone must not start an animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey])
}
