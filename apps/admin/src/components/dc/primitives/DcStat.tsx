import type { ReactNode } from 'react'

import { toneStyle, type DcTone } from '@/components/dc/tokens'

/**
 * One number, what it is, and what it means.
 *
 * Twenty-odd screens each had their own, and each coloured the number itself —
 * so a page of them was amber, green, blue and red before anything was wrong.
 * The number is always ink. A colour, when the screen passes one, becomes the
 * dot beside the explanation: still a signal, no longer the headline.
 */
export interface DcStatProps {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  /** A CSS colour. `var(--ink)` and undefined both mean "nothing to flag". */
  color?: string | undefined
  tone?: DcTone | undefined
}

export function DcStat({ label, value, sub, color, tone }: DcStatProps) {
  const flag =
    tone && tone !== 'mute' && tone !== 'vio'
      ? toneStyle(tone).fg
      : color && color !== 'var(--ink)'
        ? color
        : null
  return (
    <div className="dc-stat">
      <span className="dc-stat__label">{label}</span>
      <span className="dc-stat__value">{value}</span>
      {sub != null && sub !== '' ? (
        <span className="dc-stat__sub">
          {flag ? <span className="dc-stat__dot" style={{ background: flag }} aria-hidden /> : null}
          <span>{sub}</span>
        </span>
      ) : null}
    </div>
  )
}
