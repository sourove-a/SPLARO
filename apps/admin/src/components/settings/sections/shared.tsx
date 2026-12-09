import type { ReactNode } from 'react'
import { cn } from '@/lib/utils/cn'
import { apiOfflineSaveMessage } from '@/lib/admin/offline-copy'
import type { AdminSettingsData } from '@/lib/api/settings'

export interface SectionProps {
  draft: AdminSettingsData
  setDraft: React.Dispatch<React.SetStateAction<AdminSettingsData>>
  save: (patch: Partial<AdminSettingsData>, label: string, onSuccess?: () => void) => void
  saving: boolean
  apiOnline: boolean
}

export function SectionPageHeader({
  icon,
  title,
  subtitle,
}: {
  icon: ReactNode
  title: string
  subtitle: string
  badge?: string
}) {
  return (
    <div className="settings-page-header settings-page-header--dc">
      <div className="settings-page-header__row">
        <div className="settings-page-header__icon">{icon}</div>
        <div className="settings-page-header__copy">
          <div className="settings-page-header__title-row">
            <h2 className="settings-page-header__title">{title}</h2>
            {/* The section name says it; a chip beside it repeated it. */}
          </div>
          <p className="settings-page-header__subtitle">{subtitle}</p>
        </div>
      </div>
    </div>
  )
}

export function Divider() {
  return <div className="settings-divider" />
}

export function IconInput({
  icon,
  placeholder,
  value,
  onChange,
  type = 'text',
}: {
  icon: ReactNode
  placeholder?: string
  value: string
  onChange: (v: string) => void
  type?: string
}) {
  return (
    <div className="settings-icon-input">
      <input
        className="settings-input"
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="settings-icon-input__icon" style={{ transition: 'color 160ms ease' }}>
        {icon}
      </span>
    </div>
  )
}

export function SectionCard({
  title,
  children,
  accent = true,
  id,
  aside,
  lead,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
  accent?: boolean
  id?: string
  /** Right side of the title row — a status badge or a small action, as in Shopify. */
  aside?: ReactNode
  /** One plain sentence under the title. Unlike `subtitle`, it is shown. */
  lead?: ReactNode
}) {
  return (
    <section
      id={id}
      className={cn('settings-section-card settings-card', accent && 'settings-section-card--accent')}
    >
      <div className="settings-section-card__body">
        <div className={cn('settings-section-card__title', aside != null && 'settings-section-card__title--aside')}>
          <h3 className="settings-section-card__heading">{title}</h3>
          {aside}
        </div>
        {lead ? <p className="settings-card-lead">{lead}</p> : null}
        {children}
      </div>
    </section>
  )
}

export function FieldGrid({ cols = 2, children }: { cols?: 1 | 2; children: React.ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: '1rem',
        gridTemplateColumns: cols === 2 ? 'repeat(auto-fit, minmax(200px, 1fr))' : '1fr',
      }}
    >
      {children}
    </div>
  )
}

export function Field({
  label,
  span2,
  hint,
  children,
}: {
  label: string
  span2?: boolean
  hint?: string
  children: React.ReactNode
}) {
  return (
    // The hint stays on hover; printed under every field it was most of the page.
    <label className={cn('settings-field', span2 && 'settings-field--span2')} title={hint}>
      <span className="settings-field__label">{label}</span>
      {children}
    </label>
  )
}

export function Toggle({
  label,
  desc,
  checked,
  onChange,
  disabled,
}: {
  label: string
  desc?: string
  checked: boolean
  onChange: () => void
  disabled?: boolean
}) {
  return (
    <div
      className={cn('settings-toggle', disabled && 'opacity-60 pointer-events-none')}
      role="group"
      aria-label={label}
      title={desc}
    >
      <div className="min-w-0">
        <p className="settings-toggle__label">{label}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onChange}
          className={cn('settings-toggle__switch', checked && 'settings-toggle__switch--on')}
          role="switch"
          aria-checked={checked}
          aria-label={label}
        >
          <span className={cn('settings-toggle__knob', checked && 'settings-toggle__knob--on')} />
        </button>
      </div>
    </div>
  )
}

export function SaveBar({
  label,
  onClick,
  saving,
  disabled,
}: {
  label: string
  onClick: () => void
  saving: boolean
  disabled?: boolean
}) {
  const isDisabled = saving || disabled
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', paddingTop: '1.25rem' }}>
      {disabled && !saving ? (
        <p style={{ marginRight: 'auto', fontSize: '0.75rem', fontWeight: 600, color: 'var(--admin-warning-ink)' }}>
          {apiOfflineSaveMessage()}
        </p>
      ) : null}
      <button
        type="button"
        disabled={isDisabled}
        onClick={onClick}
        className="settings-save-btn"
        aria-label={label}
      >
        <span className="settings-save-btn__shine" aria-hidden />
        {saving ? (
          <>
            <svg
              style={{ animation: 'spin 1s linear infinite', height: 14, width: 14 }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
            Saving…
          </>
        ) : (
          <>
            <svg height={14} width={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
              <polyline points="17 21 17 13 7 13 7 21" />
              <polyline points="7 3 7 8 15 8" />
            </svg>
            Save
          </>
        )}
      </button>
    </div>
  )
}

export type SettingsBadgeTone = 'success' | 'warning' | 'critical' | 'neutral'

/** Shopify status badge: small, 8px radius, tinted by tone. */
export function SettingsBadge({ tone = 'neutral', children }: { tone?: SettingsBadgeTone; children: ReactNode }) {
  return <span className={cn('settings-badge', `settings-badge--${tone}`)}>{children}</span>
}

/** Live character count under a field, as Shopify shows "48 of 70 characters used". */
export function CharCount({ value, ideal, max }: { value: string; ideal: [number, number]; max: number }) {
  const n = value.trim().length
  const inRange = n >= ideal[0] && n <= ideal[1]
  return (
    <span className={cn('settings-char-count', n > 0 && !inRange && 'settings-char-count--off')}>
      {n} of {max} characters used{n > 0 && !inRange ? ` · ${ideal[0]}–${ideal[1]} reads best in Google` : ''}
    </span>
  )
}

/** How a page shows up in Google — the Shopify "Search engine listing" preview. */
export function SearchListingPreview({
  siteName,
  domain,
  path,
  title,
  description,
}: {
  siteName: string
  domain: string
  path?: string[]
  title: string
  description: string
}) {
  const host = domain.trim() || 'your-domain.com'
  return (
    <div className="settings-serp" aria-label="Google search preview">
      <div className="settings-serp__site">
        <span className="settings-serp__favicon" aria-hidden>
          {(siteName.trim() || host).slice(0, 1).toUpperCase()}
        </span>
        <span className="settings-serp__site-copy">
          <span className="settings-serp__name">{siteName.trim() || host}</span>
          <span className="settings-serp__url">
            https://{host}
            {path?.length ? ` › ${path.join(' › ')}` : ''}
          </span>
        </span>
      </div>
      <p className="settings-serp__title">{title.trim() || 'Add a page title'}</p>
      <p className="settings-serp__desc">
        {description.trim() || 'Add a meta description to show a summary of your store here.'}
      </p>
    </div>
  )
}
