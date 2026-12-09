/**
 * Middleware sends every `/collections/<slug>` to `/c/<slug>`, so a nav item
 * that still links the long form never matched the page it opens. Compare both
 * sides in the short form.
 */
function canonicalNavPath(path: string): string {
  return path.startsWith('/collections/') ? `/c/${path.slice('/collections/'.length)}` : path
}

/** Shared header + drawer + dock active matching. */
export function isNavActive(pathname: string, href: string): boolean {
  if (!href) return false
  if (href === '/') return pathname === '/'
  const target = canonicalNavPath(href).replace(/\/$/, '')
  if (!target) return false
  const current = canonicalNavPath(pathname)
  return current === target || current.startsWith(`${target}/`)
}
