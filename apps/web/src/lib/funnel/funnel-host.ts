/**
 * Standalone D2C funnel drops live on their own hosts (lifestyle.splaro.co,
 * ls.splaro.co, custom domains). There the main storefront chrome — header,
 * footer, mobile bottom bar, floating chat — stays hidden.
 *
 * Pass `window.location.host`: the port is stripped here. Comparing the raw
 * host once made `127.0.0.1:3000` and `localhost:3000` count as funnel hosts,
 * which hid the mobile bottom bar on every local page.
 */
const MAIN_SITE_HOSTS = new Set(['splaro.co', 'www.splaro.co', 'localhost', '127.0.0.1'])

export function isFunnelHost(host: string): boolean {
  const hostname = (host.split(':')[0] || '').toLowerCase()
  if (!hostname) return false
  if (hostname.endsWith('.localhost')) return true
  return !MAIN_SITE_HOSTS.has(hostname) && !hostname.startsWith('192.168.')
}

/** Client-only: false during SSR, where there is no window to read. */
export function isBrowserOnFunnelHost(): boolean {
  return typeof window !== 'undefined' && isFunnelHost(window.location.host)
}
