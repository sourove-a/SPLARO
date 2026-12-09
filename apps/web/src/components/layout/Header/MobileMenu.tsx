'use client'

import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { AnimatePresence, motion, useReducedMotion } from '@/lib/motion/react'
import { ChevronLeft, ChevronRight, LifeBuoy, PackageSearch, Search, UserRound } from 'lucide-react'
import { useStorefrontSettings } from '@/components/providers/StorefrontSettingsProvider'
import { useDialogFocusTrap } from '@/hooks/useDialogFocusTrap'
import { useOverlayScrollLock } from '@/hooks/useOverlayScrollLock'
import { EASE_EXPO_OUT } from '@/lib/motion/config'
import { isNavActive } from '@/lib/navigation/is-nav-active'
import { cn } from '@/lib/utils/cn'
import { usePathname } from 'next/navigation'
import { useAuthStore } from '@/store/authStore'
import { useUiStore } from '@/store/uiStore'

interface MobileMenuProps {
  isOpen: boolean
  onClose: () => void
}

export function MobileMenu({ isOpen, onClose }: MobileMenuProps) {
  const pathname = usePathname()
  const settings = useStorefrontSettings()
  const setSearchOpen = useUiStore((s) => s.setSearchOpen)
  const navItems = (settings.config.headerNav ?? []).filter((item) => !item.hidden)

  // Shopify-style drill-down: a department opens its own pane that slides in
  // from the right; Back slides it out again. `direction` drives which way.
  const [openLabel, setOpenLabel] = useState<string | null>(null)
  const [direction, setDirection] = useState<1 | -1>(1)
  const backRef = useRef<HTMLButtonElement>(null)
  const lastDeptRef = useRef<string | null>(null)
  const openDeptItem = openLabel
    ? navItems.find((item) => item.label === openLabel && (item.megaMenu?.categories?.length ?? 0) > 0) ?? null
    : null
  const [mounted, setMounted] = useState(false)
  const reduceMotion = useReducedMotion()
  const drawerRef = useRef<HTMLElement>(null)
  const touchStart = useRef({ x: 0, y: 0 })
  const user = useAuthStore((s) => s.user)
  // The bottom bar (with Account) hides while this menu is open, so the menu
  // carries the account way in itself.
  const accountHref = user ? '/account' : '/login?next=%2Faccount'
  const accountLabel = user ? 'My account' : 'Sign in'
  useDialogFocusTrap(isOpen, drawerRef, onClose)
  useOverlayScrollLock(isOpen)

  const openSearch = () => {
    onClose()
    // Let the drawer finish sliding out before expanding header search.
    window.setTimeout(() => setSearchOpen(true), reduceMotion ? 0 : 280)
  }

  useEffect(() => setMounted(true), [])

  useEffect(() => {
    if (!isOpen) return
    document.body.dataset.menuOpen = 'true'
    return () => {
      delete document.body.dataset.menuOpen
    }
  }, [isOpen])

  useEffect(() => {
    if (isOpen) return
    // Wait for the slide-out so the open department does not snap back mid-close.
    const t = window.setTimeout(() => {
      setOpenLabel(null)
      setDirection(1)
    }, reduceMotion ? 0 : 360)
    return () => window.clearTimeout(t)
  }, [isOpen, reduceMotion])

  // Keep focus where the eye goes: Back in a sub pane, the department row on return.
  useEffect(() => {
    if (!isOpen) return
    const t = window.setTimeout(() => {
      if (openLabel) {
        backRef.current?.focus({ preventScroll: true })
      } else if (lastDeptRef.current) {
        const row = drawerRef.current?.querySelector<HTMLElement>(
          `[data-mm-dept="${CSS.escape(lastDeptRef.current)}"]`,
        )
        row?.focus({ preventScroll: true })
      }
    }, reduceMotion ? 0 : 120)
    return () => window.clearTimeout(t)
  }, [openLabel, isOpen, reduceMotion])

  const openDept = (label: string) => {
    lastDeptRef.current = label
    setDirection(1)
    setOpenLabel(label)
  }

  const closeDept = () => {
    setDirection(-1)
    setOpenLabel(null)
  }

  const paneTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'tween' as const, duration: 0.34, ease: EASE_EXPO_OUT }

  const paneVariants = {
    enter: (dir: 1 | -1) => (dir > 0 ? { x: '100%', opacity: 1 } : { x: '-28%', opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (dir: 1 | -1) => (dir > 0 ? { x: '-28%', opacity: 0 } : { x: '100%', opacity: 1 }),
  }



  const handleDrawerTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    touchStart.current = { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 }
  }

  // Swipe left to close — but only a swipe that is mostly sideways. A slanted
  // scroll down a long list used to cross 64px sideways and shut the menu.
  const handleDrawerTouchEnd = (event: TouchEvent) => {
    const touch = event.changedTouches[0]
    const dx = touchStart.current.x - (touch?.clientX ?? 0)
    const dy = Math.abs((touch?.clientY ?? 0) - touchStart.current.y)
    if (dx > 64 && dx > dy * 1.5) onClose()
    else if (openLabel && -dx > 64 && -dx > dy * 1.5) closeDept()
  }

  if (!mounted) return null

  // The drawer stays mounted and slides on a CSS transform: the compositor runs
  // it, so the first frames are not lost to React mounting the whole menu (the
  // old mount-on-open made the slide skip ahead and read as a jump).
  return createPortal(
    <>
      <button
        type="button"
        className={cn('mm-drawer-backdrop z-menu-backdrop fixed inset-x-0 bottom-0', isOpen && 'is-open')}
        aria-label="Close menu"
        aria-hidden={!isOpen}
        tabIndex={-1}
        onClick={onClose}
      />

      <aside
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label="Mobile menu"
          aria-hidden={!isOpen}
          inert={!isOpen}
          tabIndex={-1}
          className={cn('mm-drawer mm-drawer--left z-menu-panel fixed left-0 flex flex-col', isOpen && 'is-open')}
          data-lenis-prevent
          onTouchStart={handleDrawerTouchStart}
          onTouchEnd={handleDrawerTouchEnd}
        >
            <p className="mm-drawer__eyebrow">Menu</p>

            <div className="mm-drawer__stage">
              <AnimatePresence initial={false} custom={direction} mode="sync">
                {openDeptItem ? (
                  <motion.nav
                    key={`pane-${openDeptItem.label}`}
                    custom={direction}
                    variants={paneVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={paneTransition}
                    className="mm-drawer__nav mm-drawer__pane mm-drawer__pane--sub"
                    data-lenis-prevent
                    aria-label={`${openDeptItem.label} menu`}
                  >
                    <button
                      ref={backRef}
                      type="button"
                      className="mm-drawer__back"
                      onClick={closeDept}
                    >
                      <ChevronLeft className="mm-drawer__back-icon" strokeWidth={2} aria-hidden />
                      <span>{openDeptItem.label}</span>
                    </button>
                    <ul className="mm-drawer__list">
                      <li className="mm-drawer__group" style={{ '--i': 0 } as CSSProperties}>
                        <Link
                          href={openDeptItem.href}
                          onClick={onClose}
                          className={cn(
                            'mm-drawer__glass mm-drawer__glass--dept',
                            isNavActive(pathname, openDeptItem.href) && 'mm-drawer__glass--active',
                          )}
                          aria-current={isNavActive(pathname, openDeptItem.href) ? 'page' : undefined}
                        >
                          <span className="mm-drawer__glass-label">All {openDeptItem.label}</span>
                        </Link>
                      </li>
                      {(openDeptItem.megaMenu?.categories ?? []).map((sub, i) => {
                        const subActive = isNavActive(pathname, sub.href)
                        const children = sub.subcategories ?? []
                        return (
                          <li
                            key={sub.href}
                            className="mm-drawer__group"
                            style={{ '--i': i + 1 } as CSSProperties}
                          >
                            <Link
                              href={sub.href}
                              onClick={onClose}
                              className={cn(
                                'mm-drawer__glass mm-drawer__glass--dept',
                                subActive && 'mm-drawer__glass--active',
                              )}
                              aria-current={subActive ? 'page' : undefined}
                            >
                              <span className="mm-drawer__glass-label">{sub.label}</span>
                            </Link>
                            {/* Same depth as the desktop mega menu. */}
                            {children.length > 0 ? (
                              <div className="mm-drawer__sub">
                                {children.map((child) => {
                                  const childActive = isNavActive(pathname, child.href)
                                  return (
                                    <Link
                                      key={child.href}
                                      href={child.href}
                                      onClick={onClose}
                                      className={cn(
                                        'mm-drawer__sub-link mm-drawer__sub-link--child',
                                        childActive && 'mm-drawer__sub-link--active',
                                      )}
                                      aria-current={childActive ? 'page' : undefined}
                                    >
                                      {child.label}
                                    </Link>
                                  )
                                })}
                              </div>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  </motion.nav>
                ) : (
                  <motion.nav
                    key="pane-root"
                    custom={direction}
                    variants={paneVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={paneTransition}
                    className="mm-drawer__nav mm-drawer__pane"
                    data-lenis-prevent
                    aria-label="Mobile navigation"
                  >
                    <ul className="mm-drawer__list">
                      <li className="mm-drawer__group">
                        <button
                          type="button"
                          className="mm-drawer__glass mm-drawer__glass--btn mm-drawer__glass--quiet"
                          onClick={openSearch}
                        >
                          <Search className="mm-drawer__row-icon" strokeWidth={1.9} aria-hidden />
                          <span className="mm-drawer__glass-label">Search</span>
                        </button>
                      </li>
                      {navItems.map((navItem) => {
                        const subs = navItem.megaMenu?.categories ?? []
                        const active = isNavActive(pathname, navItem.href)

                        return (
                          <li key={navItem.label} className="mm-drawer__group">
                            {subs.length > 0 ? (
                              <button
                                type="button"
                                data-mm-dept={navItem.label}
                                className={cn(
                                  'mm-drawer__glass mm-drawer__glass--btn mm-drawer__glass--dept',
                                  active && 'mm-drawer__glass--active',
                                )}
                                onClick={() => openDept(navItem.label)}
                                aria-haspopup="true"
                                aria-current={active ? 'page' : undefined}
                              >
                                <span className="mm-drawer__glass-label">{navItem.label}</span>
                                <span className="mm-drawer__chevron">
                                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                                </span>
                              </button>
                            ) : (
                              <Link
                                href={navItem.href}
                                onClick={onClose}
                                className={cn(
                                  'mm-drawer__glass mm-drawer__glass--dept',
                                  active && 'mm-drawer__glass--active',
                                )}
                                aria-current={active ? 'page' : undefined}
                              >
                                <span className="mm-drawer__glass-label">{navItem.label}</span>
                              </Link>
                            )}
                          </li>
                        )
                      })}
                    </ul>

                    <ul className="mm-drawer__list mm-drawer__list--secondary" aria-label="Account and help">
                      <li>
                        <Link
                          href={accountHref}
                          onClick={onClose}
                          className={cn(
                            'mm-drawer__glass mm-drawer__glass--secondary',
                            isNavActive(pathname, '/account') && 'mm-drawer__glass--active',
                          )}
                        >
                          <UserRound className="mm-drawer__row-icon" strokeWidth={1.9} aria-hidden />
                          <span className="mm-drawer__glass-label">{accountLabel}</span>
                        </Link>
                      </li>
                      <li>
                        <Link
                          href="/track-order"
                          onClick={onClose}
                          className={cn(
                            'mm-drawer__glass mm-drawer__glass--secondary',
                            isNavActive(pathname, '/track-order') && 'mm-drawer__glass--active',
                          )}
                        >
                          <PackageSearch className="mm-drawer__row-icon" strokeWidth={1.9} aria-hidden />
                          <span className="mm-drawer__glass-label">Track order</span>
                        </Link>
                      </li>
                      <li>
                        <Link
                          href="/contact"
                          onClick={onClose}
                          className={cn(
                            'mm-drawer__glass mm-drawer__glass--secondary',
                            isNavActive(pathname, '/contact') && 'mm-drawer__glass--active',
                          )}
                        >
                          <LifeBuoy className="mm-drawer__row-icon" strokeWidth={1.9} aria-hidden />
                          <span className="mm-drawer__glass-label">Help &amp; contact</span>
                        </Link>
                      </li>
                    </ul>
                  </motion.nav>
                )}
              </AnimatePresence>
            </div>
      </aside>
    </>,
    document.body,
  )
}
