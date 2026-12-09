'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'

import type { AdminNavGroup } from '@/lib/navigation/admin-nav'
import { getNavItemByHref } from '@/lib/navigation/admin-nav'
import { HANDOFF_PINNED_HREFS } from '@/lib/navigation/handoff-sidebar'

import { DcIcon } from './DcIcon'
import { FONT } from './tokens'

// Measured off the prototype, which renders 244px. The handoff README says
// 248px — the README is the one that is wrong.
export const SIDEBAR_WIDTH_OPEN = 244
export const SIDEBAR_WIDTH_COLLAPSED = 68

/** Hrefs surfaced above the groups, in this order. */
const PINNED_HREFS = [...HANDOFF_PINNED_HREFS]

export interface DcSidebarUser {
  name: string
  role: string
  initials: string
  email?: string
}

export interface DcSidebarProps {
  groups: AdminNavGroup[]
  activeHref: string
  collapsed: boolean
  onToggleCollapsed: () => void
  user: DcSidebarUser
  onSignOut?: (() => void) | undefined
  /** Opens admin profile (details, IP, password). Prefer over immediate sign-out. */
  onOpenProfile?: (() => void) | undefined
}

interface Row {
  href: string
  label: string
  icon: string
  badge?: string | number
}

/**
 * A group's own icon — its children are text, so the group carries the picture.
 * Picked after Shopify admin's menu: one plain, readable shape per area and no
 * two rows sharing a picture.
 */
const GROUP_ICONS: Record<string, string> = {
  Overview: 'BarChart3',
  Commerce: 'ShoppingBag',
  'D2C Funnels': 'TrendingUp',
  Catalog: 'Layers',
  Customers: 'UserRound',
  Wholesale: 'Warehouse',
  Operations: 'Truck',
  Finance: 'Landmark',
  Marketing: 'Target',
  Content: 'FileText',
  Integrations: 'Blocks',
  Intelligence: 'Sparkles',
  Security: 'ShieldCheck',
  System: 'Settings',
}

/**
 * Menu-only pictures for the pinned rows (Shopify: Home, Orders, Products).
 * Other surfaces keep the nav item's own icon.
 */
const SIDEBAR_ICONS: Record<string, string> = {
  '/dashboard': 'House',
  '/dashboard/orders': 'Inbox',
  '/dashboard/products': 'Tag',
  '/dashboard/packing-station': 'ScanBarcode',
}

function sidebarIcon(href: string, icon: string): string {
  return SIDEBAR_ICONS[href] ?? icon
}

function NavBadge({ value }: { value: string | number | undefined }) {
  if (value === undefined || value === '') return null
  return <span className="dc-nav__badge">{value}</span>
}

function NavRow({ row, active, child }: { row: Row; active: boolean; child?: boolean }) {
  return (
    <Link
      href={row.href}
      aria-current={active ? 'page' : undefined}
      className={['dc-nav__row', child ? 'dc-nav__row--child' : '', active ? 'is-active' : '']
        .filter(Boolean)
        .join(' ')}
    >
      {child ? null : <DcIcon name={sidebarIcon(row.href, row.icon)} size={18} />}
      <span className="dc-nav__label">{row.label}</span>
      <NavBadge value={row.badge} />
    </Link>
  )
}

export function DcSidebar({
  groups,
  activeHref,
  collapsed,
  onToggleCollapsed,
  user,
  onSignOut,
  onOpenProfile,
}: DcSidebarProps) {
  const [query, setQuery] = useState('')
  /** '' means the operator closed every group; null means follow the active route. */
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  /** Password managers ignore `readonly` until the user focuses — blocks email dump on page load / nearby password-field clicks. */
  const [filterEditable, setFilterEditable] = useState(false)

  const applyNavFilter = (raw: string) => {
    const next = raw.trim()
    // Autofill often dumps `admin@…` into this box when API-key password fields are on screen.
    if (next.includes('@') && !/\s/.test(next) && next.length <= 80) {
      setQuery('')
      return
    }
    setQuery(raw)
  }

  const allRows: Row[] = useMemo(
    () =>
      groups.flatMap((g) =>
        g.items.map((it) => ({
          href: it.href,
          label: it.label,
          icon: it.icon,
          ...(it.badge !== undefined ? { badge: it.badge } : {}),
        })),
      ),
    [groups],
  )

  const q = query.trim().toLowerCase()
  const filtering = q.length > 0
  const filteredGroups = useMemo(() => {
    if (!q) return groups
    return groups
      .map((g) => ({
        group: g.group,
        items: g.items.filter(
          (it) =>
            it.label.toLowerCase().includes(q) ||
            (it.description ?? '').toLowerCase().includes(q) ||
            it.href.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.items.length > 0)
  }, [groups, q])

  const pinned = useMemo(() => {
    return PINNED_HREFS.map((href) => {
      const fromGroups = allRows.find((r) => r.href === href)
      if (fromGroups) return fromGroups
      const nav = getNavItemByHref(href)
      if (!nav) return null
      return {
        href: nav.href,
        label: nav.label,
        icon: nav.icon,
        ...(nav.badge !== undefined ? { badge: nav.badge } : {}),
      } satisfies Row
    }).filter((r): r is Row => !!r)
  }, [allRows])

  const showPinned = !q && pinned.length > 0
  const navEmpty = q.length > 0 && filteredGroups.length === 0

  return (
    <aside
      className="dc-sidebar"
      style={{
        flex: 'none',
        display: 'flex',
        flexDirection: 'column',
        borderRight: '1px solid var(--line)',
        background: 'var(--dc-nav-canvas, var(--sidebar))',
        position: 'sticky',
        top: 0,
        height: '100dvh',
        width: collapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_OPEN,
      }}
    >
      <div
        className="dc-sidebar-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          height: 56,
          padding: '0 14px',
          borderBottom: '1px solid var(--line)',
          flex: 'none',
        }}
      >
        <button
          type="button"
          onClick={onToggleCollapsed}
          title={collapsed ? 'Expand menu' : 'Collapse menu'}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          className="dc-sidebar-toggle-btn dc-icon-btn"
        >
          <span className="dc-sidebar-icon--desktop">
            <DcIcon name="icon-panel-left" size={15} />
          </span>
          <span className="dc-sidebar-icon--mobile">
            <DcIcon name="icon-x" size={16} />
          </span>
        </button>
        {!collapsed ? <DcWordmark /> : null}
      </div>

      {!collapsed ? (
        <>
          <div style={{ flex: 'none', padding: '10px 10px 8px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                height: 40,
                padding: '0 14px',
                borderRadius: 999,
                background: 'var(--dc-field-fill)',
              }}
            >
              <DcIcon name="icon-search" size={13} color="var(--ink-3)" />
              <input
                value={query}
                onChange={(e) => applyNavFilter(e.target.value)}
                onFocus={() => setFilterEditable(true)}
                onBlur={() => {
                  if (!query.trim()) setFilterEditable(false)
                }}
                placeholder="Find a page"
                aria-label="Find a page"
                // Password managers treat bare search inputs as login email fields and
                // dump admin@… here when nearby password inputs (API keys) get attention.
                type="search"
                name="dc-nav-filter"
                className="dc-nav-filter"
                readOnly={!filterEditable}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                inputMode="search"
                data-1p-ignore="true"
                data-lpignore="true"
                data-bwignore="true"
                data-form-type="other"
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: 0,
                  background: 'transparent',
                  outline: 'none',
                  color: 'var(--ink)',
                  font: `400 13px/1 ${FONT}`,
                }}
              />
              {q ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  title="Clear"
                  style={{
                    display: 'grid',
                    placeItems: 'center',
                    width: 18,
                    height: 18,
                    flex: 'none',
                    border: 0,
                    borderRadius: 5,
                    background: 'transparent',
                    color: 'var(--ink-3)',
                    cursor: 'pointer',
                  }}
                >
                  <DcIcon name="icon-x" size={12} />
                </button>
              ) : null}
            </div>
          </div>

          <div className="dc-nav">
            {showPinned ? (
              <div className="dc-nav__pinned">
                {pinned.map((row) => (
                  <NavRow key={`pin-${row.href}`} row={row} active={row.href === activeHref} />
                ))}
              </div>
            ) : null}

            {filteredGroups.map((g) => {
              const here = g.items.some((it) => it.href === activeHref)
              // Fourteen groups open at once is a 60-item scroll. Only one stays
              // open — the one you are in, until you pick another. A filter
              // opens everything, because then the list is already the answer.
              const open = filtering || (openGroup ?? (here ? g.group : null)) === g.group
              const toRow = (it: (typeof g.items)[number]): Row => ({
                href: it.href,
                label: it.label,
                icon: it.icon,
                ...(it.badge !== undefined ? { badge: it.badge } : {}),
              })
              // A group of one is a menu that opens to show a single thing.
              const only = g.items.length === 1 && !filtering ? g.items[0] : undefined
              if (only) {
                return <NavRow key={g.group} row={toRow(only)} active={only.href === activeHref} />
              }
              return (
                <div key={g.group} className="dc-nav__group">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenGroup(open ? '' : g.group)}
                    className={here && !open ? 'dc-nav__row dc-nav__parent is-active' : 'dc-nav__row dc-nav__parent'}
                  >
                    <DcIcon name={GROUP_ICONS[g.group] ?? 'Folder'} size={18} />
                    <span className="dc-nav__label">{g.group}</span>
                    <DcIcon
                      name={open ? 'icon-chevron-up' : 'icon-chevron-down'}
                      size={15}
                      className="dc-nav__chevron"
                    />
                  </button>
                  {open
                    ? g.items.map((it) => (
                        <NavRow key={it.href} row={toRow(it)} active={it.href === activeHref} child />
                      ))
                    : null}
                </div>
              )
            })}

            {navEmpty ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                  padding: '28px 12px',
                }}
              >
                <DcIcon name="icon-search-x" size={18} color="var(--ink-3)" />
                <span
                  style={{
                    font: `500 13px/1.4 ${FONT}`,
                    color: 'var(--ink-3)',
                    textAlign: 'center',
                  }}
                >
                  Nothing matches that
                </span>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  style={{
                    height: 34,
                    padding: '0 14px',
                    borderRadius: 999,
                    border: '1px solid transparent',
                    background: 'var(--dc-btn-fill)',
                    color: 'var(--ink)',
                    cursor: 'pointer',
                    font: `700 13px/1 ${FONT}`,
                  }}
                >
                  Show all {allRows.length}
                </button>
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '8px 0',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 3,
          }}
        >
          {groups.map((g, gi) => (
            <div
              key={g.group}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                width: '100%',
              }}
            >
              <span
                title={g.group}
                style={{
                  width: 20,
                  height: 1,
                  background: gi === 0 ? 'transparent' : 'var(--line)',
                  margin: '5px 0 4px',
                }}
              />
              {g.items.map((it) => {
                const active = it.href === activeHref
                return (
                  <Link
                    key={it.href}
                    href={it.href}
                    title={it.label}
                    aria-current={active ? 'page' : undefined}
                    className={active ? 'dc-rail-link is-active' : 'dc-rail-link dc-hover-surface'}
                    style={{
                      position: 'relative',
                      display: 'grid',
                      placeItems: 'center',
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      color: active ? 'var(--ink)' : 'var(--ink-2)',
                    }}
                  >
                    <DcIcon name={sidebarIcon(it.href, it.icon)} size={18} />
                    {it.badge !== undefined && it.badge !== '' ? (
                      <span
                        style={{
                          position: 'absolute',
                          top: -2,
                          right: -2,
                          minWidth: 15,
                          height: 15,
                          padding: '0 3px',
                          display: 'grid',
                          placeItems: 'center',
                          borderRadius: 99,
                          font: `700 11px/1 ${FONT}`,
                          background: 'var(--ink)',
                          color: 'var(--surface)',
                          border: '2px solid var(--dc-nav-canvas, var(--sidebar))',
                        }}
                      >
                        {it.badge}
                      </span>
                    ) : null}
                  </Link>
                )
              })}
            </div>
          ))}
        </div>
      )}

      <div
        className="dc-sidebar-footer"
        style={{
          flex: 'none',
          borderTop: '1px solid var(--line)',
          padding: '9px 10px max(9px, env(safe-area-inset-bottom))',
        }}
      >
        <button
          type="button"
          onClick={() => (onOpenProfile ? onOpenProfile() : onSignOut?.())}
          className="dc-hover-surface"
          title="Open profile"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            width: '100%',
            padding: '7px 8px',
            borderRadius: 9,
            border: '1px solid transparent',
            background: 'transparent',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 34,
              height: 34,
              flex: 'none',
              borderRadius: 99,
              background: 'var(--violet-solid)',
              color: 'var(--on-violet)',
              font: `700 12px/1 ${FONT}`,
            }}
          >
            {user.initials}
          </span>
          {!collapsed ? (
            <>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <span style={{ font: `600 13px/1 ${FONT}`, color: 'var(--ink)' }}>
                  {user.name}
                </span>
                <span
                  style={{
                    font: `400 12px/1 ${FONT}`,
                    color: 'var(--ink-3)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {roleText(user.role)}
                </span>
              </span>
              <DcIcon name="icon-user" size={14} color="var(--ink-3)" />
            </>
          ) : null}
        </button>
      </div>
    </aside>
  )
}

/** `SUPER_ADMIN` → `Super admin`. */
function roleText(role: string): string {
  const words = role.replace(/_/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Logo lockup — swaps with the theme, matching the prototype's two files. */
function DcWordmark() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/logo/splaro-logo-black-premium.webp"
        alt="SPLARO"
        className="dc-logo-light"
        style={{ height: 22, width: 'auto', objectFit: 'contain', objectPosition: 'left' }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/logo/splaro-logo-white-premium.webp"
        alt="SPLARO"
        className="dc-logo-dark"
        style={{ height: 22, width: 'auto', objectFit: 'contain', objectPosition: 'left' }}
      />
    </>
  )
}
