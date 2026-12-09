'use client'

import { useRouter } from 'next/navigation'

import { DcPageHead } from '@/components/dc/DcPageHead'
import { DcScreenProvider } from '@/components/dc/DcScreenContext'
import { dcPageStatus } from '@/components/dc/page-status'
import { useSettings } from '@/lib/api/hooks'
import { useAdminConnection } from '@/lib/hooks/use-admin-connection'

import { SettingsShell } from './SettingsShell'

/**
 * Settings in the design's chrome.
 *
 * The 11 section forms underneath are the existing, API-wired ones — they own
 * the real PATCH flow, so only the surrounding chrome and the section rail were
 * restyled. Rebuilding the forms would have meant re-implementing verified
 * saves for no visual gain.
 */
export function DcSettings() {
  const router = useRouter()
  const { api } = useAdminConnection()
  const settings = useSettings()
  const pageStatus = dcPageStatus([settings], api.pulse)

  return (
    <DcScreenProvider screen="settings" onNavigate={(next) => router.push(`/dashboard/${next}`)}>
      <DcPageHead
        crumbGroup="System"
        title="Settings"
        statusLabel={pageStatus.label}
        statusTone={pageStatus.tone}
        syncLabel={
          settings.isFetching
            ? 'syncing…'
            : api.latencyMs != null
              ? `GET /admin/settings · ${api.latencyMs}ms`
              : 'GET /admin/settings'
        }
        syncing={settings.isFetching}
        onSync={() => void settings.refetch()}
      />

      <div className="dc-settings-host">
        <SettingsShell />
      </div>
    </DcScreenProvider>
  )
}
