'use client'

import type { ReactNode } from 'react'

import { DcStat } from '@/components/dc/primitives/DcStat'
import type { DcTone } from '@/components/dc/tokens'

export type DcKpiTone = 'default' | 'success' | 'warning' | 'danger'

export interface DcKpiItem {
  label: string
  value: ReactNode
  sub?: ReactNode
  tone?: DcKpiTone
}

const TONE: Record<DcKpiTone, DcTone> = {
  default: 'mute',
  success: 'ok',
  warning: 'warn',
  danger: 'bad',
}

/** Native DC KPI strip — replaces AdminHandoffBlocks KpiGrid on live DC paths. */
export function DcKpiStrip({ items, columns = 4 }: { items: DcKpiItem[]; columns?: 2 | 4 }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: 12,
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
      }}
      className="dc-kpi-strip"
    >
      {items.map((item) => (
        <DcStat
          key={String(item.label)}
          label={item.label}
          value={item.value}
          sub={item.sub}
          tone={TONE[item.tone ?? 'default']}
        />
      ))}
      <style>{`
        @media (max-width: 900px) {
          .dc-kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
        }
        @media (max-width: 520px) {
          .dc-kpi-strip { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </div>
  )
}
