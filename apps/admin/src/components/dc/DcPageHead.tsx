'use client'

import { useEffect, useRef, useState } from 'react'

import { DcIcon } from './DcIcon'
import { DISPLAY, FONT, toneStyle, type DcTone } from './tokens'

/** How many secondary actions sit in the open before the rest fold into “More”. */
const INLINE_ACTIONS = 2

/**
 * Dev-only preview toggle for a screen's four states.
 *
 * This is deliberately opt-in, not universal: production states are driven by
 * the query (loading / error / empty), and wiring a manual override into all 58
 * screens would put test-only branches inside shipping components. A screen that
 * wants the preview passes `state` + `onStateChange` and honours the value
 * itself — see DcAllIntegrations. It renders only when NODE_ENV is development.
 */
export type DcModuleState = 'live' | 'loading' | 'empty' | 'error'

export const MODULE_STATES: Array<{ id: DcModuleState; icon: string; title: string }> = [
  { id: 'live', icon: 'icon-activity', title: 'Live data' },
  { id: 'loading', icon: 'icon-loader', title: 'Loading state' },
  { id: 'empty', icon: 'icon-inbox', title: 'Empty state' },
  { id: 'error', icon: 'icon-triangle-alert', title: 'Error state' },
]

export interface DcPageAction {
  label: string
  icon: string
  variant?: 'primary' | 'ghost'
  onClick?: () => void
}

export interface DcPageHeadProps {
  crumbGroup: string
  title: string
  statusLabel: string
  statusTone: DcTone
  syncLabel: string
  syncing?: boolean
  onSync?: () => void
  onBack?: () => void
  actions?: DcPageAction[]
  state?: DcModuleState
  onStateChange?: (state: DcModuleState) => void
}

/**
 * Turns `GET /admin/settings · 2ms` into `Synced`.
 *
 * Forty-eight screens pass their freshness label in that shape. Neither the
 * endpoint nor the milliseconds mean anything to the person running the shop;
 * "Synced" says the numbers are live. Screens that pass a sentence of their
 * own are left alone.
 */
function humaniseSyncLabel(label: string): string {
  const match = /^(?:GET|POST|PATCH|PUT|DELETE)\s+\S+(?:\s*·\s*(.+))?$/.exec(label.trim())
  if (!match) return label
  return 'Synced'
}

/** `API OFFLINE` → `API offline`. The chips arrive in capitals; the screen does not shout. */
function chipText(label: string): string {
  if (label !== label.toUpperCase()) return label
  const lower = label.toLowerCase()
  return (lower.charAt(0).toUpperCase() + lower.slice(1)).replace(/\bapi\b/i, 'API')
}

export function DcPageHead({
  crumbGroup,
  title,
  statusLabel,
  statusTone,
  syncLabel,
  syncing,
  onSync,
  onBack,
  actions = [],
  state,
  onStateChange,
}: DcPageHeadProps) {
  const status = toneStyle(statusTone)
  const headRef = useRef<HTMLDivElement>(null)

  /**
   * Publishes the height of the sticky chrome (app header + this page head) as
   * `--dc-chrome-h`. Screens with their own sticky sub-nav — the product form's
   * section rail — pin themselves below that instead of guessing a constant,
   * which is what made the rail slide up under the head while scrolling.
   */
  useEffect(() => {
    const el = headRef.current
    if (!el) return

    const apply = () => {
      const cs = getComputedStyle(el)
      // Under 820px this head is static and the mobile app bar is the chrome.
      if (cs.position === 'sticky') {
        const top = Number.parseFloat(cs.top) || 0
        document.documentElement.style.setProperty('--dc-chrome-h', `${top + el.offsetHeight}px`)
        return
      }
      const mobileBar = document.querySelector('.dc-mobile-app-header')
      const mobileH = mobileBar instanceof HTMLElement ? mobileBar.offsetHeight : 0
      document.documentElement.style.setProperty('--dc-chrome-h', `${mobileH}px`)
    }

    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(el)
    const mobileBar = document.querySelector('.dc-mobile-app-header')
    if (mobileBar instanceof HTMLElement) observer.observe(mobileBar)
    window.addEventListener('resize', apply)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', apply)
      document.documentElement.style.removeProperty('--dc-chrome-h')
    }
  }, [title, actions.length])

  // The screen being fine is the normal case and says nothing. Only a state the
  // operator should know about earns a chip.
  const showStatus = Boolean(statusLabel) && statusTone !== 'ok' && statusLabel !== 'SYNCING'
  const primaries = actions.filter((a) => a.variant === 'primary')
  const secondaries = actions.filter((a) => a.variant !== 'primary')
  // Folding a single action away hides it without saving any room.
  const fold = secondaries.length > INLINE_ACTIONS + 1
  const inline = fold ? secondaries.slice(0, INLINE_ACTIONS) : secondaries
  const folded = fold ? secondaries.slice(INLINE_ACTIONS) : []

  return (
    <div
      ref={headRef}
      className="dc-page-head"
      data-section={crumbGroup}
      data-has-actions={actions.length > 0 ? 'true' : 'false'}
      data-has-back={onBack ? 'true' : 'false'}
      style={{
        position: 'sticky',
        top: 56,
        zIndex: 20,
        display: 'flex',
        alignItems: 'center',
        gap: 18,
        flexWrap: 'wrap',
      }}
    >
      <div
        className="dc-page-head__identity"
        style={{ flex: 1, minWidth: 260, display: 'flex', alignItems: 'center', gap: 12 }}
      >
        {onBack ? (
          <button
            type="button"
            className="dc-page-head__back dc-icon-btn"
            onClick={onBack}
            title="Back"
            aria-label="Back"
          >
            <DcIcon name="icon-arrow-left" size={17} />
          </button>
        ) : null}
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div
            className="dc-page-head__title-row"
            style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
          >
            <h1
              className="dc-page-head__title"
              style={{
                margin: 0,
                // Shopify keeps the page title small; the content carries the page.
                font: `700 21px/1.25 ${DISPLAY}`,
                letterSpacing: '-.018em',
                color: 'var(--ink)',
              }}
            >
              {title}
            </h1>
            {showStatus ? (
              <span
                className="dc-page-head__status dc-chip"
                style={{ background: status.bg, color: status.fg }}
              >
                {chipText(statusLabel)}
              </span>
            ) : null}
          </div>
          <span
            className="dc-page-head__sync"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 20 }}
          >
            <span
              className="dc-page-head__sync-label"
              style={{ font: `400 13px/20px ${FONT}`, color: 'var(--ink-3)' }}
            >
              {humaniseSyncLabel(syncLabel)}
            </span>
            {onSync ? (
              <button
                type="button"
                onClick={onSync}
                title="Refresh"
                aria-label="Refresh"
                className="dc-page-head__refresh"
              >
                <DcIcon
                  name="icon-refresh-cw"
                  size={13}
                  style={syncing ? { animation: 'dc-spin .8s linear infinite' } : undefined}
                />
              </button>
            ) : null}
          </span>
        </div>
      </div>

      {/* flex:0 1 auto + wrap is load-bearing: with flex:none long action labels
          overflow <main> and paint over the right rail. */}
      <div
        className="dc-page-head__actions"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 8,
          flex: '0 1 auto',
          flexWrap: 'wrap',
          minWidth: 0,
        }}
      >
        {process.env.NODE_ENV === 'development' && state && onStateChange ? (
          <div
            className="dc-page-head__states"
            style={{
              display: 'flex',
              gap: 3,
              padding: 3,
              borderRadius: 9,
              background: 'var(--surface-3)',
              flex: 'none',
            }}
          >
            {MODULE_STATES.map((sb) => {
              const on = sb.id === state
              return (
                <button
                  key={sb.id}
                  type="button"
                  onClick={() => onStateChange(sb.id)}
                  title={sb.title}
                  style={{
                    display: 'grid',
                    placeItems: 'center',
                    width: 27,
                    height: 26,
                    border: 0,
                    borderRadius: 999,
                    cursor: 'pointer',
                    background: on ? 'var(--surface)' : 'transparent',
                    color: on ? 'var(--violet)' : 'var(--ink-3)',
                  }}
                >
                  <DcIcon name={sb.icon} size={13} />
                </button>
              )
            })}
          </div>
        ) : null}

        {inline.map((a) => (
          <HeadAction key={a.label} action={a} />
        ))}
        {folded.length > 0 ? <MoreActions actions={folded} /> : null}
        {/* The primary is always last, so it is always in the same place. */}
        {primaries.map((a) => (
          <HeadAction key={a.label} action={a} />
        ))}
      </div>
    </div>
  )
}

function HeadAction({ action }: { action: DcPageAction }) {
  return (
    <button
      type="button"
      onClick={action.onClick}
      className={action.variant === 'primary' ? 'dc-btn dc-btn--primary' : 'dc-btn'}
    >
      <DcIcon name={action.icon} size={15} />
      <span>{action.label}</span>
    </button>
  )
}

/** The actions a screen offers but nobody reaches for every day. */
function MoreActions({ actions }: { actions: DcPageAction[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="dc-more" style={{ position: 'relative' }}>
      <button
        type="button"
        className="dc-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>More</span>
        <DcIcon name="icon-chevron-down" size={15} />
      </button>
      {open ? (
        <div className="dc-menu" role="menu">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              className="dc-menu__item"
              onClick={() => {
                setOpen(false)
                a.onClick?.()
              }}
            >
              <DcIcon name={a.icon} size={15} />
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
