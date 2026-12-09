/**
 * Screens switched off until the owner needs them. A hidden screen drops out
 * of the menu, the quick actions and every nav check, and its URL sends you
 * to the dashboard. Nothing is deleted — data and API stay as they are.
 *
 * Partner Hub (owner, 2026-12-09: "no partners yet"): turn it back on with
 * NEXT_PUBLIC_FEATURE_PARTNER_HUB=true in apps/admin/.env.local, then restart.
 */
export const PARTNER_HUB_ENABLED = process.env.NEXT_PUBLIC_FEATURE_PARTNER_HUB === 'true'

const HIDDEN_MODULE_HREFS: readonly string[] = PARTNER_HUB_ENABLED
  ? []
  : ['/dashboard/finance/partner-accounts']

export function isHiddenModuleHref(href: string): boolean {
  const path = href.split(/[?#]/)[0] ?? href
  return HIDDEN_MODULE_HREFS.some((hidden) => path === hidden || path.startsWith(`${hidden}/`))
}
