'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { DcModal } from '@/components/dc/DcModal'
import { DcErrorState, DcLoadingState } from '@/components/dc/blocks/DcStates'
import type { DcBlock } from '@/components/dc/blocks/types'
import { DcSwitch } from '@/components/dc/primitives/DcSwitch'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { formatCount } from '@/components/dc/tokens'
import { toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import { revalidateWebCache } from '@/lib/api/revalidate'
import { uploadAdminImage } from '@/lib/api/upload'
import {
  createWholesaleStockImage,
  createWholesaleTier,
  deleteWholesaleStockImage,
  deleteWholesaleTier,
  fetchWholesaleStock,
  fetchWholesaleTiers,
  updateWholesaleStockImage,
  updateWholesaleTier,
  type ApiWholesaleStockImage,
  type ApiWholesaleTier,
} from '@/lib/api/wholesale'
import { resolveMediaUrl } from '@/lib/media-url'
import { getStorefrontOrigin } from '@/lib/storefront-origin'

import { WsBadge, WsCard, WsField, WsScreen, errorText } from './WsUi'

const LOADING: DcBlock[] = [{ t: 'list', title: '', items: [] } as DcBlock]

interface TierDraft {
  name: string
  minUnits: string
  leadTimeDays: string
  summary: string
  perks: string
  sortOrder: string
  isActive: boolean
}

const EMPTY_TIER: TierDraft = {
  name: '',
  minUnits: '',
  leadTimeDays: '',
  summary: '',
  perks: '',
  sortOrder: '0',
  isActive: true,
}

/**
 * What /wholesale shows: published programme tiers (indicative MOQ, lead
 * time, perks) and the stock photo gallery. With nothing published the page
 * stays an access-request form.
 */
export function WholesaleStorefrontScreen() {
  const qc = useQueryClient()
  const { confirm, confirmDialog } = useDcConfirm()
  const fileRef = useRef<HTMLInputElement>(null)
  const tiers = useQuery({ queryKey: ['wholesale-tiers'], queryFn: fetchWholesaleTiers, staleTime: 30_000 })
  const stock = useQuery({ queryKey: ['wholesale-stock'], queryFn: fetchWholesaleStock, staleTime: 20_000 })
  const [editing, setEditing] = useState<ApiWholesaleTier | 'new' | null>(null)
  const [draft, setDraft] = useState<TierDraft>(EMPTY_TIER)
  const [busy, setBusy] = useState(false)
  const tierRows = tiers.data?.tiers ?? []
  const images = stock.data?.images ?? []
  const heroId = images.find((i) => i.isActive)?.id ?? null

  const afterTier = () => {
    void qc.invalidateQueries({ queryKey: ['wholesale-tiers'] })
    void qc.invalidateQueries({ queryKey: ['wholesale-inquiries'] })
    void revalidateWebCache(['wholesale-tiers'])
  }
  const afterStock = () => {
    void qc.invalidateQueries({ queryKey: ['wholesale-stock'] })
    void revalidateWebCache(['wholesale-stock'])
  }

  const run = async (work: () => Promise<unknown>, ok: string, fail: string, after: () => void) => {
    setBusy(true)
    try {
      await work()
      after()
      toastOk(ok)
      return true
    } catch (error) {
      toastFail(errorText(error, fail))
      return false
    } finally {
      setBusy(false)
    }
  }

  const openTier = (tier: ApiWholesaleTier | 'new') => {
    setDraft(
      tier === 'new'
        ? EMPTY_TIER
        : {
            name: tier.name,
            minUnits: tier.minUnits ? String(tier.minUnits) : '',
            leadTimeDays: tier.leadTimeDays ? String(tier.leadTimeDays) : '',
            summary: tier.summary ?? '',
            perks: (tier.perks ?? []).join('\n'),
            sortOrder: String(tier.sortOrder ?? 0),
            isActive: tier.isActive,
          },
    )
    setEditing(tier)
  }

  const saveTier = async () => {
    const input = {
      name: draft.name.trim(),
      minUnits: Math.max(0, Math.floor(Number(draft.minUnits) || 0)),
      leadTimeDays: draft.leadTimeDays.trim() ? Math.max(0, Math.floor(Number(draft.leadTimeDays) || 0)) : null,
      summary: draft.summary.trim(),
      perks: draft.perks
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 8),
      sortOrder: Math.floor(Number(draft.sortOrder) || 0),
      isActive: draft.isActive,
    }
    if (input.name.length < 2) {
      toastWarn('Give the tier a name')
      return
    }
    const ok = await run(
      () => (editing === 'new' ? createWholesaleTier(input) : updateWholesaleTier((editing as ApiWholesaleTier).id, input)),
      editing === 'new' ? `Tier "${input.name}" created` : `Tier "${input.name}" saved`,
      'Could not save this tier',
      afterTier,
    )
    if (ok) setEditing(null)
  }

  const removeTier = async (tier: ApiWholesaleTier) => {
    const yes = await confirm({
      title: `Delete "${tier.name}"?`,
      subtitle: 'Requests filed under it keep their history.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (yes) void run(() => deleteWholesaleTier(tier.id), 'Tier deleted', 'Could not delete this tier', afterTier)
  }

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    const count = files.length
    await run(
      async () => {
        for (const file of Array.from(files)) {
          const uploaded = await uploadAdminImage(file, 'wholesale', { optimize: true, pipeline: false })
          await createWholesaleStockImage({ url: uploaded.url })
        }
      },
      `${count} photo${count === 1 ? '' : 's'} added`,
      'Upload failed',
      afterStock,
    )
    if (fileRef.current) fileRef.current.value = ''
  }

  const move = (row: ApiWholesaleStockImage, dir: -1 | 1) => {
    const idx = images.findIndex((i) => i.id === row.id)
    const swap = images[idx + dir]
    if (!swap) return
    void run(
      () =>
        Promise.all([
          updateWholesaleStockImage(row.id, { sortOrder: swap.sortOrder }),
          updateWholesaleStockImage(swap.id, { sortOrder: row.sortOrder }),
        ]),
      'Gallery order updated',
      'Could not reorder',
      afterStock,
    )
  }

  const rename = async (row: ApiWholesaleStockImage, title: string) => {
    const next = title.trim()
    if ((row.title ?? '') === next) return
    await run(() => updateWholesaleStockImage(row.id, { title: next || null }), 'Title saved', 'Could not save title', afterStock)
  }

  return (
    <WsScreen
      screen="wholesale-storefront"
      title="Wholesale page"
      sources={[tiers, stock]}
      onSync={() => {
        void tiers.refetch()
        void stock.refetch()
      }}
      actions={[{ label: 'View page', icon: 'icon-external-link', onClick: () => window.open(`${getStorefrontOrigin()}/wholesale`, '_blank', 'noopener') }]}
    >
      <WsCard
        title="Programme tiers"
        flush
        actions={
          <button type="button" className="ws-btn" onClick={() => openTier('new')}>
            Add tier
          </button>
        }
      >
        {tiers.isLoading ? (
          <DcLoadingState blocks={LOADING} />
        ) : tiers.isError ? (
          <DcErrorState error={errorText(tiers.error, 'Could not load tiers')} onRetry={() => void tiers.refetch()} />
        ) : tierRows.length === 0 ? (
          <p className="ws-muted" style={{ padding: '0 16px 16px', margin: 0 }}>
            No tiers. The wholesale page shows the access request form only — publish tiers to show indicative minimums and lead times.
          </p>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Tier</th>
                  <th className="is-num">From</th>
                  <th className="is-num">Lead time</th>
                  <th className="is-num">Requests</th>
                  <th>Published</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tierRows.map((tier) => (
                  <tr key={tier.id}>
                    <td>
                      <span className="ws-cell-title">{tier.name}</span>
                      {tier.summary ? <span className="ws-cell-sub">{tier.summary}</span> : null}
                    </td>
                    <td className="is-num">{tier.minUnits ? `${formatCount(tier.minUnits)} pcs` : '—'}</td>
                    <td className="is-num">{tier.leadTimeDays ? `${tier.leadTimeDays} days` : '—'}</td>
                    <td className="is-num">{tier._count?.inquiries ?? 0}</td>
                    <td>
                      <DcSwitch
                        checked={tier.isActive}
                        label={`Publish ${tier.name}`}
                        disabled={busy}
                        onChange={() =>
                          void run(
                            () => updateWholesaleTier(tier.id, { isActive: !tier.isActive }),
                            tier.isActive ? `"${tier.name}" hidden` : `"${tier.name}" published`,
                            'Could not change this tier',
                            afterTier,
                          )
                        }
                      />
                    </td>
                    <td>
                      <span className="ws-row-tools">
                        <button type="button" className="ws-btn ws-btn--plain" onClick={() => openTier(tier)}>
                          Edit
                        </button>
                        <button type="button" className="ws-btn ws-btn--plain ws-btn--danger" onClick={() => void removeTier(tier)}>
                          Delete
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </WsCard>

      <WsCard
        title="Stock photos"
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => void upload(e.target.files)}
            />
            <button type="button" className="ws-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? 'Working…' : 'Upload photos'}
            </button>
          </>
        }
      >
        {stock.isLoading ? (
          <DcLoadingState blocks={LOADING} />
        ) : stock.isError ? (
          <DcErrorState error={errorText(stock.error, 'Could not load photos')} onRetry={() => void stock.refetch()} />
        ) : images.length === 0 ? (
          <p className="ws-muted" style={{ margin: 0 }}>
            No photos. The first visible photo becomes the page hero; the rest form the gallery.
          </p>
        ) : (
          <div className="ws-gallery">
            {images.map((row, index) => (
              <figure key={row.id} className={row.isActive ? 'ws-gallery__item' : 'ws-gallery__item is-off'} style={{ margin: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={resolveMediaUrl(row.url)} alt={row.title ?? ''} />
                <div className="ws-gallery__bar">
                  {row.id === heroId ? <WsBadge tone="info">Hero</WsBadge> : <WsBadge>{row.isActive ? 'Gallery' : 'Hidden'}</WsBadge>}
                  <span style={{ display: 'flex', gap: 2 }}>
                    <button type="button" className="ws-icon-btn" aria-label="Move earlier" disabled={busy || index === 0} onClick={() => move(row, -1)}>
                      ‹
                    </button>
                    <button
                      type="button"
                      className="ws-icon-btn"
                      aria-label="Move later"
                      disabled={busy || index === images.length - 1}
                      onClick={() => move(row, 1)}
                    >
                      ›
                    </button>
                  </span>
                </div>
                <div style={{ padding: '0 8px 8px', display: 'grid', gap: 6, background: 'var(--surface)' }}>
                  <input
                    className="ws-input"
                    defaultValue={row.title ?? ''}
                    placeholder="Title (alt text)"
                    aria-label="Photo title"
                    onBlur={(e) => void rename(row, e.target.value)}
                  />
                  <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <DcSwitch
                      checked={row.isActive}
                      label="Show on storefront"
                      disabled={busy}
                      onChange={() =>
                        void run(
                          () => updateWholesaleStockImage(row.id, { isActive: !row.isActive }),
                          row.isActive ? 'Hidden from storefront' : 'Visible on storefront',
                          'Could not update',
                          afterStock,
                        )
                      }
                    />
                    <button
                      type="button"
                      className="ws-btn ws-btn--plain ws-btn--danger"
                      onClick={async () => {
                        const yes = await confirm({ title: 'Remove this photo?', confirmLabel: 'Remove', danger: true })
                        if (yes) void run(() => deleteWholesaleStockImage(row.id), 'Photo removed', 'Could not delete', afterStock)
                      }}
                    >
                      Remove
                    </button>
                  </span>
                </div>
              </figure>
            ))}
          </div>
        )}
      </WsCard>

      <DcModal
        open={editing !== null}
        title={editing === 'new' ? 'Add tier' : 'Edit tier'}
        confirmLabel="Save tier"
        busy={busy}
        busyLabel="Saving…"
        width="560px"
        onClose={() => setEditing(null)}
        onConfirm={() => void saveTier()}
      >
        <div className="ws-grid">
          <WsField label="Name" wide>
            <input className="ws-input" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Stockist" />
          </WsField>
          <WsField label="From (pcs)" hint="0 = no published minimum">
            <input
              className="ws-input"
              inputMode="numeric"
              value={draft.minUnits}
              onChange={(e) => setDraft((d) => ({ ...d, minUnits: e.target.value.replace(/\D/g, '') }))}
            />
          </WsField>
          <WsField label="Lead time (days)">
            <input
              className="ws-input"
              inputMode="numeric"
              value={draft.leadTimeDays}
              onChange={(e) => setDraft((d) => ({ ...d, leadTimeDays: e.target.value.replace(/\D/g, '') }))}
            />
          </WsField>
          <WsField label="Summary" wide>
            <input className="ws-input" value={draft.summary} onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))} />
          </WsField>
          <WsField label="Perks" hint="One per line, up to 8" wide>
            <textarea className="ws-textarea" value={draft.perks} onChange={(e) => setDraft((d) => ({ ...d, perks: e.target.value }))} />
          </WsField>
          <WsField label="Sort order">
            <input
              className="ws-input"
              inputMode="numeric"
              value={draft.sortOrder}
              onChange={(e) => setDraft((d) => ({ ...d, sortOrder: e.target.value.replace(/[^\d-]/g, '') }))}
            />
          </WsField>
          <div className="ws-field" style={{ justifyContent: 'flex-end' }}>
            <label className="ws-check">
              <input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft((d) => ({ ...d, isActive: e.target.checked }))} />
              Published
            </label>
          </div>
        </div>
      </DcModal>
      {confirmDialog}
    </WsScreen>
  )
}
