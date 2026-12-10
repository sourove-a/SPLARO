'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'

import { DcModal } from '@/components/dc/DcModal'
import { DcErrorState, DcLoadingState } from '@/components/dc/blocks/DcStates'
import type { DcBlock } from '@/components/dc/blocks/types'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import {
  PAYMENT_TERMS,
  b2bApi,
  termsLabel,
  type DraftInput,
  type DraftStatus,
  type PaymentTerms,
  type PricedLine,
  type ProductHit,
} from '@/lib/api/wholesale-b2b'
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value'
import { resolveMediaUrl } from '@/lib/media-url'

import {
  WsBadge,
  WsCard,
  WsEmpty,
  WsField,
  WsMetrics,
  WsScreen,
  WsSearch,
  WsTabs,
  errorText,
  money,
  orderStatusTone,
  paymentTone,
  sentence,
  shortDate,
  type WsTone,
} from './WsUi'

const LOADING: DcBlock[] = [{ t: 'list', title: '', items: [] } as DcBlock]

const DRAFT_TONE: Record<DraftStatus, WsTone> = {
  REQUESTED: 'warn',
  OPEN: 'info',
  COMPLETED: 'ok',
  CANCELLED: 'mute',
}

const DRAFT_LABEL: Record<DraftStatus, string> = {
  REQUESTED: 'Needs review',
  OPEN: 'Open',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
}

export function WholesaleOrdersScreen() {
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  if (editing) return <DraftEditor key={editing} id={editing === 'new' ? null : editing} onBack={() => setEditing(null)} onCreated={setEditing} />
  return <OrdersHome onOpenDraft={setEditing} />
}

type View = 'drafts' | 'orders'
type DraftFilter = 'all' | DraftStatus
type OrderFilter = 'all' | 'unpaid' | 'overdue'

function OrdersHome({ onOpenDraft }: { onOpenDraft: (id: string | 'new') => void }) {
  const router = useRouter()
  const [view, setView] = useState<View>('drafts')
  const [draftFilter, setDraftFilter] = useState<DraftFilter>('all')
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all')
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search.trim(), 300)

  const overview = useQuery({ queryKey: ['b2b', 'overview'], queryFn: b2bApi.overview, staleTime: 30_000 })
  const drafts = useQuery({
    queryKey: ['b2b', 'drafts', draftFilter, debounced],
    queryFn: () =>
      b2bApi.drafts({
        ...(draftFilter !== 'all' ? { status: draftFilter } : {}),
        ...(debounced ? { search: debounced } : {}),
      }),
    enabled: view === 'drafts',
  })
  const orders = useQuery({
    queryKey: ['b2b', 'orders', orderFilter, debounced],
    queryFn: () =>
      b2bApi.orders({
        ...(orderFilter !== 'all' ? { filter: orderFilter } : {}),
        ...(debounced ? { search: debounced } : {}),
      }),
    enabled: view === 'orders',
  })
  const o = overview.data
  const active = view === 'drafts' ? drafts : orders
  const counts = drafts.data?.counts

  return (
    <WsScreen
      screen="wholesale-orders"
      title="Wholesale orders"
      sources={[active, overview]}
      onSync={() => {
        void active.refetch()
        void overview.refetch()
      }}
      actions={[{ label: 'Create draft order', icon: 'icon-plus', variant: 'primary', onClick: () => onOpenDraft('new') }]}
    >
      <WsMetrics
        items={[
          { label: 'Requests to review', value: o ? o.requestedDrafts : '—' },
          { label: 'Open drafts', value: o ? o.openDrafts : '—' },
          { label: 'Orders · 30 days', value: o ? o.orders30d : '—' },
          { label: 'Overdue payments', value: o ? o.overdueOrders : '—' },
        ]}
      />

      <section className="ws-card">
        <div className="ws-toolbar">
          <WsTabs<View>
            value={view}
            onChange={setView}
            tabs={[
              { id: 'drafts', label: 'Draft orders' },
              { id: 'orders', label: 'Orders' },
            ]}
          />
          <WsSearch
            value={search}
            onChange={setSearch}
            placeholder={view === 'drafts' ? 'Search draft, PO or company' : 'Search order, PO or company'}
          />
        </div>
        <div className="ws-toolbar">
          {view === 'drafts' ? (
            <WsTabs<DraftFilter>
              value={draftFilter}
              onChange={setDraftFilter}
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'REQUESTED', label: 'Needs review', count: counts?.REQUESTED },
                { id: 'OPEN', label: 'Open', count: counts?.OPEN },
                { id: 'COMPLETED', label: 'Completed', count: counts?.COMPLETED },
                { id: 'CANCELLED', label: 'Cancelled', count: counts?.CANCELLED },
              ]}
            />
          ) : (
            <WsTabs<OrderFilter>
              value={orderFilter}
              onChange={setOrderFilter}
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'unpaid', label: 'Payment due' },
                { id: 'overdue', label: 'Overdue' },
              ]}
            />
          )}
        </div>

        {active.isLoading ? (
          <DcLoadingState blocks={LOADING} />
        ) : active.isError ? (
          <DcErrorState error={errorText(active.error, 'Could not load orders')} onRetry={() => void active.refetch()} />
        ) : view === 'drafts' ? (
          (drafts.data?.drafts ?? []).length === 0 ? (
            <WsEmpty
              title="No draft orders here"
              body="Draft orders are quotes for a company. Buyers' storefront requests land here for review; completing a draft creates a real order with its payment terms."
              action={
                <button type="button" className="ws-btn ws-btn--primary" onClick={() => onOpenDraft('new')}>
                  Create draft order
                </button>
              }
            />
          ) : (
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Draft</th>
                    <th>Date</th>
                    <th>Company</th>
                    <th>Status</th>
                    <th className="is-num">Items</th>
                    <th className="is-num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.data?.drafts.map((draft) => (
                    <tr
                      key={draft.id}
                      className="is-link"
                      tabIndex={0}
                      onClick={() => onOpenDraft(draft.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') onOpenDraft(draft.id)
                      }}
                    >
                      <td>
                        <span className="ws-cell-title">{draft.code}</span>
                        <span className="ws-cell-sub">
                          {draft.source === 'STOREFRONT' ? 'From storefront' : 'Created by staff'}
                          {draft.poNumber ? ` · PO ${draft.poNumber}` : ''}
                        </span>
                      </td>
                      <td>{shortDate(draft.createdAt)}</td>
                      <td>
                        {draft.company.name}
                        {draft.location ? <span className="ws-cell-sub">{draft.location.name}</span> : null}
                      </td>
                      <td>
                        <WsBadge tone={DRAFT_TONE[draft.status]}>{DRAFT_LABEL[draft.status]}</WsBadge>
                        {draft.order ? <span className="ws-cell-sub">Order {draft.order.invoiceNumber}</span> : null}
                      </td>
                      <td className="is-num">{draft.units}</td>
                      <td className="is-num">{money(draft.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (orders.data?.orders ?? []).length === 0 ? (
          <WsEmpty
            title="No wholesale orders here"
            body="Orders appear once a draft order is completed. They also show in the main Orders list."
          />
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Date</th>
                  <th>Company</th>
                  <th>Payment</th>
                  <th>Fulfillment</th>
                  <th className="is-num">Total</th>
                </tr>
              </thead>
              <tbody>
                {orders.data?.orders.map((order) => (
                  <tr
                    key={order.id}
                    className="is-link"
                    tabIndex={0}
                    onClick={() => router.push(`/dashboard/orders/${order.invoiceNumber}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') router.push(`/dashboard/orders/${order.invoiceNumber}`)
                    }}
                  >
                    <td>
                      <span className="ws-cell-title">{order.invoiceNumber}</span>
                      <span className="ws-cell-sub">
                        {order._count.items} lines{order.purchaseOrderNumber ? ` · PO ${order.purchaseOrderNumber}` : ''}
                      </span>
                    </td>
                    <td>{shortDate(order.createdAt)}</td>
                    <td>
                      {order.company?.name ?? '—'}
                      {order.companyLocation ? <span className="ws-cell-sub">{order.companyLocation.name}</span> : null}
                    </td>
                    <td>
                      <WsBadge tone={paymentTone(order.paymentStatus, order.overdue)}>
                        {order.overdue ? 'Overdue' : sentence(order.paymentStatus)}
                      </WsBadge>
                      <span className="ws-cell-sub">
                        {termsLabel(order.paymentTerms)}
                        {order.paymentDueAt ? ` · due ${shortDate(order.paymentDueAt)}` : ''}
                      </span>
                    </td>
                    <td>
                      <WsBadge tone={orderStatusTone(order.status)}>{sentence(order.status)}</WsBadge>
                    </td>
                    <td className="is-num">{money(order.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </WsScreen>
  )
}

// ── Draft editor ─────────────────────────────────────────────────────────

interface EditLine {
  variantId: string
  quantity: number
  unitPrice: number | null
}

function DraftEditor({
  id,
  onBack,
  onCreated,
}: {
  id: string | null
  onBack: () => void
  onCreated: (id: string) => void
}) {
  const qc = useQueryClient()
  const router = useRouter()
  const { confirm, confirmDialog } = useDcConfirm()
  const draftQuery = useQuery({
    queryKey: ['b2b', 'draft', id],
    queryFn: () => b2bApi.draft(id!),
    enabled: Boolean(id),
  })
  const companies = useQuery({
    queryKey: ['b2b', 'companies', 'ACTIVE', ''],
    queryFn: () => b2bApi.companies({ status: 'ACTIVE' }),
    staleTime: 30_000,
  })
  const draft = draftQuery.data

  const [companyId, setCompanyId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [contactId, setContactId] = useState('')
  const [lines, setLines] = useState<EditLine[]>([])
  const [shipping, setShipping] = useState('0')
  const [poNumber, setPoNumber] = useState('')
  const [note, setNote] = useState('')
  const [terms, setTerms] = useState<PaymentTerms | ''>('')
  const [deposit, setDeposit] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [seeded, setSeeded] = useState(false)

  useEffect(() => {
    if (!draft || seeded) return
    setCompanyId(draft.companyId)
    setLocationId(draft.locationId ?? '')
    setContactId(draft.contactCustomerId ?? '')
    setLines(
      draft.lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        unitPrice: l.customPrice ? l.unitPrice : null,
      })),
    )
    setShipping(String(draft.shipping))
    setPoNumber(draft.poNumber ?? '')
    setNote(draft.note ?? '')
    setTerms(draft.paymentTerms)
    setDeposit(String(draft.depositPercent))
    setSeeded(true)
  }, [draft, seeded])

  const company = useQuery({
    queryKey: ['b2b', 'company', companyId],
    queryFn: () => b2bApi.company(companyId),
    enabled: Boolean(companyId),
  })

  // New draft: default to the company's first location and main buyer.
  useEffect(() => {
    const c = company.data
    if (!c || id) return
    if (!locationId && c.locations[0]) setLocationId(c.locations[0].id)
    if (!contactId) {
      const main = c.contacts.find((x) => x.isMain) ?? c.contacts[0]
      if (main) setContactId(main.customer.id)
    }
  }, [company.data, id, locationId, contactId])

  const location = company.data?.locations.find((l) => l.id === locationId) ?? null
  const inheritedTerms = location?.paymentTerms ?? company.data?.paymentTerms ?? 'DUE_ON_RECEIPT'
  const inheritedDeposit = location?.depositPercent ?? company.data?.depositPercent ?? 0

  const priceKey = JSON.stringify({ locationId, lines })
  const debouncedKey = useDebouncedValue(priceKey, 350)
  const preview = useQuery({
    queryKey: ['b2b', 'preview', debouncedKey],
    queryFn: () => {
      const parsed = JSON.parse(debouncedKey) as { locationId: string; lines: EditLine[] }
      return b2bApi.preview({ locationId: parsed.locationId || null, lines: parsed.lines })
    },
    enabled: lines.length > 0,
  })
  const priced: PricedLine[] = lines.length ? (preview.data?.lines ?? []) : []
  const subtotal = priced.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0)
  const ship = Math.max(0, Math.round(Number(shipping) || 0))
  const lineErrors = priced.filter((l) => l.error)

  const editable = !draft || draft.status === 'OPEN' || draft.status === 'REQUESTED'
  const refresh = () => void qc.invalidateQueries({ queryKey: ['b2b'] })

  const payload = (): DraftInput => ({
    companyId,
    locationId: locationId || null,
    contactCustomerId: contactId || null,
    lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitPrice: l.unitPrice })),
    shipping: ship,
    poNumber: poNumber.trim() || null,
    note: note.trim() || null,
    paymentTerms: terms || inheritedTerms,
    depositPercent: deposit.trim() ? Number(deposit) : inheritedDeposit,
  })

  const save = async (): Promise<boolean> => {
    if (!companyId) {
      toastWarn('Pick a company')
      return false
    }
    if (!lines.length) {
      toastWarn('Add at least one product')
      return false
    }
    setBusy(true)
    try {
      if (!id) {
        const created = await b2bApi.createDraft(payload())
        toastOk(`Draft ${created.code} saved`)
        refresh()
        onCreated(created.id)
      } else {
        const rest: DraftInput = { ...payload() }
        delete rest.companyId
        await b2bApi.updateDraft(id, rest)
        toastOk('Draft saved')
        refresh()
      }
      return true
    } catch (error) {
      toastFail(errorText(error, 'Could not save the draft'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const setStatus = async (status: DraftStatus, ok: string) => {
    if (!id) return
    setBusy(true)
    try {
      await b2bApi.updateDraft(id, { status })
      toastOk(ok)
      refresh()
    } catch (error) {
      toastFail(errorText(error, 'Could not change the status'))
    } finally {
      setBusy(false)
    }
  }

  const complete = async () => {
    if (!id || !draft) return
    const ok = await confirm({
      title: `Create order from ${draft.code}?`,
      subtitle: `Stock is taken now. The order starts as pending with ${termsLabel(draft.paymentTerms)} terms.`,
      confirmLabel: 'Create order',
    })
    if (!ok) return
    setBusy(true)
    try {
      const order = await b2bApi.completeDraft(id)
      toastOk(`Order ${order.invoiceNumber} created`)
      refresh()
      router.push(`/dashboard/orders/${order.invoiceNumber}`)
    } catch (error) {
      toastFail(errorText(error, 'Could not create the order'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!id || !draft) return
    const ok = await confirm({
      title: `Delete ${draft.code}?`,
      subtitle: 'This draft is removed for good.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await b2bApi.deleteDraft(id)
      toastOk('Draft deleted')
      refresh()
      onBack()
    } catch (error) {
      toastFail(errorText(error, 'Could not delete the draft'))
    }
  }

  if (id && !draft) {
    return (
      <WsScreen screen="wholesale-orders" title="Draft order" sources={[draftQuery]} onSync={() => void draftQuery.refetch()} onBack={onBack}>
        {draftQuery.isError ? (
          <DcErrorState error={errorText(draftQuery.error, 'Could not load this draft')} onRetry={() => void draftQuery.refetch()} />
        ) : (
          <DcLoadingState blocks={LOADING} />
        )}
      </WsScreen>
    )
  }

  const savedDirty = (() => {
    if (!draft) return true
    return (
      JSON.stringify(lines) !==
        JSON.stringify(
          draft.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitPrice: l.customPrice ? l.unitPrice : null })),
        ) ||
      (locationId || null) !== draft.locationId ||
      (contactId || null) !== draft.contactCustomerId ||
      ship !== draft.shipping ||
      (poNumber.trim() || null) !== draft.poNumber ||
      (note.trim() || null) !== draft.note ||
      (terms || inheritedTerms) !== draft.paymentTerms ||
      (deposit.trim() ? Number(deposit) : inheritedDeposit) !== draft.depositPercent
    )
  })()

  const actions = [
    ...(editable && savedDirty
      ? [{ label: busy ? 'Saving…' : 'Save draft', icon: 'icon-check', variant: 'primary' as const, onClick: () => void save() }]
      : []),
    ...(draft?.status === 'OPEN' && !savedDirty
      ? [{ label: 'Create order', icon: 'icon-package-check', variant: 'primary' as const, onClick: () => void complete() }]
      : []),
    ...(draft?.status === 'REQUESTED'
      ? [{ label: 'Accept request', icon: 'icon-check', onClick: () => void setStatus('OPEN', 'Request accepted — now an open draft') }]
      : []),
    ...(draft && (draft.status === 'OPEN' || draft.status === 'REQUESTED')
      ? [{ label: 'Cancel draft', icon: 'icon-x', onClick: () => void setStatus('CANCELLED', 'Draft cancelled') }]
      : []),
    ...(draft?.status === 'CANCELLED'
      ? [{ label: 'Reopen', icon: 'icon-rotate-ccw', onClick: () => void setStatus('OPEN', 'Draft reopened') }]
      : []),
    ...(draft && draft.status !== 'COMPLETED'
      ? [{ label: 'Delete draft', icon: 'icon-trash-2', onClick: () => void remove() }]
      : []),
  ]

  return (
    <WsScreen
      screen="wholesale-orders"
      title={draft ? draft.code : 'Create draft order'}
      sources={id ? [draftQuery] : [companies]}
      onSync={() => void (id ? draftQuery.refetch() : companies.refetch())}
      onBack={onBack}
      actions={actions}
    >
      {draft ? (
        <div className="ws-detail-head">
          <WsBadge tone={DRAFT_TONE[draft.status]}>{DRAFT_LABEL[draft.status]}</WsBadge>
          <WsBadge>{draft.source === 'STOREFRONT' ? 'Sent by buyer from storefront' : 'Created by staff'}</WsBadge>
          {draft.order ? (
            <button type="button" className="ws-btn ws-btn--plain" onClick={() => router.push(`/dashboard/orders/${draft.order!.invoiceNumber}`)}>
              View order {draft.order.invoiceNumber}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="ws-layout">
        <div className="ws-stack">
          <WsCard
            title="Products"
            flush
            actions={
              editable ? (
                <button type="button" className="ws-btn" onClick={() => setPicking(true)}>
                  Add products
                </button>
              ) : undefined
            }
          >
            {lines.length === 0 ? (
              <p className="ws-muted" style={{ padding: '0 16px 16px', margin: 0 }}>
                Add products. Prices come from the location&apos;s catalog; you can set a custom price per line.
              </p>
            ) : (
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th className="is-num">Quantity</th>
                      <th className="is-num">Unit price</th>
                      <th className="is-num">Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => {
                      const p = priced.find((x) => x.variantId === line.variantId)
                      return (
                        <tr key={line.variantId}>
                          <td>
                            <span className="ws-product">
                              {p?.image ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img className="ws-thumb" src={resolveMediaUrl(p.image)} alt="" />
                              ) : (
                                <span className="ws-thumb" />
                              )}
                              <span style={{ minWidth: 0 }}>
                                <span className="ws-cell-title">{p?.name ?? 'Loading…'}</span>
                                <span className="ws-cell-sub">
                                  {[p?.variantName, p?.catalogTitle ? `Catalog: ${p.catalogTitle}` : p ? 'Retail price' : null]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                                {p?.error ? <span className="ws-error">{p.error}</span> : null}
                                {p && p.available < line.quantity ? (
                                  <span className="ws-cell-sub">Only {p.available} in stock</span>
                                ) : null}
                              </span>
                            </span>
                          </td>
                          <td className="is-num">
                            <input
                              className="ws-input ws-input--sm"
                              inputMode="numeric"
                              aria-label="Quantity"
                              disabled={!editable}
                              value={line.quantity}
                              onChange={(e) => {
                                const quantity = Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0))
                                setLines((cur) => cur.map((l, i) => (i === index ? { ...l, quantity } : l)))
                              }}
                            />
                            {p && (p.rule.minQty > 1 || p.rule.increment > 1) ? (
                              <span className="ws-cell-sub">
                                Min {p.rule.minQty}
                                {p.rule.increment > 1 ? ` · ×${p.rule.increment}` : ''}
                              </span>
                            ) : null}
                          </td>
                          <td className="is-num">
                            <input
                              className="ws-input ws-input--sm"
                              inputMode="numeric"
                              aria-label="Custom unit price"
                              disabled={!editable}
                              placeholder={p ? String(p.customPrice ? '' : p.unitPrice) : ''}
                              value={line.unitPrice ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.replace(/\D/g, '')
                                setLines((cur) =>
                                  cur.map((l, i) => (i === index ? { ...l, unitPrice: raw ? Number(raw) : null } : l)),
                                )
                              }}
                            />
                            {p ? (
                              <span className="ws-cell-sub">
                                {line.unitPrice != null ? 'Custom' : `Retail ${money(p.retailPrice)}`}
                              </span>
                            ) : null}
                          </td>
                          <td className="is-num">{p ? money(p.unitPrice * line.quantity) : '—'}</td>
                          <td>
                            {editable ? (
                              <button
                                type="button"
                                className="ws-icon-btn"
                                aria-label="Remove line"
                                onClick={() => setLines((cur) => cur.filter((_, i) => i !== index))}
                              >
                                ×
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {preview.isError ? (
              <p className="ws-error" style={{ padding: '8px 16px' }}>
                {errorText(preview.error, 'Could not price these lines')}
              </p>
            ) : null}
          </WsCard>

          <WsCard title="Payment">
            <div className="ws-totals">
              <div>
                <span>Subtotal</span>
                <span>{money(subtotal)}</span>
              </div>
              <div>
                <span>Shipping</span>
                <span>
                  <input
                    className="ws-input ws-input--sm"
                    inputMode="numeric"
                    aria-label="Shipping"
                    disabled={!editable}
                    value={shipping}
                    onChange={(e) => setShipping(e.target.value.replace(/\D/g, ''))}
                  />
                </span>
              </div>
              <div>
                <span>Tax</span>
                <span>{location?.taxExempt ? 'Exempt' : 'Included in prices'}</span>
              </div>
              <div className="is-total">
                <span>Total</span>
                <span>{money(subtotal + ship)}</span>
              </div>
              {(deposit.trim() ? Number(deposit) : inheritedDeposit) > 0 ? (
                <div>
                  <span>Deposit due before shipping</span>
                  <span>
                    {money(Math.round(((subtotal + ship) * (deposit.trim() ? Number(deposit) : inheritedDeposit)) / 100))}
                  </span>
                </div>
              ) : null}
            </div>
            {lineErrors.length ? (
              <p className="ws-error" style={{ margin: '10px 0 0' }}>
                Fix {lineErrors.length} line{lineErrors.length === 1 ? '' : 's'} before saving.
              </p>
            ) : null}
          </WsCard>

          <WsCard title="Notes">
            <div className="ws-grid">
              <WsField label="PO number">
                <input className="ws-input" disabled={!editable} value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
              </WsField>
              <WsField label="Note" wide>
                <textarea className="ws-textarea" disabled={!editable} value={note} onChange={(e) => setNote(e.target.value)} />
              </WsField>
            </div>
          </WsCard>
        </div>

        <div className="ws-stack">
          <WsCard title="Company">
            <div style={{ display: 'grid', gap: 12 }}>
              <WsField label="Company">
                <select
                  className="ws-select"
                  value={companyId}
                  disabled={Boolean(id)}
                  onChange={(e) => {
                    setCompanyId(e.target.value)
                    setLocationId('')
                    setContactId('')
                    setTerms('')
                    setDeposit('')
                  }}
                >
                  <option value="">Select a company</option>
                  {draft && !companies.data?.companies.some((c) => c.id === draft.companyId) ? (
                    <option value={draft.companyId}>{draft.company.name}</option>
                  ) : null}
                  {(companies.data?.companies ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </WsField>
              {company.data ? (
                <>
                  <WsField label="Ship to location">
                    <select className="ws-select" value={locationId} disabled={!editable} onChange={(e) => setLocationId(e.target.value)}>
                      <option value="">No location</option>
                      {company.data.locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </WsField>
                  {location ? (
                    <p className="ws-muted" style={{ margin: 0 }}>
                      {[location.recipient, location.phone, location.addressLine, location.city, location.district]
                        .filter(Boolean)
                        .join(', ') || 'This location has no address yet — add one before creating the order.'}
                    </p>
                  ) : null}
                  <WsField label="Buyer">
                    <select className="ws-select" value={contactId} disabled={!editable} onChange={(e) => setContactId(e.target.value)}>
                      <option value="">No buyer</option>
                      {company.data.contacts.map((c) => (
                        <option key={c.id} value={c.customer.id}>
                          {`${c.customer.firstName} ${c.customer.lastName}`.trim()} · {c.customer.phone}
                        </option>
                      ))}
                    </select>
                  </WsField>
                </>
              ) : null}
            </div>
          </WsCard>

          <WsCard title="Payment terms">
            <div style={{ display: 'grid', gap: 12 }}>
              <WsField label="Terms" hint={`Location default: ${termsLabel(inheritedTerms)}`}>
                <select
                  className="ws-select"
                  value={terms || inheritedTerms}
                  disabled={!editable}
                  onChange={(e) => setTerms(e.target.value as PaymentTerms)}
                >
                  {PAYMENT_TERMS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </WsField>
              <WsField label="Deposit %" hint={`Default ${inheritedDeposit}%`}>
                <input
                  className="ws-input"
                  inputMode="numeric"
                  disabled={!editable}
                  value={deposit}
                  placeholder={String(inheritedDeposit)}
                  onChange={(e) => setDeposit(e.target.value.replace(/\D/g, '').slice(0, 3))}
                />
              </WsField>
            </div>
          </WsCard>

          {draft?.contact ? (
            <WsCard title="Requested by">
              <p className="ws-muted" style={{ margin: 0 }}>
                {draft.contact.name}
                <br />
                {[draft.contact.phone, draft.contact.email].filter(Boolean).join(' · ')}
              </p>
            </WsCard>
          ) : null}
        </div>
      </div>

      <VariantPicker
        open={picking}
        taken={lines.map((l) => l.variantId)}
        onClose={() => setPicking(false)}
        onPick={(variantId) => setLines((cur) => [...cur, { variantId, quantity: 1, unitPrice: null }])}
      />
      {confirmDialog}
    </WsScreen>
  )
}

function VariantPicker({
  open,
  taken,
  onClose,
  onPick,
}: {
  open: boolean
  taken: string[]
  onClose: () => void
  onPick: (variantId: string) => void
}) {
  const [query, setQuery] = useState('')
  const debounced = useDebouncedValue(query.trim(), 300)
  const hits = useQuery({
    queryKey: ['b2b', 'product-search', debounced],
    queryFn: () => b2bApi.productSearch(debounced),
    enabled: open,
  })
  const products: ProductHit[] = useMemo(() => hits.data?.products ?? [], [hits.data])

  return (
    <DcModal
      open={open}
      title="Add products"
      subtitle="Pick the variants to add. Quantity and price are set on the draft."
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
          ) : products.length === 0 ? (
            <p className="ws-muted" style={{ padding: 10, margin: 0 }}>
              No products match.
            </p>
          ) : (
            products.map((product) => (
              <div key={product.id} style={{ borderTop: '1px solid var(--line)' }}>
                <div className="ws-pick__item" style={{ cursor: 'default', borderTop: 0 }}>
                  {product.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="ws-thumb" src={resolveMediaUrl(product.image)} alt="" />
                  ) : (
                    <span className="ws-thumb" />
                  )}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="ws-cell-title">{product.name}</span>
                    <span className="ws-cell-sub">{money(product.retailPrice)} retail</span>
                  </span>
                </div>
                <div className="ws-pick__variants">
                  {product.variants.map((variant) => {
                    const added = taken.includes(variant.id)
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        className="ws-btn"
                        disabled={added}
                        onClick={() => onPick(variant.id)}
                      >
                        {variant.label} · {variant.available} in stock{added ? ' · added' : ''}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </DcModal>
  )
}

