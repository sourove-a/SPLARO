'use client'

import { useState } from 'react'

import { DcIcon } from '../DcIcon'
import { FLEX, FONT } from '../tokens'
import type { DcBlock } from './types'

/** Rough block heights, so the skeleton is shaped like the screen it replaces. */
const SKELETON_HEIGHT: Record<DcBlock['t'], number> = {
  hero: 148,
  kpis: 108,
  decide: 300,
  table: 280,
  cards: 240,
  list: 220,
  toggles: 200,
  vis: 220,
  pub: 240,
  form: 240,
  chart: 214,
  seg: 76,
  banner: 44,
  save: 58,
  beta: 74,
  media: 210,
  timeline: 220,
  tabs: 43,
}

/** Shimmer placeholders matching this screen's real block layout. */
export function DcLoadingState({ blocks }: { blocks: DcBlock[] }) {
  return (
    <div
      style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start', width: '100%' }}
    >
      {blocks.map((b, i) => {
        const [flex, min] = FLEX[b.w || 'full']
        return (
          <div key={i} style={{ flex, minWidth: min, maxWidth: '100%' }}>
            <div
              className="dc-skeleton"
              style={{
                height: SKELETON_HEIGHT[b.t] ?? 180,
                borderRadius: 14,
                border: '1px solid var(--line)',
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

export interface DcEmptyStateProps {
  icon: string
  title: string
  body: string
  cta?: string
  onCta?: () => void
}

/** Module-specific empty state — there is deliberately no generic fallback copy. */
export function DcEmptyState({ icon, title, body, cta, onCta }: DcEmptyStateProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
        padding: '80px 20px',
        border: '1px dashed var(--line-2)',
        borderRadius: 14,
        background: 'var(--surface)',
      }}
    >
      <span
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 52,
          height: 52,
          borderRadius: 14,
          border: '1px solid var(--line)',
          background: 'var(--surface-2)',
          color: 'var(--ink-3)',
        }}
      >
        <DcIcon name={icon} size={22} />
      </span>
      <span style={{ font: `600 16px/1 ${FONT}`, color: 'var(--ink)' }}>{title}</span>
      <span
        style={{
          font: `400 13px/1.6 ${FONT}`,
          color: 'var(--ink-3)',
          maxWidth: 400,
          textAlign: 'center',
          textWrap: 'pretty',
        }}
      >
        {body}
      </span>
      {cta ? (
        <button
          type="button"
          onClick={onCta}
          style={{
            height: 34,
            padding: '0 15px',
            borderRadius: 999,
            border: '1px solid var(--violet-solid)',
            background: 'var(--violet-solid)',
            color: 'var(--on-violet)',
            cursor: 'pointer',
            font: `700 13px/1 ${FONT}`,
          }}
        >
          {cta}
        </button>
      ) : null}
    </div>
  )
}

export interface DcErrorStateProps {
  /** The real API error, endpoint included — shown verbatim, never paraphrased. */
  error: string
  hint?: string
  onRetry?: () => void
}

/**
 * Splits `GET /admin/orders → Admin authentication required` into the sentence
 * an operator can act on and the endpoint only a developer needs.
 *
 * Fifty screens pass their error in that shape. Showing the whole string made
 * the admin look like a terminal; dropping the endpoint would have cost the
 * one detail that makes a bug reportable. So the sentence leads and the
 * endpoint waits behind a toggle.
 */
function splitApiError(error: string): { message: string; endpoint: string | null } {
  const match = /^((?:GET|POST|PATCH|PUT|DELETE)\s+[^→]*?)\s*→\s*([\s\S]+)$/.exec(error.trim())
  if (!match) return { message: error, endpoint: null }
  return { message: match[2]!.trim(), endpoint: match[1]!.trim() }
}

/** A dropped session reads as a fault unless it is named for what it is. */
function friendlyMessage(message: string): string {
  if (/authentication required|unauthori[sz]ed|sign in required|\b401\b/i.test(message)) {
    return 'You have been signed out. Sign in again to carry on.'
  }
  if (/failed to fetch|network ?error|load failed|timed? ?out/i.test(message)) {
    return 'The connection dropped. Check your internet and try again.'
  }
  return message
}

export function DcErrorState({ error, hint, onRetry }: DcErrorStateProps) {
  const { message, endpoint } = splitApiError(error)
  const [showEndpoint, setShowEndpoint] = useState(false)
  return (
    <div className="dc-error" role="alert">
      <span className="dc-error__icon">
        <DcIcon name="icon-cloud-off" size={24} />
      </span>
      <span className="dc-error__title">This page could not load</span>
      <p className="dc-error__text">{friendlyMessage(message)}</p>
      {hint ? <p className="dc-error__hint">{hint}</p> : null}
      {onRetry ? (
        <button type="button" onClick={onRetry} className="dc-btn dc-btn--primary">
          <DcIcon name="icon-refresh-cw" size={15} />
          <span>Try again</span>
        </button>
      ) : null}
      {endpoint ? (
        <>
          <button
            type="button"
            className="dc-error__more"
            aria-expanded={showEndpoint}
            onClick={() => setShowEndpoint((v) => !v)}
          >
            {showEndpoint ? 'Hide details' : 'Details for support'}
          </button>
          {showEndpoint ? (
            <code className="dc-error__code">
              {endpoint} → {message}
            </code>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
