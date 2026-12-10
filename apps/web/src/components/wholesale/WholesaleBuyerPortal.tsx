'use client'

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, Loader2, Search } from 'lucide-react'
import { formatBDT } from '@/lib/utils/currency'

type PriceBreak = { minQty: number; price: number }
type QuantityRule = { minQty: number; maxQty: number | null; increment: number }

type BuyerVariant = {
  id: string
  label: string
  retailPrice: number
  unitPrice: number
  rule: QuantityRule
  priceBreaks: PriceBreak[]
  available: number
}

type BuyerProduct = {
  id: string
  slug: string
  name: string
  image: string | null
  variants: BuyerVariant[]
}

type BuyerAccount =
  | { member: false }
  | {
      member: true
      company: { id: string; name: string; status: 'ACTIVE' | 'PAUSED' }
      role: 'ADMIN' | 'ORDERING'
      locations: Array<{ id: string; name: string }>
      location: {
        id: string
        name: string
        taxExempt: boolean
        paymentTerms: string
        depositPercent: number
      } | null
      catalogs: Array<{ id: string; title: string }>
      products: BuyerProduct[]
      drafts: Array<{
        id: string
        code: string
        status: string
        total: number
        poNumber: string | null
        createdAt: string
      }>
      orders: Array<{
        id: string
        invoiceNumber: string
        status: string
        paymentStatus: string
        total: number
        paymentDueAt: string | null
        createdAt: string
      }>
    }

type LoadState =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; account: BuyerAccount }

const TERMS: Record<string, string> = {
  DUE_ON_RECEIPT: 'Due on receipt',
  DUE_ON_FULFILLMENT: 'Due on fulfillment',
  NET_7: 'Net 7',
  NET_15: 'Net 15',
  NET_30: 'Net 30',
  NET_45: 'Net 45',
  NET_60: 'Net 60',
  NET_90: 'Net 90',
}

const DRAFT_STATUS: Record<string, string> = {
  REQUESTED: 'Under review',
  OPEN: 'Being prepared',
  COMPLETED: 'Order created',
  CANCELLED: 'Cancelled',
}

function sentence(value: string): string {
  const lower = value.replace(/_/g, ' ').toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function shortDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function quantityError(quantity: number, rule: QuantityRule): string | null {
  if (!Number.isInteger(quantity) || quantity < 1) return 'Whole numbers only'
  if (quantity < rule.minQty) return `Minimum ${rule.minQty}`
  if (rule.maxQty !== null && quantity > rule.maxQty) return `Maximum ${rule.maxQty}`
  if (quantity % rule.increment !== 0) return `Multiples of ${rule.increment}`
  return null
}

/** Display estimate only — the API reprices every line when the request is made. */
function estimateUnit(variant: BuyerVariant, quantity: number): number {
  let price = variant.unitPrice
  for (const step of variant.priceBreaks) {
    if (quantity >= step.minQty && step.price < price) price = step.price
  }
  return price
}

function ruleText(rule: QuantityRule): string {
  const parts = [`Min ${rule.minQty}`]
  if (rule.increment > 1) parts.push(`× ${rule.increment}`)
  if (rule.maxQty !== null) parts.push(`Max ${rule.maxQty}`)
  return parts.join(' · ')
}

export function WholesaleBuyerPortal() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [locationId, setLocationId] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [poNumber, setPoNumber] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [sent, setSent] = useState<{ code: string; total: number } | null>(null)

  const load = useCallback(async () => {
    const params = new URLSearchParams()
    if (locationId) params.set('locationId', locationId)
    if (query) params.set('search', query)
    try {
      const res = await fetch(`/api/wholesale/account?${params}`, { cache: 'no-store' })
      const payload = (await res.json().catch(() => null)) as
        | (BuyerAccount & { error?: string; signedIn?: false })
        | null
      if (res.status === 401 || payload?.signedIn === false) {
        setState({ kind: 'signed-out' })
        return
      }
      if (!res.ok || !payload) {
        setState({
          kind: 'error',
          message: payload?.error ?? 'Could not load your wholesale account.',
        })
        return
      }
      setState({ kind: 'ready', account: payload })
    } catch {
      setState({ kind: 'error', message: 'Network error — could not load your wholesale account.' })
    }
  }, [locationId, query])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const id = window.setTimeout(() => setQuery(search.trim()), 350)
    return () => window.clearTimeout(id)
  }, [search])

  const account = state.kind === 'ready' && state.account.member ? state.account : null

  const variantsById = useMemo(() => {
    const map = new Map<string, BuyerVariant>()
    for (const product of account?.products ?? []) {
      for (const variant of product.variants) map.set(variant.id, variant)
    }
    return map
  }, [account])

  const selected = useMemo(() => {
    const rows: Array<{ variant: BuyerVariant; quantity: number; error: string | null }> = []
    for (const [variantId, raw] of Object.entries(quantities)) {
      const quantity = Number(raw)
      if (!raw.trim() || quantity === 0) continue
      const variant = variantsById.get(variantId)
      if (!variant) continue
      rows.push({ variant, quantity, error: quantityError(quantity, variant.rule) })
    }
    return rows
  }, [quantities, variantsById])

  const units = selected.reduce((sum, row) => sum + (row.error ? 0 : row.quantity), 0)
  const estimate = selected.reduce(
    (sum, row) => sum + (row.error ? 0 : estimateUnit(row.variant, row.quantity) * row.quantity),
    0,
  )
  const hasErrors = selected.some((row) => row.error)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!account?.location || submitting) return
    if (selected.length === 0) {
      setSubmitError('Enter a quantity for at least one product.')
      return
    }
    if (hasErrors) {
      setSubmitError('Fix the highlighted quantities first.')
      return
    }
    setSubmitError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/wholesale/draft-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locationId: account.location.id,
          lines: selected.map((row) => ({ variantId: row.variant.id, quantity: row.quantity })),
          poNumber: poNumber.trim() || undefined,
          note: note.trim() || undefined,
        }),
      })
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean
        code?: string
        total?: number
        error?: string
      } | null
      if (!res.ok || !payload?.ok || !payload.code) {
        setSubmitError(payload?.error ?? 'Could not send your order request. Please try again.')
        return
      }
      setSent({ code: payload.code, total: payload.total ?? 0 })
      setQuantities({})
      setPoNumber('')
      setNote('')
      void load()
    } catch {
      setSubmitError('Network error — your request was not sent.')
    } finally {
      setSubmitting(false)
    }
  }

  // Signed-out and not-yet-approved visitors just see the application form —
  // no empty "buyer account" card in their way.
  if (state.kind === 'loading' || state.kind === 'signed-out') return null

  if (state.kind === 'error') {
    return (
      <div className="ws-portal ws-portal--quiet" role="alert">
        <p className="ws-muted">{state.message}</p>
        <button type="button" className="ws-btn" onClick={() => void load()}>
          Try again
        </button>
      </div>
    )
  }

  if (!account) return null

  const paused = account.company.status !== 'ACTIVE'
  const location = account.location

  return (
    <div className="ws-portal">
      <header className="ws-portal__head">
        <div>
          <p className="ws-eyebrow">Buyer account</p>
          <h2 className="ws-portal__company">{account.company.name}</h2>
        </div>
        <div className="ws-portal__meta">
          {account.locations.length > 1 ? (
            <label className="ws-field ws-field--inline">
              <span className="ws-field__label">Ship to</span>
              <select
                className="ws-input ws-select"
                value={location?.id ?? ''}
                onChange={(event) => {
                  setLocationId(event.target.value)
                  setQuantities({})
                }}
              >
                {account.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </label>
          ) : location ? (
            <span className="ws-chip">{location.name}</span>
          ) : null}
          {location ? (
            <>
              <span className="ws-chip">{TERMS[location.paymentTerms] ?? 'Due on receipt'}</span>
              {location.depositPercent > 0 ? (
                <span className="ws-chip">{location.depositPercent}% deposit</span>
              ) : null}
              {location.taxExempt ? <span className="ws-chip">Tax exempt</span> : null}
            </>
          ) : null}
          {paused ? <span className="ws-chip ws-chip--warn">Paused</span> : null}
        </div>
      </header>

      {sent ? (
        <div className="ws-notice" role="status">
          <Check size={16} strokeWidth={2.4} aria-hidden="true" />
          <span>
            Request <strong>{sent.code}</strong> sent — estimated {formatBDT(sent.total)}. Our team
            confirms stock and sends the order with your payment terms.
          </span>
          <button type="button" className="ws-link" onClick={() => setSent(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {paused ? (
        <p className="ws-muted ws-portal__pad">
          Your company account is paused, so new requests are off. Contact SPLARO wholesale to
          resume ordering.
        </p>
      ) : !location ? (
        <p className="ws-muted ws-portal__pad">
          Your company has no shipping location yet. Contact SPLARO wholesale to add one.
        </p>
      ) : account.catalogs.length === 0 ? (
        <div className="ws-empty">
          <h3 className="ws-empty__title accent-script">No catalog assigned yet</h3>
          <p className="ws-muted">
            {location.name} has no wholesale catalog, so there are no prices to show. Our team sets
            this up after approval.
          </p>
        </div>
      ) : (
        <form className="ws-order" onSubmit={submit}>
          <div className="ws-order__list">
            <label className="ws-search">
              <Search size={16} strokeWidth={2} aria-hidden="true" />
              <input
                className="ws-input"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search products"
                aria-label="Search wholesale products"
              />
            </label>

            {account.products.length === 0 ? (
              <div className="ws-empty">
                <h3 className="ws-empty__title accent-script">
                  {query ? 'Nothing matches that search' : 'No products in your catalog'}
                </h3>
                <p className="ws-muted">
                  {query
                    ? 'Try another product name.'
                    : 'Your catalog has no published products right now.'}
                </p>
              </div>
            ) : (
              account.products.map((product) => (
                <article key={product.id} className="ws-product">
                  <div className="ws-product__head">
                    {product.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={product.image} alt="" className="ws-product__img" loading="lazy" />
                    ) : (
                      <span className="ws-product__img" aria-hidden="true" />
                    )}
                    <Link href={`/products/${product.slug}`} className="ws-product__name">
                      {product.name}
                    </Link>
                  </div>
                  <div className="ws-table-wrap">
                    <table className="ws-table">
                      <thead>
                        <tr>
                          <th>Variant</th>
                          <th>Your price</th>
                          <th>Volume pricing</th>
                          <th>Rules</th>
                          <th className="ws-num">Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {product.variants.map((variant) => {
                          const raw = quantities[variant.id] ?? ''
                          const qty = Number(raw)
                          const error = raw.trim() && qty > 0 ? quantityError(qty, variant.rule) : null
                          return (
                            <tr key={variant.id}>
                              <td>
                                {variant.label}
                                <span className="ws-sub">
                                  {variant.available > 0
                                    ? `${variant.available} in stock`
                                    : 'Ask for availability'}
                                </span>
                              </td>
                              <td>
                                <strong>{formatBDT(variant.unitPrice)}</strong>
                                {variant.retailPrice > variant.unitPrice ? (
                                  <s className="ws-sub">{formatBDT(variant.retailPrice)}</s>
                                ) : null}
                              </td>
                              <td>
                                {variant.priceBreaks.length ? (
                                  <ul className="ws-breaks">
                                    {variant.priceBreaks.map((step) => (
                                      <li key={step.minQty}>
                                        {step.minQty}+ · {formatBDT(step.price)}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <span className="ws-sub">—</span>
                                )}
                              </td>
                              <td className="ws-sub">{ruleText(variant.rule)}</td>
                              <td className="ws-num">
                                <input
                                  className={`ws-input ws-qty${error ? ' ws-input--bad' : ''}`}
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  step={variant.rule.increment}
                                  {...(variant.rule.maxQty !== null ? { max: variant.rule.maxQty } : {})}
                                  value={raw}
                                  placeholder="0"
                                  aria-label={`Quantity for ${product.name} ${variant.label}`}
                                  aria-invalid={error ? true : undefined}
                                  onChange={(event) =>
                                    setQuantities((current) => ({
                                      ...current,
                                      [variant.id]: event.target.value,
                                    }))
                                  }
                                />
                                {error ? <span className="ws-error-text">{error}</span> : null}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))
            )}
          </div>

          <aside className="ws-summary" aria-label="Order request summary">
            <p className="ws-portal__title">Order request</p>
            <dl className="ws-summary__rows">
              <div>
                <dt>Lines</dt>
                <dd>{selected.filter((row) => !row.error).length}</dd>
              </div>
              <div>
                <dt>Units</dt>
                <dd>{units.toLocaleString('en-US')}</dd>
              </div>
              <div className="ws-summary__total">
                <dt>Estimated subtotal</dt>
                <dd>{formatBDT(estimate)}</dd>
              </div>
            </dl>
            <p className="ws-sub">
              Estimate only. We confirm stock, shipping and the final price on your invoice.
            </p>
            <label className="ws-field">
              <span className="ws-field__label">PO number</span>
              <input
                className="ws-input"
                value={poNumber}
                onChange={(event) => setPoNumber(event.target.value)}
                maxLength={60}
                placeholder="Optional"
              />
            </label>
            <label className="ws-field">
              <span className="ws-field__label">Note</span>
              <textarea
                className="ws-input ws-textarea"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="Delivery date, packing, branding…"
              />
            </label>
            {submitError ? (
              <p className="ws-error-text" role="alert">
                {submitError}
              </p>
            ) : null}
            <button
              type="submit"
              className="ws-btn ws-btn--primary ws-btn--block"
              disabled={submitting || selected.length === 0}
            >
              {submitting ? <Loader2 className="ws-spin" size={16} aria-hidden="true" /> : null}
              {submitting ? 'Sending…' : 'Request order'}
            </button>
          </aside>
        </form>
      )}

      {account.drafts.length || account.orders.length ? (
        <div className="ws-history">
          {account.drafts.length ? (
            <section>
              <p className="ws-portal__title">Requests</p>
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Request</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th className="ws-num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {account.drafts.map((draft) => (
                      <tr key={draft.id}>
                        <td>
                          {draft.code}
                          {draft.poNumber ? <span className="ws-sub">PO {draft.poNumber}</span> : null}
                        </td>
                        <td>{shortDate(draft.createdAt)}</td>
                        <td>
                          <span className="ws-chip">{DRAFT_STATUS[draft.status] ?? sentence(draft.status)}</span>
                        </td>
                        <td className="ws-num">{formatBDT(draft.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          {account.orders.length ? (
            <section>
              <p className="ws-portal__title">Orders</p>
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Status</th>
                      <th>Payment</th>
                      <th>Due</th>
                      <th className="ws-num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {account.orders.map((order) => (
                      <tr key={order.id}>
                        <td>{order.invoiceNumber}</td>
                        <td>{sentence(order.status)}</td>
                        <td>{sentence(order.paymentStatus)}</td>
                        <td>{shortDate(order.paymentDueAt)}</td>
                        <td className="ws-num">{formatBDT(order.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
