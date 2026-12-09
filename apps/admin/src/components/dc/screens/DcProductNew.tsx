'use client'

import { useRouter } from 'next/navigation'
import { useCallback } from 'react'

import { DcPageHead } from '@/components/dc/DcPageHead'
import { DcScreenProvider } from '@/components/dc/DcScreenContext'
import { dcConnectionChip } from '@/components/dc/page-status'
import { ProductCreatePanel } from '@/components/modules/ProductCreatePanel'
import { toastFail, toastInfo } from '@/lib/admin/feedback'
import { useAdminConnection } from '@/lib/hooks/use-admin-connection'

/**
 * Add-product screen — handoff layout lives inside ProductCreatePanel.
 * Head CTAs never fake success: Preview = draft card only; Save = verified create.
 */
export function DcProductNew({ moduleHref }: { moduleHref: string }) {
  const router = useRouter()
  const { api } = useAdminConnection(30_000)
  const connChip = dcConnectionChip(api.pulse)

  const previewDraft = useCallback(() => {
    toastInfo('This is a preview. The product goes live only after you publish.')
    document.getElementById('np-publish')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const triggerSave = useCallback(() => {
    if (api.pulse === 'offline') {
      toastFail('You are offline, so the product cannot be saved yet.')
      return
    }
    const btn = document.querySelector(
      '.dc-product-create [data-dc-publish-primary="1"]',
    ) as HTMLButtonElement | null
    if (!btn) {
      toastFail('পণ্য ফর্মটি লোড হওয়া পর্যন্ত অপেক্ষা করুন...')
      return
    }
    btn.click()
  }, [api.pulse])

  return (
    <DcScreenProvider screen="product-new" onNavigate={(next) => router.push(`/dashboard/${next}`)}>
      <DcPageHead
        crumbGroup="Catalog · Products"
        title="Add product"
        statusLabel={connChip?.label ?? 'Draft'}
        statusTone={connChip?.tone ?? 'mute'}
        syncLabel="Not saved yet"
        onBack={() => router.push(moduleHref)}
        actions={[
          { label: 'Preview', icon: 'icon-eye', onClick: previewDraft },
          { label: 'Save & publish', icon: 'icon-check', variant: 'primary', onClick: triggerSave },
        ]}
      />
      <div className="dc-detail-host dc-product-new">
        <ProductCreatePanel moduleHref={moduleHref} />
      </div>
    </DcScreenProvider>
  )
}
