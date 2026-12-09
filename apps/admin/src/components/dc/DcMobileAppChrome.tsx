'use client'

import Link from 'next/link'

import { DcIcon } from './DcIcon'
import { toneStyle, type DcTone } from './tokens'

const MOBILE_TABS = [
  { href: '/dashboard', label: 'Home', icon: 'icon-house', match: (h: string) => h === '/dashboard' },
  {
    href: '/dashboard/orders',
    label: 'Orders',
    icon: 'icon-inbox',
    match: (h: string) => h === '/dashboard/orders' || h.startsWith('/dashboard/orders/'),
  },
  {
    href: '/dashboard/products',
    label: 'Products',
    icon: 'icon-tag',
    match: (h: string) => h === '/dashboard/products' || h.startsWith('/dashboard/products/'),
  },
] as const

/** Right-hand circle — Shopify keeps its point-of-sale button here; ours is Pack. */
const PACK_TAB = {
  href: '/dashboard/packing-station',
  label: 'Packing station',
  icon: 'icon-scan-line',
  match: (h: string) => h.startsWith('/dashboard/packing'),
} as const

export function DcMobileAppChrome({
  title,
  activeHref,
  apiLabel,
  apiTone,
  onlineLabel,
  notifications = 0,
  notificationsUrgent = false,
  navOpen,
  onToggleNav,
  onOpenSearch,
  onOpenNotifications,
  onOpenConnection,
  onAskSplaro,
}: {
  title: string
  activeHref: string
  apiLabel: string
  apiTone: DcTone
  onlineLabel?: string
  notifications?: number
  notificationsUrgent?: boolean
  navOpen: boolean
  onToggleNav: () => void
  onOpenSearch?: () => void
  onOpenNotifications?: () => void
  onOpenConnection?: () => void
  onAskSplaro?: () => void
}) {
  const api = toneStyle(apiTone)
  const primaryActive =
    MOBILE_TABS.some((tab) => tab.match(activeHref)) || PACK_TAB.match(activeHref)

  return (
    <>
      <header className="dc-mobile-app-header">
        <Link href="/dashboard" className="dc-mobile-app-header__mark" aria-label="SPLARO home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/logo/splaro-logo-white-premium.webp" alt="SPLARO" width={56} height={30} />
        </Link>
        <button
          type="button"
          className="dc-mobile-app-header__title-btn"
          onClick={onOpenConnection}
          title={`${apiLabel}${onlineLabel ? ` · ${onlineLabel}` : ''}`}
        >
          <span className="dc-mobile-app-header__title-text">{title}</span>
          <span
            className="dc-mobile-app-header__pulse"
            title={apiLabel}
            style={{ color: api.fg, background: 'currentColor' }}
          />
        </button>

        <div className="dc-mobile-app-header__actions">
          {onAskSplaro ? (
            <button
              type="button"
              className="dc-mobile-app-header__button dc-mobile-app-header__button--ask"
              aria-label="Ask SPLARO"
              onClick={onAskSplaro}
            >
              <DcIcon name="icon-sparkles" size={16} />
            </button>
          ) : null}

          {onOpenNotifications ? (
            <button
              type="button"
              className="dc-mobile-app-header__button dc-mobile-app-header__button--notif"
              aria-label="Notifications"
              onClick={onOpenNotifications}
            >
              <DcIcon name="icon-bell" size={16} />
              {notifications > 0 ? (
                <span
                  className="dc-mobile-app-header__badge"
                  data-urgent={notificationsUrgent ? 'true' : 'false'}
                >
                  {notifications > 99 ? '99+' : notifications}
                </span>
              ) : null}
            </button>
          ) : null}
        </div>
      </header>

      <nav className="dc-mobile-bottom-nav" aria-label="Admin mobile navigation">
        <button
          type="button"
          className="dc-mobile-bottom-nav__round"
          aria-label="Search admin"
          onClick={onOpenSearch}
        >
          <DcIcon name="icon-search" size={19} />
        </button>

        <div className="dc-mobile-bottom-nav__pill">
          {MOBILE_TABS.map((tab) => {
            const active = !navOpen && tab.match(activeHref)
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className="dc-mobile-bottom-nav__item"
                data-active={active ? 'true' : 'false'}
                aria-current={active ? 'page' : undefined}
                aria-label={tab.label}
                title={tab.label}
              >
                <DcIcon name={tab.icon} size={20} />
              </Link>
            )
          })}
          <button
            type="button"
            className="dc-mobile-bottom-nav__item"
            data-active={navOpen || !primaryActive ? 'true' : 'false'}
            aria-label={navOpen ? 'Close menu' : 'Menu — all admin sections'}
            aria-expanded={navOpen}
            onClick={onToggleNav}
          >
            <DcIcon name={navOpen ? 'icon-x' : 'icon-menu'} size={20} />
          </button>
        </div>

        <Link
          href={PACK_TAB.href}
          className="dc-mobile-bottom-nav__round"
          data-active={PACK_TAB.match(activeHref) ? 'true' : 'false'}
          aria-current={PACK_TAB.match(activeHref) ? 'page' : undefined}
          aria-label={PACK_TAB.label}
          title={PACK_TAB.label}
        >
          <DcIcon name={PACK_TAB.icon} size={19} />
        </Link>
      </nav>
    </>
  )
}
