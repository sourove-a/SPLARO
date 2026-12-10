'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { DcIcon } from '@/components/dc/DcIcon'
import { DcField, DcInput } from '@/components/dc/product/DcProductFormPrimitives'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import {
  useArchiveProductVariant,
  useCreateProductVariant,
  useDeleteProductVariant,
  useUpdateProductVariant,
} from '@/lib/api/hooks'
import { toastFail, toastApiSaved, toastOk, toastWarn } from '@/lib/admin/feedback'
import { printVariantStickers } from '@/lib/admin/variant-stickers'
import { displaySizeLabel } from '@splaro/config'
import {
  confirmVariantArchived,
  confirmVariantCreated,
  confirmVariantDeleted,
  confirmVariantSaved,
} from '@/lib/admin/catalog-save'
import {
  verifyVariantCreated,
  verifyVariantPersisted,
  verifyVariantResponse,
} from '@/lib/admin/catalog-mutation-verify'
import { fetchProductInventory, type ApiProduct, type ProductInventoryEntry } from '@/lib/api/products'
import { discountPercentFromPrices, resolveSellingPrices } from '@/lib/admin/product-form-utils'
import { resolveMediaUrl } from '@/lib/media-url'
import {
  colourInputValue,
  DEFAULT_COLOUR_HEX,
  eyeDropperSupported,
  isValidHex,
  nearestColourName,
  normalizeHex,
  pickColourWithEyeDropper,
  sanitizeHexTyping,
  swatchCss,
} from '@/lib/admin/colour-names'
import {
  sizeChipsForDept,
  sizeDeptFromSlugOrName,
  type SizeDeptKey,
} from '@/lib/admin/size-presets'

function SizeChip({
  label,
  on,
  taken,
  disabled,
  onClick,
}: {
  label: string
  on: boolean
  taken?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      aria-pressed={on}
      type="button"
      disabled={disabled}
      title={taken ? 'Already exists for every selected colour' : undefined}
      onClick={onClick}
      className="dc-vx-chip"
      data-taken={taken ? 'true' : undefined}
    >
      {on ? <DcIcon name="icon-check" size={12} /> : null}
      {label}
    </button>
  )
}

type Variant = NonNullable<ApiProduct['variants']>[number]

interface ProductVariantManagerProps {
  productId: string
  variants: Variant[]
  productImages: string[]
  productName?: string
  /** Menu slug/name so size chips switch (footwear ≠ M/L/XL). */
  departmentHint?: string
  /** Product-level main (MRP) and sale — empty row prices inherit these. */
  productMainPrice?: string
  productSalePrice?: string
  /**
   * Lets the product panel's own "Save changes" flush unsaved variant rows too,
   * and show them as unsaved — editing stock and saving the product used to
   * drop the variant edits silently.
   */
  onUnsavedChange?: (count: number, save: () => Promise<void>) => void
}

interface RowDraft {
  size: string
  color: string
  colorName: string
  colorHex: string
  image: string
  sku: string
  barcode: string
  price: string
  compareAtPrice: string
  stock: string
  stockReason: string
  stockNote: string
}

const STOCK_REASONS = [
  'Admin manual update',
  'Received shipment',
  'Inventory correction',
  'Damage / loss',
  'Return restock',
] as const

const SIZE_CHIPS = [
  'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL',
  '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47',
] as const

const LETTER_TO_PANTS_MAP: Record<string, string> = {
  XS: '28',
  S: '30',
  M: '32',
  L: '34',
  XL: '36',
  XXL: '38',
  '2XL': '38',
  '3XL': '40',
  '4XL': '42',
}

function serverStock(v: Variant): number {
  return Number(v.stock ?? v.stockQuantity ?? 0)
}

function draftFromVariant(v: Variant): RowDraft {
  return {
    size: displaySizeLabel(v.size) || '',
    color: v.color ?? '',
    colorName: v.colorName ?? '',
    colorHex: v.colorHex ?? '',
    image: v.image ?? '',
    sku: v.sku ?? '',
    barcode: v.barcode ?? '',
    price: v.price != null ? String(v.price) : '',
    compareAtPrice: v.compareAtPrice != null ? String(v.compareAtPrice) : '',
    stock: String(serverStock(v)),
    stockReason: 'Admin manual update',
    stockNote: '',
  }
}

const EMPTY_DRAFT: RowDraft = {
  size: '',
  color: '',
  colorName: 'Default',
  colorHex: DEFAULT_COLOUR_HEX,
  image: '',
  sku: '',
  barcode: '',
  price: '',
  compareAtPrice: '',
  stock: '10',
  stockReason: 'Admin manual update',
  stockNote: '',
}

function pendingVariantId(
  ...mutations: Array<[boolean, { variantId?: string } | undefined]>
): string | null {
  for (const [pending, vars] of mutations) {
    if (pending && vars?.variantId) return vars.variantId
  }
  return null
}

function existingSizeKey(size: string, colorHex: string) {
  return `${size.trim().toLowerCase()}::${colorHex.trim().toLowerCase() || 'default'}`
}

interface ColourDraft {
  id: string
  name: string
  hex: string
  image: string
}

let colourSeq = 0
function nextColourId(): string {
  colourSeq += 1
  return `c-${colourSeq}`
}

function colourRowsFromVariants(rows: Variant[]): ColourDraft[] {
  const seen = new Set<string>()
  const out: ColourDraft[] = []
  for (const v of rows) {
    const hex = normalizeHex(v.colorHex || '') ?? DEFAULT_COLOUR_HEX
    if (seen.has(hex)) continue
    seen.add(hex)
    out.push({
      id: `c-seed-${hex.replace('#', '')}`,
      name: (v.colorName || v.color || 'Default').trim() || 'Default',
      hex,
      image: (v.image || '').trim(),
    })
  }
  return out.length
    ? out
    : [{ id: 'c-seed-default', name: 'Default', hex: DEFAULT_COLOUR_HEX, image: '' }]
}

function isDraftEdited(d: RowDraft, base: RowDraft): boolean {
  return (
    d.size !== base.size ||
    d.colorName !== base.colorName ||
    d.colorHex !== base.colorHex ||
    d.image !== base.image ||
    d.sku !== base.sku ||
    d.barcode !== base.barcode ||
    d.price !== base.price ||
    d.compareAtPrice !== base.compareAtPrice ||
    d.stock !== base.stock
  )
}

function isRowDirty(v: Variant, d: RowDraft): boolean {
  const base = draftFromVariant(v)
  return (
    d.size !== base.size ||
    d.colorName !== base.colorName ||
    d.colorHex !== base.colorHex ||
    d.image !== base.image ||
    d.sku !== base.sku ||
    d.barcode !== base.barcode ||
    d.price !== base.price ||
    d.compareAtPrice !== base.compareAtPrice ||
    d.stock !== base.stock
  )
}

function stockStatus(qty: number): { label: string; fg: string; bg: string; bd: string } {
  if (qty <= 0) {
    return { label: 'Out', fg: 'var(--bad)', bg: 'var(--bad-soft)', bd: 'var(--bad-bd)' }
  }
  if (qty < 5) {
    return { label: 'Low', fg: 'var(--warn)', bg: 'var(--warn-soft)', bd: 'var(--warn-bd)' }
  }
  return { label: 'In', fg: 'var(--ok)', bg: 'var(--ok-soft)', bd: 'var(--ok-bd)' }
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

function formatLedgerWhen(iso: string) {
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function rowPrices(
  d: RowDraft,
  productMainPrice: string,
  productSalePrice: string,
): { sale: string; main: string; pct: number | null } {
  const inherited = resolveSellingPrices(productMainPrice, productSalePrice)
  const sale = d.price.trim() || (inherited.sellingPrice ? String(inherited.sellingPrice) : '')
  const main =
    d.compareAtPrice.trim() ||
    (inherited.compareAt ? String(inherited.compareAt) : productMainPrice.trim())
  return { sale, main, pct: discountPercentFromPrices(main, sale) }
}

export function ProductVariantManager({
  productId,
  variants,
  productImages,
  productName,
  departmentHint,
  productMainPrice = '',
  productSalePrice = '',
  onUnsavedChange,
}: ProductVariantManagerProps) {
  const updateVariant = useUpdateProductVariant()
  const createVariant = useCreateProductVariant()
  const archiveVariant = useArchiveProductVariant()
  const deleteVariant = useDeleteProductVariant()

  const detectedDept = useMemo(() => sizeDeptFromSlugOrName(departmentHint), [departmentHint])
  const [activePreset, setActivePreset] = useState<SizeDeptKey | null>(null)
  const currentDept = activePreset ?? detectedDept

  const sizeChips = useMemo(() => {
    if (currentDept === 'default') return [...SIZE_CHIPS]
    return sizeChipsForDept(currentDept)
  }, [currentDept])

  const [drafts, setDrafts] = useState<Record<string, RowDraft>>(() => {
    const map: Record<string, RowDraft> = {}
    variants.forEach((v) => { if (v.id) map[v.id] = draftFromVariant(v) })
    return map
  })
  const serverDraftRef = useRef<Record<string, RowDraft>>({})

  const hasLetterSizes = useMemo(() => {
    return variants.some((v) => {
      const s = ((v.id && drafts[v.id]?.size) || v.size || '').trim().toUpperCase()
      return Boolean(LETTER_TO_PANTS_MAP[s])
    })
  }, [variants, drafts])

  const applyPantsQuickMap = () => {
    let mappedCount = 0
    setDrafts((prev) => {
      const next = { ...prev }
      for (const v of variants) {
        if (!v.id) continue
        const cur = next[v.id] ?? draftFromVariant(v)
        const upper = cur.size.trim().toUpperCase()
        if (LETTER_TO_PANTS_MAP[upper]) {
          next[v.id] = { ...cur, size: LETTER_TO_PANTS_MAP[upper] }
          mappedCount += 1
        }
      }
      return next
    })
    if (mappedCount > 0) {
      toastOk(`Mapped ${mappedCount} size${mappedCount === 1 ? '' : 's'} to numeric (30, 32, 34, 36). Click "Save unsaved" to persist.`)
    }
  }

  const [selectedSizes, setSelectedSizes] = useState<string[]>([])
  const [customSize, setCustomSize] = useState('')
  const [colorRows, setColorRows] = useState<ColourDraft[]>(() => colourRowsFromVariants(variants))
  const [bulk, setBulk] = useState({ stock: '10' })
  const [bulkBusy, setBulkBusy] = useState(false)
  const { confirm, confirmDialog } = useDcConfirm()
  const [skuPrefix, setSkuPrefix] = useState('')
  const [bulkAllBusy, setBulkAllBusy] = useState<'sku' | 'save' | null>(null)
  const [showManual, setShowManual] = useState(false)
  const [addDraft, setAddDraft] = useState<RowDraft>(EMPTY_DRAFT)
  const [query, setQuery] = useState('')
  const [stockFilter, setStockFilter] = useState<'all' | 'in' | 'low' | 'out'>('all')
  const [colourFilter, setColourFilter] = useState('all')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [historyRows, setHistoryRows] = useState<ProductInventoryEntry[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [optionEdit, setOptionEdit] = useState<'size' | 'colour' | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [skuOpen, setSkuOpen] = useState(false)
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

  const busyId = pendingVariantId(
    [updateVariant.isPending, updateVariant.variables as { variantId?: string } | undefined],
    [archiveVariant.isPending, archiveVariant.variables as { variantId?: string } | undefined],
    [deleteVariant.isPending, deleteVariant.variables as { variantId?: string } | undefined],
  )

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev }
      const liveIds = new Set<string>()
      variants.forEach((v) => {
        if (!v.id) return
        liveIds.add(v.id)
        const fresh = draftFromVariant(v)
        const lastServer = serverDraftRef.current[v.id]
        serverDraftRef.current[v.id] = fresh
        if (v.id === busyId) return
        // Keep whatever the admin is typing: only take server values when the row
        // has no unsaved local edits (compared against the previous server snapshot).
        const local = prev[v.id]
        if (local && lastServer && isDraftEdited(local, lastServer)) return
        next[v.id] = fresh
      })
      Object.keys(next).forEach((id) => {
        if (!liveIds.has(id)) {
          delete next[id]
          delete serverDraftRef.current[id]
        }
      })
      return next
    })
  }, [variants, busyId])

  const openHistory = async (variantId: string) => {
    if (historyFor === variantId) {
      setHistoryFor(null)
      return
    }
    setHistoryFor(variantId)
    setHistoryLoading(true)
    try {
      const res = await fetchProductInventory(productId, { variantId, limit: 20 })
      setHistoryRows(res.items ?? [])
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Could not load stock history.')
      setHistoryRows([])
    } finally {
      setHistoryLoading(false)
    }
  }

  const existingKeys = useMemo(() => {
    const keys = new Set<string>()
    variants.forEach((v) => {
      const size = (v.id && drafts[v.id]?.size) || displaySizeLabel(v.size) || ''
      const hex = (v.id && drafts[v.id]?.colorHex) || v.colorHex || ''
      if (size.trim()) keys.add(existingSizeKey(size, hex))
    })
    return keys
  }, [variants, drafts])

  const totalAvailable = useMemo(
    () => variants.reduce((sum, v) => sum + (v.id ? Number(drafts[v.id]?.stock ?? serverStock(v)) : serverStock(v)), 0),
    [variants, drafts],
  )
  const productSelling = resolveSellingPrices(productMainPrice, productSalePrice).sellingPrice

  const draftFor = (v: Variant): RowDraft => (v.id && drafts[v.id]) || draftFromVariant(v)
  const setField = (id: string, key: keyof RowDraft, value: string) =>
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || draftFromVariant(variants.find((row) => row.id === id)!)), [key]: value },
    }))

  const readyColours = useMemo(
    () =>
      colorRows.filter((row) => row.name.trim() && (normalizeHex(row.hex) || isValidHex(row.hex))),
    [colorRows],
  )

  const generatePlan = useMemo(() => {
    const combos = selectedSizes.flatMap((size) =>
      readyColours.map((colour) => ({
        size,
        colour,
        key: existingSizeKey(size, normalizeHex(colour.hex) ?? colour.hex),
      })),
    )
    const fresh = combos.filter((row) => !existingKeys.has(row.key))
    return { total: combos.length, fresh: fresh.length, skip: combos.length - fresh.length, rows: fresh }
  }, [selectedSizes, readyColours, existingKeys])

  const dirtyIds = useMemo(() => {
    const ids = new Set<string>()
    for (const v of variants) {
      if (!v.id) continue
      if (isRowDirty(v, drafts[v.id] || draftFromVariant(v))) ids.add(v.id)
    }
    return ids
  }, [variants, drafts])

  const colourOptions = useMemo(() => {
    const map = new Map<string, { hex: string; name: string }>()
    for (const v of variants) {
      const d = v.id && drafts[v.id] ? drafts[v.id] : draftFromVariant(v)
      const hex = (d?.colorHex || DEFAULT_COLOUR_HEX).trim().toLowerCase()
      if (!map.has(hex)) {
        map.set(hex, { hex, name: d?.colorName || v.colorName || v.color || 'Default' })
      }
    }
    return [...map.values()]
  }, [variants, drafts])

  const filteredVariants = useMemo(() => {
    const q = query.trim().toLowerCase()
    return variants.filter((v) => {
      const d = (v.id && drafts[v.id]) || draftFromVariant(v)
      const qty = Number(d.stock)
      if (stockFilter === 'out' && qty > 0) return false
      if (stockFilter === 'low' && (qty <= 0 || qty >= 5)) return false
      if (stockFilter === 'in' && qty < 5) return false
      if (colourFilter !== 'all' && d.colorHex.trim().toLowerCase() !== colourFilter) return false
      if (!q) return true
      const hay = [d.size, d.colorName, d.sku, d.barcode, d.price].join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [variants, drafts, query, stockFilter, colourFilter])

  const groupedVariants = useMemo(() => {
    const groups: Array<{ key: string; hex: string; name: string; rows: Variant[] }> = []
    const index = new Map<string, number>()
    for (const v of filteredVariants) {
      const d = (v.id && drafts[v.id]) || draftFromVariant(v)
      const hex = (d.colorHex || DEFAULT_COLOUR_HEX).trim().toLowerCase()
      const name = d.colorName || 'Default'
      const key = hex || name.toLowerCase()
      const existing = index.get(key)
      if (existing == null) {
        index.set(key, groups.length)
        groups.push({ key, hex, name, rows: [v] })
      } else {
        groups[existing]?.rows.push(v)
      }
    }
    for (const group of groups) {
      group.rows.sort((a, b) => {
        const sa = ((a.id && drafts[a.id]) || draftFromVariant(a)).size
        const sb = ((b.id && drafts[b.id]) || draftFromVariant(b)).size
        const ia = sizeChips.indexOf(sa)
        const ib = sizeChips.indexOf(sb)
        if (ia !== -1 && ib !== -1) return ia - ib
        if (ia !== -1) return -1
        if (ib !== -1) return 1
        const na = Number(sa)
        const nb = Number(sb)
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
        return sa.localeCompare(sb)
      })
    }
    return groups
  }, [filteredVariants, drafts, sizeChips])

  const syncDraftFromServer = (variantId: string, row: Variant) => {
    const fresh = draftFromVariant(row)
    serverDraftRef.current[variantId] = fresh
    setDrafts((prev) => ({ ...prev, [variantId]: fresh }))
  }

  const toggleSizeChip = (size: string) => {
    setSelectedSizes((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size],
    )
  }

  const addCustomSize = () => {
    const size = customSize.trim().toUpperCase()
    if (!size) return
    setSelectedSizes((prev) => (prev.includes(size) ? prev : [...prev, size]))
    setCustomSize('')
  }

  const updateColourRow = (id: string, patch: Partial<ColourDraft>) => {
    setColorRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const addColourRow = () => {
    setColorRows((rows) => [
      ...rows,
      { id: nextColourId(), name: '', hex: DEFAULT_COLOUR_HEX, image: '' },
    ])
  }

  const removeColourRow = (id: string) => {
    setColorRows((rows) => (rows.length <= 1 ? rows : rows.filter((row) => row.id !== id)))
  }

  const pickColourForRow = async (id: string) => {
    if (!eyeDropperSupported()) {
      toastWarn('Eyedropper needs Chrome or Edge')
      return
    }
    const picked = await pickColourWithEyeDropper()
    if (!picked) return
    updateColourRow(id, { hex: picked.hex, name: picked.name })
    toastOk(`${picked.name} · ${picked.hex}`)
  }

  const createSizesBulk = async () => {
    if (!selectedSizes.length) {
      toastFail('Select at least one size.')
      return
    }
    if (!readyColours.length) {
      toastFail('Add at least one named colour.')
      return
    }
    const inherited = resolveSellingPrices(productMainPrice, productSalePrice)
    const price = inherited.sellingPrice
    const stock = Number(bulk.stock || '0')
    const compareAt = inherited.compareAt ?? null
    if (!price) {
      toastFail('Set Main / Sale on the product first.')
      return
    }
    if (Number.isNaN(stock) || stock < 0) {
      toastFail('Enter a valid quantity.')
      return
    }
    if (compareAt != null && (Number.isNaN(compareAt) || compareAt < 0)) {
      toastFail('Compare-at must be a valid price.')
      return
    }
    if (!generatePlan.fresh) {
      toastFail('Those size × colour combos already exist.')
      return
    }

    setBulkBusy(true)
    let created = 0
    try {
      for (const row of generatePlan.rows) {
        const colorName = row.colour.name.trim() || 'Default'
        const colorHex = normalizeHex(row.colour.hex) ?? DEFAULT_COLOUR_HEX
        const payload = {
          productId,
          price,
          stock,
          size: row.size,
          color: colorName,
          colorName,
          colorHex,
          ...(row.colour.image.trim() ? { image: row.colour.image.trim() } : {}),
          ...(compareAt != null ? { compareAtPrice: compareAt } : {}),
        }
        try {
          const saved = await createVariant.mutateAsync(payload)
          if (!verifyVariantResponse(saved, { price, stock, size: row.size })) continue
          const id =
            saved && typeof saved === 'object' && 'id' in saved ? String((saved as { id: string }).id) : ''
          if (!id || !(await verifyVariantCreated(productId, id, { price, stock, size: row.size }))) continue
          created += 1
        } catch (err) {
          toastFail(err instanceof Error ? err.message : `Could not add ${row.size} / ${colorName}.`)
        }
      }
      if (created > 0) {
        toastApiSaved(`${created} variant${created === 1 ? '' : 's'} added`)
        setSelectedSizes([])
      }
    } finally {
      setBulkBusy(false)
    }
  }

  const saveAllDirty = async () => {
    const targets = variants.filter((v) => v.id && dirtyIds.has(v.id))
    if (!targets.length) return
    setBulkAllBusy('save')
    let saved = 0
    let failed = 0
    try {
      for (const v of targets) {
        if (!v.id) continue
        const d = draftFor(v)
        const priced = rowPrices(d, productMainPrice, productSalePrice)
        const price = Number(priced.sale)
        const stock = Number(d.stock)
        if (Number.isNaN(price) || price < 0 || Number.isNaN(stock) || stock < 0) {
          failed += 1
          continue
        }
        const stockChanged = stock !== serverStock(v)
        const compareAt = priced.main.trim() && Number(priced.main) > price ? Number(priced.main) : null
        try {
          const result = await updateVariant.mutateAsync({
            productId,
            variantId: v.id,
            size: d.size.trim(),
            color: d.color.trim() || d.colorName.trim(),
            colorName: d.colorName.trim(),
            colorHex: d.colorHex.trim(),
            image: d.image.trim(),
            sku: d.sku.trim(),
            barcode: d.barcode.trim(),
            price,
            compareAtPrice: compareAt,
            stock,
            ...(stockChanged
              ? {
                  stockReason: d.stockReason.trim() || 'Admin manual update',
                  ...(d.stockNote.trim() ? { stockNote: d.stockNote.trim() } : {}),
                }
              : {}),
          })
          if (!verifyVariantResponse(result, { price, stock, size: d.size.trim() })) {
            failed += 1
            continue
          }
          if (!(await verifyVariantPersisted(productId, v.id, { price, stock, size: d.size.trim() }))) {
            failed += 1
            continue
          }
          saved += 1
          syncDraftFromServer(v.id, {
            ...v,
            size: d.size.trim(),
            colorName: d.colorName.trim(),
            colorHex: d.colorHex.trim(),
            image: d.image.trim(),
            sku: d.sku.trim(),
            barcode: d.barcode.trim(),
            price,
            compareAtPrice: d.compareAtPrice.trim() ? Number(d.compareAtPrice) : null,
            stock,
            stockQuantity: stock,
          })
        } catch {
          failed += 1
        }
      }
      if (saved && failed) toastFail(`Saved ${saved}, ${failed} failed`)
      else if (saved) toastApiSaved(`${saved} variant${saved === 1 ? '' : 's'} saved`)
      else toastFail('Could not save unsaved variants.')
    } finally {
      setBulkAllBusy(null)
    }
  }

  const saveAllRef = useRef(saveAllDirty)
  useEffect(() => {
    saveAllRef.current = saveAllDirty
  })
  useEffect(() => {
    onUnsavedChange?.(dirtyIds.size, () => saveAllRef.current())
  }, [dirtyIds.size, onUnsavedChange])

  const applyStockToAll = async () => {
    const stock = Number(bulk.stock)
    if (Number.isNaN(stock) || stock < 0) {
      toastFail('Enter a valid quantity.')
      return
    }
    if (!variants.length) return
    const okStock = await confirm({
      title: `Set available quantity to ${stock} for all variants?`,
      subtitle: 'Every active variant on this product is overwritten with that quantity.',
      confirmLabel: 'Apply to all',
      danger: true,
    })
    if (!okStock) return

    setBulkBusy(true)
    let saved = 0
    try {
      for (const v of variants) {
        if (!v.id || !(v.isActive ?? true)) continue
        const d = draftFor(v)
        const price = Number(d.price || v.price || 0)
        setField(v.id, 'stock', String(stock))
        try {
          const result = await updateVariant.mutateAsync({
            productId,
            variantId: v.id,
            stock,
            stockReason: 'Admin manual update',
            price,
            size: d.size.trim(),
            color: d.color.trim(),
            colorName: d.colorName.trim(),
            colorHex: d.colorHex.trim(),
            sku: d.sku.trim(),
            image: d.image.trim(),
          })
          if (!verifyVariantResponse(result, { price, stock, size: d.size.trim() })) continue
          if (!(await verifyVariantPersisted(productId, v.id, { price, stock, size: d.size.trim() }))) continue
          saved += 1
          syncDraftFromServer(v.id, { ...v, stock, stockQuantity: stock })
        } catch (err) {
          toastFail(err instanceof Error ? err.message : 'Quantity update failed.')
        }
      }
      if (saved > 0) toastApiSaved(`Quantity updated on ${saved} variant${saved === 1 ? '' : 's'}`)
    } finally {
      setBulkBusy(false)
    }
  }

  const applyPriceToAll = async () => {
    const inherited = resolveSellingPrices(productMainPrice, productSalePrice)
    const price = inherited.sellingPrice
    const compareAt = inherited.compareAt ?? null
    if (!price) {
      toastFail('Set Main / Sale on the product first.')
      return
    }
    if (!variants.length) return
    const okPrice = await confirm({
      title: `Set every variant to the product price (৳${price})?`,
      subtitle: 'Per-variant prices on this product are replaced by the product price.',
      confirmLabel: 'Apply price to all',
      danger: true,
    })
    if (!okPrice) return

    setBulkBusy(true)
    let saved = 0
    try {
      for (const v of variants) {
        if (!v.id || !(v.isActive ?? true)) continue
        const d = draftFor(v)
        const stock = Number(d.stock || serverStock(v))
        setField(v.id, 'price', String(price))
        if (compareAt) setField(v.id, 'compareAtPrice', String(compareAt))
        try {
          const result = await updateVariant.mutateAsync({
            productId,
            variantId: v.id,
            price,
            compareAtPrice: compareAt,
            stock,
            size: d.size.trim(),
            color: d.color.trim(),
            colorName: d.colorName.trim(),
            colorHex: d.colorHex.trim(),
            sku: d.sku.trim(),
            image: d.image.trim(),
          })
          if (!verifyVariantResponse(result, { price, stock, size: d.size.trim() })) continue
          if (!(await verifyVariantPersisted(productId, v.id, { price, stock, size: d.size.trim() }))) continue
          saved += 1
          syncDraftFromServer(v.id, { ...v, price, compareAtPrice: compareAt })
        } catch (err) {
          toastFail(err instanceof Error ? err.message : 'Price update failed.')
        }
      }
      if (saved > 0) toastApiSaved(`Price updated on ${saved} variant${saved === 1 ? '' : 's'}`)
    } finally {
      setBulkBusy(false)
    }
  }

  const saveRow = async (v: Variant) => {
    if (!v.id) return
    const d = draftFor(v)
    const priced = rowPrices(d, productMainPrice, productSalePrice)
    const price = Number(priced.sale)
    const stock = Number(d.stock)
    if (Number.isNaN(price) || price < 0) { toastFail('Enter a valid price.'); return }
    if (Number.isNaN(stock) || stock < 0) { toastFail('Enter a valid quantity.'); return }
    const stockChanged = stock !== serverStock(v)
    const compareAt = priced.main.trim() && Number(priced.main) > price ? Number(priced.main) : null
    const payload = {
      productId,
      variantId: v.id,
      size: d.size.trim(),
      color: d.color.trim() || d.colorName.trim(),
      colorName: d.colorName.trim(),
      colorHex: d.colorHex.trim(),
      image: d.image.trim(),
      sku: d.sku.trim(),
      barcode: d.barcode.trim(),
      price,
      compareAtPrice: compareAt,
      stock,
      ...(stockChanged
        ? {
            stockReason: d.stockReason.trim() || 'Admin manual update',
            ...(d.stockNote.trim() ? { stockNote: d.stockNote.trim() } : {}),
          }
        : {}),
    }
    const ok = await confirmVariantSaved(
      productId,
      v.id,
      { price, stock, size: d.size.trim() },
      () => updateVariant.mutateAsync(payload),
    )
    if (ok) {
      syncDraftFromServer(v.id, {
        ...v,
        size: d.size.trim(),
        color: d.color.trim() || d.colorName.trim(),
        colorName: d.colorName.trim(),
        colorHex: d.colorHex.trim(),
        image: d.image.trim(),
        sku: d.sku.trim(),
        barcode: d.barcode.trim(),
        price,
        compareAtPrice: compareAt,
        stock,
        stockQuantity: stock,
      })
      if (historyFor === v.id) void openHistory(v.id)
    }
  }

  const applyImageToColour = async (source: Variant) => {
    if (!source.id) return
    const d = draftFor(source)
    const hex = d.colorHex.trim().toLowerCase()
    const image = d.image.trim()
    if (!hex) {
      toastFail('Set a colour first.')
      return
    }
    if (!image) {
      toastFail('Choose an image first.')
      return
    }

    const siblings = variants.filter((row) => {
      if (!row.id) return false
      const rowHex = (drafts[row.id]?.colorHex ?? row.colorHex ?? '').trim().toLowerCase()
      return rowHex === hex
    })

    let saved = 0
    for (const row of siblings) {
      if (!row.id) continue
      setField(row.id, 'image', image)
      const price = Number(draftFor(row).price || row.price || 0)
      const stock = Number(draftFor(row).stock || serverStock(row))
      const ok = await confirmVariantSaved(
        productId,
        row.id,
        { price, stock, size: (draftFor(row).size || row.size || '').trim() },
        () =>
          updateVariant.mutateAsync({
            productId,
            variantId: row.id!,
            image,
            size: (draftFor(row).size || row.size || '').trim(),
            color: (draftFor(row).color || row.color || '').trim(),
            colorName: (draftFor(row).colorName || row.colorName || '').trim(),
            colorHex: (draftFor(row).colorHex || row.colorHex || '').trim(),
            sku: (draftFor(row).sku || row.sku || '').trim(),
            price,
            stock,
          }),
      )
      if (ok) {
        saved += 1
        syncDraftFromServer(row.id, { ...row, image })
      }
    }

    if (saved > 0) toastOk(`Image applied to ${saved} variant${saved === 1 ? '' : 's'}`)
  }

  /**
   * Applies one value across every variant at once. Editing 50 rows by hand was
   * the only way to reprice a size/colour matrix.
   */
  const applyToAllVariants = async (
    label: string,
    valueFor: (row: Variant, index: number) => Partial<{ price: number; sku: string }>,
  ) => {
    const targets = variants.filter((row) => row.id)
    if (targets.length === 0) {
      toastFail('No variants to update yet.')
      return
    }

    let saved = 0
    let failed = 0
    for (const [index, row] of targets.entries()) {
      if (!row.id) continue
      const d = draftFor(row)
      const override = valueFor(row, index)
      const price = override.price ?? Number(d.price || row.price || 0)
      const sku = (override.sku ?? d.sku ?? row.sku ?? '').trim()
      const stock = Number(d.stock || serverStock(row))

      const ok = await confirmVariantSaved(
        productId,
        row.id,
        { price, stock, size: (d.size || row.size || '').trim() },
        () =>
          updateVariant.mutateAsync({
            productId,
            variantId: row.id!,
            size: (d.size || row.size || '').trim(),
            color: (d.color || row.color || '').trim(),
            colorName: (d.colorName || row.colorName || '').trim(),
            colorHex: (d.colorHex || row.colorHex || '').trim(),
            image: (d.image || row.image || '').trim(),
            sku,
            price,
            stock,
          }),
      )
      if (ok) {
        saved += 1
        if (override.price !== undefined) setField(row.id, 'price', String(price))
        if (override.sku !== undefined) setField(row.id, 'sku', sku)
        syncDraftFromServer(row.id, { ...row, price, sku })
      } else {
        failed += 1
      }
    }

    // Each row is its own request, so a partial result is real — report it.
    if (saved && failed) toastFail(`${label}: ${saved} updated, ${failed} failed`)
    else if (saved) toastOk(`${label} — ${saved} variant${saved === 1 ? '' : 's'} updated`)
  }

  const handleAutoSku = async () => {
    const prefix = (skuPrefix.trim() || 'SKU').toUpperCase().replace(/[^A-Z0-9]+/g, '')
    if (!prefix) {
      toastFail('Enter an SKU prefix.')
      return
    }
    const seen = new Set<string>()
    setBulkAllBusy('sku')
    try {
      await applyToAllVariants('SKUs generated', (row, index) => {
        const d = draftFor(row)
        const part = (value: string) => value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '')
        const size = part(d.size || row.size || '')
        const colour = part(d.colorName || row.colorName || d.color || row.color || '')
        let sku = [prefix, size, colour].filter(Boolean).join('-')
        if (sku === prefix) sku = `${prefix}-${index + 1}`
        // A duplicate SKU would be rejected by the API — disambiguate here.
        let candidate = sku
        let n = 2
        while (seen.has(candidate)) candidate = `${sku}-${n++}`
        seen.add(candidate)
        return { sku: candidate }
      })
    } finally {
      setBulkAllBusy(null)
    }
  }

  const toggleActive = async (v: Variant) => {
    if (!v.id) return
    const next = !(v.isActive ?? true)
    const ok = await confirmVariantSaved(
      productId,
      v.id,
      { isActive: next },
      () => updateVariant.mutateAsync({ productId, variantId: v.id!, isActive: next }),
    )
    if (ok) syncDraftFromServer(v.id, { ...v, isActive: next })
  }

  const archiveRow = async (v: Variant) => {
    if (!v.id) return
    const okArchive = await confirm({
      title: `Archive ${displaySizeLabel(v.size) || '—'} / ${v.colorName ?? v.color ?? '—'}?`,
      subtitle: 'The variant stops selling but stays on past orders and can be restored.',
      confirmLabel: 'Archive variant',
      danger: true,
    })
    if (!okArchive) return
    const ok = await confirmVariantArchived(
      productId,
      v.id,
      () => archiveVariant.mutateAsync({ productId, variantId: v.id! }),
    )
    if (ok) syncDraftFromServer(v.id, { ...v, isActive: false })
  }

  const deleteRow = async (v: Variant) => {
    if (!v.id) return
    const label = `${displaySizeLabel(v.size) || '—'} / ${v.colorName ?? v.color ?? '—'}`
    const okDelete = await confirm({
      title: `Remove ${label} for good?`,
      subtitle:
        'Use this for a size added by mistake. A size that has already sold cannot be removed — archive it instead.',
      confirmLabel: 'Remove variant',
      danger: true,
    })
    if (!okDelete) return
    await confirmVariantDeleted(
      productId,
      v.id,
      label,
      () => deleteVariant.mutateAsync({ productId, variantId: v.id! }),
    )
  }

  const submitAdd = async () => {
    const price = Number(addDraft.price)
    const stock = Number(addDraft.stock || '0')
    if (!addDraft.price.trim() || Number.isNaN(price) || price < 0) { toastFail('Enter a valid price.'); return }
    if (Number.isNaN(stock) || stock < 0) { toastFail('Enter a valid quantity.'); return }
    const payload = {
      productId,
      price,
      stock,
      ...(addDraft.size.trim() ? { size: addDraft.size.trim() } : {}),
      ...(addDraft.color.trim() ? { color: addDraft.color.trim() } : {}),
      ...(addDraft.colorName.trim() ? { colorName: addDraft.colorName.trim() } : {}),
      ...(addDraft.colorHex.trim() ? { colorHex: addDraft.colorHex.trim() } : {}),
      ...(addDraft.image.trim() ? { image: addDraft.image.trim() } : {}),
      ...(addDraft.sku.trim() ? { sku: addDraft.sku.trim() } : {}),
      ...(addDraft.barcode.trim() ? { barcode: addDraft.barcode.trim() } : {}),
      ...(addDraft.compareAtPrice.trim() ? { compareAtPrice: Number(addDraft.compareAtPrice) } : {}),
    }
    const id = await confirmVariantCreated(
      productId,
      { price, stock, ...(addDraft.size.trim() ? { size: addDraft.size.trim() } : {}) },
      () => createVariant.mutateAsync(payload),
    )
    if (id) {
      setAddDraft(EMPTY_DRAFT)
      setShowManual(false)
    }
  }

  /**
   * Seed the manual add form from the variants already on the product so the
   * admin only has to confirm — SKU/barcode stay blank because the API issues
   * the canonical codes on create.
   */
  const nextVariantDraft = (): RowDraft => {
    const last = variants.length ? variants[variants.length - 1] : null
    const base = last ? draftFor(last) : null
    const usedSizes = variants.map((v) => (v.id && drafts[v.id]?.size) || displaySizeLabel(v.size) || '')
    const known = new Set(usedSizes.map((s) => s.trim().toLowerCase()).filter(Boolean))
    const numeric = usedSizes.map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0)

    let size = ''
    if (numeric.length === usedSizes.filter(Boolean).length && numeric.length > 0) {
      size = String(Math.max(...numeric) + 1)
    } else {
      size = sizeChips.find((chip) => !known.has(chip.trim().toLowerCase())) ?? ''
    }

    return {
      ...EMPTY_DRAFT,
      size,
      color: base?.color ?? '',
      colorName: base?.colorName || EMPTY_DRAFT.colorName,
      colorHex: base?.colorHex || EMPTY_DRAFT.colorHex,
      image: base?.image ?? '',
      price: base?.price || productSalePrice.trim() || productMainPrice.trim(),
      compareAtPrice: base?.compareAtPrice || productMainPrice.trim(),
      stock: base?.stock || EMPTY_DRAFT.stock,
    }
  }

  const rowBusy = (id?: string) => id != null && busyId === id

  // Shopify's variant card: an Options box (each option collapsed to its value
  // pills, click to edit), then a toolbar, the variant table and a total line.
  const optionSizes = (() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const v of variants) {
      const s = (draftFor(v).size || v.size || '').trim()
      if (s && !seen.has(s)) {
        seen.add(s)
        out.push(s)
      }
    }
    const order = (s: string) => {
      const i = sizeChips.indexOf(s)
      return i === -1 ? Number.MAX_SAFE_INTEGER : i
    }
    out.sort((a, b) => order(a) - order(b))
    return out.length ? out : selectedSizes
  })()
  const optionColours = colorRows.filter((c) => c.name.trim() || c.hex.trim())
  const showGenerate = variants.length === 0 || optionEdit !== null || generatePlan.fresh > 0

  const printStickers = () =>
    printVariantStickers(
      variants.map((v) => {
        const d = draftFor(v)
        return {
          name:
            [productName?.trim(), d.colorName.trim() || d.color.trim()].filter(Boolean).join(' · ') || 'SPLARO',
          size: displaySizeLabel(d.size.trim() || v.size) || '',
          sku: d.sku.trim() || v.sku || '',
          barcode: d.barcode.trim() || v.barcode || '',
        }
      }),
    )

  return (
    <div className="dc-vx">
      {/* ── Options ───────────────────────────────────────────── */}
      <div className="dc-vx-options">
        {optionEdit === 'size' ? (
          <div className="dc-vx-option dc-vx-option--edit">
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <div className="dc-vx-option__body">
              <span className="dc-vx-label">Option name</span>
              <div className="dc-vx-static-field">Size</div>
              <span className="dc-vx-label">Size chart</span>
              <div className="dc-vx-pills">
                {(
                  [
                    { key: 'pants', label: 'Pants (28–40)' },
                    { key: 'men', label: 'Men tops (S–3XL)' },
                    { key: 'women', label: 'Women (XS–XXL)' },
                    { key: 'footwear', label: 'Footwear (36–47)' },
                    { key: 'kids', label: 'Kids' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className="dc-vx-tab"
                    aria-pressed={currentDept === p.key}
                    onClick={() => setActivePreset(p.key)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <span className="dc-vx-label dc-vx-label--row">
                Option values
                <span className="dc-vx-label__tools">
                  <button type="button" className="dc-vx-link" onClick={() => setSelectedSizes([...sizeChips])}>
                    Select all
                  </button>
                  <button
                    type="button"
                    className="dc-vx-link"
                    onClick={() => setSelectedSizes([])}
                    disabled={!selectedSizes.length}
                  >
                    Clear
                  </button>
                </span>
              </span>
              <div className="dc-vx-pills">
                {sizeChips.map((size) => {
                  const taken =
                    readyColours.length > 0 &&
                    readyColours.every((c) => existingKeys.has(existingSizeKey(size, normalizeHex(c.hex) ?? c.hex)))
                  return (
                    <SizeChip
                      key={size}
                      label={size}
                      on={selectedSizes.includes(size)}
                      taken={taken}
                      disabled={bulkBusy}
                      onClick={() => toggleSizeChip(size)}
                    />
                  )
                })}
              </div>
              <div className="dc-vx-add-value">
                <DcInput
                  placeholder="Add another value"
                  value={customSize}
                  onChange={(e) => setCustomSize(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addCustomSize()
                    }
                  }}
                />
                <button type="button" className="dc-btn" onClick={addCustomSize} disabled={!customSize.trim()}>
                  Add
                </button>
              </div>
              <div className="dc-vx-option__foot">
                <span />
                <button type="button" className="dc-btn dc-btn--primary" onClick={() => setOptionEdit(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="dc-vx-option" onClick={() => setOptionEdit('size')}>
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <span className="dc-vx-option__body">
              <span className="dc-vx-option__name">Size</span>
              <span className="dc-vx-pills">
                {optionSizes.length ? (
                  optionSizes.map((s) => (
                    <span key={s} className="dc-vx-pill">
                      {displaySizeLabel(s) || s}
                    </span>
                  ))
                ) : (
                  <span className="dc-vx-muted">No sizes yet — click to add</span>
                )}
              </span>
            </span>
          </button>
        )}

        {optionEdit === 'colour' ? (
          <div className="dc-vx-option dc-vx-option--edit">
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <div className="dc-vx-option__body">
              <span className="dc-vx-label">Option name</span>
              <div className="dc-vx-static-field">Colour</div>
              <span className="dc-vx-label">Option values</span>
              <div className="dc-vx-colours">
                {colorRows.map((row) => (
                  <div key={row.id} className="dc-vx-colour">
                    <label className="dc-vx-colour__swatch" title="Pick colour" style={{ background: swatchCss(row.hex) }}>
                      <input
                        type="color"
                        value={colourInputValue(row.hex)}
                        aria-label={`Pick colour for ${row.name.trim() || 'this colour'}`}
                        onChange={(e) => {
                          const hex = normalizeHex(e.target.value) ?? e.target.value
                          updateColourRow(row.id, {
                            hex,
                            name:
                              !row.name.trim() || row.name === nearestColourName(row.hex)
                                ? nearestColourName(e.target.value)
                                : row.name,
                          })
                        }}
                      />
                    </label>
                    <DcInput
                      placeholder="Colour name"
                      value={row.name}
                      aria-label="Colour name"
                      onChange={(e) => updateColourRow(row.id, { name: e.target.value })}
                    />
                    <DcInput
                      placeholder={DEFAULT_COLOUR_HEX}
                      value={row.hex}
                      aria-label="Colour code"
                      aria-invalid={Boolean(row.hex) && !isValidHex(row.hex) ? true : undefined}
                      onChange={(e) => {
                        const typed = sanitizeHexTyping(e.target.value)
                        const n = normalizeHex(typed)
                        updateColourRow(row.id, {
                          hex: n ?? typed,
                          ...(n && (!row.name.trim() || row.name === nearestColourName(row.hex))
                            ? { name: nearestColourName(n) }
                            : {}),
                        })
                      }}
                      style={row.hex && !isValidHex(row.hex) ? { borderColor: 'var(--bad)', color: 'var(--bad)' } : undefined}
                    />
                    <select
                      className="dc-vx-select"
                      aria-label="Colour photo"
                      value={row.image}
                      onChange={(e) => updateColourRow(row.id, { image: e.target.value })}
                    >
                      <option value="">No photo</option>
                      {productImages.filter(Boolean).map((url, idx) => (
                        <option key={url} value={url}>
                          Photo {idx + 1}
                        </option>
                      ))}
                    </select>
                    <span className="dc-vx-colour__tools">
                      <button
                        type="button"
                        className="dc-vx-icon-btn"
                        title="Pick a colour from the photo"
                        aria-label="Pick a colour from the photo"
                        onClick={() => void pickColourForRow(row.id)}
                      >
                        <DcIcon name="icon-pipette" size={14} />
                      </button>
                      <button
                        type="button"
                        className="dc-vx-icon-btn"
                        title="Remove colour"
                        aria-label={`Remove ${row.name.trim() || 'colour'}`}
                        onClick={() => removeColourRow(row.id)}
                        disabled={colorRows.length <= 1}
                      >
                        <DcIcon name="icon-trash-2" size={14} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
              <div className="dc-vx-option__foot">
                <button type="button" className="dc-btn" onClick={addColourRow}>
                  <DcIcon name="icon-plus" size={13} />
                  Add colour
                </button>
                <button type="button" className="dc-btn dc-btn--primary" onClick={() => setOptionEdit(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="dc-vx-option" onClick={() => setOptionEdit('colour')}>
            <span className="dc-vx-option__grip" aria-hidden>
              <DcIcon name="icon-grip-vertical" size={14} />
            </span>
            <span className="dc-vx-option__body">
              <span className="dc-vx-option__name">Colour</span>
              <span className="dc-vx-pills">
                {optionColours.length ? (
                  optionColours.map((c) => (
                    <span key={c.id} className="dc-vx-pill">
                      <span className="dc-vx-dot" style={{ background: swatchCss(c.hex) }} aria-hidden />
                      {c.name.trim() || c.hex}
                    </span>
                  ))
                ) : (
                  <span className="dc-vx-muted">No colours yet — click to add</span>
                )}
              </span>
            </span>
          </button>
        )}

        {showGenerate ? (
          <div className="dc-vx-generate">
            <label className="dc-vx-generate__stock">
              <span>Stock each</span>
              <DcInput
                inputMode="numeric"
                value={bulk.stock}
                onChange={(e) => setBulk((p) => ({ ...p, stock: e.target.value.replace(/[^\d]/g, '') }))}
              />
            </label>
            <span className="dc-vx-generate__plan">
              {selectedSizes.length} size{selectedSizes.length === 1 ? '' : 's'} × {readyColours.length} colour
              {readyColours.length === 1 ? '' : 's'} → {generatePlan.fresh} new
              {generatePlan.skip ? ` · ${generatePlan.skip} already exist` : ''}
            </span>
            <button
              type="button"
              className="dc-btn dc-btn--primary"
              disabled={bulkBusy || !generatePlan.fresh}
              onClick={() => void createSizesBulk()}
            >
              {bulkBusy
                ? 'Creating…'
                : generatePlan.fresh
                  ? `Create ${generatePlan.fresh} variant${generatePlan.fresh === 1 ? '' : 's'}`
                  : 'Create variants'}
            </button>
          </div>
        ) : null}
      </div>

      {hasLetterSizes && (currentDept === 'pants' || detectedDept === 'pants') ? (
        <div className="dc-vx-banner" role="status">
          <DcIcon name="icon-alert-circle" size={15} />
          <span>This pants product has letter sizes (S · M · L · XL). Switch them to waist sizes?</span>
          <button type="button" className="dc-btn" onClick={applyPantsQuickMap}>
            Map S·M·L·XL → 30·32·34·36
          </button>
        </div>
      ) : null}

      {/* ── Variant table ─────────────────────────────────────── */}
      <div className="dc-vx-table">
        <div className="dc-vx-toolbar">
          <span className="dc-vx-toolbar__count">
            {variants.length} variant{variants.length === 1 ? '' : 's'}
            {dirtyIds.size ? <em> · {dirtyIds.size} unsaved</em> : null}
          </span>
          {dirtyIds.size ? (
            <button
              type="button"
              className="dc-btn dc-btn--primary"
              disabled={bulkAllBusy === 'save'}
              onClick={() => void saveAllDirty()}
            >
              {bulkAllBusy === 'save' ? 'Saving…' : `Save ${dirtyIds.size}`}
            </button>
          ) : null}
          <button
            type="button"
            className="dc-vx-icon-btn"
            aria-pressed={searchOpen}
            title="Search and filter"
            aria-label="Search and filter variants"
            onClick={() => setSearchOpen((v) => !v)}
          >
            <DcIcon name="icon-search" size={15} />
            <DcIcon name="icon-sliders-horizontal" size={15} />
          </button>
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
                <button
                  type="button"
                  role="menuitem"
                  disabled={bulkBusy || !variants.length || !productSelling}
                  onClick={() => {
                    setMoreOpen(false)
                    void applyPriceToAll()
                  }}
                >
                  Apply product price to all
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={bulkBusy || !variants.length}
                  onClick={() => {
                    setMoreOpen(false)
                    void applyStockToAll()
                  }}
                >
                  Apply stock each ({bulk.stock || 0}) to all
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!variants.length}
                  onClick={() => {
                    setMoreOpen(false)
                    setSkuOpen(true)
                  }}
                >
                  Edit SKUs
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!variants.length}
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

        {searchOpen ? (
          <div className="dc-vx-filters">
            <DcInput
              placeholder="Search size, colour or SKU"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            <div className="dc-vx-pills">
              {(['all', 'in', 'low', 'out'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="dc-vx-tab"
                  aria-pressed={stockFilter === key}
                  onClick={() => setStockFilter(key)}
                >
                  {key === 'all' ? 'All stock' : key === 'in' ? 'In stock' : key === 'low' ? 'Low' : 'Out of stock'}
                </button>
              ))}
              {colourOptions.length > 1 ? (
                <>
                  <span className="dc-vx-filters__sep" aria-hidden />
                  <button
                    type="button"
                    className="dc-vx-tab"
                    aria-pressed={colourFilter === 'all'}
                    onClick={() => setColourFilter('all')}
                  >
                    All colours
                  </button>
                  {colourOptions.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className="dc-vx-tab"
                      aria-pressed={colourFilter === c.hex}
                      onClick={() => setColourFilter(c.hex)}
                    >
                      <span className="dc-vx-dot" style={{ background: swatchCss(c.hex) }} aria-hidden />
                      {c.name}
                    </button>
                  ))}
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        {skuOpen ? (
          <div className="dc-vx-filters">
            <span className="dc-vx-label">SKU prefix — gives every variant PREFIX-SIZE-COLOUR</span>
            <div className="dc-vx-add-value">
              <DcInput value={skuPrefix} onChange={(e) => setSkuPrefix(e.target.value)} placeholder="SPL-SHIRT" />
              <button
                type="button"
                className="dc-btn dc-btn--primary"
                disabled={bulkAllBusy !== null || !skuPrefix.trim()}
                onClick={() => void handleAutoSku()}
              >
                {bulkAllBusy === 'sku' ? 'Creating…' : 'Create SKUs'}
              </button>
              <button type="button" className="dc-btn" onClick={() => setSkuOpen(false)}>
                Close
              </button>
            </div>
          </div>
        ) : null}

        {variants.length === 0 ? (
          <div className="dc-vx-empty">No variants yet. Add sizes and colours above, then create them.</div>
        ) : (
          <div className="dc-variant-matrix dc-vx-scroll">
            <table className="dc-vx-grid">
              <thead>
                <tr>
                  <th>Variant</th>
                  <th className="dc-vx-num">Price</th>
                  <th className="dc-vx-num">Main price</th>
                  <th className="dc-vx-num">Available</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {filteredVariants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="dc-vx-empty-row">
                      No variants match this filter.
                    </td>
                  </tr>
                ) : null}
                {groupedVariants.map((group) => {
                  const open = !collapsed[group.key]
                  const groupQty = group.rows.reduce((sum, row) => sum + Number(draftFor(row).stock || 0), 0)
                  return (
                    <Fragment key={group.key}>
                      <tr className="dc-vx-group">
                        <td colSpan={3}>
                          <button
                            type="button"
                            className="dc-vx-group__btn"
                            aria-expanded={open}
                            onClick={() => setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                          >
                            <span className="dc-vx-swatch" style={{ background: swatchCss(group.hex) }} aria-hidden />
                            <span className="dc-vx-group__text">
                              <span className="dc-vx-group__name">{group.name}</span>
                              <span className="dc-vx-group__sub">
                                {group.rows.length} variant{group.rows.length === 1 ? '' : 's'}
                                <DcIcon name={open ? 'icon-chevron-up' : 'icon-chevron-down'} size={13} />
                              </span>
                            </span>
                          </button>
                        </td>
                        <td className="dc-vx-num dc-vx-group__qty">{groupQty}</td>
                        <td />
                      </tr>
                      {open
                        ? group.rows.map((v, i) => {
                            const d = draftFor(v)
                            const priced = rowPrices(d, productMainPrice, productSalePrice)
                            const active = v.isActive ?? true
                            const busy = rowBusy(v.id)
                            const wasStock = serverStock(v)
                            const nowStock = Number(d.stock)
                            const stockChanged = nowStock !== wasStock
                            const stockDelta = nowStock - wasStock
                            const dirty = Boolean(v.id && dirtyIds.has(v.id))
                            const status = stockStatus(nowStock)
                            const onEnter = (e: { key: string; preventDefault: () => void }) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                void saveRow(v)
                              }
                            }
                            return (
                              <Fragment key={v.id ?? `${group.key}-${i}`}>
                                <tr
                                  className="dc-vx-row"
                                  data-dirty={dirty ? 'true' : 'false'}
                                  data-inactive={active ? undefined : 'true'}
                                  data-open={stockChanged || historyFor === v.id ? 'true' : undefined}
                                >
                                  <td>
                                    <div className="dc-vx-variant">
                                      {/* The thumbnail is the image picker, as in Shopify. */}
                                      <label className="dc-vx-thumb" title="Choose this variant's photo">
                                        {d.image ? (
                                          <Image
                                            src={resolveMediaUrl(d.image)}
                                            alt=""
                                            width={40}
                                            height={40}
                                            unoptimized
                                          />
                                        ) : (
                                          <DcIcon name="icon-image" size={16} />
                                        )}
                                        <select
                                          aria-label="Variant photo"
                                          value={d.image}
                                          onChange={(e) => v.id && setField(v.id, 'image', e.target.value)}
                                        >
                                          <option value="">No photo</option>
                                          {productImages.filter(Boolean).map((url, idx) => (
                                            <option key={url} value={url}>
                                              Photo {idx + 1}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                      <span className="dc-vx-variant__text">
                                        <span className="dc-vx-variant__line">
                                          <input
                                            className="dc-vx-size"
                                            value={d.size}
                                            placeholder="Size"
                                            aria-label="Size"
                                            title="Edit size"
                                            onChange={(e) =>
                                              v.id && setField(v.id, 'size', e.target.value.trim().toUpperCase())
                                            }
                                            onKeyDown={onEnter}
                                            list={`size-chips-list-${v.id}`}
                                          />
                                          <datalist id={`size-chips-list-${v.id}`}>
                                            {sizeChips.map((sz) => (
                                              <option key={sz} value={sz} />
                                            ))}
                                          </datalist>
                                          <button
                                            type="button"
                                            className="dc-vx-active"
                                            data-on={active ? 'true' : 'false'}
                                            disabled={busy}
                                            onClick={() => void toggleActive(v)}
                                            title={active ? 'Active — click to turn off' : 'Off — click to turn on'}
                                          >
                                            {active ? 'Active' : 'Off'}
                                          </button>
                                        </span>
                                        <span className="dc-vx-variant__sub">
                                          <span>{d.colorName || 'Default'}</span>
                                          {d.sku ? (
                                            <button type="button" className="dc-vx-code" title="Copy SKU" onClick={() => void copyText('SKU', d.sku)}>
                                              SKU {d.sku}
                                            </button>
                                          ) : null}
                                          {d.barcode ? (
                                            <button
                                              type="button"
                                              className="dc-vx-code"
                                              title="Copy barcode"
                                              onClick={() => void copyText('Barcode', d.barcode)}
                                            >
                                              Barcode {d.barcode}
                                            </button>
                                          ) : null}
                                        </span>
                                      </span>
                                    </div>
                                  </td>
                                  <td className="dc-vx-num">
                                    <span className="dc-vx-money">
                                      <span aria-hidden>৳</span>
                                      <input
                                        inputMode="decimal"
                                        aria-label="Price"
                                        value={d.price}
                                        placeholder={priced.sale || '0'}
                                        onChange={(e) => v.id && setField(v.id, 'price', e.target.value.replace(/[^\d.]/g, ''))}
                                        onKeyDown={onEnter}
                                      />
                                    </span>
                                  </td>
                                  <td className="dc-vx-num">
                                    <span className="dc-vx-money">
                                      <span aria-hidden>৳</span>
                                      <input
                                        inputMode="decimal"
                                        aria-label="Main price"
                                        value={d.compareAtPrice}
                                        placeholder={priced.main || '—'}
                                        onChange={(e) =>
                                          v.id && setField(v.id, 'compareAtPrice', e.target.value.replace(/[^\d.]/g, ''))
                                        }
                                        onKeyDown={onEnter}
                                      />
                                    </span>
                                    {priced.pct ? <span className="dc-vx-off">{priced.pct}% off</span> : null}
                                  </td>
                                  <td className="dc-vx-num">
                                    <span className="dc-vx-stock" data-tone={nowStock <= 0 ? 'out' : nowStock < 5 ? 'low' : undefined}>
                                      <button
                                        type="button"
                                        className="dc-vx-step"
                                        aria-label="One less"
                                        disabled={busy}
                                        onClick={() => v.id && setField(v.id, 'stock', String(Math.max(0, Number(d.stock || 0) - 1)))}
                                      >
                                        −
                                      </button>
                                      <input
                                        inputMode="numeric"
                                        aria-label="Available"
                                        value={d.stock}
                                        onChange={(e) => v.id && setField(v.id, 'stock', e.target.value.replace(/[^\d]/g, ''))}
                                        onKeyDown={onEnter}
                                      />
                                      <button
                                        type="button"
                                        className="dc-vx-step"
                                        aria-label="One more"
                                        disabled={busy}
                                        onClick={() => v.id && setField(v.id, 'stock', String(Number(d.stock || 0) + 1))}
                                      >
                                        +
                                      </button>
                                    </span>
                                    {nowStock < 5 ? <span className="dc-vx-stock-note">{status.label === 'Out' ? 'Out of stock' : 'Low stock'}</span> : null}
                                  </td>
                                  <td className="dc-vx-actions">
                                    <span className="dc-vx-actions__inner">
                                      {dirty || busy ? (
                                        <button
                                          type="button"
                                          className="dc-btn dc-btn--primary dc-vx-save"
                                          disabled={busy}
                                          onClick={() => void saveRow(v)}
                                        >
                                          {busy ? 'Saving…' : 'Save'}
                                        </button>
                                      ) : null}
                                      <span className="dc-vx-tools">
                                        {v.id ? (
                                          <button
                                            type="button"
                                            className="dc-vx-icon-btn"
                                            aria-pressed={historyFor === v.id}
                                            title={historyFor === v.id ? 'Hide stock history' : 'Stock history'}
                                            aria-label="Stock history"
                                            disabled={busy}
                                            onClick={() => void openHistory(v.id!)}
                                          >
                                            <DcIcon name="icon-history" size={14} />
                                          </button>
                                        ) : null}
                                        {d.image ? (
                                          <button
                                            type="button"
                                            className="dc-vx-icon-btn"
                                            title="Use this photo for every size in this colour"
                                            aria-label="Use this photo for the whole colour"
                                            disabled={busy}
                                            onClick={() => void applyImageToColour(v)}
                                          >
                                            <DcIcon name="icon-images" size={14} />
                                          </button>
                                        ) : null}
                                        <button
                                          type="button"
                                          className="dc-vx-icon-btn"
                                          title="Archive"
                                          aria-label="Archive variant"
                                          disabled={busy || !active}
                                          onClick={() => void archiveRow(v)}
                                        >
                                          <DcIcon name="icon-archive" size={14} />
                                        </button>
                                        <button
                                          type="button"
                                          className="dc-vx-icon-btn dc-vx-icon-btn--bad"
                                          title="Delete — only if it never sold"
                                          aria-label="Delete variant"
                                          disabled={busy}
                                          onClick={() => void deleteRow(v)}
                                        >
                                          <DcIcon name="icon-trash" size={14} />
                                        </button>
                                      </span>
                                    </span>
                                  </td>
                                </tr>
                                {stockChanged ? (
                                  <tr className="dc-vx-sub">
                                    <td colSpan={5}>
                                      <div className="dc-vx-reason">
                                        <span className="dc-vx-reason__delta">
                                          Stock {wasStock} → {nowStock} ({stockDelta > 0 ? '+' : ''}
                                          {stockDelta})
                                        </span>
                                        <select
                                          className="dc-vx-select"
                                          aria-label="Reason"
                                          value={d.stockReason}
                                          onChange={(e) => v.id && setField(v.id, 'stockReason', e.target.value)}
                                        >
                                          {STOCK_REASONS.map((r) => (
                                            <option key={r} value={r}>
                                              {r}
                                            </option>
                                          ))}
                                        </select>
                                        <DcInput
                                          placeholder="Note (optional)"
                                          value={d.stockNote}
                                          onChange={(e) => v.id && setField(v.id, 'stockNote', e.target.value)}
                                        />
                                      </div>
                                    </td>
                                  </tr>
                                ) : null}
                                {historyFor === v.id ? (
                                  <tr className="dc-vx-sub">
                                    <td colSpan={5}>
                                      {historyLoading ? (
                                        <span className="dc-vx-muted">Loading stock history…</span>
                                      ) : historyRows.length === 0 ? (
                                        <span className="dc-vx-muted">No movements yet — the first save starts the history.</span>
                                      ) : (
                                        <div className="dc-vx-history">
                                          {historyRows.map((row) => (
                                            <div key={row.id} className="dc-vx-history__row">
                                              <span className="dc-vx-muted">{formatLedgerWhen(row.createdAt)}</span>
                                              <span>{row.action}</span>
                                              <strong>
                                                {row.stockBefore} → {row.stockAfter} ({row.quantity > 0 ? '+' : ''}
                                                {row.quantity})
                                              </strong>
                                              {row.note ? <span className="dc-vx-muted">{row.note}</span> : null}
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                ) : null}
                              </Fragment>
                            )
                          })
                        : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {showManual ? (
          <div className="dc-vx-manual">
            <span className="dc-vx-option__name">Add one variant</span>
            <div className="dc-vx-manual__grid">
              <DcField label="Size">
                <DcInput value={addDraft.size} onChange={(e) => setAddDraft((p) => ({ ...p, size: e.target.value }))} />
              </DcField>
              <DcField label="Colour">
                <DcInput
                  value={addDraft.colorName}
                  onChange={(e) => setAddDraft((p) => ({ ...p, colorName: e.target.value, color: e.target.value }))}
                />
              </DcField>
              <DcField label="Price · ৳">
                <DcInput
                  inputMode="decimal"
                  value={addDraft.price}
                  onChange={(e) => setAddDraft((p) => ({ ...p, price: e.target.value.replace(/[^\d.]/g, '') }))}
                />
              </DcField>
              <DcField label="Main price · ৳">
                <DcInput
                  inputMode="decimal"
                  value={addDraft.compareAtPrice}
                  onChange={(e) => setAddDraft((p) => ({ ...p, compareAtPrice: e.target.value.replace(/[^\d.]/g, '') }))}
                />
              </DcField>
              <DcField label="Available">
                <DcInput
                  inputMode="numeric"
                  value={addDraft.stock}
                  onChange={(e) => setAddDraft((p) => ({ ...p, stock: e.target.value.replace(/[^\d]/g, '') }))}
                />
              </DcField>
              <DcField label="SKU">
                <DcInput value={addDraft.sku} placeholder="Auto" onChange={(e) => setAddDraft((p) => ({ ...p, sku: e.target.value }))} />
              </DcField>
              <DcField label="Barcode">
                <DcInput
                  value={addDraft.barcode}
                  placeholder="Auto"
                  onChange={(e) => setAddDraft((p) => ({ ...p, barcode: e.target.value }))}
                />
              </DcField>
            </div>
            <div className="dc-vx-option__foot">
              <button
                type="button"
                className="dc-btn"
                onClick={() => {
                  setShowManual(false)
                  setAddDraft(EMPTY_DRAFT)
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dc-btn dc-btn--primary"
                disabled={createVariant.isPending}
                onClick={() => void submitAdd()}
              >
                {createVariant.isPending ? 'Adding…' : 'Add variant'}
              </button>
            </div>
          </div>
        ) : null}

        <div className="dc-vx-total">
          <span>Total inventory: {totalAvailable} available</span>
          {!showManual ? (
            <button
              type="button"
              className="dc-vx-link"
              onClick={() => {
                setAddDraft(nextVariantDraft())
                setShowManual(true)
              }}
            >
              <DcIcon name="icon-plus" size={13} />
              Add one variant
            </button>
          ) : null}
        </div>
      </div>
      {confirmDialog}
    </div>
  )
}
