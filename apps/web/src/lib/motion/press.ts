/**
 * Press cushion — the numbers behind `GlobalPressFeedback`.
 *
 * A press should feel like a cushion taking weight: the surface answers the
 * finger quickly, then settles back slowly with no overshoot. Only the `scale`
 * property moves, so the press runs on the compositor, never shifts layout and
 * composes with whatever `transform` a component already has.
 */
export const PRESS = {
  /** Touch waits this long before sinking, so a finger landing to scroll a list does not flicker it. */
  touchDelayMs: 50,
  downMs: 140,
  releaseMs: 420,
  /** A quick tap still shows the whole dip before it rises. */
  minHoldMs: 110,
  /** Further than this and the finger is scrolling or dragging, not pressing. */
  cancelMovePx: 10,
  downEase: 'cubic-bezier(0.32, 0.72, 0, 1)',
  releaseEase: 'cubic-bezier(0.22, 1, 0.36, 1)',
} as const

/** Roughly how far, in px, a control's longest edge pulls in. */
const EDGE_TRAVEL_PX = 5
const MIN_DEPTH = 0.014
const MAX_DEPTH = 0.04
const MAX_PRESSABLE_PX = 640
const MAX_VIEWPORT_SHARE = 0.45

/**
 * Scale for a pressed control, chosen by size: every control sinks by about
 * the same few pixels instead of the same percentage, so a small icon visibly
 * dips while a full-width button or a product card does not lurch.
 *
 * Returns null for things too big to press (hero slides, full-bleed banners).
 */
export function pressScaleFor(width: number, height: number, viewportArea: number): number | null {
  const longest = Math.max(width, height)
  if (!Number.isFinite(longest) || longest <= 0) return null
  if (longest > MAX_PRESSABLE_PX) return null
  if (viewportArea > 0 && width * height > viewportArea * MAX_VIEWPORT_SHARE) return null

  const depth = Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, EDGE_TRAVEL_PX / longest))
  return Math.round((1 - depth) * 1000) / 1000
}
