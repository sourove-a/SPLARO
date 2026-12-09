'use client'

import { useState } from 'react'
import {
  Building2,
  Search,
  CreditCard,
  Globe,
  Home,
  Mail,
  Navigation,
  Palette,
  Truck,
  Wifi,
  BarChart3,
  WifiOff,
  Cloud,
} from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { FONT } from '@/components/dc/tokens'
import { useAdminConnection } from '@/lib/hooks/use-admin-connection'

export type SettingsSection =
  | 'general'
  | 'branding'
  | 'contact'
  | 'homepage'
  | 'navigation'
  | 'payments'
  | 'shipping'
  | 'notifications'
  | 'marketing'
  | 'infrastructure'
  | 'domain'

const SETTINGS_SECTIONS = new Set<SettingsSection>([
  'general', 'branding', 'contact', 'homepage', 'navigation', 'payments', 'shipping', 'notifications', 'marketing', 'infrastructure', 'domain',
])

function isSettingsSection(value: string | null): value is SettingsSection {
  return Boolean(value && SETTINGS_SECTIONS.has(value as SettingsSection))
}

export { isSettingsSection }

/**
 * `desc` doubles as search words: typing "bkash", "pixel" or "logo" in the
 * rail's search finds the section that holds it.
 */
const SECTIONS: { id: SettingsSection; label: string; icon: typeof Globe; desc: string }[] = [
  { id: 'general', label: 'General', icon: Building2, desc: 'Store name, email, phone, currency, timezone, SKU' },
  { id: 'branding', label: 'Branding', icon: Palette, desc: 'Logo, favicon, footer' },
  { id: 'contact', label: 'Contact & Social', icon: Globe, desc: 'Phone, email, socials' },
  { id: 'homepage', label: 'Homepage', icon: Home, desc: 'Hero, marquee, offers, sections, newsletter' },
  { id: 'navigation', label: 'Navigation', icon: Navigation, desc: 'Header & footer menus' },
  { id: 'payments', label: 'Payments', icon: CreditCard, desc: 'bKash, Nagad, COD, SSL' },
  { id: 'shipping', label: 'Shipping', icon: Truck, desc: 'Dhaka & outside charges' },
  { id: 'notifications', label: 'Notifications', icon: Mail, desc: 'Email, SMTP, Telegram, newsletter subscribers' },
  { id: 'marketing', label: 'Marketing', icon: BarChart3, desc: 'Meta Pixel, Facebook, Google Analytics, GA4' },
  { id: 'infrastructure', label: 'Infrastructure', icon: Cloud, desc: 'R2 storage, Steadfast' },
  { id: 'domain', label: 'Domain & SEO', icon: Wifi, desc: 'Domain, store identity, meta title, Google Search Console' },
]

interface Props {
  active: SettingsSection
  onChange: (s: SettingsSection) => void
  settingsLoaded: boolean
}

function ConnectionStatus({ settingsLoaded }: { settingsLoaded: boolean }) {
  const { api, checking, refresh } = useAdminConnection()
  const apiReachable = api.pulse === 'online' || api.pulse === 'degraded'
  const latency = api.latencyMs
  const firstCheck = checking && api.pulse === 'checking'
  const confirmedOffline = api.pulse === 'offline'
  const online = settingsLoaded && (apiReachable || (checking && !confirmedOffline && api.pulse !== 'checking'))

  // A healthy connection needs no card; it only appears when something is wrong.
  if (online || firstCheck) return null

  return (
    <div
      className={cn(
        'settings-nav-status',
        online ? 'settings-nav-status--online' : 'settings-nav-status--offline',
      )}
    >
      <span
        className={cn(
          'settings-nav-status__icon',
          online ? 'settings-nav-status__icon--online' : 'settings-nav-status__icon--offline',
        )}
      >
        {online ? <Wifi style={{ height: 13, width: 13 }} strokeWidth={1.5} /> : <WifiOff style={{ height: 13, width: 13 }} strokeWidth={1.5} />}
      </span>
      <div className="settings-nav-status__body">
        <p className="settings-nav-status__title">
          {firstCheck ? 'Checking…' : online ? 'Connected' : 'Offline'}
        </p>
        <p className="settings-nav-status__sub">
          {firstCheck
            ? 'One moment'
            : !settingsLoaded
              ? 'Settings not loaded — retry or start API'
              : confirmedOffline
                ? 'Health check failed — retry before saving'
                : latency != null
                  ? `${latency}ms · settings loaded from server`
                  : 'Settings loaded from server'}
        </p>
        {confirmedOffline || !settingsLoaded ? (
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={checking}
            style={{
              marginTop: 8,
              height: 34,
              padding: '0 14px',
              borderRadius: 999,
              border: '1px solid transparent',
              background: 'var(--dc-btn-fill)',
              color: 'var(--ink)',
              font: `700 13px/1 ${FONT}`,
              cursor: checking ? 'wait' : 'pointer',
            }}
          >
            {checking ? 'Retrying…' : 'Retry health check'}
          </button>
        ) : null}
      </div>
      <span
        className={cn(
          'settings-nav-status__dot',
          online ? 'settings-nav-status__dot--online' : 'settings-nav-status__dot--offline',
        )}
        aria-hidden
      />
    </div>
  )
}

/** Section groups, in the order the design lays them out. */
const SET_GROUPS: Array<[string, SettingsSection[]]> = [
  ['Store', ['general', 'branding', 'contact']],
  ['Storefront', ['homepage', 'navigation', 'payments', 'shipping']],
  ['Platform', ['notifications', 'marketing', 'infrastructure', 'domain']],
]

export function SettingsSidebar({ active, onChange, settingsLoaded }: Props) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const visible = (id: SettingsSection) => {
    if (!q) return true
    const s = SECTIONS.find((x) => x.id === id)
    return Boolean(s && `${s.label} ${s.desc}`.toLowerCase().includes(q))
  }
  const firstMatch = SECTIONS.find((s) => visible(s.id))

  return (
    <>
      <div className="settings-mobile-nav">
        <div className="settings-mobile-chips" role="tablist" aria-label="Settings sections">
          {SECTIONS.map((s) => {
            const isActive = active === s.id
            const Icon = s.icon
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onChange(s.id)}
                className={cn(
                  'settings-mobile-chip',
                  isActive && 'settings-mobile-chip--active',
                )}
              >
                <Icon style={{ height: 13, width: 13 }} strokeWidth={1.8} />
                <span>{s.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <nav className="settings-sidebar-rail" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <ConnectionStatus settingsLoaded={settingsLoaded} />

        <label className="settings-search">
          <Search aria-hidden style={{ height: 15, width: 15 }} strokeWidth={1.75} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && firstMatch) onChange(firstMatch.id)
              if (e.key === 'Escape') setQuery('')
            }}
            placeholder="Search settings"
            aria-label="Search settings"
          />
        </label>

        {q && !firstMatch ? <p className="settings-search__empty">Nothing matches.</p> : null}

        {SET_GROUPS.filter(([, ids]) => ids.some(visible)).map(([groupLabel, ids]) => (
          <div key={groupLabel} className="settings-sidebar-rail__group" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div
              className="settings-sidebar-rail__label"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 8px 6px',
                font: `700 11.5px/1 ${FONT}`,
                color: 'var(--ink-3)',
              }}
            >
              <span>{groupLabel}</span>
            </div>

            {ids.filter(visible).map((id) => {
              const s = SECTIONS.find((x) => x.id === id)
              if (!s) return null
              const isActive = active === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  className={cn(
                    'settings-sidebar-rail__item',
                    isActive ? 'settings-sidebar-rail__item--active' : 'dc-hover-surface',
                  )}
                  aria-current={isActive ? 'page' : undefined}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    width: '100%',
                    minHeight: 34,
                    padding: '0 10px',
                    // Shopify settings list: plain rows on the grey page, the open
                    // section lifts out as a white pill — same as the main menu.
                    borderRadius: 9,
                    border: '1px solid transparent',
                    background: isActive ? 'var(--surface)' : 'transparent',
                    boxShadow: isActive ? 'var(--dc-card-shadow)' : 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span
                    className="settings-sidebar-rail__icon"
                    style={{
                      display: 'grid',
                      placeItems: 'center',
                      width: 18,
                      height: 18,
                      flex: 'none',
                      color: isActive ? 'var(--ink)' : 'var(--ink-2)',
                    }}
                  >
                    <s.icon style={{ height: 18, width: 18 }} strokeWidth={2} />
                  </span>
                  <span
                    style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}
                  >
                    <span
                      style={{
                        font: `${isActive ? 700 : 600} 13.5px/1.2 ${FONT}`,
                        color: 'var(--ink)',
                      }}
                    >
                      {s.label}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </nav>
    </>
  )
}
