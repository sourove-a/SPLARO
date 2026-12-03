'use client'

import type { ReactNode } from 'react'

import { DcIcon } from '@/components/dc/DcIcon'

/**
 * Actions for a selection, floating over the list.
 *
 * The lists used to swap their toolbar for a bulk strip the moment a row was
 * ticked, so narrowing a selection meant clearing it first. This sits above the
 * page instead, on the one dark surface in the admin — which is why gold, not
 * black, is the primary fill inside it.
 */
export function DcBulkBar({
  count,
  noun,
  children,
}: {
  count: number
  /** Singular noun for the selection: "order", "product". */
  noun: string
  children: ReactNode
}) {
  if (count === 0) return null
  return (
    <div
      className="dc-bulkbar-float"
      role="group"
      aria-label={`${count} ${noun}${count === 1 ? '' : 's'} selected`}
    >
      <span className="dc-bulkbar-float__count">{count} selected</span>
      {children}
    </div>
  )
}

export function DcBulkRule() {
  return <span className="dc-bulkbar-float__rule" />
}

export function DcBulkLabel({ children }: { children: ReactNode }) {
  return <span className="dc-bulkbar-float__label">{children}</span>
}

export function DcBulkButton({
  label,
  icon,
  primary,
  disabled,
  title,
  onClick,
}: {
  label: string
  icon?: string | undefined
  primary?: boolean | undefined
  disabled?: boolean | undefined
  title?: string | undefined
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={primary ? 'dc-bulkbar-float__btn is-primary' : 'dc-bulkbar-float__btn'}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      {icon ? <DcIcon name={icon} size={14} /> : null}
      {label}
    </button>
  )
}

export function DcBulkIconButton({
  icon,
  label,
  tone,
  disabled,
  title,
  onClick,
}: {
  icon: string
  /** Read out in place of the glyph — these buttons carry no visible text. */
  label: string
  tone?: 'danger' | 'quiet' | undefined
  disabled?: boolean | undefined
  title?: string | undefined
  onClick: () => void
}) {
  const toneClass = tone === 'danger' ? ' is-danger' : tone === 'quiet' ? ' is-quiet' : ''
  return (
    <button
      type="button"
      className={`dc-bulkbar-float__icon${toneClass}`}
      disabled={disabled}
      title={title ?? label}
      aria-label={label}
      onClick={onClick}
    >
      <DcIcon name={icon} size={14} />
    </button>
  )
}
