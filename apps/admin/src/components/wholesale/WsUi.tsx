'use client'

import '@/styles/dc-wholesale.css'

import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'

import { DcIcon } from '@/components/dc/DcIcon'
import { DcPageHead, type DcPageAction } from '@/components/dc/DcPageHead'
import { DcScreenProvider } from '@/components/dc/DcScreenContext'
import { dcPageStatus } from '@/components/dc/page-status'
import { formatTaka } from '@/components/dc/tokens'
import { ApiError } from '@/lib/api/client'
import { useAdminConnection } from '@/lib/hooks/use-admin-connection'

/** Every wholesale screen: Shopify page head + screen context. */
export function WsScreen({
  screen,
  title,
  sources,
  onSync,
  actions,
  onBack,
  children,
}: {
  screen: string
  title: string
  sources: Array<{ isLoading?: boolean; isError?: boolean; error?: unknown }>
  onSync: () => void
  actions?: DcPageAction[]
  onBack?: (() => void) | undefined
  children: ReactNode
}) {
  const router = useRouter()
  const { api } = useAdminConnection(25_000)
  const status = dcPageStatus(sources, api.pulse)
  return (
    <DcScreenProvider screen={screen} onNavigate={(next) => router.push(`/dashboard/${next}`)}>
      <div className="ws-page">
        <DcPageHead
          crumbGroup="Wholesale"
          title={title}
          statusLabel={status.label}
          statusTone={status.tone}
          syncLabel="Synced"
          syncing={sources.some((s) => s.isLoading)}
          onSync={onSync}
          {...(onBack ? { onBack } : {})}
          {...(actions ? { actions } : {})}
        />
        {children}
      </div>
    </DcScreenProvider>
  )
}

export function WsCard({
  title,
  actions,
  children,
  flush,
  footer,
}: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  flush?: boolean
  footer?: ReactNode
}) {
  return (
    <section className="ws-card">
      {title || actions ? (
        <div className="ws-card__head">
          {title ? <h2 className="ws-card__title">{title}</h2> : <span style={{ flex: 1 }} />}
          {actions}
        </div>
      ) : null}
      <div className={flush ? 'ws-card__body ws-card__body--flush' : 'ws-card__body'}>{children}</div>
      {footer ? <div className="ws-card__foot">{footer}</div> : null}
    </section>
  )
}

export type WsTone = 'ok' | 'warn' | 'bad' | 'info' | 'mute'

export function WsBadge({ tone = 'mute', children }: { tone?: WsTone; children: ReactNode }) {
  return <span className={tone === 'mute' ? 'ws-badge' : `ws-badge ws-badge--${tone}`}>{children}</span>
}

export function WsMetrics({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return (
    <div className="ws-metrics">
      {items.map((item) => (
        <div key={item.label} className="ws-metric">
          <span className="ws-metric__label">{item.label}</span>
          <span className="ws-metric__value">{item.value}</span>
        </div>
      ))}
    </div>
  )
}

export function WsTabs<T extends string>({
  value,
  onChange,
  tabs,
}: {
  value: T
  onChange: (next: T) => void
  tabs: Array<{ id: T; label: string; count?: number | undefined }>
}) {
  return (
    <div className="ws-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          className={value === tab.id ? 'ws-tab is-on' : 'ws-tab'}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count != null ? <span className="ws-tab__count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function WsSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
}) {
  return (
    <label className="ws-search">
      <DcIcon name="icon-search" size={15} />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </label>
  )
}

export function WsField({
  label,
  hint,
  wide,
  children,
}: {
  label: string
  hint?: string | undefined
  wide?: boolean
  children: ReactNode
}) {
  return (
    <label className={wide ? 'ws-field is-wide' : 'ws-field'}>
      <span className="ws-field__label">{label}</span>
      {children}
      {hint ? <span className="ws-field__hint">{hint}</span> : null}
    </label>
  )
}

export function WsEmpty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="ws-empty">
      <p className="ws-empty__title">{title}</p>
      <p className="ws-muted" style={{ margin: '0 auto 14px', maxWidth: 420 }}>
        {body}
      </p>
      {action}
    </div>
  )
}

export function money(value: number | string | null | undefined): string {
  return formatTaka(Number(value ?? 0))
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Readable message from an ApiError / Error. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message || fallback
  if (error instanceof Error && error.message) return error.message
  return fallback
}

export function sentence(value: string | null | undefined): string {
  if (!value) return ''
  const lower = value.replace(/_/g, ' ').toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

export function orderStatusTone(status: string): WsTone {
  if (status === 'DELIVERED') return 'ok'
  if (status === 'CANCELLED' || status === 'RETURNED') return 'bad'
  if (status === 'PENDING') return 'warn'
  return 'info'
}

export function paymentTone(status: string, overdue?: boolean): WsTone {
  if (overdue) return 'bad'
  if (status === 'PAID') return 'ok'
  if (status === 'UNPAID' || status === 'PENDING') return 'warn'
  return 'mute'
}

export function intOrNull(value: string): number | null {
  if (!value.trim()) return null
  const n = Math.floor(Number(value))
  return Number.isFinite(n) ? n : null
}
