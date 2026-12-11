'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { ROUTE_START_EVENT } from '@/lib/navigation/route-progress-event'

/** Below this a navigation feels instant — showing a bar would only flicker. */
const SHOW_DELAY_MS = 120
/** A navigation that never lands (blocked, offline, cancelled) must not leave the bar up. */
const GIVE_UP_MS = 10_000
const FINISH_MS = 420

type Phase = 'idle' | 'running' | 'finishing'

/**
 * Slim progress line along the top edge while a page is on its way.
 *
 * Starts when the App Router begins a navigation to another path (see
 * `instrumentation-client.ts`) and finishes when the pathname changes. Only
 * `transform` and `opacity` move, so it never competes with the page for
 * layout. Purely visual — reads no data and sends nothing anywhere.
 */
export function RouteProgress() {
  const pathname = usePathname()
  const [phase, setPhase] = useState<Phase>('idle')
  const phaseRef = useRef<Phase>('idle')
  const pending = useRef(false)
  const timers = useRef<{ show?: number; giveUp?: number; finish?: number }>({})
  const finishRef = useRef<() => void>(() => {})

  useEffect(() => {
    const go = (next: Phase) => {
      phaseRef.current = next
      setPhase(next)
    }
    const clearTimers = () => {
      window.clearTimeout(timers.current.show)
      window.clearTimeout(timers.current.giveUp)
      window.clearTimeout(timers.current.finish)
    }

    const finish = () => {
      if (!pending.current) return
      pending.current = false
      clearTimers()
      if (phaseRef.current !== 'running') return
      go('finishing')
      timers.current.finish = window.setTimeout(() => go('idle'), FINISH_MS)
    }
    finishRef.current = finish

    const onStart = (event: Event) => {
      const href = event instanceof CustomEvent && typeof event.detail === 'string' ? event.detail : ''
      let url: URL
      try {
        url = new URL(href, window.location.href)
      } catch {
        return
      }
      // A filter/sort query swap or #anchor on the same path loads no page,
      // and only a pathname change ends the bar.
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return

      clearTimers()
      pending.current = true
      timers.current.show = window.setTimeout(() => {
        if (pending.current) go('running')
      }, SHOW_DELAY_MS)
      timers.current.giveUp = window.setTimeout(finish, GIVE_UP_MS)
    }

    window.addEventListener(ROUTE_START_EVENT, onStart)
    return () => {
      window.removeEventListener(ROUTE_START_EVENT, onStart)
      clearTimers()
    }
  }, [])

  // Landing on the new path ends the bar.
  useEffect(() => {
    finishRef.current()
  }, [pathname])

  return (
    <div className="route-progress" data-phase={phase} aria-hidden>
      <span className="route-progress__bar" />
    </div>
  )
}
