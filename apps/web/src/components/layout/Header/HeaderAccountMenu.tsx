'use client'

import '@/styles/header-account-menu.css'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Heart, LogOut, MapPin, Package, User, UserRound } from 'lucide-react'
import { MotionLink } from '@/components/ui/MotionPressable'
import { useAuthStore } from '@/store/authStore'
import { safeClientNavigate } from '@/lib/navigation/safe-client-navigate'
import { cn } from '@/lib/utils/cn'

const CLOSE_DELAY_MS = 140

const SIGNED_IN_LINKS = [
  { label: 'Orders', href: '/account?tab=orders', icon: Package },
  { label: 'Profile', href: '/account?tab=profile', icon: UserRound },
  { label: 'Addresses', href: '/account?tab=addresses', icon: MapPin },
  { label: 'Wishlist', href: '/account?tab=wishlist', icon: Heart },
] as const

interface HeaderAccountMenuProps {
  /** Shared header icon-button classes so the trigger matches search / bag. */
  iconClassName: string
  hidden?: boolean
}

/**
 * Desktop account icon. Guests: a plain link straight to /login (no panel —
 * owner rule: one tap, no extra buttons; the login page decides sign-in vs
 * sign-up). Signed in: click opens /account, hover shows shortcuts.
 * Phones keep the plain icon link via the bottom nav — this wrapper carries
 * `site-header-glass__action-desktop`, which is hidden below 1024px.
 */
export function HeaderAccountMenu({ iconClassName, hidden = false }: HeaderAccountMenuProps) {
  const router = useRouter()
  const pathname = usePathname()
  const user = useAuthStore((s) => s.user)
  const signOut = useAuthStore((s) => s.signOut)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const accountHref = user ? '/account' : '/login?next=%2Faccount'

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }, [])

  const show = useCallback(() => {
    cancelClose()
    if (useAuthStore.getState().user) setOpen(true)
  }, [cancelClose])

  const scheduleClose = useCallback(() => {
    cancelClose()
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS)
  }, [cancelClose])

  // Route change or sign-out closes the panel.
  useEffect(() => {
    setOpen(false)
  }, [pathname, user])

  useEffect(() => () => cancelClose(), [cancelClose])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  const handleSignOut = async () => {
    setOpen(false)
    await signOut()
    safeClientNavigate(router, '/login')
  }

  const firstName = user?.name?.split(' ').filter(Boolean)[0] ?? ''

  return (
    <div
      ref={rootRef}
      className={cn(
        'header-account site-header-glass__action-desktop',
        hidden && 'site-header-glass__chrome-hide',
      )}
      onMouseEnter={show}
      onMouseLeave={scheduleClose}
      onFocus={show}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null)) scheduleClose()
      }}
    >
      <MotionLink
        href={accountHref}
        prefetch
        aria-label={user ? `Account — ${user.name}` : 'Sign in'}
        aria-haspopup={user ? 'true' : undefined}
        aria-expanded={user ? open : undefined}
        variant="icon"
        className={iconClassName}
      >
        <User
          className="site-header-glass__nav-icon site-header-glass__nav-icon--account"
          strokeWidth={2}
          absoluteStrokeWidth
        />
      </MotionLink>
      {user ? <span className="header-account__dot" aria-hidden /> : null}

      {user ? (
        <div
          className={cn('header-account__panel', open && 'header-account__panel--open')}
          role="menu"
          aria-hidden={!open}
          {...(!open ? { inert: true } : {})}
        >
          <div className="header-account__head">
            <span className="header-account__avatar" aria-hidden>
              {(firstName[0] ?? 'S').toUpperCase()}
            </span>
            <div className="header-account__who">
              <p className="header-account__name">Hi, {firstName || 'there'}</p>
              {user.email ? (
                <p className="header-account__email" title={user.email}>
                  {user.email}
                </p>
              ) : null}
            </div>
          </div>
          <ul className="header-account__list">
            {SIGNED_IN_LINKS.map(({ label, href, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className="header-account__link" role="menuitem">
                  <Icon className="header-account__icon" strokeWidth={1.9} aria-hidden />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="header-account__signout"
            role="menuitem"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="header-account__icon" strokeWidth={1.9} aria-hidden />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  )
}
