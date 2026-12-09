'use client'

import { useEffect, useState } from 'react'
import { Cloud, Loader2 } from 'lucide-react'
import { AdminButton } from '@/components/ui/AdminButton'
import { toastApiSaved, toastFail, toastInfo, toastIntegrationTestResult, toastWarn } from '@/lib/admin/feedback'
import { saveIntegrationAndVerify } from '@/lib/admin/integration-save'
import {
  useInfrastructureConfig,
  useTestInfrastructureIntegration,
  useUpdateInfrastructureConfig,
} from '@/lib/api/integration-hooks'
import { SectionCard, SectionPageHeader, SettingsBadge, type SectionProps } from './shared'

const SECRET_FIELD_KEYS = new Set([
  'accessKey',
  'secretKey',
  'apiKey',
  'clientSecret',
  'password',
  'webhookBearerToken',
])

function isMaskedOrEmpty(value: string | undefined): boolean {
  const v = (value ?? '').trim()
  return !v || v.includes('••••')
}

function Field({
  label,
  value,
  onChange,
  secret,
  placeholder,
  source,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  secret?: boolean
  placeholder?: string
  /** Where the prefilled value came from — 'env' is NOT saved. */
  source?: 'database' | 'env' | 'none' | undefined
}) {
  return (
    <label className="settings-field">
      <span className="settings-field__label">{label}</span>
      <input
        className="settings-input w-full"
        type={secret ? 'password' : 'text'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        placeholder={placeholder}
      />
      {source === 'env' ? (
        <span className="settings-env-note">
          Filled in from the server settings — not saved here yet. Save to manage it from admin.
        </span>
      ) : null}
    </label>
  )
}

type ConfigState = {
  configured: boolean | undefined
  source: string | undefined
  adminManaged?: boolean | undefined
  lastTestStatus?: string | null | undefined
}

/** Shopify-style status badge for a provider card's title row. */
function ConfigBadge({ configured, lastTestStatus }: ConfigState) {
  if (!configured) return <SettingsBadge>Not connected</SettingsBadge>
  if (lastTestStatus === 'failed') return <SettingsBadge tone="critical">Test failed</SettingsBadge>
  if (lastTestStatus === 'success') return <SettingsBadge tone="success">Connected</SettingsBadge>
  return <SettingsBadge tone="warning">Not tested</SettingsBadge>
}

/** One plain sentence on where the keys live and what to do next. */
function ConfigStatus({ configured, source, adminManaged, lastTestStatus }: ConfigState) {
  const activeFromAdmin = adminManaged || source === 'database'
  let line: string
  if (!configured) {
    line = 'No keys yet. Paste the real keys from the provider — empty fields save nothing.'
  } else if (lastTestStatus === 'success') {
    line = 'Keys are saved securely and the last connection test passed.'
  } else if (lastTestStatus === 'failed') {
    line = 'Keys are saved, but the last connection test failed. Check the keys and test again.'
  } else if (activeFromAdmin) {
    line = 'Keys are saved securely. Run a connection test to confirm they work.'
  } else if (source === 'env') {
    line = 'Using keys from the server settings. Save them here once to manage them from admin.'
  } else {
    line = 'Keys are in place.'
  }
  return <p className="settings-card-lead">{line}</p>
}

export function InfrastructureSection({ apiOnline }: Pick<SectionProps, 'apiOnline'>) {
  const r2 = useInfrastructureConfig('cloudflare_r2')
  const steadfast = useInfrastructureConfig('steadfast')
  const pathao = useInfrastructureConfig('pathao')
  const redx = useInfrastructureConfig('redx')
  const update = useUpdateInfrastructureConfig()
  const testInfra = useTestInfrastructureIntegration()
  const [r2Draft, setR2Draft] = useState<Record<string, string>>({})
  const [sfDraft, setSfDraft] = useState<Record<string, string>>({})
  const [pathaoDraft, setPathaoDraft] = useState<Record<string, string>>({})
  const [redxDraft, setRedxDraft] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (r2.data?.fields) setR2Draft({ ...r2.data.fields })
  }, [r2.data])

  useEffect(() => {
    if (steadfast.data?.fields) setSfDraft({ ...steadfast.data.fields })
  }, [steadfast.data])

  useEffect(() => {
    if (pathao.data?.fields) setPathaoDraft({ ...pathao.data.fields })
  }, [pathao.data])

  useEffect(() => {
    if (redx.data?.fields) setRedxDraft({ ...redx.data.fields })
  }, [redx.data])

  const save = async (provider: 'cloudflare_r2' | 'steadfast' | 'pathao' | 'redx', body: Record<string, string>) => {
    const hasNewSecrets = Object.entries(body).some(
      ([key, value]) => SECRET_FIELD_KEYS.has(key) && !isMaskedOrEmpty(value),
    )
    const hasAnyWritable = Object.entries(body).some(([, value]) => !isMaskedOrEmpty(value))

    if (!hasAnyWritable) {
      toastWarn('Nothing to save — paste real keys first (masked/empty fields are ignored).')
      return
    }

    setBusy(`save-${provider}`)
    try {
      const refetchMap = {
        cloudflare_r2: r2.refetch,
        steadfast: steadfast.refetch,
        pathao: pathao.refetch,
        redx: redx.refetch,
      } as const
      const result = await saveIntegrationAndVerify({
        save: () => update.mutateAsync({ provider, body }),
        refetch: refetchMap[provider],
        assert: (data) => {
          if (hasNewSecrets && !data?.configured) {
            return 'Keys did not take effect — check API Key & Secret are real (not placeholders).'
          }
          return null
        },
      })
      if (!result.ok) {
        toastFail(result.reason, `infra-${provider}`)
        return
      }
      const labels: Record<string, string> = {
        cloudflare_r2: 'R2 storage',
        steadfast: 'Steadfast courier',
        pathao: 'Pathao courier',
        redx: 'RedX courier',
      }
      // The API now reports what it actually persisted. A save that stored
      // nothing used to still show a green toast, which is why settings looked
      // saved while the old values came straight back.
      const saveResult = result.data as typeof result.data & {
        saved?: string[]
        cleared?: string[]
        skipped?: { key: string; reason: string }[]
      }
      const savedCount = saveResult?.saved?.length ?? 0
      const clearedCount = saveResult?.cleared?.length ?? 0
      const skipped = saveResult?.skipped ?? []

      if (skipped.length && savedCount === 0 && clearedCount === 0) {
        toastFail(
          `Nothing was saved — ${skipped.map((s) => `${s.key}: ${s.reason}`).join('; ')}`,
          `infra-${provider}`,
        )
        return
      }
      if (skipped.length) {
        toastWarn(
          `Saved ${savedCount} field(s), ignored ${skipped.length}: ${skipped
            .map((s) => `${s.key} (${s.reason})`)
            .join('; ')}`,
          `infra-${provider}`,
        )
      } else if (savedCount || clearedCount) {
        toastApiSaved(labels[provider] ?? provider)
      } else {
        toastInfo(
          `No changes to save. Paste API Key + Secret Key to finish ${labels[provider] ?? provider} setup.`,
        )
      }
    } catch (e) {
      toastFail(e instanceof Error ? e.message : 'Save failed', `infra-${provider}`)
    } finally {
      setBusy(null)
    }
  }

  const runTest = async (provider: 'steadfast' | 'pathao' | 'redx') => {
    setBusy(`test-${provider}`)
    try {
      const res = await testInfra.mutateAsync(provider)
      toastIntegrationTestResult(res, provider, `infra-test-${provider}`)
    } catch (e) {
      toastFail(e instanceof Error ? e.message : 'Connection test failed', `infra-test-${provider}`)
    } finally {
      setBusy(null)
    }
  }

  const waiting =
    !r2.data &&
    !steadfast.data &&
    !pathao.data &&
    !redx.data &&
    (r2.isLoading || steadfast.isLoading || pathao.isLoading || redx.isLoading)
  if (waiting) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-[var(--admin-text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading infrastructure credentials…
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <SectionPageHeader
        icon={<Cloud size={22} />}
        title="Infrastructure"
        subtitle="Storage and courier keys, saved encrypted."
        badge="Integrations"
      />

      <SectionCard
        title="Health checks"
        lead="API Health tests the database and invoices with a private health key that your developer sets on the server. If that key is missing, those checks show as degraded even when everything works."
      >
        {null}
      </SectionCard>

      <SectionCard
        title="Cloudflare R2 storage"
        accent={Boolean(r2.data?.configured)}
        aside={
          r2.data?.configured ? (
            <SettingsBadge tone="success">Connected</SettingsBadge>
          ) : (
            <SettingsBadge>Not connected</SettingsBadge>
          )
        }
      >
        <p className="settings-card-lead">Stores product photos and media and serves them quickly.</p>
        <ConfigStatus configured={r2.data?.configured} source={r2.data?.source} adminManaged={r2.data?.adminManaged} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Access key" value={r2Draft.accessKey ?? ''} onChange={(v) => setR2Draft((p) => ({ ...p, accessKey: v }))} secret placeholder="Paste access key" />
          <Field label="Secret key" value={r2Draft.secretKey ?? ''} onChange={(v) => setR2Draft((p) => ({ ...p, secretKey: v }))} secret placeholder="Paste secret key" />
          <Field label="Bucket" value={r2Draft.bucket ?? ''} onChange={(v) => setR2Draft((p) => ({ ...p, bucket: v }))} />
          <Field label="Endpoint" value={r2Draft.endpoint ?? ''} onChange={(v) => setR2Draft((p) => ({ ...p, endpoint: v }))} />
          <Field label="Public URL" value={r2Draft.publicUrl ?? ''} onChange={(v) => setR2Draft((p) => ({ ...p, publicUrl: v }))} />
        </div>
        <AdminButton
          className="mt-4"
          variant="accent"
          disabled={!apiOnline}
          loading={busy === 'save-cloudflare_r2'}
          onClick={() => void save('cloudflare_r2', r2Draft)}
        >
          Save R2
        </AdminButton>
      </SectionCard>

      <SectionCard
        title="Steadfast courier"
        accent={Boolean(steadfast.data?.configured)}
        aside={<ConfigBadge configured={steadfast.data?.configured} source={steadfast.data?.source} lastTestStatus={steadfast.data?.lastTestStatus} />}
      >
        <p className="settings-card-lead">Find the keys in your Steadfast merchant panel under API.</p>
        <ConfigStatus
          configured={steadfast.data?.configured}
          source={steadfast.data?.source}
          adminManaged={steadfast.data?.adminManaged}
          lastTestStatus={steadfast.data?.lastTestStatus}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="API key"
            value={sfDraft.apiKey ?? ''}
            onChange={(v) => setSfDraft((p) => ({ ...p, apiKey: v }))}
            source={steadfast.data?.fieldSources?.apiKey}
            secret
            placeholder="Paste Steadfast API key"
          />
          <Field
            label="Secret key"
            value={sfDraft.secretKey ?? ''}
            onChange={(v) => setSfDraft((p) => ({ ...p, secretKey: v }))}
            source={steadfast.data?.fieldSources?.secretKey}
            secret
            placeholder="Paste Steadfast secret key"
          />
          <Field
            label="Base URL"
            value={sfDraft.baseUrl ?? 'https://portal.packzy.com/api/v1'}
            onChange={(v) => setSfDraft((p) => ({ ...p, baseUrl: v }))}
            source={steadfast.data?.fieldSources?.baseUrl}
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <AdminButton
            variant="accent"
            disabled={!apiOnline}
            loading={busy === 'save-steadfast'}
            onClick={() => void save('steadfast', sfDraft)}
          >
            Save Steadfast
          </AdminButton>
          <AdminButton
            variant="ghost"
            disabled={!apiOnline || !steadfast.data?.configured}
            loading={busy === 'test-steadfast'}
            onClick={() => void runTest('steadfast')}
          >
            Test connection
          </AdminButton>
        </div>

        <div className="settings-subpanel">
          <p className="settings-subpanel__title">Delivery updates</p>
          <p className="settings-card-lead" style={{ marginTop: 0 }}>
            Steadfast tells your store when a parcel moves, so order status updates on its own. In the
            Steadfast panel, open Webhook Integration and paste the callback address and the auth token
            below. Either address works; both point at your live store.
          </p>

          <label className="mt-4 block">
            <span className="settings-field__label">
              Callback address
            </span>
            <div className="flex flex-wrap gap-2">
              <input
                className="settings-input min-w-0 flex-1"
                readOnly
                value={steadfast.data?.callbackUrl ?? ''}
                placeholder="https://splaro.co/api/v1/webhooks/steadfast"
              />
              <AdminButton
                type="button"
                variant="ghost"
                disabled={!steadfast.data?.callbackUrl}
                onClick={() => {
                  const url = steadfast.data?.callbackUrl
                  if (!url) return
                  void navigator.clipboard.writeText(url).then(
                    () => toastInfo('Callback URL copied — paste into Steadfast portal'),
                    () => toastFail('Copy failed'),
                  )
                }}
              >
                Copy
              </AdminButton>
            </div>
          </label>
          {steadfast.data?.callbackUrlLegacy ? (
            <label className="mt-3 block">
              <span className="settings-field__label">
                Callback address (older Steadfast setups)
              </span>
              <div className="flex flex-wrap gap-2">
                <input
                  className="settings-input min-w-0 flex-1"
                  readOnly
                  value={steadfast.data.callbackUrlLegacy}
                />
                <AdminButton
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    const url = steadfast.data?.callbackUrlLegacy
                    if (!url) return
                    void navigator.clipboard.writeText(url).then(
                      () => toastInfo('Legacy callback URL copied — paste into Steadfast portal'),
                      () => toastFail('Copy failed'),
                    )
                  }}
                >
                  Copy
                </AdminButton>
              </div>
              <p className="settings-card-lead" style={{ margin: '6px 0 0' }}>
                Works the same as the address above — keep it if your Steadfast panel already uses it.
              </p>
            </label>
          ) : null}

          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <Field
              label="Auth token"
              value={sfDraft.webhookBearerToken ?? ''}
              onChange={(v) => setSfDraft((p) => ({ ...p, webhookBearerToken: v }))}
              secret
              placeholder="Generate a token, save, then paste it into Steadfast"
            />
            <AdminButton
              type="button"
              variant="ghost"
              className="sm:mb-0.5"
              onClick={() => {
                const bytes = new Uint8Array(32)
                crypto.getRandomValues(bytes)
                const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
                setSfDraft((p) => ({ ...p, webhookBearerToken: token }))
                void navigator.clipboard.writeText(token).then(
                  () =>
                    toastInfo(
                      'Token generated + copied — click Save Steadfast, then paste into Steadfast Auth Token',
                    ),
                  () =>
                    toastInfo(
                      'Token generated (copy failed) — select the field, copy manually, then Save Steadfast',
                    ),
                )
              }}
            >
              Generate
            </AdminButton>
            <AdminButton
              type="button"
              variant="ghost"
              className="sm:mb-0.5"
              disabled={
                !(sfDraft.webhookBearerToken ?? '').trim() ||
                isMaskedOrEmpty(sfDraft.webhookBearerToken)
              }
              onClick={() => {
                const token = (sfDraft.webhookBearerToken ?? '').trim()
                if (!token || isMaskedOrEmpty(token)) {
                  toastFail(
                    'Generate a new token first — saved tokens are encrypted and cannot be re-copied',
                  )
                  return
                }
                void navigator.clipboard.writeText(token).then(
                  () => toastInfo('Bearer token copied — paste into Steadfast Auth Token field'),
                  () => toastFail('Copy failed — select the field and copy manually'),
                )
              }}
            >
              Copy
            </AdminButton>
          </div>

          <p className="settings-card-lead" style={{ margin: '12px 0 0' }}>
            {steadfast.data?.webhookConfigured
              ? 'An auth token is saved. Saved tokens are kept secret, so to copy one again generate a new token, save, and update Steadfast.'
              : 'Generate a token (it is copied for you), save Steadfast, then paste the same token into Steadfast’s Auth Token field.'}
          </p>

          <details className="settings-subpanel" style={{ borderTop: 0, paddingTop: 0 }}>
            <summary className="settings-subpanel__title" style={{ cursor: 'pointer' }}>
              How Steadfast updates your orders
            </summary>
            <table className="settings-map-table" style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th>When Steadfast reports</th>
                  <th>Order becomes</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>Delivered (full or partial)</td><td>Delivered</td></tr>
                <tr><td>Cancelled</td><td>Returned</td></tr>
                <tr><td>On hold</td><td>In transit</td></tr>
                <tr><td>In review or pending</td><td>Booked</td></tr>
              </tbody>
            </table>
          </details>
        </div>
      </SectionCard>

      <SectionCard
        title="Pathao courier"
        accent={Boolean(pathao.data?.configured)}
        aside={<ConfigBadge configured={pathao.data?.configured} source={pathao.data?.source} lastTestStatus={pathao.data?.lastTestStatus} />}
      >
        <p className="settings-card-lead">Second courier — books parcels from your Pathao store.</p>
        <ConfigStatus
          configured={pathao.data?.configured}
          source={pathao.data?.source}
          adminManaged={pathao.data?.adminManaged}
          lastTestStatus={pathao.data?.lastTestStatus}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client ID" value={pathaoDraft.clientId ?? ''} onChange={(v) => setPathaoDraft((p) => ({ ...p, clientId: v }))} placeholder="Pathao client id" />
          <Field label="Client secret" value={pathaoDraft.clientSecret ?? ''} onChange={(v) => setPathaoDraft((p) => ({ ...p, clientSecret: v }))} secret placeholder="Paste client secret" />
          <Field label="Username" value={pathaoDraft.username ?? ''} onChange={(v) => setPathaoDraft((p) => ({ ...p, username: v }))} />
          <Field label="Password" value={pathaoDraft.password ?? ''} onChange={(v) => setPathaoDraft((p) => ({ ...p, password: v }))} secret placeholder="Paste password" />
          <Field label="Store ID" value={pathaoDraft.storeId ?? ''} onChange={(v) => setPathaoDraft((p) => ({ ...p, storeId: v }))} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <AdminButton
            variant="accent"
            disabled={!apiOnline}
            loading={busy === 'save-pathao'}
            onClick={() => void save('pathao', pathaoDraft)}
          >
            Save Pathao
          </AdminButton>
          <AdminButton
            variant="ghost"
            disabled={!apiOnline || !pathao.data?.configured}
            loading={busy === 'test-pathao'}
            onClick={() => void runTest('pathao')}
          >
            Test connection
          </AdminButton>
        </div>
      </SectionCard>

      <SectionCard
        title="RedX courier"
        accent={Boolean(redx.data?.configured)}
        aside={<ConfigBadge configured={redx.data?.configured} source={redx.data?.source} lastTestStatus={redx.data?.lastTestStatus} />}
      >
        <p className="settings-card-lead">Second courier — books parcels with your RedX API key.</p>
        <ConfigStatus
          configured={redx.data?.configured}
          source={redx.data?.source}
          adminManaged={redx.data?.adminManaged}
          lastTestStatus={redx.data?.lastTestStatus}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="API key" value={redxDraft.apiKey ?? ''} onChange={(v) => setRedxDraft((p) => ({ ...p, apiKey: v }))} secret placeholder="Paste RedX API key" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <AdminButton
            variant="accent"
            disabled={!apiOnline}
            loading={busy === 'save-redx'}
            onClick={() => void save('redx', redxDraft)}
          >
            Save RedX
          </AdminButton>
          <AdminButton
            variant="ghost"
            disabled={!apiOnline || !redx.data?.configured}
            loading={busy === 'test-redx'}
            onClick={() => void runTest('redx')}
          >
            Test connection
          </AdminButton>
        </div>
      </SectionCard>
    </div>
  )
}
