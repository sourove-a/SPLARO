'use client'

import { useLayoutEffect, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { resolvePublicSiteUrl } from '@splaro/config'
import { SplaroAdminLogo } from '@/components/brand/SplaroAdminLogo'

const STOREFRONT_URL = resolvePublicSiteUrl()

/**
 * Sign-in chrome: the mark, one card, nothing to read first.
 * Auth forms (OTP / password / invite / reset) render as children — logic stays in login-client.
 */
export function AdminLoginShell({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    document.body.classList.add('admin-auth-page')
    document.documentElement.classList.remove('dark')
    return () => document.body.classList.remove('admin-auth-page')
  }, [])

  return (
    <div className="admin-auth-shell admin-auth-shell--dc">
      <header className="admin-auth-topbar admin-auth-topbar--dc">
        <a
          href={STOREFRONT_URL}
          className="admin-auth-topbar__link"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink className="h-4 w-4" strokeWidth={2} aria-hidden />
          View store
        </a>
      </header>

      <div className="admin-auth-dc__form-col admin-auth-template-enter">
        <div className="admin-auth-dc__form-wrap">
          <div className="admin-auth-dc__logo">
            <SplaroAdminLogo variant="login" priority />
          </div>
          <div className="admin-auth-card admin-auth-card--dc">{children}</div>
        </div>
      </div>
    </div>
  )
}
