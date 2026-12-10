'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { DcModal } from '@/components/dc/DcModal'
import { DcErrorState, DcLoadingState } from '@/components/dc/blocks/DcStates'
import type { DcBlock } from '@/components/dc/blocks/types'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import {
  b2bApi,
  type CatalogDetail,
  type CatalogItem,
  type CatalogStatus,
  type PriceBreak,
  type ProductHit,
} from '@/lib/api/wholesale-b2b'
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value'
import { resolveMediaUrl } from '@/lib/media-url'

import {
  WsBadge,
  WsCard,
  WsEmpty,
  WsField,
  WsScreen,
  WsSearch,
  WsTabs,
  errorText,
  intOrNull,
  money,
  sentence,
  shortDate,
} from './WsUi'

const LOADING: DcBlock[] = [{ t: 'list', title: '', items: [] } as DcBlock]

const STATUS_TONE: Record<CatalogStatus, 'ok' | 'mute' | 'warn'> = {
  ACTIVE: 'ok',
  DRAFT: 'mute',
  ARCHIVED: 'warn',
}

function assignedText(companies: number, locations: number): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return `${plural(companies, 'company', 'companies')} · ${plural(locations, 'location', 'locations')}`
}

export function WholesaleCatalogsScreen() {
  const [openId, setOpenId] = useState<string | null>(null)
  if (openId) return <CatalogDetailView id={openId} onBack={() => setOpenId(null)} />
  return <CatalogList onOpen={setOpenId} />
}

type Filter = 'all' | CatalogStatus

function CatalogList({ onOpen }: { onOpen: (id: string) => void }) {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>('all')
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [percent, setPercent] = useState('')
  const [busy, setBusy] = useState(false)
  const list = useQuery({ queryKey: ['b2b', 'catalogs'], queryFn: b2bApi.catalogs, staleTime: 15_000 })
  const all = list.data?.catalogs ?? []
  const rows = filter === 'all' ? all : all.filter((c) => c.status === filter)
  const count = (s: CatalogStatus) => all.filter((c) => c.status === s).length

  const create = async () => {
    if (!title.trim()) {
      toastWarn('Give the catalog a title')
      return
    }
    setBusy(true)
    try {
      const created = await b2bApi.createCatalog({
        title: title.trim(),
        status: 'DRAFT',
        adjustmentPercent: Number(percent) || 0,
        allProducts: true,
      })
      toastOk('Catalog created as draft')
      setCreating(false)
      setTitle('')
      setPercent('')
      void qc.invalidateQueries({ queryKey: ['b2b'] })
      onOpen(created.id)
    } catch (error) {
      toastFail(errorText(error, 'Could not create the catalog'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <WsScreen
      screen="wholesale-catalogs"
      title="Catalogs"
      sources={[list]}
      onSync={() => void list.refetch()}
      actions={[{ label: 'Create catalog', icon: 'icon-plus', variant: 'primary', onClick: () => setCreating(true) }]}
    >
      <section className="ws-card">
        <div className="ws-toolbar">
          <WsTabs<Filter>
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: 'all', label: 'All', count: all.length },
              { id: 'ACTIVE', label: 'Active', count: count('ACTIVE') },
              { id: 'DRAFT', label: 'Draft', count: count('DRAFT') },
              { id: 'ARCHIVED', label: 'Archived', count: count('ARCHIVED') },
            ]}
          />
        </div>
        {list.isLoading ? (
          <DcLoadingState blocks={LOADING} />
        ) : list.isError ? (
          <DcErrorState error={errorText(list.error, 'Could not load catalogs')} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <WsEmpty
            title={all.length ? 'No catalogs in this view' : 'Create a wholesale catalog'}
            body="A catalog sets which products a company location can buy and at what price — a percentage off retail, fixed prices, volume breaks and quantity rules."
            action={
              <button type="button" className="ws-btn ws-btn--primary" onClick={() => setCreating(true)}>
                Create catalog
              </button>
            }
          />
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Catalog</th>
                  <th>Status</th>
                  <th>Price list</th>
                  <th>Products</th>
                  <th>Assigned to</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((catalog) => (
                  <tr
                    key={catalog.id}
                    className="is-link"
                    tabIndex={0}
                    onClick={() => onOpen(catalog.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onOpen(catalog.id)
                    }}
                  >
                    <td>
                      <span className="ws-cell-title">{catalog.title}</span>
                    </td>
                    <td>
                      <WsBadge tone={STATUS_TONE[catalog.status]}>{sentence(catalog.status)}</WsBadge>
                    </td>
                    <td>
                      {catalog.adjustmentPercent > 0 ? `${catalog.adjustmentPercent}% off retail` : 'Retail price'}
                      {catalog.itemCount > 0 ? <span className="ws-cell-sub">{catalog.itemCount} custom prices</span> : null}
                    </td>
                    <td>{catalog.allProducts ? 'All products' : `${catalog.itemCount} products`}</td>
                    <td>
                      {catalog.locations.length === 0
                        ? 'Not assigned'
                        : assignedText(new Set(catalog.locations.map((l) => l.companyId)).size, catalog.locations.length)}
                    </td>
                    <td>{shortDate(catalog.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DcModal
        open={creating}
        title="Create catalog"
        subtitle="Starts as a draft with every product. Add fixed prices and rules after."
        confirmLabel="Create catalog"
        busy={busy}
        busyLabel="Creating…"
        width="480px"
        onClose={() => setCreating(false)}
        onConfirm={() => void create()}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <WsField label="Title">
            <input
              className="ws-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Retailers Dhaka"
              autoFocus
            />
          </WsField>
          <WsField label="Price adjustment" hint="Percentage taken off retail for every product">
            <input
              className="ws-input"
              inputMode="decimal"
              value={percent}
              onChange={(e) => setPercent(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))}
              placeholder="0"
            />
          </WsField>
        </div>
      </DcModal>
    </WsScreen>
  )
}

// ── Detail ──────────────────────────────────────────────────────────────

function CatalogDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient()
  const { confirm, confirmDialog } = useDcConfirm()
  const detail = useQuery({ queryKey: ['b2b', 'catalog', id], queryFn: () => b2bApi.catalog(id) })
  const locations = useQuery({ queryKey: ['b2b', 'locations'], queryFn: b2bApi.locations, staleTime: 30_000 })
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState<CatalogStatus>('DRAFT')
  const [percent, setPercent] = useState('0')
  const [allProducts, setAllProducts] = useState(true)
  const [assigned, setAssigned] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<ItemTarget | null>(null)
  const catalog = detail.data

  useEffect(() => {
    if (!catalog) return
    setTitle(catalog.title)
    setStatus(catalog.status)
    setPercent(String(catalog.adjustmentPercent))
    setAllProducts(catalog.allProducts)
    setAssigned(catalog.locations.map((l) => l.id))
  }, [catalog])

  const dirty = useMemo(() => {
    if (!catalog) return false
    const before = [...catalog.locations.map((l) => l.id)].sort().join(',')
    return (
      title.trim() !== catalog.title ||
      status !== catalog.status ||
      Number(percent || 0) !== catalog.adjustmentPercent ||
      allProducts !== catalog.allProducts ||
      [...assigned].sort().join(',') !== before
    )
  }, [catalog, title, status, percent, allProducts, assigned])

  const refresh = () => void qc.invalidateQueries({ queryKey: ['b2b'] })

  const save = async () => {
    setBusy(true)
    try {
      await b2bApi.updateCatalog(id, {
        title: title.trim(),
        status,
        adjustmentPercent: Number(percent) || 0,
        allProducts,
        locationIds: assigned,
      })
      toastOk('Catalog saved')
      refresh()
    } catch (error) {
      toastFail(errorText(error, 'Could not save the catalog'))
    } finally {
      setBusy(false)
    }
  }

  const removeItem = async (item: CatalogItem) => {
    const ok = await confirm({
      title: `Remove ${item.productName} from this catalog?`,
      subtitle: catalog?.allProducts
        ? 'It goes back to the catalog percentage with no quantity rules.'
        : 'Buyers on this catalog will no longer see it.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    try {
      await b2bApi.removeItem(item.id)
      toastOk('Product removed')
      refresh()
    } catch (error) {
      toastFail(errorText(error, 'Could not remove the product'))
    }
  }

  if (!catalog) {
    return (
      <WsScreen screen="wholesale-catalogs" title="Catalog" sources={[detail]} onSync={() => void detail.refetch()} onBack={onBack}>
        {detail.isError ? (
          <DcErrorState error={errorText(detail.error, 'Could not load this catalog')} onRetry={() => void detail.refetch()} />
        ) : (
          <DcLoadingState blocks={LOADING} />
        )}
      </WsScreen>
    )
  }

  const pct = Number(percent) || 0
  const byCompany = new Map<string, { name: string; rows: Array<{ id: string; name: string }> }>()
  for (const loc of locations.data?.locations ?? []) {
    const entry = byCompany.get(loc.companyId) ?? { name: loc.companyName, rows: [] }
    entry.rows.push({ id: loc.id, name: loc.name })
    byCompany.set(loc.companyId, entry)
  }

  return (
    <WsScreen
      screen="wholesale-catalogs"
      title={catalog.title}
      sources={[detail]}
      onSync={() => void detail.refetch()}
      onBack={onBack}
      actions={[
        ...(dirty
          ? [{ label: busy ? 'Saving…' : 'Save', icon: 'icon-check', variant: 'primary' as const, onClick: () => void save() }]
          : []),
        {
          label: 'Delete catalog',
          icon: 'icon-trash-2',
          onClick: async () => {
            const ok = await confirm({
              title: `Delete ${catalog.title}?`,
              subtitle: 'Locations using it fall back to their other catalogs, or retail prices.',
              confirmLabel: 'Delete',
              danger: true,
            })
            if (!ok) return
            try {
              await b2bApi.deleteCatalog(id)
              toastOk('Catalog deleted')
              refresh()
              onBack()
            } catch (error) {
              toastFail(errorText(error, 'Could not delete the catalog'))
            }
          },
        },
      ]}
    >
      <div className="ws-layout">
        <div className="ws-stack">
          <WsCard title="Catalog">
            <div style={{ display: 'grid', gap: 12 }}>
              <WsField label="Title">
                <input className="ws-input" value={title} onChange={(e) => setTitle(e.target.value)} />
              </WsField>
              <WsField label="Price adjustment" hint="Decrease retail prices by this percentage. Fixed prices below win.">
                <input
                  className="ws-input"
                  inputMode="decimal"
                  value={percent}
                  onChange={(e) => setPercent(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))}
                />
              </WsField>
              <div className="ws-field">
                <span className="ws-field__label">Products</span>
                <div className="ws-choice">
                  {[
                    { on: true, title: 'All products', sub: 'Every published product at the catalog price' },
                    { on: false, title: 'Specific products', sub: 'Only the products listed below' },
                  ].map((choice) => (
                    <button
                      key={choice.title}
                      type="button"
                      className={allProducts === choice.on ? 'ws-choice__row is-on' : 'ws-choice__row'}
                      onClick={() => setAllProducts(choice.on)}
                    >
                      <span className="ws-choice__dot" aria-hidden />
                      <span>
                        <span className="ws-choice__title">{choice.title}</span>
                        <span className="ws-choice__sub">{choice.sub}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </WsCard>

          <WsCard
            title="Products and prices"
            flush
            actions={
              <button type="button" className="ws-btn" onClick={() => setPicking(true)}>
                Add products
              </button>
            }
          >
            {catalog.items.length === 0 ? (
              <p className="ws-muted" style={{ padding: '0 16px 16px', margin: 0 }}>
                {catalog.allProducts
                  ? `Every product sells at ${pct > 0 ? `${pct}% off retail` : 'retail'}. Add a product to fix its price, add volume pricing or set quantity rules.`
                  : 'No products yet. Buyers on this catalog will see nothing until you add some.'}
              </p>
            ) : (
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th className="is-num">Retail</th>
                      <th className="is-num">Wholesale</th>
                      <th>Quantity rules</th>
                      <th>Volume pricing</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {catalog.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <span className="ws-product">
                            {item.image ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img className="ws-thumb" src={resolveMediaUrl(item.image)} alt="" />
                            ) : (
                              <span className="ws-thumb" />
                            )}
                            <span style={{ minWidth: 0 }}>
                              <span className="ws-cell-title">{item.productName}</span>
                              <span className="ws-cell-sub">{item.variantName ?? 'All variants'}</span>
                            </span>
                          </span>
                        </td>
                        <td className="is-num">{money(item.retailPrice)}</td>
                        <td className="is-num">
                          {item.fixedPrice != null
                            ? money(item.fixedPrice)
                            : money(Math.round(item.retailPrice * (1 - pct / 100)))}
                          <span className="ws-cell-sub">{item.fixedPrice != null ? 'Fixed' : `${pct}% off`}</span>
                        </td>
                        <td>
                          Min {item.minQty}
                          {item.maxQty ? ` · max ${item.maxQty}` : ''}
                          {item.increment > 1 ? ` · ×${item.increment}` : ''}
                        </td>
                        <td>
                          {item.priceBreaks.length
                            ? item.priceBreaks.map((b) => `${b.minQty}+ ${money(b.price)}`).join(' · ')
                            : '—'}
                        </td>
                        <td>
                          <span className="ws-row-tools">
                            <button
                              type="button"
                              className="ws-btn ws-btn--plain"
                              onClick={() =>
                                setEditing({
                                  productId: item.productId,
                                  variantId: item.variantId,
                                  label: `${item.productName}${item.variantName ? ` · ${item.variantName}` : ''}`,
                                  retailPrice: item.retailPrice,
                                  item,
                                })
                              }
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="ws-btn ws-btn--plain ws-btn--danger"
                              onClick={() => void removeItem(item)}
                            >
                              Remove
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
        </div>

        <div className="ws-stack">
          <WsCard title="Status">
            <div className="ws-choice">
              {(['ACTIVE', 'DRAFT', 'ARCHIVED'] as CatalogStatus[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={status === value ? 'ws-choice__row is-on' : 'ws-choice__row'}
                  onClick={() => setStatus(value)}
                >
                  <span className="ws-choice__dot" aria-hidden />
                  <span>
                    <span className="ws-choice__title">{sentence(value)}</span>
                    <span className="ws-choice__sub">
                      {value === 'ACTIVE'
                        ? 'Prices apply to assigned locations'
                        : value === 'DRAFT'
                          ? 'Not used for pricing yet'
                          : 'Kept for reference, not used'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </WsCard>

          <WsCard title="Companies">
            {byCompany.size === 0 ? (
              <p className="ws-muted" style={{ margin: 0 }}>
                No companies yet. Add one under Wholesale → Companies.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {[...byCompany.entries()].map(([companyId, entry]) => (
                  <div key={companyId}>
                    <span className="ws-field__label">{entry.name}</span>
                    <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                      {entry.rows.map((loc) => (
                        <label key={loc.id} className="ws-check">
                          <input
                            type="checkbox"
                            checked={assigned.includes(loc.id)}
                            onChange={() =>
                              setAssigned((cur) =>
                                cur.includes(loc.id) ? cur.filter((x) => x !== loc.id) : [...cur, loc.id],
                              )
                            }
                          />
                          {loc.name}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </WsCard>
          {dirty ? (
            <button type="button" className="ws-btn ws-btn--primary" disabled={busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save catalog'}
            </button>
          ) : null}
        </div>
      </div>

      <ProductPicker
        open={picking}
        catalog={catalog}
        onClose={() => setPicking(false)}
        onPick={(target) => {
          setPicking(false)
          setEditing(target)
        }}
      />
      <ItemEditor
        catalogId={id}
        target={editing}
        percent={pct}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          refresh()
        }}
      />
      {confirmDialog}
    </WsScreen>
  )
}

interface ItemTarget {
  productId: string
  variantId: string | null
  label: string
  retailPrice: number
  item?: CatalogItem
}

function ProductPicker({
  open,
  catalog,
  onClose,
  onPick,
}: {
  open: boolean
  catalog: CatalogDetail
  onClose: () => void
  onPick: (target: ItemTarget) => void
}) {
  const [query, setQuery] = useState('')
  const debounced = useDebouncedValue(query.trim(), 300)
  const hits = useQuery({
    queryKey: ['b2b', 'product-search', debounced],
    queryFn: () => b2bApi.productSearch(debounced),
    enabled: open,
  })
  const has = (productId: string, variantId: string | null) =>
    catalog.items.some((i) => i.productId === productId && i.variantId === variantId)

  const pick = (product: ProductHit, variant: ProductHit['variants'][number] | null) =>
    onPick({
      productId: product.id,
      variantId: variant?.id ?? null,
      label: `${product.name}${variant ? ` · ${variant.label}` : ''}`,
      retailPrice: variant?.retailPrice ?? product.retailPrice,
    })

  return (
    <DcModal
      open={open}
      title="Add products"
      subtitle="Pick a product for all its variants, or one variant."
      confirmLabel="Done"
      width="640px"
      onClose={onClose}
      onConfirm={onClose}
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <WsSearch value={query} onChange={setQuery} placeholder="Search products by name, SKU or code" />
        <div className="ws-pick">
          {hits.isLoading ? (
            <p className="ws-muted" style={{ padding: 10, margin: 0 }}>
              Loading products…
            </p>
          ) : hits.isError ? (
            <p className="ws-error" style={{ padding: 10, margin: 0 }}>
              {errorText(hits.error, 'Could not load products')}
            </p>
          ) : (hits.data?.products ?? []).length === 0 ? (
            <p className="ws-muted" style={{ padding: 10, margin: 0 }}>
              No products match.
            </p>
          ) : (
            hits.data?.products.map((product) => (
              <div key={product.id}>
                <button
                  type="button"
                  className="ws-pick__item"
                  disabled={has(product.id, null)}
                  onClick={() => pick(product, null)}
                >
                  {product.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="ws-thumb" src={resolveMediaUrl(product.image)} alt="" />
                  ) : (
                    <span className="ws-thumb" />
                  )}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="ws-cell-title">{product.name}</span>
                    <span className="ws-cell-sub">
                      {money(product.retailPrice)} · {product.variants.length} variants
                      {product.isPublished ? '' : ' · not published'}
                    </span>
                  </span>
                  <WsBadge tone={has(product.id, null) ? 'ok' : 'mute'}>
                    {has(product.id, null) ? 'In catalog' : 'All variants'}
                  </WsBadge>
                </button>
                {product.variants.length > 1 ? (
                  <div className="ws-pick__variants">
                    {product.variants.map((variant) => (
                      <button
                        key={variant.id}
                        type="button"
                        className="ws-btn ws-btn--plain"
                        disabled={has(product.id, variant.id)}
                        onClick={() => pick(product, variant)}
                      >
                        {variant.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </DcModal>
  )
}

function ItemEditor({
  catalogId,
  target,
  percent,
  onClose,
  onSaved,
}: {
  catalogId: string
  target: ItemTarget | null
  percent: number
  onClose: () => void
  onSaved: () => void
}) {
  const [fixed, setFixed] = useState('')
  const [minQty, setMinQty] = useState('1')
  const [maxQty, setMaxQty] = useState('')
  const [increment, setIncrement] = useState('1')
  const [breaks, setBreaks] = useState<Array<{ minQty: string; price: string }>>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!target) return
    const item = target.item
    setFixed(item?.fixedPrice != null ? String(item.fixedPrice) : '')
    setMinQty(String(item?.minQty ?? 1))
    setMaxQty(item?.maxQty ? String(item.maxQty) : '')
    setIncrement(String(item?.increment ?? 1))
    setBreaks((item?.priceBreaks ?? []).map((b) => ({ minQty: String(b.minQty), price: String(b.price) })))
  }, [target])

  if (!target) return null
  const base = fixed.trim() ? Number(fixed) : Math.round(target.retailPrice * (1 - percent / 100))

  const save = async () => {
    const min = intOrNull(minQty) ?? 1
    const inc = intOrNull(increment) ?? 1
    const priceBreaks: PriceBreak[] = breaks
      .map((b) => ({ minQty: intOrNull(b.minQty) ?? 0, price: Number(b.price) }))
      .filter((b) => b.minQty > 1 && b.price > 0)
    setBusy(true)
    try {
      await b2bApi.upsertItem(catalogId, {
        productId: target.productId,
        variantId: target.variantId,
        fixedPrice: fixed.trim() ? Number(fixed) : null,
        minQty: min,
        maxQty: intOrNull(maxQty),
        increment: inc,
        priceBreaks,
      })
      toastOk('Price saved')
      onSaved()
    } catch (error) {
      toastFail(errorText(error, 'Could not save the price'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DcModal
      open
      title={target.label}
      subtitle={`Retail ${money(target.retailPrice)} · wholesale ${money(base)}`}
      confirmLabel="Save price"
      busy={busy}
      busyLabel="Saving…"
      width="600px"
      onClose={onClose}
      onConfirm={() => void save()}
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <WsField label="Fixed wholesale price" hint={`Blank = ${percent}% off retail (${money(Math.round(target.retailPrice * (1 - percent / 100)))})`}>
          <input
            className="ws-input"
            inputMode="decimal"
            value={fixed}
            onChange={(e) => setFixed(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))}
            placeholder="৳"
          />
        </WsField>
        <div className="ws-grid ws-grid--3">
          <WsField label="Minimum">
            <input className="ws-input" inputMode="numeric" value={minQty} onChange={(e) => setMinQty(e.target.value.replace(/\D/g, ''))} />
          </WsField>
          <WsField label="Maximum" hint="Blank = no limit">
            <input className="ws-input" inputMode="numeric" value={maxQty} onChange={(e) => setMaxQty(e.target.value.replace(/\D/g, ''))} />
          </WsField>
          <WsField label="Increment" hint="Sold in multiples of">
            <input className="ws-input" inputMode="numeric" value={increment} onChange={(e) => setIncrement(e.target.value.replace(/\D/g, ''))} />
          </WsField>
        </div>
        <div className="ws-field">
          <span className="ws-field__label">Volume pricing</span>
          <span className="ws-field__hint">Lower unit price once the quantity reaches a break.</span>
          <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
            {breaks.map((row, index) => (
              <div key={index} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="ws-input"
                  inputMode="numeric"
                  aria-label="From quantity"
                  placeholder="From qty"
                  value={row.minQty}
                  onChange={(e) =>
                    setBreaks((cur) => cur.map((b, i) => (i === index ? { ...b, minQty: e.target.value.replace(/\D/g, '') } : b)))
                  }
                />
                <input
                  className="ws-input"
                  inputMode="decimal"
                  aria-label="Unit price"
                  placeholder="Unit price ৳"
                  value={row.price}
                  onChange={(e) =>
                    setBreaks((cur) =>
                      cur.map((b, i) => (i === index ? { ...b, price: e.target.value.replace(/[^\d.]/g, '') } : b)),
                    )
                  }
                />
                <button
                  type="button"
                  className="ws-icon-btn"
                  aria-label="Remove break"
                  onClick={() => setBreaks((cur) => cur.filter((_, i) => i !== index))}
                >
                  ×
                </button>
              </div>
            ))}
            {breaks.length < 6 ? (
              <div>
                <button
                  type="button"
                  className="ws-btn"
                  onClick={() => setBreaks((cur) => [...cur, { minQty: '', price: '' }])}
                >
                  Add price break
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </DcModal>
  )
}
