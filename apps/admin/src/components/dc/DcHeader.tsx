'use client'

import { useAdminPreferencesStore } from '@/store/preferencesStore'

import { DcIcon } from './DcIcon'
import { useDcTheme } from './theme'
import { FONT, toneStyle, type DcTone } from './tokens'

export interface DcHeaderProps {
  apiLabel: string
  apiTone: DcTone
  onlineLabel?: string | null
  onlineTitle?: string
  notifications?: number
  /** True when any unread alert is critical — paints the badge red. */
  notificationsUrgent?: boolean
  railOpen: boolean
  onToggleRail: () => void
  onOpenPalette?: () => void
  onOpenNotifications?: () => void
  onOpenOnline?: () => void
  onOpenConnection?: () => void
}

/**
 * `LIVE · 12ms` is a measurement; `Online` is what it means. The measurement
 * stays on hover, and anything other than healthy keeps its own words.
 */
function connectionText(label: string, tone: DcTone): string {
  return tone === 'ok' ? 'Online' : label
}

export function DcHeader({
  apiLabel,
  apiTone,
  onlineLabel,
  onlineTitle,
  notifications = 0,
  notificationsUrgent = false,
  railOpen,
  onToggleRail,
  onOpenPalette,
  onOpenNotifications,
  onOpenOnline,
  onOpenConnection,
}: DcHeaderProps) {
  const { theme, toggleTheme } = useDcTheme()
  const density = useAdminPreferencesStore((s) => s.tableDensity)
  const setTableDensity = useAdminPreferencesStore((s) => s.setTableDensity)
  const api = toneStyle(apiTone)

  return (
    <header
      className="dc-header"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 30,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        height: 56,
        padding: '0 18px',
        borderBottom: '1px solid var(--line)',
        background: 'var(--headerbg)',
        backdropFilter: 'blur(12px)',
      }}
    >
      <button
        type="button"
        onClick={onOpenPalette}
        className="dc-header__search dc-hover-line"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 9,
          height: 40,
          padding: '0 14px',
          minWidth: 340,
          borderRadius: 999,
          border: '1px solid transparent',
          background: 'var(--dc-field-fill)',
          color: 'var(--ink-3)',
          cursor: 'pointer',
          font: `500 13.5px/1 ${FONT}`,
        }}
      >
        <DcIcon name="icon-search" size={14} />
        <span className="dc-header__search-label" style={{ flex: 1, textAlign: 'left' }}>
          Search anything
        </span>
        <span
          className="dc-header__shortcut"
          style={{
            font: `600 12.5px/1 ${FONT}`,
            color: 'var(--ink-3)',
          }}
        >
          ⌘K
        </span>
      </button>

      <div className="dc-header__spacer" style={{ flex: 1 }} />

      {onlineLabel ? (
        <button
          type="button"
          onClick={onOpenOnline}
          className="dc-header__online dc-hover-surface"
          title={onlineTitle}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            height: 38,
            padding: '0 12px',
            borderRadius: 999,
            border: 0,
            background: 'transparent',
            font: `600 13px/1 ${FONT}`,
            color: 'var(--ink-2)',
            cursor: 'pointer',
          }}
        >
          <DcIcon name="icon-users" size={13} />
          <span>{onlineLabel}</span>
        </button>
      ) : null}

      <button
        type="button"
        onClick={onOpenConnection}
        title={apiLabel}
        className="dc-header__api dc-hover-surface"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          height: 38,
          padding: '0 12px',
          borderRadius: 999,
          border: 0,
          background: 'transparent',
          font: `600 13px/1 ${FONT}`,
          color: 'var(--ink-2)',
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 99,
            background: api.fg,
            animation: 'dc-pulse 2.4s ease-in-out infinite',
          }}
        />
        <span className="dc-header__api-label">{connectionText(apiLabel, apiTone)}</span>
      </button>

      <div
        className="dc-header__divider"
        style={{ width: 1, height: 20, background: 'var(--line)', margin: '0 3px' }}
      />

      <button
        type="button"
        onClick={() => setTableDensity(density === 'compact' ? 'comfortable' : 'compact')}
        title={density === 'compact' ? 'Comfortable rows' : 'Compact rows'}
        aria-label={density === 'compact' ? 'Switch to comfortable rows' : 'Switch to compact rows'}
        aria-pressed={density === 'compact'}
        className="dc-header__icon dc-icon-btn"
      >
        <DcIcon name={density === 'compact' ? 'icon-rows-3' : 'icon-rows-2'} size={15} />
      </button>

      <button
        type="button"
        onClick={toggleTheme}
        title={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
        className="dc-header__icon dc-icon-btn"
      >
        <DcIcon name={theme === 'dark' ? 'icon-sun' : 'icon-moon'} size={15} />
      </button>

      <button
        type="button"
        onClick={onOpenNotifications}
        title="Notifications"
        aria-label="Notifications"
        className="dc-header__icon dc-icon-btn"
        style={{ position: 'relative' }}
      >
        <DcIcon name="icon-bell" size={15} />
        {notifications > 0 ? (
          <span
            style={{
              position: 'absolute',
              top: 2,
              right: 1,
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              display: 'grid',
              placeItems: 'center',
              borderRadius: 99,
              background: notificationsUrgent ? 'var(--bad)' : 'var(--violet-solid)',
              color: 'var(--on-violet)',
              font: `700 11px/1 ${FONT}`,
              border: '2px solid var(--headerbg)',
            }}
          >
            {notifications}
          </span>
        ) : null}
      </button>

      <button
        type="button"
        onClick={onToggleRail}
        title="Activity"
        aria-label="Activity"
        aria-pressed={railOpen}
        className={railOpen ? 'dc-header__rail-toggle dc-icon-btn is-on' : 'dc-header__rail-toggle dc-icon-btn'}
      >
        <DcIcon name="icon-panel-right" size={15} />
      </button>
    </header>
  )
}
