'use client'

import { useState } from 'react'
import { BarChart3, Hash, Loader2, PlugZap } from 'lucide-react'
import { useTestMetaIntegration } from '@/lib/api/integration-hooks'
import { toastFail, toastIntegrationTestResult } from '@/lib/admin/feedback'
import { SectionCard, SectionPageHeader, FieldGrid, Field, IconInput, SaveBar, type SectionProps } from './shared'

export function MarketingSection({ draft, setDraft, save, saving, apiOnline }: SectionProps) {
  const testMeta = useTestMetaIntegration()
  const [testing, setTesting] = useState(false)

  async function onTestMeta() {
    if (!apiOnline) {
      toastFail('Offline, so the test could not run.', 'meta-test-offline')
      return
    }
    setTesting(true)
    try {
      const result = await testMeta.mutateAsync()
      toastIntegrationTestResult(result, 'Meta Pixel', 'meta-capi-test')
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Meta test failed', 'meta-capi-test-fail')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <SectionPageHeader
        icon={<BarChart3 size={22} />}
        title="Marketing"
        subtitle="Meta Pixel + Conversions API + GA4 — wired for Facebook / Instagram / Google ads purchase tracking."
        badge="Ads-ready"
      />

      <SectionCard title="Tracking pixels" subtitle="Scripts fire on the storefront when IDs are set. Purchase events dedupe via invoice number (browser + CAPI).">
        <FieldGrid>
          <Field
            label="Facebook / Meta Pixel ID(s)"
            hint="Enter one or more Pixel IDs (comma-separated for multiple/backup pixels) — e.g. 1078121511554124, 987654321012345."
          >
            <IconInput
              icon={<Hash size={14} />}
              placeholder="e.g. 1078121511554124, 987654321012345"
              value={draft.marketing.facebookPixelId}
              onChange={(v) => setDraft((p) => ({ ...p, marketing: { ...p.marketing, facebookPixelId: v } }))}
            />
          </Field>
          <Field label="Google Analytics ID" hint="GA4 format: G-XXXXXXXXXX">
            <IconInput
              icon={<Hash size={14} />}
              placeholder="G-XXXXXXXXXX"
              value={draft.marketing.googleAnalyticsId}
              onChange={(v) => setDraft((p) => ({ ...p, marketing: { ...p.marketing, googleAnalyticsId: v } }))}
            />
          </Field>
        </FieldGrid>

        <div
          style={{
            marginTop: '1rem',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.75rem',
            alignItems: 'center',
          }}
        >
          <button
            type="button"
            className="admin-btn admin-btn--ghost"
            disabled={!apiOnline || testing || testMeta.isPending}
            onClick={() => void onTestMeta()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
          >
            {testing || testMeta.isPending ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />}
            Test Meta Pixel / CAPI
          </button>
        </div>


        <SaveBar label="Save marketing" saving={saving} disabled={!apiOnline} onClick={() => save({ marketing: draft.marketing }, 'Marketing')} />
      </SectionCard>
    </div>
  )
}
