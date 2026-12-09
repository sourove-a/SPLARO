'use client'

import { useEffect } from 'react'
import { PRESS, pressScaleFor } from '@/lib/motion/press'

const PRESS_SELECTOR = [
  'button',
  'a[href]',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '[role="option"]',
  'input[type="submit"]',
  'input[type="button"]',
  'input[type="reset"]',
].join(', ')

/** A product card presses as one piece — image and copy together. */
const CARD_SELECTOR = '.splaro-card, .pc-shell, .shop-product-card'

function resolvePressTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null
  const control = node.closest<HTMLElement>(PRESS_SELECTOR)
  if (!control) return null
  if (control.closest('[data-no-press]')) return null
  if ((control as HTMLButtonElement).disabled) return null
  if (control.getAttribute('aria-disabled') === 'true') return null

  if (control.tagName === 'A') {
    const card = control.closest<HTMLElement>(CARD_SELECTOR)
    if (card) return card
  }

  // Links inside running text: a transform does nothing on an inline box.
  if (getComputedStyle(control).display === 'inline') return null
  return control
}

function currentScale(el: HTMLElement): number {
  const value = Number.parseFloat(getComputedStyle(el).scale)
  return Number.isFinite(value) ? value : 1
}

/**
 * Global press cushion — one listener set for the whole storefront.
 *
 * Drives only the `scale` property through the Web Animations API, so it never
 * touches a component's own `transition` (colour, background and shadow fades
 * keep working) and never moves layout. Components that run their own Motion
 * `whileTap` animate opacity, which composes with this.
 *
 * Windows stays flat on purpose (see `performance.css`), as does reduced motion.
 */
export function GlobalPressFeedback() {
  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const running = new WeakMap<HTMLElement, Animation>()
    const releaseTimers = new WeakMap<HTMLElement, number>()

    let pressed: { el: HTMLElement; startedAt: number } | null = null
    let pending: { timer: number; start: () => void } | null = null
    let origin: { x: number; y: number } | null = null

    const play = (el: HTMLElement, to: number, duration: number, easing: string) => {
      const from = currentScale(el)
      running.get(el)?.cancel()
      let anim: Animation
      try {
        anim = el.animate([{ scale: String(from) }, { scale: String(to) }], {
          duration,
          easing,
          fill: 'forwards',
        })
      } catch {
        return
      }
      running.set(el, anim)
      if (to !== 1) return
      // Back at rest: drop the held value so the stylesheet owns `scale` again.
      anim.finished
        .then(() => {
          if (running.get(el) !== anim) return
          anim.cancel()
          running.delete(el)
        })
        .catch(() => {})
    }

    const rise = (el: HTMLElement) => play(el, 1, PRESS.releaseMs, PRESS.releaseEase)

    const clearPending = () => {
      if (!pending) return
      window.clearTimeout(pending.timer)
      pending = null
    }

    /** Finger lifted on the control: finish the dip, then settle back. */
    const release = () => {
      origin = null
      const current = pressed
      pressed = null
      if (!current) return
      const wait = PRESS.minHoldMs - (performance.now() - current.startedAt)
      if (wait <= 0) {
        rise(current.el)
        return
      }
      const timer = window.setTimeout(() => {
        releaseTimers.delete(current.el)
        rise(current.el)
      }, wait)
      releaseTimers.set(current.el, timer)
    }

    /** Scroll, drag or lost focus: no pulse, just let it rise. */
    const cancel = () => {
      origin = null
      clearPending()
      const current = pressed
      pressed = null
      if (current) rise(current.el)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (reduceMotion.matches) return
      if (document.documentElement.getAttribute('data-os') === 'windows') return

      const target = resolvePressTarget(event.target)
      if (!target) return

      cancel()
      const rect = target.getBoundingClientRect()
      const scale = pressScaleFor(rect.width, rect.height, window.innerWidth * window.innerHeight)
      if (scale === null) return

      origin = { x: event.clientX, y: event.clientY }
      const start = () => {
        pending = null
        const timer = releaseTimers.get(target)
        if (timer !== undefined) {
          window.clearTimeout(timer)
          releaseTimers.delete(target)
        }
        pressed = { el: target, startedAt: performance.now() }
        play(target, scale, PRESS.downMs, PRESS.downEase)
      }

      if (event.pointerType === 'mouse') {
        start()
        return
      }
      pending = { timer: window.setTimeout(start, PRESS.touchDelayMs), start }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!origin || !event.isPrimary) return
      const moved = Math.hypot(event.clientX - origin.x, event.clientY - origin.y)
      if (moved > PRESS.cancelMovePx) cancel()
    }

    const onPointerUp = (event: PointerEvent) => {
      if (!event.isPrimary) return
      if (pending) {
        // A tap shorter than the touch delay still gets the full cushion.
        const { start } = pending
        clearPending()
        start()
      }
      release()
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') cancel()
    }

    // iOS Safari only applies `:active` once a touchstart listener exists.
    // The stylesheet's own pressed colours and opacity depend on it.
    const noop = () => {}

    const capturePassive: AddEventListenerOptions = { capture: true, passive: true }
    document.addEventListener('touchstart', noop, { passive: true })
    document.addEventListener('pointerdown', onPointerDown, capturePassive)
    document.addEventListener('pointermove', onPointerMove, capturePassive)
    document.addEventListener('pointerup', onPointerUp, capturePassive)
    document.addEventListener('pointercancel', cancel, capturePassive)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', cancel)

    return () => {
      clearPending()
      document.removeEventListener('touchstart', noop)
      document.removeEventListener('pointerdown', onPointerDown, { capture: true })
      document.removeEventListener('pointermove', onPointerMove, { capture: true })
      document.removeEventListener('pointerup', onPointerUp, { capture: true })
      document.removeEventListener('pointercancel', cancel, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', cancel)
    }
  }, [])

  return null
}
