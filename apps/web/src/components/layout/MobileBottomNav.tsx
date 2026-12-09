'use client'

import { useEffect, useState, type CSSProperties, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Home, ShoppingBag, Store, User } from 'lucide-react'
import { PremiumIcon } from '@/components/ui/PremiumIcon'
import { AnimatePresence, motion } from '@/lib/motion/react'
import { DURATION, EASE_EXPO_OUT, EXIT } from '@/lib/motion/config'
import { isBrowserOnFunnelHost } from '@/lib/funnel/funnel-host'
import { cn } from '@/lib/utils/cn'
import { useAuthStore } from '@/store/authStore'
import { useCartStore } from '@/store/cartStore'
import { useUiStore } from '@/store/uiStore'

const HIDDEN_PREFIXES = ['/login', '/signup', '/forgot-password', '/reset-password', '/checkout', '/funnel']

const SHOP_PREFIXES = [
  '/shop',
  '/collections',
  '/c/',
  '/products/',
  '/search',
  '/best-sellers',
  '/new-arrivals',
  '/accessories',
  '/footwear',
]

/** Drop an optimistic tab if its navigation never lands (aborted, errored). */
const PENDING_TAB_TIMEOUT_MS = 4000

const dockMotion = {
  hidden: { y: 6, opacity: 0 },
  show: {
    y: 0,
    opacity: 1,
    transition: { duration: DURATION.fast, ease: EASE_EXPO_OUT },
  },
  exit: { y: 6, opacity: 0, transition: EXIT },
}

const NAV_ITEMS_BASE = [
  {
    id: 'home' as const,
    href: '/',
    label: 'Home',
    Icon: Home,
    match: (path: string) => path === '/',
  },
  {
    id: 'shop' as const,
    href: '/shop',
    label: 'Shop',
    Icon: Store,
    match: (path: string) => SHOP_PREFIXES.some((prefix) => path.startsWith(prefix)),
  },
  {
    id: 'bag' as const,
    href: '/cart',
    label: 'Bag',
    Icon: ShoppingBag,
    match: (path: string) => path === '/cart' || path.startsWith('/cart/'),
  },
]

const ACCOUNT_MATCH = (path: string) =>
  path.startsWith('/login') || path.startsWith('/signup') || path.startsWith('/account')

/** Logged-out: go straight to /login — never hop /account → spinner → redirect. */
const LOGIN_HREF = '/login?next=%2Faccount'

export function MobileBottomNav() {
  const pathname = usePathname()
  const router = useRouter()
  const cartHydrated = useCartStore((state) => state._hydrated)
  const cartCount = useCartStore((state) => state.itemCount)
  const user = useAuthStore((state) => state.user)
  const overlayOpen = useUiStore(
    (state) =>
      state.isMobileMenuOpen ||
      state.isSearchOpen ||
      state.isCartOpen ||
      state.scrollLockCount > 0,
  )
  const [mounted, setMounted] = useState(false)
  // The tab the shopper just tapped. usePathname only changes once the next
  // route has rendered, which on a phone can be a few hundred ms — and the
  // capsule used to wait for it, then lurch across. It now moves on the tap.
  // Only valid while the path is still the one it was tapped from.
  const [pendingTab, setPendingTab] = useState<{ id: string; from: string } | null>(null)
  const signedIn = Boolean(user)
  const accountHref = signedIn ? '/account' : LOGIN_HREF

  useEffect(() => setMounted(true), [])

  useEffect(() => {
    if (!pendingTab) return
    const timer = window.setTimeout(() => setPendingTab(null), PENDING_TAB_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [pendingTab])

  // Warming these routes on mount pulled four RSC payloads and their chunks
  // into the first load, competing with what the shopper is actually reading.
  // Wait for the page to go idle — the tap is still instant afterwards.
  useEffect(() => {
    const warm = () => {
      router.prefetch('/cart')
      router.prefetch('/shop')
      if (signedIn) return
      router.prefetch('/login')
      router.prefetch(LOGIN_HREF)
    }

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }

    let idleId: number | undefined
    const timer = window.setTimeout(() => {
      if (win.requestIdleCallback) idleId = win.requestIdleCallback(warm, { timeout: 3000 })
      else warm()
    }, 2500)

    return () => {
      window.clearTimeout(timer)
      if (idleId !== undefined) win.cancelIdleCallback?.(idleId)
    }
  }, [router, signedIn])

  const isFunnelHost = isBrowserOnFunnelHost()

  const hiddenRoute = isFunnelHost || HIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
  const visible = mounted && !hiddenRoute && !overlayOpen

  if (!mounted || isFunnelHost) return null

  const items = [
    ...NAV_ITEMS_BASE,
    {
      id: 'account' as const,
      href: accountHref,
      label: 'Account',
      Icon: User,
      match: ACCOUNT_MATCH,
    },
  ]

  const pendingId = pendingTab && pendingTab.from === pathname ? pendingTab.id : null
  const activeId = pendingId ?? items.find((item) => item.match(pathname))?.id ?? null
  const activeIndex = items.findIndex((item) => item.id === activeId)

  const onTabClick = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    setPendingTab({ id, from: pathname })
  }

  return createPortal(
    <AnimatePresence>
      {visible ? (
        <motion.nav
          key="mobile-bottom-nav"
          data-mobile-bottom-nav
          aria-label="Mobile navigation"
          className="mobile-bottom-nav lg:hidden"
          initial="hidden"
          animate="show"
          exit="exit"
          variants={dockMotion}
        >
          <div className="mobile-bottom-nav__inner">
            {/* One capsule that slides between tabs on a CSS transform, so the
                compositor runs it — it no longer stutters while the next page
                renders on the main thread. It mounts fresh (no slide) when a
                tab becomes active from none. */}
            <span className="mobile-bottom-nav__track" aria-hidden>
              {activeIndex >= 0 ? (
                <span
                  className="mobile-bottom-nav__slot"
                  style={{ '--nav-index': activeIndex } as CSSProperties}
                >
                  <span className="mobile-bottom-nav__capsule" />
                </span>
              ) : null}
            </span>

            {items.map((item) => {
              const { Icon } = item
              const active = item.id === activeId
              const current = item.match(pathname)
              const showCartBadge = item.id === 'bag' && cartHydrated && cartCount > 0

              return (
                <Link
                  key={item.id}
                  href={item.href}
                  prefetch={item.id === 'account' ? true : null}
                  onClick={(event) => onTabClick(event, item.id)}
                  className={cn(
                    'mobile-bottom-nav__item',
                    active && 'mobile-bottom-nav__item--active',
                  )}
                  aria-current={current ? 'page' : undefined}
                  aria-label={
                    showCartBadge ? `${item.label}, ${cartCount} in bag` : item.label
                  }
                >
                  <span className="mobile-bottom-nav__icon-wrap">
                    <PremiumIcon
                      icon={Icon}
                      size="sm"
                      active={active}
                      strokeWidth={active ? 2.25 : 2.1}
                      className="mobile-bottom-nav__premium-icon"
                    />
                    {showCartBadge ? (
                      <span className="mobile-bottom-nav__badge" aria-hidden>
                        {cartCount > 99 ? '99+' : cartCount}
                      </span>
                    ) : null}
                  </span>

                  <span className="mobile-bottom-nav__label">{item.label}</span>
                </Link>
              )
            })}
          </div>
        </motion.nav>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}
