'use client'

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { DashboardPeriod } from '@/types'

/** Table row height: 50px scanning rows vs 62px reading rows. */
export type AdminTableDensity = 'compact' | 'comfortable'

interface AdminPreferencesStore {
  dashboardPeriodLabel: string
  storeSlug: string
  tableDensity: AdminTableDensity
  setDashboardPeriodLabel: (label: string) => void
  setStoreSlug: (slug: string) => void
  setTableDensity: (density: AdminTableDensity) => void
}

export const useAdminPreferencesStore = create<AdminPreferencesStore>()(
  persist(
    (set) => ({
      dashboardPeriodLabel: '7 Days',
      storeSlug: 'splaro',
      tableDensity: 'comfortable',
      setDashboardPeriodLabel: (label) => set({ dashboardPeriodLabel: label }),
      setStoreSlug: (slug) => set({ storeSlug: slug }),
      setTableDensity: (density) => set({ tableDensity: density }),
    }),
    {
      name: 'splaro-admin-preferences',
      skipHydration: true,
    },
  ),
)

export function periodLabelToApi(periodLabel: string): DashboardPeriod {
  if (periodLabel === 'Today') return '1d'
  if (periodLabel === '7 Days') return '7d'
  if (periodLabel === '30 Days') return '30d'
  return '90d'
}
