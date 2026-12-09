'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { DcIcon } from './DcIcon'
import { FONT } from './tokens'
import { DcDatePicker } from './primitives/DcDatePicker'

export interface DcModalProps {
  open: boolean
  title: string
  /** One line under the title — say what saving will actually do. */
  subtitle?: string | undefined
  confirmLabel: string
  /** Set for destructive confirms so the primary button reads as danger. */
  danger?: boolean | undefined
  busy?: boolean | undefined
  busyLabel?: string | undefined
  disabled?: boolean | undefined
  disabledLabel?: string | undefined
  /** CSS width for the panel. Browsing modals (media library) need more room than a confirm. */
  width?: string | undefined
  onClose: () => void
  onConfirm: () => void
  children?: ReactNode
}

/** Modal shell in the design's surface treatment. Escape and backdrop both close. */
export function DcModal({
  open,
  title,
  subtitle,
  confirmLabel,
  danger,
  busy,
  busyLabel = 'Saving…',
  disabled,
  disabledLabel,
  width = 'min(460px, 100%)',
  onClose,
  onConfirm,
  children,
}: DcModalProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  // The dialog portals to <body> so a transformed or clipped ancestor — a
  // settings panel, a variant table — cannot trap a `position: fixed` overlay.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusTimer = window.setTimeout(() => {
      const focusable = rootRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      focusable?.focus({ preventScroll: true })
    }, 0)
    const onKey = (e: KeyboardEvent) => {
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
      if (dialogs.item(dialogs.length - 1) !== rootRef.current) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const focusable = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? []).filter((element) => element.offsetParent !== null)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus({ preventScroll: true })
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(focusTimer)
      window.removeEventListener('keydown', onKey)
      previouslyFocused?.focus({ preventScroll: true })
    }
  }, [open])

  if (!open || !mounted) return null

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="dc-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 70,
        background: 'var(--overlay)',
        backdropFilter: 'blur(3px)',
        WebkitBackdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        animation: 'dc-fadein .12s ease-out',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="dc-modal-panel"
        style={{
          width,
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid var(--line-2)',
          borderRadius: 'var(--r-drawer)',
          background: 'var(--glass-strong)',
          backdropFilter: 'var(--glass-blur)',
          WebkitBackdropFilter: 'var(--glass-blur)',
          backgroundImage: 'var(--card-sheen)',
          overflow: 'hidden',
          animation: 'dc-rise var(--t-base, 200ms) cubic-bezier(.2,.8,.2,1)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '14px 16px',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ font: `600 14px/1.3 ${FONT}`, color: 'var(--ink)' }}>{title}</span>
            {subtitle ? (
              <span
                style={{
                  font: `400 12px/1.45 ${FONT}`,
                  color: 'var(--ink-3)',
                  textWrap: 'pretty',
                }}
              >
                {subtitle}
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 26,
              height: 26,
              flex: 'none',
              border: 0,
              borderRadius: 999,
              background: 'transparent',
              color: 'var(--ink-3)',
              cursor: 'pointer',
            }}
          >
            <DcIcon name="icon-x" size={14} />
          </button>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '15px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 13,
          }}
        >
          {children}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 16px',
            borderTop: '1px solid var(--line)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="dc-hover-ink"
            style={{
              height: 34,
              padding: '0 14px',
              borderRadius: 999,
              border: '1px solid transparent',
              background: 'var(--surface-2)',
              color: 'var(--ink)',
              cursor: 'pointer',
              font: `700 13px/1 ${FONT}`,
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || disabled}
            onClick={onConfirm}
            style={{
              height: 34,
              padding: '0 15px',
              borderRadius: 999,
              cursor: busy || disabled ? 'not-allowed' : 'pointer',
              font: `700 13px/1 ${FONT}`,
              border: `1px solid ${danger ? 'var(--bad)' : 'var(--violet-solid)'}`,
              background: danger ? 'var(--bad)' : 'var(--violet-solid)',
              color: danger ? 'var(--on-bad)' : 'var(--on-violet)',
              opacity: busy || disabled ? 0.58 : 1,
            }}
          >
            {busy ? busyLabel : disabled && disabledLabel ? disabledLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export interface DcFieldProps {
  label: string
  value: string
  onChange: (v: string) => void
  type?: 'text' | 'date' | undefined
  min?: string | undefined
  placeholder?: string | undefined
  hint?: string | undefined
  mono?: boolean | undefined
  area?: boolean | undefined
}

export function DcField({
  label,
  value,
  onChange,
  type = 'text',
  min,
  placeholder,
  hint,
  mono: _mono,
  area,
}: DcFieldProps) {
  const shared = {
    padding: '10px 12px',
    borderRadius: 10,
    border: '1.5px solid transparent',
    background: 'var(--dc-field-fill)',
    outline: 'none',
    color: 'var(--ink)',
    // No code-looking text in admin (Shopify rule): `mono` keeps its place in
    // the API but no longer switches the field to a monospace font.
    font: `400 13px/1.5 ${FONT}`,
    width: '100%',
  } as const

  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span
        style={{
          font: `600 12px/1 ${FONT}`,
          color: 'var(--ink-3)',
        }}
      >
        {label}
      </span>
      {area ? (
        <textarea
          rows={3}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          style={{ ...shared, resize: 'vertical' }}
        />
      ) : type === 'date' ? (
        <DcDatePicker value={value} onChange={onChange} min={min} placeholder={placeholder} ariaLabel={label} />
      ) : (
        <input
          type={type}
          value={value}
          min={min}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          style={shared}
        />
      )}
      {hint ? (
        <span
          style={{ font: `400 12px/1.45 ${FONT}`, color: 'var(--ink-3)', textWrap: 'pretty' }}
        >
          {hint}
        </span>
      ) : null}
    </label>
  )
}
