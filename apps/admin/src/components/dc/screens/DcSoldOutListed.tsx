'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { FONT, formatTaka, toneStyle } from '@/components/dc/tokens'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import { hiddenMessage } from '@/lib/admin/sold-out-listed'
import { bulkPublishProducts, type ApiProduct } from '@/lib/api/products'
import { resolveMediaUrl } from '@/lib/media-url'

function thumbOf(p: ApiProduct): string | null {
  const imgs = p.images ?? []
  const preferred = imgs.find((i) => i.isDefault) ?? imgs[0]
  const raw = preferred?.url ?? p.variants?.find((v) => v.image)?.image ?? null
  return raw ? resolveMediaUrl(raw) : null
}

/**
 * Published products with nothing left to sell, as one Shopify-style table.
 *
 * Every row is listed (the old card grid stopped at 8 of them), and each can
 * be fixed from here: "Add stock" opens the product, "Hide from store" moves
 * it to Draft through the bulk publish API. Nothing is deleted.
 */
export function DcSoldOutListed({
  products,
  onChanged,
}: {
  /** Already filtered with `listedSoldOut`. */
  products: ApiProduct[]
  /** Refetch the inventory after a change the API confirmed. */
  onChanged: () => void
}) {
  const router = useRouter()
  const { confirm, confirmDialog } = useDcConfirm()
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const bad = toneStyle('bad')

  if (products.length === 0) return null

  const hide = async (ids: string[]) => {
    setBusy(new Set(ids))
    try {
      const { updated } = await bulkPublishProducts(ids, false)
      const msg = hiddenMessage(ids.length, updated)
      if (msg.ok) toastOk(msg.text)
      else if (updated === 0) toastFail(msg.text)
      else toastWarn(msg.text)
      if (updated > 0) onChanged()
    } catch (err) {
      toastFail(
        err instanceof Error ? err.message : 'Could not hide the products — nothing changed.',
      )
    } finally {
      setBusy(new Set())
    }
  }

  const hideAll = async () => {
    const n = products.length
    const ok = await confirm({
      title: `Hide ${n} sold-out product${n === 1 ? '' : 's'} from the store?`,
      subtitle:
        'They move to Draft: customers can no longer find or open them. Nothing is deleted — add stock and publish again whenever they are back.',
      confirmLabel: `Hide ${n} product${n === 1 ? '' : 's'}`,
    })
    if (ok) await hide(products.map((p) => p.id))
  }

  const working = busy.size > 0

  const thumbBox = (p: ApiProduct) => {
    const thumb = thumbOf(p)
    return (
      <span
        aria-hidden
        style={{
          width: 40,
          height: 40,
          flex: 'none',
          borderRadius: 8,
          border: '1px solid var(--line)',
          background: thumb ? `center / cover no-repeat url("${thumb}")` : 'var(--surface-2)',
        }}
      />
    )
  }

  const subline = (p: ApiProduct) =>
    p.productCode ? `Code ${p.productCode}` : (p.category?.name ?? 'Uncategorised')

  const actions = (p: ApiProduct, fill = false) => (
    <>
      <button
        type="button"
        className="dc-btn"
        style={fill ? { flex: 1 } : undefined}
        disabled={working}
        onClick={() => router.push(`/dashboard/products/${p.id}/edit`)}
      >
        Add stock
      </button>
      <button
        type="button"
        className="dc-btn"
        style={fill ? { flex: 1 } : undefined}
        disabled={working}
        onClick={() => void hide([p.id])}
      >
        {busy.has(p.id) && busy.size === 1 ? 'Hiding…' : 'Hide from store'}
      </button>
    </>
  )

  return (
    <section className="dc-card dc-card--clip">
      <div className="dc-card__head">
        <span className="dc-card__title">Sold out but still on the store</span>
        <span className="dc-card__meta">
          {products.length} product{products.length === 1 ? '' : 's'}
        </span>
        <button type="button" className="dc-btn" disabled={working} onClick={() => void hideAll()}>
          {working && busy.size > 1 ? 'Hiding…' : 'Hide all from store'}
        </button>
      </div>
      <p
        style={{
          margin: 0,
          padding: '10px var(--dc-pad-x) 12px',
          font: `400 13px/1.45 ${FONT}`,
          color: 'var(--ink-2)',
          borderBottom: '1px solid var(--line)',
        }}
      >
        Customers can open these pages but can&rsquo;t buy anything. Add stock, or hide them until
        you restock.
      </p>
      {/* Phones: stacked rows with both buttons in reach (no sideways scroll). */}
      <div className="dc-mobile-route-panel" style={{ gap: 0 }}>
        {products.map((p) => (
          <div
            key={p.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '12px var(--dc-pad-x)',
              borderBottom: '1px solid var(--line)',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              {thumbBox(p)}
              <span
                style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}
              >
                <span style={{ font: `600 13px/1.3 ${FONT}`, color: 'var(--ink)' }}>{p.name}</span>
                <span style={{ font: `400 12px/1.3 ${FONT}`, color: 'var(--ink-3)' }}>
                  {formatTaka(Number(p.basePrice || 0))} · {subline(p)}
                </span>
              </span>
              <span className="dc-chip" style={{ background: bad.bg, color: bad.fg, flex: 'none' }}>
                Sold out
              </span>
            </span>
            <span style={{ display: 'flex', gap: 8 }}>{actions(p, true)}</span>
          </div>
        ))}
      </div>
      <div className="dc-desktop-route-panel">
        <div className="dc-scroll-x" style={{ maxHeight: 440, overflowY: 'auto' }}>
          <table className="dc-table dc-table--sticky" style={{ minWidth: 620 }}>
            <thead>
              <tr>
                <th>Product</th>
                <th className="is-num">Price</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      {thumbBox(p)}
                      <span
                        style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}
                      >
                        <span style={{ font: `600 13px/1.3 ${FONT}`, color: 'var(--ink)' }}>
                          {p.name}
                        </span>
                        <span style={{ font: `400 12px/1.3 ${FONT}`, color: 'var(--ink-3)' }}>
                          {subline(p)}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="is-num" style={{ whiteSpace: 'nowrap' }}>
                    {formatTaka(Number(p.basePrice || 0))}
                  </td>
                  <td>
                    <span className="dc-chip" style={{ background: bad.bg, color: bad.fg }}>
                      Sold out
                    </span>
                  </td>
                  <td>
                    {/* Always visible, not hover-only row tools: these two buttons are what
                      the card is for. */}
                    <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {actions(p)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {confirmDialog}
    </section>
  )
}
