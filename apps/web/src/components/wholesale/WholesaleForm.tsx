'use client'

import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import { Check, ImagePlus, Link2, Loader2, Plus, Search, X } from 'lucide-react'
import { useStorefrontSettings } from '@/components/providers/StorefrontSettingsProvider'
import { resolveWhatsAppNumber, whatsAppHref } from '@/lib/storefront/contact'
import { WholesaleDatePicker } from './WholesaleDatePicker'

/** Kept in one place so the admin list and the form speak the same language. */
const INDUSTRIES = [
  'Retail store',
  'Boutique',
  'Distributor',
  'Importer / Exporter',
  'Online seller',
  'Corporate',
  'Other',
] as const

/**
 * Order size bands. Each carries the number the pipeline totals on — the band's
 * lower bound, so a forecast built from ranges under-promises. The label is
 * stored verbatim beside it.
 */
const QUANTITIES = [
  { label: 'Under 50 pcs', units: 25 },
  { label: '50 – 200 pcs', units: 50 },
  { label: '200 – 500 pcs', units: 200 },
  { label: '500 – 2,000 pcs', units: 500 },
  { label: '2,000+ pcs', units: 2000 },
] as const

const MAX_IMAGES = 4
const MAX_LINKS = 6
const MAX_PRODUCTS = 12
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type RefTab = 'upload' | 'link' | 'product'
type PickedProduct = { id: string; name: string; slug: string; image: string | null }

interface FormState {
  fullName: string
  phone: string
  companyName: string
  country: string
  industry: string
  monthlyQuantity: string
  tierSlug: string
  targetLaunch: string
  email: string
  message: string
}

const EMPTY: FormState = {
  fullName: '',
  phone: '',
  companyName: '',
  country: 'Bangladesh',
  industry: '',
  monthlyQuantity: '',
  tierSlug: '',
  targetLaunch: '',
  email: '',
  message: '',
}

export interface WholesaleFormTier {
  slug: string
  name: string
  minUnits: number
}

function normaliseLink(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    if (!url.hostname.includes('.')) return null
    return url.toString()
  } catch {
    return null
  }
}

function Chips({
  options,
  value,
  onChange,
  label,
}: {
  options: ReadonlyArray<{ value: string; label: string }>
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <div className="ws-chips" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={`ws-chip-btn${value === option.value ? ' ws-chip-btn--on' : ''}`}
          onClick={() => onChange(value === option.value ? '' : option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function WholesaleForm({ tiers = [] }: { tiers?: WholesaleFormTier[] }) {
  const settings = useStorefrontSettings()
  const whatsapp = whatsAppHref(
    resolveWhatsAppNumber(settings),
    'Hello SPLARO — I have a wholesale enquiry.',
  )
  const [form, setForm] = useState<FormState>(EMPTY)
  const [imageUrls, setImageUrls] = useState<string[]>([])
  const [links, setLinks] = useState<string[]>([])
  const [products, setProducts] = useState<PickedProduct[]>([])
  const [refTab, setRefTab] = useState<RefTab>('upload')
  const [linkDraft, setLinkDraft] = useState('')
  const [linkError, setLinkError] = useState('')
  const [productQuery, setProductQuery] = useState('')
  const [productHits, setProductHits] = useState<PickedProduct[]>([])
  const [searching, setSearching] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState<'new' | 'duplicate' | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const set = (key: keyof FormState) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }))

  useEffect(() => {
    const q = productQuery.trim()
    if (q.length < 2) {
      setProductHits([])
      setSearching(false)
      return
    }
    setSearching(true)
    const controller = new AbortController()
    const id = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(q)}&limit=6`, {
          signal: controller.signal,
        })
        const data = (await res.json().catch(() => ({}))) as { products?: PickedProduct[] }
        setProductHits(res.ok ? (data.products ?? []) : [])
      } catch {
        /* aborted or offline — keep the last results */
      } finally {
        if (!controller.signal.aborted) setSearching(false)
      }
    }, 300)
    return () => {
      controller.abort()
      window.clearTimeout(id)
    }
  }, [productQuery])

  const uploadImages = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, MAX_IMAGES - imageUrls.length)
    if (list.length === 0) return
    setError('')
    setUploading(true)
    try {
      const body = new FormData()
      for (const file of list) body.append('images', file)
      const response = await fetch('/api/wholesale-inquiry/images', { method: 'POST', body })
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean
        urls?: string[]
        error?: string
      }
      if (!response.ok || !payload.ok || !payload.urls?.length) {
        setError(payload.error ?? 'Could not upload. Use JPG, PNG or WebP under 4 MB.')
        return
      }
      setImageUrls((current) => [...current, ...payload.urls!].slice(0, MAX_IMAGES))
    } catch {
      setError('Network error while uploading.')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const addLink = () => {
    const url = normaliseLink(linkDraft)
    if (!url) {
      setLinkError('Enter a valid link')
      return
    }
    setLinkError('')
    setLinks((current) => (current.includes(url) ? current : [...current, url].slice(0, MAX_LINKS)))
    setLinkDraft('')
  }

  const toggleProduct = (product: PickedProduct) => {
    setProducts((current) =>
      current.some((row) => row.id === product.id)
        ? current.filter((row) => row.id !== product.id)
        : [...current, product].slice(0, MAX_PRODUCTS),
    )
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading || uploading) return

    const cleaned = Object.fromEntries(
      Object.entries(form).map(([key, value]) => [key, value.trim()]),
    ) as unknown as FormState
    // Blank optional fields are left out: the API validates whatever is sent,
    // so an empty tierSlug would fail its slug rule.
    const filled = Object.fromEntries(
      Object.entries(cleaned).filter(([, value]) => value !== ''),
    ) as Partial<FormState>
    if (!cleaned.fullName || !cleaned.phone || !cleaned.industry || !cleaned.country) {
      setError('Add your name, phone, business type and country.')
      return
    }
    if (cleaned.email && !EMAIL_PATTERN.test(cleaned.email)) {
      setError('That email does not look right.')
      return
    }

    setError('')
    setLoading(true)
    try {
      const units = QUANTITIES.find((band) => band.label === cleaned.monthlyQuantity)?.units
      const response = await fetch('/api/wholesale-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...filled,
          ...(units ? { monthlyUnits: units } : {}),
          ...(products.length
            ? { productInterest: products.map((p) => p.name).join(', ').slice(0, 200) }
            : {}),
          imageUrls,
          referenceLinks: links,
          productIds: products.map((p) => p.id),
          sourcePath: typeof window !== 'undefined' ? window.location.pathname : '/wholesale',
        }),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        duplicate?: boolean
        referenceCode?: string | null
      }
      if (!response.ok || !payload.ok) {
        setError(payload.error ?? 'Could not send. Please try again.')
        return
      }
      setReference(payload.referenceCode ?? null)
      setSent(payload.duplicate ? 'duplicate' : 'new')
      setForm(EMPTY)
      setImageUrls([])
      setLinks([])
      setProducts([])
    } catch {
      setError('Network error — please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    const duplicate = sent === 'duplicate'
    return (
      <div className="ws-done" role="status">
        {duplicate ? null : (
          <span className="ws-done__icon" aria-hidden="true">
            <Check className="h-5 w-5" strokeWidth={2.4} />
          </span>
        )}
        <h2 className="ws-done__title">{duplicate ? 'Already received' : 'Application sent'}</h2>
        {reference ? (
          <p className="ws-done__ref">
            <span className="ws-done__ref-label">Reference</span>
            <span className="ws-done__ref-code">{reference}</span>
          </p>
        ) : null}
        <p className="ws-muted">
          {duplicate
            ? 'We already have your recent application. '
            : 'We will contact you within one business day. '}
          <a href={whatsapp} target="_blank" rel="noopener noreferrer">
            WhatsApp us
          </a>{' '}
          if it is urgent.
        </p>
        <button type="button" className="ws-btn" onClick={() => setSent(null)}>
          Send another
        </button>
      </div>
    )
  }

  const refCount = imageUrls.length + links.length + products.length

  return (
    <form
      className="ws-apply"
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={error ? 'wholesale-form-error' : undefined}
    >
      <div className="ws-apply__grid">
        <label className="ws-field">
          <span className="ws-field__label">Name *</span>
          <input
            required
            type="text"
            autoComplete="name"
            value={form.fullName}
            onChange={(event) => set('fullName')(event.target.value)}
            className="ws-input"
            maxLength={120}
          />
        </label>
        <label className="ws-field">
          <span className="ws-field__label">Phone / WhatsApp *</span>
          <input
            required
            type="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={(event) => set('phone')(event.target.value)}
            className="ws-input"
            placeholder="01XXXXXXXXX"
            maxLength={32}
          />
        </label>
        <label className="ws-field">
          <span className="ws-field__label">Shop / company</span>
          <input
            type="text"
            autoComplete="organization"
            value={form.companyName}
            onChange={(event) => set('companyName')(event.target.value)}
            className="ws-input"
            maxLength={160}
          />
        </label>
        <label className="ws-field">
          <span className="ws-field__label">Country *</span>
          <input
            required
            type="text"
            autoComplete="country-name"
            value={form.country}
            onChange={(event) => set('country')(event.target.value)}
            className="ws-input"
            maxLength={80}
          />
        </label>
      </div>

      <div className="ws-field ws-field--full">
        <span className="ws-field__label">Business type *</span>
        <Chips
          label="Business type"
          options={INDUSTRIES.map((value) => ({ value, label: value }))}
          value={form.industry}
          onChange={set('industry')}
        />
      </div>

      <div className="ws-field ws-field--full">
        <span className="ws-field__label">Order size</span>
        <Chips
          label="Order size"
          options={QUANTITIES.map((band) => ({ value: band.label, label: band.label }))}
          value={form.monthlyQuantity}
          onChange={set('monthlyQuantity')}
        />
      </div>

      {tiers.length > 0 ? (
        <div className="ws-field ws-field--full">
          <span className="ws-field__label">Programme</span>
          <Chips
            label="Programme"
            options={tiers.map((tier) => ({ value: tier.slug, label: tier.name }))}
            value={form.tierSlug}
            onChange={set('tierSlug')}
          />
        </div>
      ) : null}

      <div className="ws-apply__grid ws-field--full">
        <div className="ws-field">
          <span className="ws-field__label">Needed by</span>
          <WholesaleDatePicker
            label="Needed by"
            value={form.targetLaunch}
            onChange={set('targetLaunch')}
          />
        </div>
        <label className="ws-field">
          <span className="ws-field__label">Email</span>
          <input
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={(event) => set('email')(event.target.value)}
            className="ws-input"
            placeholder="Optional"
            maxLength={160}
          />
        </label>
      </div>

      <div className="ws-field ws-field--full">
        <span className="ws-field__label">
          What you want{refCount > 0 ? <span className="ws-count">{refCount}</span> : null}
        </span>
        <div className="ws-seg" role="tablist" aria-label="Add references">
          {(
            [
              ['upload', 'Upload photo'],
              ['link', 'Paste link'],
              ['product', 'From SPLARO'],
            ] as const
          ).map(([key, text]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={refTab === key}
              className={`ws-seg__btn${refTab === key ? ' ws-seg__btn--on' : ''}`}
              onClick={() => setRefTab(key)}
            >
              {text}
            </button>
          ))}
        </div>

        {refTab === 'upload' ? (
          <div className="ws-photos">
            {imageUrls.map((url) => (
              <div key={url} className="ws-photos__item">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="ws-photos__img" />
                <button
                  type="button"
                  className="ws-photos__remove"
                  aria-label="Remove photo"
                  onClick={() => setImageUrls((current) => current.filter((item) => item !== url))}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2.4} />
                </button>
              </div>
            ))}
            {imageUrls.length < MAX_IMAGES ? (
              <button
                type="button"
                className="ws-photos__add"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="ws-spin" size={20} strokeWidth={2} />
                ) : (
                  <ImagePlus size={20} strokeWidth={1.7} />
                )}
                <span>{uploading ? 'Uploading…' : `Add (${imageUrls.length}/${MAX_IMAGES})`}</span>
              </button>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                if (event.target.files?.length) void uploadImages(event.target.files)
              }}
            />
          </div>
        ) : null}

        {refTab === 'link' ? (
          <div className="ws-refs">
            <div className="ws-inline">
              <input
                type="url"
                inputMode="url"
                className={`ws-input${linkError ? ' ws-input--bad' : ''}`}
                value={linkDraft}
                placeholder="Instagram, Facebook, Drive or any link"
                onChange={(event) => {
                  setLinkDraft(event.target.value)
                  if (linkError) setLinkError('')
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addLink()
                  }
                }}
                aria-label="Reference link"
                disabled={links.length >= MAX_LINKS}
              />
              <button
                type="button"
                className="ws-btn"
                onClick={addLink}
                disabled={!linkDraft.trim() || links.length >= MAX_LINKS}
              >
                <Plus size={16} aria-hidden="true" /> Add
              </button>
            </div>
            {linkError ? <span className="ws-error-text">{linkError}</span> : null}
          </div>
        ) : null}

        {refTab === 'product' ? (
          <div className="ws-refs">
            <label className="ws-search">
              <Search size={16} strokeWidth={2} aria-hidden="true" />
              <input
                type="search"
                className="ws-input"
                value={productQuery}
                onChange={(event) => setProductQuery(event.target.value)}
                placeholder="Search SPLARO products"
                aria-label="Search SPLARO products"
              />
            </label>
            {productQuery.trim().length >= 2 ? (
              <ul className="ws-hits" aria-busy={searching}>
                {productHits.length === 0 ? (
                  <li className="ws-sub ws-hits__empty">{searching ? 'Searching…' : 'No products found'}</li>
                ) : (
                  productHits.map((hit) => {
                    const on = products.some((row) => row.id === hit.id)
                    return (
                      <li key={hit.id}>
                        <button
                          type="button"
                          className={`ws-hit${on ? ' ws-hit--on' : ''}`}
                          aria-pressed={on}
                          onClick={() => toggleProduct(hit)}
                          disabled={!on && products.length >= MAX_PRODUCTS}
                        >
                          {hit.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={hit.image} alt="" className="ws-hit__img" />
                          ) : (
                            <span className="ws-hit__img" aria-hidden="true" />
                          )}
                          <span className="ws-hit__name">{hit.name}</span>
                          {on ? <Check size={16} strokeWidth={2.4} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                        </button>
                      </li>
                    )
                  })
                )}
              </ul>
            ) : null}
          </div>
        ) : null}

        {links.length || products.length ? (
          <ul className="ws-picked">
            {products.map((product) => (
              <li key={product.id} className="ws-picked__item">
                {product.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={product.image} alt="" className="ws-picked__img" />
                ) : null}
                <span>{product.name}</span>
                <button type="button" aria-label={`Remove ${product.name}`} onClick={() => toggleProduct(product)}>
                  <X size={14} strokeWidth={2.2} />
                </button>
              </li>
            ))}
            {links.map((url) => (
              <li key={url} className="ws-picked__item">
                <Link2 size={14} aria-hidden="true" />
                <span>{url.replace(/^https?:\/\//, '')}</span>
                <button
                  type="button"
                  aria-label="Remove link"
                  onClick={() => setLinks((current) => current.filter((item) => item !== url))}
                >
                  <X size={14} strokeWidth={2.2} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <label className="ws-field ws-field--full">
        <span className="ws-field__label">Note</span>
        <textarea
          value={form.message}
          onChange={(event) => set('message')(event.target.value)}
          className="ws-input ws-textarea"
          placeholder="Sizes, colours, branding — anything we should know"
          rows={3}
          maxLength={2000}
        />
      </label>

      {error ? (
        <p id="wholesale-form-error" className="ws-error-text" role="alert">
          {error}
        </p>
      ) : null}

      <div className="ws-apply__actions">
        <button type="submit" className="ws-btn ws-btn--primary" disabled={loading || uploading}>
          {loading ? <Loader2 className="ws-spin" size={16} strokeWidth={2.4} /> : null}
          {loading ? 'Sending…' : 'Send application'}
        </button>
      </div>
    </form>
  )
}
