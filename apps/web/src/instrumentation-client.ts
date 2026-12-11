import { ROUTE_START_EVENT } from '@/lib/navigation/route-progress-event'

/**
 * Next.js client instrumentation (loaded before the app hydrates).
 *
 * `onRouterTransitionStart` fires at the very start of every App Router
 * navigation — <Link>, router.push/replace and back/forward alike — which a
 * document click listener cannot see, because <Link> calls preventDefault()
 * to take over the click. RouteProgress listens for the event.
 */
export function onRouterTransitionStart(url: string): void {
  window.dispatchEvent(new CustomEvent<string>(ROUTE_START_EVENT, { detail: url }))
}
