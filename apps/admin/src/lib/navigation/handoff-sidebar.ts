/**
 * Design-handoff sidebar — exact groups/items from the approved DC nav list.
 * Everything else stays reachable by URL but is not shown in the primary sidebar.
 */

import type { AdminNavGroup, AdminNavItem } from './admin-nav'
import { getNavItemByHref } from './admin-nav'
import type { AdminNavSession } from './admin-nav-permissions'
import { canAccessNavRoute } from './admin-nav-permissions'
import { isHiddenModuleHref } from './hidden-modules'

/** Pinned block (top of sidebar), in order. */
export const HANDOFF_PINNED_HREFS: readonly string[] = [
  '/dashboard',
  '/dashboard/orders',
  '/dashboard/products',
  '/dashboard/packing-station',
  '/dashboard/finance/partner-accounts',
].filter((href) => !isHiddenModuleHref(href))

/**
 * Group → hrefs. Labels/icons come from adminNavGroups via getNavItemByHref.
 * Order inside each group is intentional.
 */
export const HANDOFF_SIDEBAR_GROUPS: ReadonlyArray<{ group: string; hrefs: readonly string[] }> = [
  {
    group: 'Overview',
    hrefs: [
      '/dashboard/analytics',
      '/dashboard/mobile-screens',
      '/dashboard/executive/notification-center',
    ],
  },
  {
    group: 'Commerce',
    hrefs: ['/dashboard/returns-rma'],
  },
  {
    group: 'D2C Funnels',
    hrefs: ['/dashboard/funnels', '/dashboard/funnels/orders'],
  },
  {
    group: 'Catalog',
    hrefs: [
      '/dashboard/product-reviews',
      '/dashboard/collections',
      '/dashboard/categories',
      '/dashboard/inventory',
      '/dashboard/bulk',
    ],
  },
  {
    group: 'Customers',
    hrefs: ['/dashboard/customers'],
  },
  {
    group: 'Wholesale',
    hrefs: [
      '/dashboard/wholesale-companies',
      '/dashboard/wholesale-catalogs',
      '/dashboard/wholesale-orders',
      '/dashboard/wholesale-leads',
      '/dashboard/wholesale-storefront',
    ],
  },
  {
    group: 'Operations',
    hrefs: [
      '/dashboard/operations',
      '/dashboard/courier-hub',
      '/dashboard/wms/overview',
      '/dashboard/procurement/purchase-orders',
    ],
  },
  {
    group: 'Finance',
    hrefs: [
      '/dashboard/finance/finance-reports',
      '/dashboard/finance/order-profit',
      '/dashboard/finance/expenses',
      '/dashboard/finance/profit-loss',
      '/dashboard/finance/daily-closing',
    ],
  },
  {
    group: 'Marketing',
    hrefs: ['/dashboard/campaigns', '/dashboard/coupons'],
  },
  {
    group: 'Content',
    hrefs: [
      '/dashboard/home-page',
      '/dashboard/hero-slider',
      '/dashboard/media-library',
      '/dashboard/menu-control',
      '/dashboard/legal-pages',
      '/dashboard/footwear-page',
      '/dashboard/branding',
      '/dashboard/lookbooks',
      '/dashboard/reels',
      '/dashboard/blog',
      '/dashboard/cms',
      '/dashboard/landing-pages',
    ],
  },
  {
    group: 'Integrations',
    hrefs: [
      '/dashboard/all-integrations',
      '/dashboard/telegram-bot',
      '/dashboard/api-health',
      '/dashboard/sms',
      '/dashboard/automation/google-sheets-sync',
      '/dashboard/google-workspace/connect',
      '/dashboard/webhooks',
    ],
  },
  {
    group: 'Intelligence',
    hrefs: [
      '/dashboard/ai-agent',
      '/dashboard/seo-health',
      '/dashboard/automation-rules',
    ],
  },
  {
    group: 'Security',
    hrefs: ['/dashboard/security-center', '/dashboard/admin-users'],
  },
  {
    group: 'System',
    hrefs: ['/dashboard/settings', '/dashboard/executive/export-center', '/dashboard/logs'],
  },
]

/** Display label overrides so sidebar matches the design copy exactly. */
const LABEL_OVERRIDES: Record<string, string> = {
  '/dashboard/returns-rma': 'Returns / RMA',
  '/dashboard/wms/overview': 'Warehouse & Stock',
  '/dashboard/procurement/purchase-orders': 'Procurement',
  '/dashboard/finance/finance-reports': 'Profit & Cash Flow',
  '/dashboard/automation/google-sheets-sync': 'Google Sheets',
  '/dashboard/ai-agent': 'AI Command Brain',
  '/dashboard/telegram-bot': 'Telegram Bot',
  '/dashboard/wholesale-companies': 'Companies',
  '/dashboard/wholesale-catalogs': 'Catalogs',
  '/dashboard/wholesale-orders': 'Wholesale orders',
  '/dashboard/wholesale-leads': 'Access requests',
  '/dashboard/wholesale-storefront': 'Wholesale page',
  '/dashboard/executive/export-center': 'Export Center',
}

function resolveItem(href: string): AdminNavItem | null {
  const found = getNavItemByHref(href)
  if (!found) return null
  const label = LABEL_OVERRIDES[href] ?? found.label
  return { ...found, label, href }
}

/** Sidebar groups for the DC shell — design list only. */
export function getHandoffSidebarNavGroups(session?: AdminNavSession | null): AdminNavGroup[] {
  return HANDOFF_SIDEBAR_GROUPS.map(({ group, hrefs }) => {
    const items = hrefs
      .map((href) => resolveItem(href))
      .filter((item): item is AdminNavItem => {
        if (!item) return false
        if (isHiddenModuleHref(item.href)) return false
        if (session && !canAccessNavRoute(item.href, session, 'view')) return false
        return true
      })
    return { group, items }
  }).filter((g) => g.items.length > 0)
}
