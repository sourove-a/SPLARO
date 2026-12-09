'use client'

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowUpLeft, Clock3, Search, X } from 'lucide-react'
import { useStorefrontSettings } from '@/components/providers/StorefrontSettingsProvider'
import { safeClientNavigate } from '@/lib/navigation/safe-client-navigate'
import { requestScrollTopOnOverlayUnlock } from '@/lib/navigation/overlay-unlock-scroll'
import { snapDocumentScrollToTop } from '@/lib/navigation/snap-scroll-top'
import { resolveStorefrontAssetUrl } from '@/lib/assets/resolve-asset-url'
import { formatBDT } from '@/lib/utils/currency'
import { useOverlayScrollLock } from '@/hooks/useOverlayScrollLock'
import { cn } from '@/lib/utils/cn'

interface SearchModalProps {
  isOpen: boolean
  onClose: () => void
  /** desktop = expand beside nav; mobile = full header row + full-screen sheet */
  variant?: 'mobile' | 'desktop'
}

type SuggestProduct = {
  id: string
  name: string
  slug: string
  image?: string | null
  price?: number
  compareAtPrice?: number | null
}

type Option =
  | { kind: 'go'; term: string }
  | { kind: 'term'; term: string }
  | { kind: 'recent'; term: string }
  | { kind: 'product'; product: SuggestProduct }

const RECENT_KEY = 'splaro:recent-searches'
const RECENT_MAX = 6
const CLOSE_MS = 170

function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

function writeRecent(list: string[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)))
  } catch {
    /* private mode / blocked storage — recents are a convenience only */
  }
}

/** Typed part stays regular, the rest of the word reads bold (Shopify / Shop app). */
function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <span className="site-header-search__match">{text.slice(at, at + query.length)}</span>
      {text.slice(at + query.length)}
    </>
  )
}

/** Inline header search — Shopify-style predictive search. */
export function SearchModal({ isOpen, onClose, variant = 'mobile' }: SearchModalProps) {
  const router = useRouter()
  const settings = useStorefrontSettings()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [suggestProducts, setSuggestProducts] = useState<SuggestProduct[]>([])
  const [suggestTerms, setSuggestTerms] = useState<string[]>([])
  const [suggestLoading, setSuggestLoading] = useState(false)
  const [recent, setRecent] = useState<string[]>([])
  const [active, setActive] = useState(-1)
  const [closing, setClosing] = useState(false)
  const [sheetTop, setSheetTop] = useState<number | null>(null)
  /** Avoid the opening click/pointerup landing on the full-screen dismiss layer. */
  const [dismissArmed, setDismissArmed] = useState(false)
  const isDesktop = variant === 'desktop'
  // Desktop inline search must not body-pin — fixed header jumped like a dropdown.
  useOverlayScrollLock(isOpen && !isDesktop)

  const categories = useMemo(
    () =>
      (settings.config.headerNav ?? [])
        .filter((item) => !item.hidden && item.href && item.href !== '/' && item.href !== '/shop')
        .slice(0, 8),
    [settings.config.headerNav],
  )

  const requestClose = useCallback(() => {
    if (closing) return
    const reduce =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      onClose()
      return
    }
    setClosing(true)
    window.setTimeout(onClose, CLOSE_MS)
  }, [closing, onClose])

  useEffect(() => {
    if (!isOpen) {
      setDismissArmed(false)
      setClosing(false)
      return
    }
    setRecent(readRecent())
    const arm = window.setTimeout(() => setDismissArmed(true), 320)
    return () => window.clearTimeout(arm)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, requestClose])

  // The mobile sheet starts right under the header (top bar height varies).
  useLayoutEffect(() => {
    if (!isOpen || isDesktop) return
    const measure = () => {
      const header = rootRef.current?.closest('[data-header-chrome]')
      if (header) setSheetTop(Math.round(header.getBoundingClientRect().bottom))
    }
    measure()
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [isOpen, isDesktop])

  useLayoutEffect(() => {
    if (!isOpen) {
      setQuery('')
      setSuggestProducts([])
      setSuggestTerms([])
      setSuggestLoading(false)
      setActive(-1)
      return
    }
    // Never autoFocus — browser scroll-into-view fights scroll-lock and jerks the header.
    const focusInput = () => inputRef.current?.focus({ preventScroll: true })
    focusInput()
    const raf = requestAnimationFrame(focusInput)
    const t = window.setTimeout(focusInput, 120)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const q = query.trim()
    setActive(-1)
    if (q.length < 2) {
      setSuggestProducts([])
      setSuggestTerms([])
      setSuggestLoading(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setSuggestLoading(true)
    const debounce = window.setTimeout(() => {
      void fetch(`/api/search/suggest?q=${encodeURIComponent(q)}&limit=6`, {
        signal: controller.signal,
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload: { products?: SuggestProduct[]; popularTerms?: string[] } | null) => {
          if (cancelled) return
          setSuggestProducts(payload?.products ?? [])
          setSuggestTerms(
            (payload?.popularTerms ?? [])
              .filter((t) => t.trim().toLowerCase() !== q.toLowerCase())
              .slice(0, 3),
          )
        })
        .catch(() => {
          if (!cancelled) {
            setSuggestProducts([])
            setSuggestTerms([])
          }
        })
        .finally(() => {
          if (!cancelled) setSuggestLoading(false)
        })
    }, 180)

    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(debounce)
    }
  }, [isOpen, query])

  const rememberTerm = (term: string) => {
    const q = term.trim()
    if (q.length < 2) return
    const next = [q, ...recent.filter((t) => t.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX)
    setRecent(next)
    writeRecent(next)
  }

  const removeRecent = (term: string) => {
    const next = recent.filter((t) => t !== term)
    setRecent(next)
    writeRecent(next)
    inputRef.current?.focus({ preventScroll: true })
  }

  const clearRecent = () => {
    setRecent([])
    writeRecent([])
    inputRef.current?.focus({ preventScroll: true })
  }

  function goSearch(term: string) {
    const q = term.trim()
    if (!q) return
    rememberTerm(q)
    requestScrollTopOnOverlayUnlock()
    safeClientNavigate(router, `/search?q=${encodeURIComponent(q)}`)
    onClose()
    snapDocumentScrollToTop()
  }

  function goProduct(slug: string) {
    rememberTerm(query)
    requestScrollTopOnOverlayUnlock()
    onClose()
    safeClientNavigate(router, `/products/${slug}`)
    snapDocumentScrollToTop()
  }

  function goCategory(href: string) {
    requestScrollTopOnOverlayUnlock()
    onClose()
    safeClientNavigate(router, href)
    snapDocumentScrollToTop()
  }

  const trimmed = query.trim()
  const typing = trimmed.length >= 2

  const options: Option[] = useMemo(() => {
    if (!typing) return recent.map((term) => ({ kind: 'recent' as const, term }))
    return [
      { kind: 'go' as const, term: trimmed },
      ...suggestTerms.map((term) => ({ kind: 'term' as const, term })),
      ...suggestProducts.map((product) => ({ kind: 'product' as const, product })),
    ]
  }, [typing, recent, trimmed, suggestTerms, suggestProducts])

  const activate = (option: Option) => {
    if (option.kind === 'product') goProduct(option.product.slug)
    else goSearch(option.term)
  }

  const optionId = (i: number) => `${listId}-opt-${i}`

  if (!isOpen) return null

  const showPanel = isDesktop ? typing || recent.length > 0 || categories.length > 0 : true
  let index = -1
  const rowProps = (option: Option) => {
    index += 1
    const i = index
    return {
      id: optionId(i),
      role: 'option' as const,
      'aria-selected': active === i,
      'data-active': active === i ? 'true' : undefined,
      style: { '--i': Math.min(i, 10) } as CSSProperties,
      onMouseEnter: () => setActive(i),
      onClick: (event: ReactMouseEvent) => {
        event.preventDefault()
        activate(option)
      },
    }
  }

  const body = (
    <>
      {!typing ? (
        <>
          {recent.length > 0 ? (
            <section className="site-header-search__section">
              <div className="site-header-search__section-head">
                <span>Recent searches</span>
                <button type="button" className="site-header-search__text-btn" onClick={clearRecent}>
                  Clear
                </button>
              </div>
              <ul className="site-header-search__list">
                {recent.map((term) => {
                  const option: Option = { kind: 'recent', term }
                  const props = rowProps(option)
                  return (
                    <li key={term} className="site-header-search__recent" style={props.style}>
                      <a href={`/search?q=${encodeURIComponent(term)}`} className="site-header-search__row-link" {...props}>
                        <Clock3 className="site-header-search__row-icon" strokeWidth={1.6} aria-hidden />
                        <span className="site-header-search__row-text">{term}</span>
                      </a>
                      <button
                        type="button"
                        className="site-header-search__row-remove"
                        aria-label={`Remove ${term}`}
                        onClick={() => removeRecent(term)}
                      >
                        <X strokeWidth={1.75} aria-hidden />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          {categories.length > 0 ? (
            <section className="site-header-search__section">
              <div className="site-header-search__section-head">
                <span>Shop by category</span>
              </div>
              <div className="site-header-search__chips">
                {categories.map((item, i) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    scroll={false}
                    className="site-header-search__chip"
                    style={{ '--i': i } as CSSProperties}
                    onClick={(event) => {
                      event.preventDefault()
                      goCategory(item.href)
                    }}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : (
        <>
          <ul className="site-header-search__list">
            <li>
              <a href={`/search?q=${encodeURIComponent(trimmed)}`} className="site-header-search__row-link site-header-search__go" {...rowProps({ kind: 'go', term: trimmed })}>
                <Search className="site-header-search__row-icon" strokeWidth={1.6} aria-hidden />
                <span className="site-header-search__row-text">
                  Search for <strong>&ldquo;{trimmed}&rdquo;</strong>
                </span>
              </a>
            </li>
            {suggestTerms.map((term) => (
              <li key={`t-${term}`}>
                <a href={`/search?q=${encodeURIComponent(term)}`} className="site-header-search__row-link" {...rowProps({ kind: 'term', term })}>
                  <Search className="site-header-search__row-icon" strokeWidth={1.6} aria-hidden />
                  <span className="site-header-search__row-text">
                    <Highlight text={term} query={trimmed} />
                  </span>
                  <ArrowUpLeft className="site-header-search__row-fill" strokeWidth={1.6} aria-hidden />
                </a>
              </li>
            ))}
          </ul>

          {suggestProducts.length > 0 ? (
            <section className="site-header-search__section">
              <div className="site-header-search__section-head">
                <span>Products</span>
              </div>
              <ul className="site-header-search__list">
                {suggestProducts.map((product) => {
                  const img = resolveStorefrontAssetUrl(product.image)
                  const onSale =
                    product.compareAtPrice != null &&
                    product.price != null &&
                    product.compareAtPrice > product.price
                  return (
                    <li key={product.id}>
                      <a
                        href={`/products/${product.slug}`}
                        className="site-header-search__product"
                        {...rowProps({ kind: 'product', product })}
                      >
                        <span className="site-header-search__thumb">
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt="" loading="lazy" decoding="async" />
                          ) : null}
                        </span>
                        <span className="site-header-search__product-text">
                          <span className="site-header-search__product-name">
                            <Highlight text={product.name} query={trimmed} />
                          </span>
                          {product.price != null ? (
                            <span className="site-header-search__product-price">
                              {formatBDT(product.price)}
                              {onSale ? <s>{formatBDT(product.compareAtPrice)}</s> : null}
                            </span>
                          ) : null}
                        </span>
                      </a>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : suggestLoading ? (
            <div className="site-header-search__skeleton" aria-live="polite" aria-label="Searching">
              {[0, 1, 2].map((i) => (
                <span key={i} className="site-header-search__skeleton-row" style={{ '--i': i } as CSSProperties}>
                  <span className="site-header-search__skeleton-thumb" />
                  <span className="site-header-search__skeleton-lines">
                    <span />
                    <span />
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <p className="site-header-search__hint" aria-live="polite">
              No products match &ldquo;{trimmed}&rdquo;
            </p>
          )}
        </>
      )}
    </>
  )

  const panel = showPanel ? (
    <div
      id={listId}
      className={cn(
        isDesktop ? 'site-header-search__panel' : 'site-header-search__sheet',
        closing && 'is-closing',
      )}
      role="listbox"
      aria-label="Search suggestions"
      data-lenis-prevent
      style={!isDesktop && sheetTop != null ? ({ '--search-sheet-top': `${sheetTop}px` } as CSSProperties) : undefined}
    >
      <div className="site-header-search__sheet-inner">{body}</div>
    </div>
  ) : null

  return (
    <>
      {isDesktop && dismissArmed ? (
        <button
          type="button"
          className="site-header-search__dismiss"
          aria-label="Close search"
          tabIndex={-1}
          onClick={requestClose}
        />
      ) : null}

      <div
        ref={rootRef}
        className={cn(
          'site-header-search',
          isDesktop ? 'site-header-search--desktop' : 'site-header-search--mobile',
          closing && 'is-closing',
        )}
        role="search"
        data-lenis-prevent
      >
        <div className="site-header-search__row">
          <label className="site-header-search__field">
            <span className="site-header-search__field-shine" aria-hidden />
            <Search className="site-header-search__icon" strokeWidth={1.4} aria-hidden />
            <input
              ref={inputRef}
              type="text"
              inputMode="search"
              role="combobox"
              name="splaro-header-q"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SPLARO"
              className="site-header-search__input"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="search"
              aria-autocomplete="list"
              aria-expanded={Boolean(panel)}
              aria-controls={panel ? listId : undefined}
              aria-activedescendant={active >= 0 ? optionId(active) : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  e.nativeEvent.stopImmediatePropagation()
                  requestClose()
                } else if (e.key === 'ArrowDown' && options.length) {
                  e.preventDefault()
                  setActive((i) => (i + 1) % options.length)
                } else if (e.key === 'ArrowUp' && options.length) {
                  e.preventDefault()
                  setActive((i) => (i <= 0 ? options.length - 1 : i - 1))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  const picked = active >= 0 ? options[active] : undefined
                  if (picked) activate(picked)
                  else goSearch(query)
                }
              }}
            />
            {query ? (
              <button
                type="button"
                className="site-header-search__clear"
                aria-label="Clear"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus({ preventScroll: true })
                }}
              >
                <X strokeWidth={1.75} aria-hidden />
              </button>
            ) : null}
          </label>

          <button
            type="button"
            className="site-header-search__close"
            aria-label="Close search"
            onClick={requestClose}
          >
            <X strokeWidth={1.45} aria-hidden />
          </button>
        </div>

        {isDesktop ? panel : null}
      </div>

      {!isDesktop && panel && typeof document !== 'undefined' ? createPortal(panel, document.body) : null}
    </>
  )
}
