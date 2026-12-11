import type { CatalogChannel } from '@splaro/types'

/**
 * One hide switch, every surface.
 *
 * Menu control hides a header link (or a whole department). Before this, that
 * only reached the header, the mobile drawer and the search modal — the same
 * department kept showing in the footer, the home page department rows, the
 * Shop filter chips and its own `/c/<slug>` page.
 *
 * The catalogue channels already drive all of those surfaces, so a hidden
 * department link simply unpublishes its channel for this render. Nothing is
 * written back and nothing is deleted: showing the link again brings every
 * surface back.
 */

interface HrefItem {
  href: string
  hidden?: boolean
}

function linkPath(href: string): string {
  return (href ?? '').split(/[?#]/, 1)[0]?.replace(/\/$/, '') || '/'
}

/** `/c/men`, `/collections/men` and `/men` style links all point at the `men` channel. */
function channelForHref(href: string, channels: CatalogChannel[]): CatalogChannel | undefined {
  const path = linkPath(href)
  return channels.find(
    (channel) =>
      path === linkPath(channel.href) ||
      path === `/c/${channel.slug}` ||
      path === `/collections/${channel.slug}`,
  )
}

/** Paths of header links the admin switched off (Home is never treated as hidden). */
export function hiddenHeaderPaths(headerNav: HrefItem[]): Set<string> {
  return new Set(
    headerNav
      .filter((item) => item.hidden === true)
      .map((item) => linkPath(item.href))
      .filter((path) => path !== '/'),
  )
}

/** Unpublish the channel behind every hidden department header link. */
export function applyMenuHidesToChannels(
  channels: CatalogChannel[],
  headerNav: HrefItem[],
): CatalogChannel[] {
  const hiddenSlugs = new Set(
    headerNav
      .filter((item) => item.hidden === true)
      .map((item) => channelForHref(item.href, channels)?.slug)
      .filter((slug): slug is string => Boolean(slug)),
  )
  if (hiddenSlugs.size === 0) return channels
  return channels.map((channel) =>
    hiddenSlugs.has(channel.slug) ? { ...channel, published: false } : channel,
  )
}

/**
 * Drop footer links that point at a hidden header link, and any group left
 * empty by that, so the footer never shows a heading with nothing under it.
 */
export function dropHiddenHeaderLinksFromFooter<
  G extends { links: { href: string }[] },
>(groups: G[], headerNav: HrefItem[]): G[] {
  const hidden = hiddenHeaderPaths(headerNav)
  if (hidden.size === 0) return groups
  return groups.flatMap((group) => {
    const links = group.links.filter((link) => !hidden.has(linkPath(link.href)))
    if (links.length === group.links.length) return [group]
    return links.length > 0 ? [{ ...group, links }] : []
  })
}
