'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { DcIcon } from '@/components/dc/DcIcon'
import { DcInput } from '@/components/dc/product/DcProductFormPrimitives'
import { formatTaka } from '@/components/dc/tokens'
import { toastFail, toastOk } from '@/lib/admin/feedback'
import { printVariantStickers } from '@/lib/admin/variant-stickers'
import {
  DEFAULT_COLOUR_HEX,
  normalizeHex,
  swatchCss,
} from '@/lib/admin/colour-names'
import { deptHasNoSize, SIZE_PRESETS, type SizeDeptKey } from '@/lib/admin/size-presets'
import { previewVariantSku, type SkuIdentity } from '@/lib/admin/variant-sku'
import { clampStock, parseBulkStock } from '@/lib/admin/bulk-stock'

export type CreateColourRow = { id: string; name: string; hex: string; imageUrl: string }

export type CreateVariantLine = {
  size: string
  colorName: string
  colorHex: string
  image?: string
  sku?: string
  barcode?: string
  price: number
  compareAtPrice?: number | null
  stock: number
  isActive: true
}

type LockField = 'sku' | 'barcode' | 'price' | 'compareAt' | 'stock'
type DraftRow = Partial<Record<LockField, string>> & { lock?: Partial<Record<LockField, true>> }
/**
 * `manualSku` marks a row whose code the operator typed. Auto rows carry a
 * preview only — it must not be sent to the API as if it were a chosen SKU.
 */
type ResolvedRow = Record<LockField, string> & { manualSku: boolean }

function rowKey(colorId: string, size: string) {
  return `${colorId}::${size}`
}

function stockTone(qty: number) {
  if (qty <= 0) return { label: 'Out', fg: 'var(--bad)', bg: 'var(--bad-soft)' }
  if (qty < 5) return { label: 'Low', fg: 'var(--warn)', bg: 'var(--warn-soft)' }
  return { label: 'In', fg: 'var(--ok)', bg: 'var(--ok-soft)' }
}

function sizeToken(size: string) {
  return size.trim().toUpperCase().replace(/\s+/g, '')
}

function colourToken(name: string, multiColour: boolean) {
  if (!multiColour) return ''
  const n = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '')
  if (!n || n === 'DEFAULT') return ''
  return n.slice(0, 4)
}

function withSuffix(base: string, colorName: string, size: string, multiColour: boolean) {
  const root = base.trim().replace(/\s+/g, '-').replace(/-+$/g, '')
  if (!root) return ''
  return [root, colourToken(colorName, multiColour), sizeToken(size)].filter(Boolean).join('-')
}

function generateSku(baseSku: string, colorName: string, size: string, multiColour: boolean) {
  return withSuffix(baseSku.trim().toUpperCase(), colorName, size, multiColour)
}

function generateBarcode(baseBarcode: string, colorName: string, size: string, multiColour: boolean) {
  return withSuffix(baseBarcode.trim(), colorName, size, multiColour)
}

function namedColour(color: CreateColourRow) {
  const name = color.name.trim()
  return name && name.toLowerCase() !== 'default' ? name : null
}

async function copyText(label: string, value: string) {
  const text = value.trim()
  if (!text) {
    toastFail(`No ${label.toLowerCase()} to copy.`)
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    toastOk(`${label} copied`)
  } catch {
    toastFail(`Could not copy ${label.toLowerCase()}.`)
  }
}

function resolveRow(
  color: CreateColourRow,
  size: string,
  draft: DraftRow | undefined,
  baseSku: string,
  defaultStock: string,
  basePrice: string,
  compareAtPrice: string,
  productBarcode: string,
  multiColour: boolean,
  skuIdentity: SkuIdentity | null | undefined,
  colourSerial: number,
): ResolvedRow {
  const lock = draft?.lock ?? {}
  // Display only — the server rebuilds the SKU on save from the product's own
  // identity, so a preview built against a stale model number cannot become the
  // stored code. The free-text base SKU stays as the manual escape hatch.
  const autoSku = skuIdentity
    ? previewVariantSku(skuIdentity, { color: color.name, size, colourSerial })
    : generateSku(baseSku, color.name, size, multiColour)
  return {
    manualSku: Boolean(lock.sku),
    sku: lock.sku ? (draft?.sku ?? '') : autoSku,
    barcode: lock.barcode
      ? (draft?.barcode ?? '')
      : generateBarcode(productBarcode, color.name, size, multiColour),
    price: lock.price ? (draft?.price ?? '') : basePrice,
    compareAt: lock.compareAt ? (draft?.compareAt ?? '') : compareAtPrice,
    stock: lock.stock ? (draft?.stock ?? '') : defaultStock.trim() || '10',
  }
}

export function CreateVariantMatrix({
  productName,
  sizeChips,
  sizeDeptKey,
  colors,
  sizes,
  onSizesChange,
  baseSku,
  onBaseSkuChange,
  defaultStock,
  onDefaultStockChange,
  basePrice,
  compareAtPrice,
  productBarcode,
  onProductBarcodeChange,
  onVariantsChange,
  skuIdentity,
  colourEditor,
}: {
  productName?: string
  sizeChips: string[]
  sizeDeptKey: SizeDeptKey
  colors: CreateColourRow[]
  sizes: string
  onSizesChange: (next: string) => void
  baseSku: string
  onBaseSkuChange: (next: string) => void
  defaultStock: string
  onDefaultStockChange: (next: string) => void
  basePrice: string
  compareAtPrice: string
  productBarcode: string
  onProductBarcodeChange: (next: string) => void
  onVariantsChange: (lines: CreateVariantLine[]) => void
  /** SPL-{CAT}-{MODEL} the API will assign — drives the live SKU preview. */
  skuIdentity?: SkuIdentity | null
  /** The colour rows editor, shown when the Colour option is opened. */
  colourEditor?: ReactNode
}) {
  // Saree / wallet / watch have no size run: the field is hidden and each colour
  // becomes a single variant whose size stays empty (SKU segment falls back to OS).
  const sizeless = deptHasNoSize(sizeDeptKey)
  const sizeList = useMemo(() => {
    if (sizeless) return ['']
    return sizes.split(',').map((s) => s.trim()).filter(Boolean)
  }, [sizes, sizeless])
  const colourRows = useMemo(
    () =>
      colors.filter((c) => c.name.trim()).length
        ? colors.filter((c) => c.name.trim())
        : [{ id: '_default', name: 'Default', hex: DEFAULT_COLOUR_HEX, imageUrl: '' }],
    [colors],
  )
  const multiColour = colourRows.filter((c) => namedColour(c)).length > 1

  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({})
  const [customSize, setCustomSize] = useState('')
  const [bulkStockText, setBulkStockText] = useState('')
  const [sizeEdit, setSizeEdit] = useState(() => !sizeless && !sizes.trim())
  const [colourEdit, setColourEdit] = useState(() => !colors.some((c) => c.name.trim()))
  const [moreOpen, setMoreOpen] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!moreOpen) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape') setMoreOpen(false)
        return
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [moreOpen])

  const extraSizes = sizeList.filter((sz) => !sizeChips.includes(sz))
  const hasLocks = Object.values(drafts).some((row) => row.lock && Object.keys(row.lock).length > 0)

  const resolved = useMemo(() => {
    const map: Record<string, ResolvedRow> = {}
    for (const [colourIndex, color] of colourRows.entries()) {
      for (const size of sizeList) {
        const key = rowKey(color.id, size)
        map[key] = resolveRow(
          color,
          size,
          drafts[key],
          baseSku,
          defaultStock,
          basePrice,
          compareAtPrice,
          productBarcode,
          multiColour,
          skuIdentity,
          colourIndex + 1,
        )
      }
    }
    return map
  }, [
    colourRows,
    sizeList,
    drafts,
    baseSku,
    defaultStock,
    basePrice,
    compareAtPrice,
    productBarcode,
    multiColour,
    skuIdentity,
  ])

  const lines = useMemo(() => {
    const selling = Number(basePrice) || 0
    const compare = compareAtPrice.trim() ? Number(compareAtPrice) : null
    return colourRows.flatMap((color) =>
      sizeList.map((size) => {
        const row = resolved[rowKey(color.id, size)]
        const hex = normalizeHex(color.hex) ?? DEFAULT_COLOUR_HEX
        const price = Number(row?.price) || selling
        const compareAt = row?.compareAt.trim()
          ? Number(row.compareAt)
          : compare && compare > 0
            ? compare
            : null
        return {
          size,
          colorName: namedColour(color) ?? 'Default',
          colorHex: hex,
          ...(color.imageUrl.trim() ? { image: color.imageUrl.trim() } : {}),
          // Auto rows send no SKU at all. The preview is built from a peeked
          // model number that another save can take first, and the API treats
          // any SKU it receives as operator-chosen — that combination is what
          // produced "SPL-SHO-001-SLV-44 is already used by another variant".
          // Blank means "mint the canonical code", which is always collision-free.
          ...(row?.manualSku && row.sku.trim() ? { sku: row.sku.trim() } : {}),
          ...(row?.barcode.trim() ? { barcode: row.barcode.trim() } : {}),
          price,
          compareAtPrice: compareAt && compareAt > 0 ? compareAt : null,
          stock: Math.max(0, Math.min(999999, Number(row?.stock) || 0)),
          isActive: true as const,
        }
      }),
    )
  }, [colourRows, sizeList, resolved, basePrice, compareAtPrice])

  useEffect(() => {
    onVariantsChange(lines)
  }, [lines, onVariantsChange])

  const exampleSkus = useMemo(() => {
    if (sizeList.length === 0) return []
    const colour = colourRows[0]?.name ?? 'Default'
    if (skuIdentity) {
      return sizeList
        .slice(0, 5)
        .map((size) => previewVariantSku(skuIdentity, { color: colour, size, colourSerial: 1 }))
    }
    if (!baseSku.trim()) return []
    return sizeList.slice(0, 5).map((size) => generateSku(baseSku, colour, size, multiColour))
  }, [baseSku, sizeList, colourRows, multiColour, skuIdentity])

  const toggleSize = (sz: string) => {
    const on = sizeList.includes(sz)
    const next = on ? sizeList.filter((s) => s !== sz) : [...sizeList, sz]
    onSizesChange(next.join(', '))
  }

  const addCustomSize = () => {
    const sz = customSize.trim()
    if (!sz) return
    if (!sizeList.includes(sz)) onSizesChange([...sizeList, sz].join(', '))
    setCustomSize('')
  }

  const patch = (key: string, field: LockField, value: string) => {
    setDrafts((prev) => {
      const current = prev[key] ?? {}
      if (!value.trim()) {
        const lock = { ...(current.lock ?? {}) }
        delete lock[field]
        const nextRow: DraftRow = { ...current, lock }
        delete nextRow[field]
        return { ...prev, [key]: nextRow }
      }
      return {
        ...prev,
        [key]: {
          ...current,
          [field]: field === 'sku' ? value.toUpperCase() : value,
          lock: { ...(current.lock ?? {}), [field]: true },
        },
      }
    })
  }

  const bumpStock = (key: string, delta: number) => {
    const current = Number(resolved[key]?.stock) || 0
    patch(key, 'stock', String(Math.max(0, current + delta)))
  }

  const applyFieldToColour = (colorId: string, field: 'stock') => {
    const firstSize = sizeList[0]
    if (!firstSize) return
    const fallback = defaultStock || '10'
    const value = resolved[rowKey(colorId, firstSize)]?.[field] || fallback
    if (!String(value).trim()) {
      toastFail('Set stock in step 2 first.')
      return
    }
    setDrafts((prev) => {
      const next = { ...prev }
      for (const size of sizeList) {
        const key = rowKey(colorId, size)
        const current = next[key] ?? {}
        next[key] = {
          ...current,
          [field]: value,
          lock: { ...(current.lock ?? {}), [field]: true },
        }
      }
      return next
    })
    toastOk('Same stock on this colour')
  }

  const applyStockToColour = (colorId: string) => applyFieldToColour(colorId, 'stock')

  // Parsed on every keystroke for the preview, but nothing is written until the
  // operator taps Apply — a mis-read "L-5" must never land in stock silently.
  const bulkStock = useMemo(
    () => parseBulkStock(bulkStockText, sizeList),
    [bulkStockText, sizeList],
  )
  const bulkStockUsable = bulkStock.entries.filter((entry) => entry.matched)

  const applyBulkStock = () => {
    if (bulkStockUsable.length === 0) {
      toastFail('Nothing to apply — use "S 10, M 20" or a plain list like "10, 20, 5".')
      return
    }
    setDrafts((prev) => {
      const next = { ...prev }
      for (const entry of bulkStockUsable) {
        const value = String(clampStock(entry.qty))
        for (const color of colourRows) {
          const key = rowKey(color.id, entry.size)
          const current = next[key] ?? {}
          next[key] = {
            ...current,
            stock: value,
            lock: { ...(current.lock ?? {}), stock: true },
          }
        }
      }
      return next
    })
    const skipped = bulkStock.entries.length - bulkStockUsable.length + bulkStock.ignored.length
    toastOk(
      `Stock set on ${bulkStockUsable.length} size${bulkStockUsable.length === 1 ? '' : 's'}`,
      skipped > 0 ? `${skipped} entr${skipped === 1 ? 'y' : 'ies'} skipped — not in this size run.` : undefined,
    )
    setBulkStockText('')
  }

  const printStickers = () => {
    printVariantStickers(
      lines.map((line) => ({
        name: [productName?.trim(), line.colorName !== 'Default' ? line.colorName : '']
          .filter(Boolean)
          .join(' · ') || 'SPLARO',
        size: line.size,
        sku: line.sku ?? '',
        barcode: line.barcode ?? '',
      })),
    )
  }

  const deptHint =
    sizeDeptKey === 'kids'
      ? 'Kids sizes'
      : sizeDeptKey === 'footwear'
        ? 'EU shoe sizes'
        : sizeDeptKey === 'accessories'
          ? 'Usually One Size'
          : sizeDeptKey === 'pants'
            ? 'Pants / Waist sizes (28–40)'
            : sizeDeptKey === 'women' || sizeDeptKey === 'men'
              ? `${sizeDeptKey[0]?.toUpperCase()}${sizeDeptKey.slice(1)} sizes`
              : 'Pick a menu above to switch size run'

  const totalStock = lines.reduce((sum, line) => sum + line.stock, 0)
  const presets = [
    { key: 'pants', label: 'Pants (28–40)', preset: SIZE_PRESETS.pants },
    { key: 'men', label: 'Men tops (S–3XL)', preset: SIZE_PRESETS.men },
    { key: 'women', label: 'Women (XS–XXL)', preset: SIZE_PRESETS.women },
    { key: 'footwear', label: 'Footwear (36–47)', preset: SIZE_PRESETS.footwear },
  ] as const
  const namedColours = colors.filter((c) => c.name.trim() || c.hex.trim())

  return (
    <div className="dc-vx">
      {/* Shopify's Options box: each option shows its values as pills and
          opens in place to edit. */}
      <div className="dc-vx-options">
        {sizeless ? (
          <div className="dc-vx-option">
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <span className="dc-vx-option__body">
              <span className="dc-vx-option__name">Size</span>
              <span className="dc-vx-muted">One size only — one variant per colour.</span>
            </span>
          </div>
        ) : sizeEdit ? (
          <div className="dc-vx-option dc-vx-option--edit">
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <div className="dc-vx-option__body">
              <span className="dc-vx-label">Option name</span>
              <div className="dc-vx-static-field">Size</div>
              <span className="dc-vx-label">Size chart{sizeDeptKey !== 'default' ? ` · ${deptHint}` : ''}</span>
              <div className="dc-vx-pills">
                {presets.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className="dc-vx-tab"
                    aria-pressed={sizes === p.preset}
                    onClick={() => onSizesChange(p.preset)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <span className="dc-vx-label">Option values</span>
              <div className="dc-vx-pills">
                {[...sizeChips, ...extraSizes].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className="dc-vx-chip"
                    aria-pressed={sizeList.includes(sz)}
                    onClick={() => toggleSize(sz)}
                  >
                    {sizeList.includes(sz) ? <DcIcon name="icon-check" size={12} /> : null}
                    {sz}
                  </button>
                ))}
              </div>
              <div className="dc-vx-add-value">
                <DcInput
                  value={customSize}
                  onChange={(e) => setCustomSize(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addCustomSize()
                    }
                  }}
                  placeholder="Add another value, e.g. 3XL or 4Y"
                />
                <button type="button" className="dc-btn" onClick={addCustomSize} disabled={!customSize.trim()}>
                  Add
                </button>
              </div>
              {sizeList.length === 0 ? <span className="dc-vx-warn">Pick at least one size.</span> : null}
              <div className="dc-vx-option__foot">
                <span />
                <button type="button" className="dc-btn dc-btn--primary" onClick={() => setSizeEdit(false)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="dc-vx-option" onClick={() => setSizeEdit(true)}>
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <span className="dc-vx-option__body">
              <span className="dc-vx-option__name">Size</span>
              <span className="dc-vx-pills">
                {sizeList.length ? (
                  sizeList.map((sz) => (
                    <span key={sz} className="dc-vx-pill">
                      {sz}
                    </span>
                  ))
                ) : (
                  <span className="dc-vx-warn">No sizes yet — click to add</span>
                )}
              </span>
            </span>
          </button>
        )}

        {colourEditor ? (
          colourEdit ? (
            <div id="np-colours" className="dc-vx-option dc-vx-option--edit">
              <span className="dc-vx-option__grip" aria-hidden>
                <DcIcon name="icon-grip-vertical" size={14} />
              </span>
              <div className="dc-vx-option__body">
                <span className="dc-vx-label">Option name</span>
                <div className="dc-vx-static-field">Colour</div>
                <span className="dc-vx-label">Option values</span>
                {colourEditor}
                <div className="dc-vx-option__foot">
                  <span />
                  <button type="button" className="dc-btn dc-btn--primary" onClick={() => setColourEdit(false)}>
                    Done
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button id="np-colours" type="button" className="dc-vx-option" onClick={() => setColourEdit(true)}>
              <span className="dc-vx-option__grip" aria-hidden>
                <DcIcon name="icon-grip-vertical" size={14} />
              </span>
              <span className="dc-vx-option__body">
                <span className="dc-vx-option__name">Colour</span>
                <span className="dc-vx-pills">
                  {namedColours.length ? (
                    namedColours.map((c) => (
                      <span key={c.id} className="dc-vx-pill">
                        <span className="dc-vx-dot" style={{ background: swatchCss(c.hex) }} aria-hidden />
                        {c.name.trim() || c.hex}
                      </span>
                    ))
                  ) : (
                    <span className="dc-vx-warn">No colours yet — click to add</span>
                  )}
                </span>
              </span>
            </button>
          )
        ) : null}

        <div className="dc-vx-generate dc-vx-generate--fields">
          <label className="dc-vx-generate__stock">
            <span>{sizeless ? 'Stock each colour' : 'Stock each size'}</span>
            <DcInput
              inputMode="numeric"
              value={defaultStock}
              onChange={(e) => onDefaultStockChange(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="10"
              style={{ width: 72, textAlign: 'right' }}
            />
          </label>
          {skuIdentity ? null : (
            <label className="dc-vx-generate__stock">
              <span>SKU</span>
              <DcInput
                value={baseSku}
                onChange={(e) => onBaseSkuChange(e.target.value.toUpperCase())}
                placeholder="Type SKU"
                style={{ width: 140, textTransform: 'uppercase' }}
              />
            </label>
          )}
          {skuIdentity ? null : (
            <label className="dc-vx-generate__stock">
              <span>Barcode</span>
              <DcInput
                value={productBarcode}
                onChange={(e) => onProductBarcodeChange(e.target.value)}
                placeholder="Optional"
                style={{ width: 140 }}
              />
            </label>
          )}
          {exampleSkus.length > 0 ? (
            <span className="dc-vx-generate__plan">
              Will save as {exampleSkus.join(' · ')}
              {sizeList.length > 5 ? '…' : ''}
              {skuIdentity && !skuIdentity.exact ? ' (model no. confirmed on save)' : ''}
            </span>
          ) : null}
        </div>
      </div>

      <div className="dc-vx-table">
        <div className="dc-vx-toolbar">
          <span className="dc-vx-toolbar__count">
            {lines.length} variant{lines.length === 1 ? '' : 's'}
            {hasLocks ? <em> · edited by hand</em> : null}
          </span>
          {hasLocks ? (
            <button
              type="button"
              className="dc-vx-link"
              onClick={() => {
                setDrafts({})
                toastOk('Rows follow the fields above again.')
              }}
            >
              Undo row edits
            </button>
          ) : null}
          <div className="dc-vx-menu" ref={moreRef}>
            <button
              type="button"
              className="dc-vx-icon-btn"
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              title="More actions"
              aria-label="More variant actions"
              onClick={() => setMoreOpen((v) => !v)}
            >
              <DcIcon name="icon-more-horizontal" size={16} />
            </button>
            {moreOpen ? (
              <div className="dc-vx-menu__list" role="menu">
                {!multiColour && sizeList.length > 0 && colourRows[0] ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false)
                      applyStockToColour(colourRows[0]!.id)
                    }}
                  >
                    Same stock all sizes
                  </button>
                ) : null}
                {!sizeless && sizeList.length > 1 ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false)
                      setPasteOpen(true)
                    }}
                  >
                    Paste stock per size
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  disabled={lines.length === 0}
                  onClick={() => {
                    setMoreOpen(false)
                    printStickers()
                  }}
                >
                  Print stickers
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {pasteOpen && !sizeless && sizeList.length > 1 ? (
          <div className="dc-vx-filters">
            <div className="dc-bulk-stock">
              <span className="dc-bulk-stock__label">Paste stock per size</span>
              <div className="dc-bulk-stock__row">
                <input
                  className="dc-bulk-stock__input"
                  value={bulkStockText}
                  onChange={(e) => setBulkStockText(e.target.value)}
                  placeholder={`${sizeList.slice(0, 3).join(' 10, ')} 10`}
                  aria-label="Paste stock per size"
                  autoFocus
                />
                <button
                  type="button"
                  className="dc-bulk-stock__apply"
                  onClick={applyBulkStock}
                  disabled={bulkStockUsable.length === 0}
                >
                  Apply
                </button>
                <button type="button" className="dc-btn" onClick={() => setPasteOpen(false)}>
                  Close
                </button>
              </div>
              {bulkStockText.trim() ? (
                <div className="dc-bulk-stock__preview">
                  {bulkStock.entries.map((entry) => (
                    <span
                      key={`${entry.raw}-${entry.size}`}
                      className={`dc-bulk-stock__chip${entry.matched ? '' : ' dc-bulk-stock__chip--off'}`}
                      title={entry.matched ? undefined : 'Not one of the sizes above'}
                    >
                      {entry.size} → {clampStock(entry.qty)}
                    </span>
                  ))}
                  {bulkStock.ignored.map((token) => (
                    <span key={token} className="dc-bulk-stock__chip dc-bulk-stock__chip--off">
                      {token} ✕
                    </span>
                  ))}
                  {bulkStock.positional ? <span className="dc-bulk-stock__note">Read in size order</span> : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {sizeList.length === 0 ? (
          <div className="dc-vx-empty">Pick sizes above to see each variant here.</div>
        ) : (
          <div className="dc-variant-matrix dc-vx-scroll">
            <table className="dc-vx-grid">
              <thead>
                <tr>
                  <th>Variant</th>
                  <th className="dc-vx-num">Price</th>
                  <th className="dc-vx-num">Available</th>
                </tr>
              </thead>
              <tbody>
                {colourRows.map((color) => {
                  const label = namedColour(color)
                  return (
                    <ColourBlock
                      key={color.id}
                      color={color}
                      label={label}
                      showHeader={multiColour && Boolean(label)}
                      sizes={sizeList}
                      resolved={resolved}
                      onBump={bumpStock}
                      onApplyStock={applyStockToColour}
                      onPatch={patch}
                    />
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="dc-vx-total">
          <span>Total inventory: {totalStock} available</span>
        </div>
      </div>
    </div>
  )
}

function ColourBlock({
  color,
  label,
  showHeader,
  sizes,
  resolved,
  onBump,
  onApplyStock,
  onPatch,
}: {
  color: CreateColourRow
  label: string | null
  showHeader: boolean
  sizes: string[]
  resolved: Record<string, ResolvedRow>
  onBump: (key: string, delta: number) => void
  onApplyStock: (colorId: string) => void
  onPatch: (key: string, field: LockField, value: string) => void
}) {
  const groupQty = sizes.reduce((sum, size) => sum + (Number(resolved[rowKey(color.id, size)]?.stock) || 0), 0)
  return (
    <>
      {showHeader ? (
        <tr className="dc-vx-group">
          <td>
            <span className="dc-vx-group__btn" style={{ cursor: 'default' }}>
              <span className="dc-vx-swatch" style={{ background: swatchCss(color.hex) }} aria-hidden />
              <span className="dc-vx-group__text">
                <span className="dc-vx-group__name">{label}</span>
                <span className="dc-vx-group__sub">
                  {sizes.length} variant{sizes.length === 1 ? '' : 's'} ·
                  <button type="button" className="dc-vx-link" onClick={() => onApplyStock(color.id)}>
                    Same stock all sizes
                  </button>
                </span>
              </span>
            </span>
          </td>
          <td />
          <td className="dc-vx-num dc-vx-group__qty">{groupQty}</td>
        </tr>
      ) : null}
      {sizes.map((size) => {
        const key = rowKey(color.id, size)
        const row = resolved[key]
        const qty = Number(row?.stock) || 0
        const tone = stockTone(qty)
        const sku = row?.sku ?? ''
        const barcode = row?.barcode ?? ''
        const priceNum = Number(row?.price) || 0
        return (
          <tr key={key} className="dc-vx-row" data-flat={showHeader ? undefined : 'true'}>
            <td>
              <div className="dc-vx-variant">
                {label ? (
                  <span className="dc-vx-thumb" style={{ background: swatchCss(color.hex), cursor: 'default' }} aria-hidden />
                ) : (
                  <span className="dc-vx-thumb" style={{ cursor: 'default' }} aria-hidden>
                    <DcIcon name="icon-image" size={16} />
                  </span>
                )}
                <span className="dc-vx-variant__text">
                  <span className="dc-vx-variant__line">
                    <span className="dc-vx-variant__size">{size || 'One size'}</span>
                    {tone.label !== 'In' ? (
                      <span className="dc-vx-stock-note" style={{ marginTop: 0 }}>
                        {tone.label === 'Out' ? 'Out of stock' : 'Low stock'}
                      </span>
                    ) : null}
                  </span>
                  <span className="dc-vx-variant__sub">
                    {label ? <span>{label}</span> : null}
                    {sku ? (
                      <button type="button" className="dc-vx-code" title="Copy SKU" onClick={() => void copyText('SKU', sku)}>
                        SKU {sku}
                      </button>
                    ) : null}
                    {barcode ? <span>Barcode {barcode}</span> : null}
                  </span>
                </span>
              </div>
            </td>
            <td className="dc-vx-num dc-vx-price">{priceNum > 0 ? formatTaka(priceNum) : '—'}</td>
            <td className="dc-vx-num">
              <span className="dc-vx-stock" data-tone={qty <= 0 ? 'out' : qty < 5 ? 'low' : undefined}>
                <button type="button" className="dc-vx-step" aria-label="One less" onClick={() => onBump(key, -1)}>
                  −
                </button>
                <input
                  inputMode="numeric"
                  aria-label="Available"
                  value={row?.stock ?? '0'}
                  onChange={(e) => onPatch(key, 'stock', e.target.value.replace(/[^\d]/g, ''))}
                />
                <button type="button" className="dc-vx-step" aria-label="One more" onClick={() => onBump(key, 1)}>
                  +
                </button>
              </span>
            </td>
          </tr>
        )
      })}
    </>
  )
}
