import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { flatAdminRoutes, getNavItemByHref, resolveNavRoute } from './admin-nav'
import {
  getHandoffSidebarNavGroups,
  HANDOFF_PINNED_HREFS,
  HANDOFF_SIDEBAR_GROUPS,
} from './handoff-sidebar'

/**
 * The sidebar is a list of hrefs resolved against `adminNavGroups` at render
 * time, and an href that resolves to nothing is dropped silently — the menu
 * entry simply never appears. These tests make that failure loud.
 */

const SIDEBAR_HREFS = [
  ...HANDOFF_PINNED_HREFS,
  ...HANDOFF_SIDEBAR_GROUPS.flatMap((group) => group.hrefs),
]

test('every sidebar href resolves to a nav item', () => {
  const missing = SIDEBAR_HREFS.filter((href) => !getNavItemByHref(href))
  assert.deepEqual(missing, [], `sidebar hrefs with no nav item: ${missing.join(', ')}`)
})

test('every sidebar href resolves to a module route', () => {
  const unresolved = SIDEBAR_HREFS.filter((href) => {
    const slug = href.replace(/^\/dashboard\/?/, '').split('/').filter(Boolean)
    // `/dashboard` itself is the dashboard page, not a [...slug] route.
    if (slug.length === 0) return false
    return !resolveNavRoute(slug)
  })
  assert.deepEqual(unresolved, [], `sidebar hrefs that do not resolve: ${unresolved.join(', ')}`)
})

test('a sidebar href points at the module itself, not a sub-path', () => {
  const wrong = SIDEBAR_HREFS.filter((href) => {
    const slug = href.replace(/^\/dashboard\/?/, '').split('/').filter(Boolean)
    if (slug.length === 0) return false
    const resolved = resolveNavRoute(slug)
    return resolved ? resolved.subPath.length > 0 : false
  })
  assert.deepEqual(wrong, [], `sidebar hrefs resolving to a sub-path: ${wrong.join(', ')}`)
})

test('no sidebar href is listed twice', () => {
  const seen = new Set<string>()
  const dupes = SIDEBAR_HREFS.filter((href) => {
    if (seen.has(href)) return true
    seen.add(href)
    return false
  })
  assert.deepEqual(dupes, [], `sidebar hrefs listed twice: ${dupes.join(', ')}`)
})

test('every nav route has a unique href', () => {
  const seen = new Set<string>()
  const dupes = flatAdminRoutes
    .map((route) => route.href)
    .filter((href) => {
      if (seen.has(href)) return true
      seen.add(href)
      return false
    })
  assert.deepEqual(dupes, [], `duplicate nav hrefs: ${dupes.join(', ')}`)
})

/**
 * The module page is read as text rather than imported: it pulls in every DC
 * screen, and this only needs the keys of its screen table.
 */
const MODULE_PAGE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../app/dashboard/[...slug]/page.tsx'),
  'utf8',
)

const BESPOKE_HREFS = (() => {
  const start = MODULE_PAGE.indexOf('DC_BESPOKE')
  const table = MODULE_PAGE.slice(start, MODULE_PAGE.indexOf('\n}\n', start))
  return [...table.matchAll(/'(\/dashboard\/[^']*)':/g)].map((m) => m[1] as string)
})()

/** Routes with a page of their own, so they never reach the screen table. */
const DEDICATED_ROUTES = [
  '/dashboard',
  '/dashboard/seo',
  '/dashboard/seo/health',
  '/dashboard/automation/rules',
  '/dashboard/telegram/config',
  '/dashboard/telegram-bot',
]

test('the screen table is not empty', () => {
  assert.ok(BESPOKE_HREFS.length > 50, `only ${BESPOKE_HREFS.length} screens were parsed`)
})

test('every sidebar href has a screen behind it', () => {
  const dead = SIDEBAR_HREFS.filter(
    (href) => !BESPOKE_HREFS.includes(href) && !DEDICATED_ROUTES.includes(href),
  )
  assert.deepEqual(dead, [], `sidebar hrefs with no screen (these 404): ${dead.join(', ')}`)
})

test('every screen in the table is reachable by its own href', () => {
  // Without a nav item at the exact href, the module page resolves the URL to
  // the parent module with a sub-path, calls it a detail route and redirects —
  // so the screen can never render.
  const unreachable = BESPOKE_HREFS.filter((href) => {
    const slug = href.replace(/^\/dashboard\/?/, '').split('/').filter(Boolean)
    const resolved = resolveNavRoute(slug)
    return !resolved || resolved.moduleHref !== href
  })
  assert.deepEqual(
    unreachable,
    [],
    `screens the router can never reach: ${unreachable.join(', ')}`,
  )
})

test('every nav route has a screen behind it', () => {
  // The command palette lists every nav route, so one without a screen is an
  // entry that opens a 404.
  const dead = flatAdminRoutes
    .map((route) => route.href)
    .filter((href) => !BESPOKE_HREFS.includes(href) && !DEDICATED_ROUTES.includes(href))
  assert.deepEqual(dead, [], `nav routes with no screen: ${dead.join(', ')}`)
})

test('the sidebar renders every href it lists', () => {
  const rendered = new Set(
    getHandoffSidebarNavGroups().flatMap((group) => group.items.map((item) => item.href)),
  )
  const grouped = HANDOFF_SIDEBAR_GROUPS.flatMap((group) => group.hrefs)
  const dropped = grouped.filter((href) => !rendered.has(href))
  assert.deepEqual(dropped, [], `sidebar entries dropped at render: ${dropped.join(', ')}`)
})
