'use client'

import { useEffect, useState, type MouseEvent } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils/cn'

interface AuthModeSwitchProps {
  nextPath?: string
}

type AuthTab = 'login' | 'signup'

const tabFor = (pathname: string): AuthTab => (pathname === '/signup' ? 'signup' : 'login')

export function AuthModeSwitch({ nextPath = '/account' }: AuthModeSwitchProps) {
  const pathname = usePathname()
  const query = nextPath ? `?next=${encodeURIComponent(nextPath)}` : ''

  // The pill leaves on tap rather than waiting for the route to commit; the
  // pathname stays the authority and pulls it back if navigation never lands.
  const [active, setActive] = useState<AuthTab>(() => tabFor(pathname))
  useEffect(() => {
    setActive(tabFor(pathname))
  }, [pathname])

  const select = (tab: AuthTab) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    setActive(tab)
  }

  const isLogin = active === 'login'

  return (
    <nav className="auth-mode-switch" aria-label="Account access" data-active={active}>
      <span className="auth-mode-switch__pill" aria-hidden />
      <Link
        href={`/login${query}`}
        scroll={false}
        replace={pathname === '/signup'}
        onClick={select('login')}
        className={cn('auth-mode-switch__btn', isLogin && 'auth-mode-switch__btn--active')}
        aria-current={isLogin ? 'page' : undefined}
      >
        Sign in
      </Link>
      <Link
        href={`/signup${query}`}
        scroll={false}
        replace={pathname === '/login'}
        onClick={select('signup')}
        className={cn('auth-mode-switch__btn', !isLogin && 'auth-mode-switch__btn--active')}
        aria-current={isLogin ? undefined : 'page'}
      >
        Create account
      </Link>
    </nav>
  )
}
