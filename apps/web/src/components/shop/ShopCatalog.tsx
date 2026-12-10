'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { flushSync } from 'react-dom'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from '@/lib/motion/react'
import { X } from 'lucide-react'
import { ShopFilterBar, type ShopGridDensity } from '@/components/shop/ShopFilterBar'
import { SplaroProductCard } from '@/components/product/ProductCard/SplaroProductCard'
import { ProductCardSkeleton } from '@/components/product/ProductCard/ProductCardSkeleton'
import { buildQuickViewProduct } from '@/lib/catalog/quick-view-product'
import { storefrontToCardData } from '@/lib/catalog/product-card-map'
import {
  buildListingSearchParams,
  buildScopedListingAttempts,
  LISTING_PAGE_SIZE,
  type ScopedListingScope,
} from '@/lib/catalog/listing'
import {
  isMobilePriceRangeActive,
  isDefaultSort,
  type CatalogSortOption,
} from '@/lib/shop/mobile-filter'
import {
  compareProductsBySort,
  findPriceBandByLabel,
  getDefaultPriceLabel,
  getDefaultSortLabel,
  matchesPriceBand,
} from '@/lib/shop/filter-config'
import { useStorefrontSettings } from '@/components/providers/StorefrontSettingsProvider'
import { useCartStore } from '@/store/cartStore'
import { useUiStore } from '@/store/uiStore'
import { productSlug } from '@/lib/catalog/index'
import {
  colorGroup,
  getShopColorOptions,
  getShopSizeOptions,
  isStorefrontBestSeller,
  isStorefrontNewArrival,
  type Category,
  type StorefrontProduct,
} from '@/data/storefront'
import { isStorefrontProductInStock, resolveQuickAddVariant } from '@/lib/catalog/index'
import { sanitizeStorefrontProduct } from '@/lib/assets/images'
import { sanitizeStorefrontProductCode } from '@/lib/catalog/storefront-sanitize'
import type { CachedCatalog, CatalogSource } from '@/lib/catalog/server'
import { useCatalogChannels } from '@/lib/storefront/catalog-channels'
import { deriveShopFilterCategories } from '@/lib/catalog/shop-categories'
import { useMobileViewport, useMounted } from '@/lib/hooks/use-mobile-viewport'
import { cn } from '@/lib/utils/cn'
import { formatItemRange } from '@/lib/utils/pluralize'
import { trackViewItemList } from '@/lib/analytics/meta-pixel'

const ProductQuickView = dynamic(
  () =>
    import('@/components/product/ProductQuickView/ProductQuickView').then((m) => m.ProductQuickView),
  { ssr: false },
)

const PAGE_SIZE = LISTING_PAGE_SIZE
const HOMEPAGE_PRODUCT_LIMIT = 8
const GRID_EASE = [0.16, 1, 0.3, 1] as const

type FilterKey = 'color' | 'size' | 'price' | 'sort' | null

export type ShopCatalogPreset = 'new-arrivals' | 'best-sellers'

interface ShopCatalogProps {
  initialCategory?: Category
  category?: Category
  onCategoryChange?: (category: Category) => void
  showStickyBar?: boolean
  initialCatalog?: CachedCatalog
  catalogPreset?: ShopCatalogPreset
  initialSort?: CatalogSortOption
  collectionSlug?: string
  parentCategorySlug?: string
  categorySlug?: string
  listingMode?: 'full' | 'scoped' | 'paged'
  layout?: 'default' | 'homepage'
}

type ShopProduct = StorefrontProduct & { slug?: string }

function getProductHref(product: ShopProduct) {
  return `/products/${product.slug ?? productSlug(product)}`
}

function resolveCardProductCode(product: ShopProduct) {
  const direct = product.code?.trim()
  if (direct) return direct
  const sku = sanitizeStorefrontProductCode(
    (product as ShopProduct & { sku?: string }).sku,
    product.slug ?? productSlug(product),
  )
  if (sku) return sku
  return product.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || undefined
}

export function ShopCatalog({
  initialCategory = 'All',
  category: controlledCategory,
  onCategoryChange,
  showStickyBar = true,
  initialCatalog,
  catalogPreset,
  initialSort = 'Default',
  collectionSlug,
  parentCategorySlug,
  categorySlug,
  listingMode = 'full',
  layout = 'default',
}: ShopCatalogProps) {
  const isHomepage = layout === 'homepage'
  const isMobile = useMobileViewport()
  const mounted = useMounted()
  const router = useRouter()
  const homepageProductLimit = HOMEPAGE_PRODUCT_LIMIT
  const priorityCount = mounted && isMobile ? 2 : 4
  const addItem = useCartStore((state) => state.addItem)
  const setCartOpen = useUiStore((state) => state.setCartOpen)
  const scopedParentSlug = parentCategorySlug
  const useApiListing =
    listingMode === 'paged' ||
    (listingMode === 'scoped' && Boolean(scopedParentSlug || categorySlug || collectionSlug))
  const listingAttempts = useMemo(
    () =>
      buildScopedListingAttempts({
        ...(scopedParentSlug ? { parentCategorySlug: scopedParentSlug } : {}),
        ...(categorySlug ? { categorySlug } : {}),
        ...(collectionSlug ? { collectionSlug } : {}),
      }),
    [scopedParentSlug, categorySlug, collectionSlug],
  )
  const listingQueryRef = useRef<ScopedListingScope | null>(listingAttempts[0] ?? null)
  const { config } = useStorefrontSettings()
  const shopFilters = config.shopFilters!
  const defaultSortLabel = getDefaultSortLabel(shopFilters)
  const defaultPriceLabel = getDefaultPriceLabel(shopFilters)

  const [activeCategory, setActiveCategory] = useState<Category>(initialCategory)
  const [openFilter, setOpenFilter] = useState<FilterKey>(null)
  const [selectedColor, setSelectedColor] = useState('All')
  const [selectedSize, setSelectedSize] = useState('All')
  const [selectedPrice, setSelectedPrice] = useState(() => getDefaultPriceLabel(shopFilters))
  const [mobilePriceMin, setMobilePriceMin] = useState<number | null>(null)
  const [mobilePriceMax, setMobilePriceMax] = useState<number | null>(null)
  const [sortBy, setSortBy] = useState<CatalogSortOption>(() =>
    initialSort === 'Default' ? getDefaultSortLabel(shopFilters) : initialSort,
  )
  const [catalogSource, setCatalogSource] = useState<CatalogSource>(initialCatalog?.source ?? 'api')
  const [catalogProducts, setCatalogProducts] = useState<ShopProduct[]>(
    (initialCatalog?.products ?? []).map(sanitizeStorefrontProduct),
  )
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [apiPage, setApiPage] = useState(initialCatalog?.page ?? 1)
  const [apiTotalPages, setApiTotalPages] = useState(initialCatalog?.totalPages ?? 1)
  const [apiTotal, setApiTotal] = useState(initialCatalog?.total ?? initialCatalog?.products?.length ?? 0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [isCatalogLoading, setIsCatalogLoading] = useState(() => {
    const hasProducts = (initialCatalog?.products?.length ?? 0) > 0
    if (hasProducts) return false
    if (initialCatalog?.source === 'empty' || initialCatalog?.source === 'api-unavailable') {
      return false
    }
    return true
  })
  /** Optimistic skeleton while category pills navigate to /c/* (Next can skip loading.tsx when prefetched). */
  const [isNavPending, setIsNavPending] = useState(false)
  const [quickViewProduct, setQuickViewProduct] = useState<ShopProduct | null>(null)
  const [gridDensity, setGridDensity] = useState<ShopGridDensity>(2)
  const productGridRef = useRef<HTMLDivElement>(null)
  // Animations of the density switch in flight, so a second tap can stop them.
  const densityMotionRef = useRef<Animation[]>([])
  const reduceMotion = useReducedMotion()
  const loadMoreSkeletonCount = gridDensity === 1 ? 2 : 4

  /*
   * Switching one-up ↔ two-up used to swap the grid in a single frame. Now the
   * grid dips out for ~0.1s, the new layout is applied while it is invisible,
   * and the cards on screen settle in with a short stagger.
   *
   * A shared-element morph (View Transitions) was tried first and dropped:
   * cells change aspect ratio between the two layouts, so the snapshots
   * stretch and the product name ghosts at double size mid-flight. Opacity
   * and translate never distort type, and both stay on the compositor.
   */
  const changeGridDensity = useCallback(
    (next: ShopGridDensity) => {
      // A newer tap wins. Cancelling a pending dip also drops its switch.
      densityMotionRef.current.forEach((animation) => animation.cancel())
      densityMotionRef.current = []
      if (next === gridDensity) return

      const grid = productGridRef.current
      // Keep the card the shopper was looking at in the same place on screen;
      // otherwise the reflow scrolls a different product under their eyes.
      const cells = Array.from(grid?.children ?? []) as HTMLElement[]
      const anchor = cells.find((cell) => cell.getBoundingClientRect().bottom > 80) ?? null
      const anchorTop = anchor?.getBoundingClientRect().top ?? 0

      const apply = () => {
        flushSync(() => setGridDensity(next))
        if (!anchor) return
        const drift = anchor.getBoundingClientRect().top - anchorTop
        if (Math.abs(drift) > 1) window.scrollBy({ top: drift, behavior: 'instant' })
      }

      if (!grid || reduceMotion || typeof grid.animate !== 'function') {
        apply()
        return
      }

      const dip = grid.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 110,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
      })
      densityMotionRef.current = [dip]

      dip.finished
        .then(() => {
          apply()
          const viewHeight = window.innerHeight
          const onScreen = (Array.from(grid.children) as HTMLElement[]).filter((cell) => {
            const rect = cell.getBoundingClientRect()
            return rect.bottom > 0 && rect.top < viewHeight
          })
          const settle = onScreen.map((cell, index) =>
            cell.animate(
              [
                { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              ],
              {
                duration: 420,
                delay: Math.min(index, 5) * 40,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'backwards',
              },
            ),
          )
          // Same frame as the settle start, so the grid never flashes back.
          dip.cancel()
          densityMotionRef.current = settle
        })
        // Rejected only when a newer tap cancelled this dip.
        .catch(() => undefined)
    },
    [gridDensity, reduceMotion],
  )
  const showProductSkeleton =
    isNavPending || (isCatalogLoading && catalogProducts.length === 0)
  const catalogProductsRef = useRef(catalogProducts)
  catalogProductsRef.current = catalogProducts
  const catalogChannels = useCatalogChannels()
  const filterCategories = useMemo(
    () => deriveShopFilterCategories(catalogChannels, catalogProducts),
    [catalogChannels, catalogProducts],
  )
  const [, startFilterTransition] = useTransition()

  useEffect(() => {
    let cancelled = false
    const MAX_ATTEMPTS = 2

    const applyCatalog = (data: { products?: StorefrontProduct[]; source?: CatalogSource }) => {
      if (data.products?.length) {
        setCatalogProducts(data.products.map(sanitizeStorefrontProduct))
        setCatalogSource('api')
        setIsCatalogLoading(false)
        return true
      }
      if (data.source && data.source !== 'api-unavailable') {
        setCatalogSource(data.source)
      }
      return false
    }

    const load = async (attempt = 0) => {
      try {
        // Paged / scoped PLP must never hit unscoped /api/products (full catalog dump).
        const scopes = useApiListing ? listingAttempts : []
        if (useApiListing && !scopes.length) {
          setIsCatalogLoading(false)
          return
        }

        let networkFail = false
        for (const scope of scopes.length ? scopes : [null]) {
          const listingParams = scope
            ? buildListingSearchParams({ page: 1, limit: PAGE_SIZE, ...scope })
            : null
          const res = await fetch(
            listingParams ? `/api/products?${listingParams.toString()}` : '/api/products',
            { cache: 'no-store' },
          )
          const data = (await res.json()) as {
            products?: StorefrontProduct[]
            source?: CatalogSource
            totalPages?: number
            page?: number
          }
          if (cancelled) return
          if (!res.ok) {
            networkFail = true
            continue
          }
          if (applyCatalog(data)) {
            if (scope) listingQueryRef.current = scope
            if (useApiListing) {
              setApiPage(data.page ?? 1)
              setApiTotalPages(data.totalPages ?? 1)
              if (typeof (data as { total?: number }).total === 'number') {
                setApiTotal((data as { total: number }).total)
              } else if (data.products?.length) {
                setApiTotal(data.products.length)
              }
            }
            return
          }
        }

        if (networkFail && attempt < MAX_ATTEMPTS - 1) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)))
          return load(attempt + 1)
        }
        // Honest empty vs offline — never label a successful empty catalog as API down.
        if (!catalogProductsRef.current.length) {
          setCatalogSource(networkFail ? 'api-unavailable' : 'empty')
        }
        setIsCatalogLoading(false)
      } catch {
        if (cancelled) return
        if (attempt < MAX_ATTEMPTS - 1) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)))
          return load(attempt + 1)
        }
        if (!catalogProductsRef.current.length) {
          setCatalogSource('api-unavailable')
        }
        setIsCatalogLoading(false)
      }
    }

    const hasSsrCatalog =
      initialCatalog?.source === 'api' && (initialCatalog.products?.length ?? 0) > 0

    // Homepage preview is fixed at 8 — skip idle full-catalog refresh (Instagram-style).
    if (isHomepage && hasSsrCatalog) {
      setIsCatalogLoading(false)
      return () => {
        cancelled = true
      }
    }

    if (hasSsrCatalog) {
      // The SSR payload is already the requested catalog. Re-fetching the full
      // listing immediately after hydration duplicates transfer and API work.
      setIsCatalogLoading(false)
      return () => {
        cancelled = true
      }
    }

    // Empty scoped SSR stays empty/scoped — do not fall through to full shop.
    setIsCatalogLoading(true)
    void load()
    return () => {
      cancelled = true
    }
  }, [
    initialCatalog?.source,
    initialCatalog?.products.length,
    isHomepage,
    useApiListing,
    scopedParentSlug,
    listingAttempts,
    collectionSlug,
    categorySlug,
  ])

  useEffect(() => {
    if (!initialCatalog) return
    setCatalogSource(initialCatalog.source)
    setCatalogProducts(initialCatalog.products.map(sanitizeStorefrontProduct))
    setApiPage(initialCatalog.page ?? 1)
    setApiTotalPages(initialCatalog.totalPages ?? 1)
    setApiTotal(initialCatalog.total ?? initialCatalog.products.length)
    setVisibleCount(PAGE_SIZE)
  }, [initialCatalog])

  useEffect(() => {
    if (controlledCategory !== undefined) return
    setActiveCategory(initialCategory)
  }, [initialCategory, controlledCategory])

  const currentCategory = controlledCategory ?? activeCategory

  useEffect(() => {
    if (controlledCategory !== undefined) return
    if (!filterCategories.includes(currentCategory)) {
      setActiveCategory('All')
    }
  }, [filterCategories, currentCategory, controlledCategory])

  const updateCategory = (category: Category) => {
    // Paged /shop: navigate to department PLP instead of filtering a full dump in-memory.
    if (listingMode === 'paged') {
      if (category === 'All') {
        if (controlledCategory === undefined) setActiveCategory('All')
        onCategoryChange?.('All')
        startFilterTransition(() => {
          setOpenFilter(null)
          setSelectedColor('All')
          setSelectedSize('All')
          setVisibleCount(PAGE_SIZE)
        })
        return
      }
      const href = catalogChannels.find((channel) => channel.shopCategory === category)?.href
      if (href) {
        // Paint skeleton first — prefetched RSC can swap pages before loading.tsx appears.
        setIsNavPending(true)
        requestAnimationFrame(() => {
          startFilterTransition(() => {
            router.push(href)
          })
        })
        return
      }
    }

    if (controlledCategory === undefined) setActiveCategory(category)
    onCategoryChange?.(category)
    startFilterTransition(() => {
      setOpenFilter(null)
      setSelectedColor('All')
      setSelectedSize('All')
      setVisibleCount(PAGE_SIZE)
    })
  }

  const addProductToBag = (
    product: ShopProduct,
    size = product.sizes[0],
    color = product.colors[0],
    openCart = true,
  ) => {
    const variant = resolveQuickAddVariant(product, size, color)
    const colorHex = (variant?.colorHex ?? color)?.toLowerCase()
    const colorLabel =
      product.colorOptions?.find((option) => option.hex.toLowerCase() === colorHex)?.name ??
      colorHex
    addItem({
      productId: product.id,
      quantity: 1,
      name: product.name,
      price: product.price,
      image: product.image,
      slug: product.slug ?? productSlug(product),
      ...(variant ? { variantId: variant.id } : {}),
      ...(variant?.size ?? size ? { size: variant?.size ?? size } : {}),
      ...(colorLabel ? { color: colorLabel } : {}),
    })
    if (openCart) setCartOpen(true)
  }

  const catalogPriceBounds = useMemo(() => {
    const prices = catalogProducts.map((product) => product.price)
    if (!prices.length) return { min: 0, max: 50000 }
    const min = Math.floor(Math.min(...prices) / 100) * 100
    const max = Math.ceil(Math.max(...prices) / 100) * 100
    return { min, max: Math.max(max, min + 1000) }
  }, [catalogProducts])

  const mobilePriceRangeActive = isMobilePriceRangeActive(
    mobilePriceMin,
    mobilePriceMax,
    catalogPriceBounds,
  )

  const filteredProducts = useMemo(() => {
    const visible = catalogProducts.filter((product) => {
      if (catalogPreset === 'new-arrivals' && !isStorefrontNewArrival(product)) return false
      if (catalogPreset === 'best-sellers' && !isStorefrontBestSeller(product)) return false
      const categoryMatch = currentCategory === 'All' || product.category === currentCategory
      const sizeMatch = selectedSize === 'All' || product.sizes.includes(selectedSize)
      const colorMatch =
        selectedColor === 'All' ||
        product.colors.some((color) => colorGroup(color) === selectedColor)
      const productPrice = product.price
      const priceBand = findPriceBandByLabel(shopFilters, selectedPrice)
      const priceMatch = mobilePriceRangeActive
        ? productPrice >= (mobilePriceMin ?? catalogPriceBounds.min) &&
          productPrice <= (mobilePriceMax ?? catalogPriceBounds.max)
        : !priceBand || priceBand.id === 'all'
          ? true
          : matchesPriceBand(productPrice, priceBand)
      return categoryMatch && sizeMatch && colorMatch && priceMatch
    })

    return [...visible].sort((a, b) =>
      compareProductsBySort(a, b, sortBy, shopFilters, (product) =>
        isStorefrontBestSeller(product as StorefrontProduct),
      ),
    )
  }, [
    catalogPreset,
    catalogPriceBounds.max,
    catalogPriceBounds.min,
    catalogProducts,
    currentCategory,
    mobilePriceMax,
    mobilePriceMin,
    mobilePriceRangeActive,
    selectedColor,
    selectedPrice,
    selectedSize,
    shopFilters,
    sortBy,
  ])

  const visibleProducts = useMemo(() => {
    const slice = filteredProducts.slice(0, visibleCount)
    return isHomepage ? slice.slice(0, homepageProductLimit) : slice
  }, [filteredProducts, homepageProductLimit, isHomepage, visibleCount])

  const itemListKeyRef = useRef('')
  useEffect(() => {
    if (!visibleProducts.length) return
    const listId = isHomepage
      ? 'homepage'
      : catalogPreset || collectionSlug || categorySlug || currentCategory || 'shop'
    const listName = isHomepage
      ? 'Homepage'
      : catalogPreset === 'new-arrivals'
        ? 'New Arrivals'
        : catalogPreset === 'best-sellers'
          ? 'Best Sellers'
          : currentCategory !== 'All'
            ? currentCategory
            : 'Shop'
    const key = `${listId}:${visibleProducts.map((product) => product.id).join(',')}`
    if (itemListKeyRef.current === key) return
    itemListKeyRef.current = key
    trackViewItemList({
      listId,
      listName,
      items: visibleProducts.slice(0, 24).map((product, index) => ({
        id: product.id,
        name: product.name,
        price: product.price,
        quantity: 1,
        brand: 'SPLARO',
        index,
        listId,
        listName,
        ...(product.category ? { category: product.category } : {}),
        ...(product.categoryName && product.categoryName !== product.category
          ? { category2: product.categoryName }
          : {}),
      })),
    })
  }, [
    catalogPreset,
    categorySlug,
    collectionSlug,
    currentCategory,
    isHomepage,
    visibleProducts,
  ])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [currentCategory, mobilePriceMax, mobilePriceMin, selectedColor, selectedPrice, selectedSize, sortBy])

  const sizeOptions = useMemo(
    () => getShopSizeOptions(catalogProducts, currentCategory),
    [catalogProducts, currentCategory],
  )

  const colorOptions = useMemo(
    () => getShopColorOptions(catalogProducts, currentCategory),
    [catalogProducts, currentCategory],
  )

  useEffect(() => {
    if (sizeOptions.includes(selectedSize)) return
    setSelectedSize('All')
  }, [sizeOptions, selectedSize])

  useEffect(() => {
    if (colorOptions.includes(selectedColor)) return
    setSelectedColor('All')
  }, [colorOptions, selectedColor])

  const clearFilters = () => {
    if (controlledCategory === undefined) setActiveCategory('All')
    onCategoryChange?.('All')
    startFilterTransition(() => {
      setSelectedColor('All')
      setSelectedSize('All')
      setSelectedPrice(defaultPriceLabel)
      setMobilePriceMin(null)
      setMobilePriceMax(null)
      setSortBy(defaultSortLabel)
      setOpenFilter(null)
      setVisibleCount(PAGE_SIZE)
    })
  }

  const applyFilterChange = useCallback(
    (update: () => void) => {
      startFilterTransition(update)
    },
    [startFilterTransition],
  )

  const fetchMoreFromApi = useCallback(async () => {
    if (!useApiListing || loadingMore || apiPage >= apiTotalPages) return false

    setLoadingMore(true)
    try {
      const nextPage = apiPage + 1
      const scope = listingQueryRef.current ?? listingAttempts[0]
      const params = buildListingSearchParams({
        page: nextPage,
        limit: PAGE_SIZE,
        ...(scope ?? {
          ...(collectionSlug && !scopedParentSlug ? { collectionSlug } : {}),
          ...(scopedParentSlug ? { parentCategorySlug: scopedParentSlug } : {}),
          ...(categorySlug && categorySlug !== scopedParentSlug ? { categorySlug } : {}),
        }),
      })
      const res = await fetch(`/api/products?${params.toString()}`, { cache: 'no-store' })
      if (!res.ok) return false
      const data = (await res.json()) as {
        products?: ShopProduct[]
        totalPages?: number
        total?: number
        page?: number
      }
      const incoming = (data.products ?? []).map(sanitizeStorefrontProduct)
      if (!incoming.length) {
        setApiTotalPages(apiPage)
        return false
      }

      setCatalogProducts((current) => {
        const seen = new Set(current.map((product) => product.id))
        const merged = [...current]
        for (const product of incoming) {
          if (!seen.has(product.id)) merged.push(product)
        }
        return merged
      })
      setApiPage(data.page ?? nextPage)
      setApiTotalPages(data.totalPages ?? apiTotalPages)
      if (typeof data.total === 'number') setApiTotal(data.total)
      if (incoming.length < PAGE_SIZE) {
        setApiTotalPages(data.page ?? nextPage)
      }
      return true
    } catch {
      return false
    } finally {
      setLoadingMore(false)
    }
  }, [
    apiPage,
    apiTotalPages,
    listingAttempts,
    categorySlug,
    scopedParentSlug,
    collectionSlug,
    loadingMore,
    useApiListing,
  ])

  const handleLoadMore = async () => {
    if (useApiListing && apiPage < apiTotalPages) {
      const loaded = await fetchMoreFromApi()
      if (loaded) {
        setVisibleCount((count) => count + PAGE_SIZE)
        return
      }
    }
    setVisibleCount((count) => count + PAGE_SIZE)
  }

  const userFiltersActive =
    selectedColor !== 'All' ||
    selectedSize !== 'All' ||
    selectedPrice !== defaultPriceLabel ||
    mobilePriceRangeActive ||
    !isDefaultSort(sortBy, shopFilters)
  const categoryPillFilter = listingMode !== 'scoped' && currentCategory !== 'All'
  const hasActiveFilters = categoryPillFilter || userFiltersActive

  const totalKnown =
    useApiListing && !hasActiveFilters
      ? Math.max(filteredProducts.length, apiTotal)
      : filteredProducts.length

  const canLoadMore = isHomepage ? false : visibleProducts.length < totalKnown

  const showComingSoon =
    filteredProducts.length === 0 &&
    catalogSource !== 'api-unavailable' &&
    !userFiltersActive &&
    !categoryPillFilter

  const gridFilterKey = [
    currentCategory,
    selectedColor,
    selectedSize,
    selectedPrice,
    sortBy,
    mobilePriceMin,
    mobilePriceMax,
  ].join('|')

  // Product grid stays static — no entrance stagger (TBT / scroll-jank).
  // Premium hover stays on the card components themselves.

  return (
    <>
      <section
        id="products"
        data-section="shopCatalog"
        className={cn('shop-catalog', isHomepage && 'shop-catalog--homepage')}
      >
        {catalogSource === 'api-unavailable' && catalogProducts.length === 0 ? (
          <div className="mb-4 px-3 sm:px-5 lg:px-8">
            <p className="auth-form__error">
              Product catalog is temporarily offline — live inventory could not be loaded. Please refresh or try again shortly.
            </p>
          </div>
        ) : null}
        {showStickyBar ? (
          <ShopFilterBar
            categories={filterCategories}
            activeCategory={currentCategory}
            onCategoryChange={updateCategory}
            showCategoryNav={listingMode !== 'scoped'}
            colorOptions={colorOptions}
            sizeOptions={sizeOptions}
            selectedColor={selectedColor}
            selectedSize={selectedSize}
            selectedPrice={selectedPrice}
            sortBy={sortBy}
            priceBounds={catalogPriceBounds}
            priceMin={mobilePriceMin}
            priceMax={mobilePriceMax}
            resultCount={filteredProducts.length}
            openFilter={openFilter}
            onOpenFilterChange={setOpenFilter}
            onColorChange={(value) => applyFilterChange(() => setSelectedColor(value))}
            onSizeChange={(value) => applyFilterChange(() => setSelectedSize(value))}
            onPriceChange={(value) => applyFilterChange(() => setSelectedPrice(value))}
            onPriceRangeChange={(min, max) => {
              applyFilterChange(() => {
                setMobilePriceMin(min)
                setMobilePriceMax(max)
              })
            }}
            onSortChange={(value) => applyFilterChange(() => setSortBy(value))}
            onClearFilters={clearFilters}
            gridDensity={gridDensity}
            onGridDensityChange={changeGridDensity}
          />
        ) : null}

        <AnimatePresence initial={false}>
          {hasActiveFilters ? (
            <motion.div
              key="active-chips"
              className="shop-active-chips"
              initial={{ opacity: 1, y: 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: GRID_EASE }}
            >
              {selectedColor !== 'All' ? (
                <motion.button
                  type="button"
                  className="shop-active-chip"
                  onClick={() => setSelectedColor('All')}
                  layout
                  whileTap={{ opacity: 0.96 }}
                >
                  {selectedColor} <X className="h-3 w-3" />
                </motion.button>
              ) : null}
              {selectedSize !== 'All' ? (
                <motion.button
                  type="button"
                  className="shop-active-chip"
                  onClick={() => setSelectedSize('All')}
                  layout
                  whileTap={{ opacity: 0.96 }}
                >
                  Size {selectedSize} <X className="h-3 w-3" />
                </motion.button>
              ) : null}
              {mobilePriceRangeActive ? (
                <motion.button
                  type="button"
                  className="shop-active-chip"
                  onClick={() => {
                    setMobilePriceMin(null)
                    setMobilePriceMax(null)
                  }}
                  layout
                  whileTap={{ opacity: 0.96 }}
                >
                  Price range <X className="h-3 w-3" />
                </motion.button>
              ) : null}
              {selectedPrice !== defaultPriceLabel ? (
                <motion.button
                  type="button"
                  className="shop-active-chip"
                  onClick={() => setSelectedPrice(defaultPriceLabel)}
                  layout
                  whileTap={{ opacity: 0.96 }}
                >
                  {selectedPrice} <X className="h-3 w-3" />
                </motion.button>
              ) : null}
              {!isDefaultSort(sortBy, shopFilters) ? (
                <motion.button
                  type="button"
                  className="shop-active-chip"
                  onClick={() => setSortBy(defaultSortLabel)}
                  layout
                  whileTap={{ opacity: 0.96 }}
                >
                  {sortBy} <X className="h-3 w-3" />
                </motion.button>
              ) : null}
              <button type="button" className="shop-clear-link" onClick={clearFilters}>
                Clear
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {showProductSkeleton ? (
          <div
            className={cn(
              'shop-product-grid shop-product-grid--skeleton',
              isHomepage && 'shop-product-grid--homepage',
              !isHomepage && gridDensity === 1 && 'shop-product-grid--cols-1',
              !isHomepage && gridDensity === 2 && 'shop-product-grid--cols-2',
            )}
            aria-busy="true"
            aria-hidden="true"
          >
            {Array.from({ length: isHomepage ? 8 : Math.min(PAGE_SIZE, 8) }, (_, index) => (
              <div key={`catalog-skeleton-${index}`} className="shop-product-grid__cell min-w-0">
                <ProductCardSkeleton />
              </div>
            ))}
          </div>
        ) : (
          <div
            key={gridFilterKey}
            ref={productGridRef}
            className={cn(
              'shop-product-grid',
              isHomepage && 'shop-product-grid--homepage',
              !isHomepage && gridDensity === 1 && 'shop-product-grid--cols-1',
              !isHomepage && gridDensity === 2 && 'shop-product-grid--cols-2',
            )}
          >
            {visibleProducts.map((product, index) => {
              const card = storefrontToCardData(product)
              const cardCode = resolveCardProductCode(product)

              return (
                <div key={product.id} className="shop-product-grid__cell min-w-0">
                  <SplaroProductCard
                    id={card.id}
                    slug={card.slug}
                    name={card.name}
                    price={card.price}
                    variant={isHomepage ? 'homepage' : 'shop'}
                    fit="contain"
                    {...(card.compareAtPrice ? { compareAtPrice: card.compareAtPrice } : {})}
                    image={card.images[0] ?? ''}
                    {...(card.images[1] ? { imageHover: card.images[1] } : {})}
                    {...(card.images.length > 2 ? { galleryImages: card.images } : {})}
                    {...(cardCode ? { productCode: cardCode } : {})}
                    colorHexes={product.colors}
                    {...(product.colorOptions?.length ? { colorOptions: product.colorOptions } : {})}
                    status={product.status}
                    {...(product.isUnisex || card.isUnisex ? { isUnisex: true } : {})}
                    inStock={product.inStock ?? isStorefrontProductInStock(product)}
                    {...(typeof product.stockUnits === 'number'
                      ? { stockUnits: product.stockUnits }
                      : typeof card.stockUnits === 'number'
                        ? { stockUnits: card.stockUnits }
                        : {})}
                    sizes={product.sizes}
                    href={getProductHref(product)}
                    priority={index < priorityCount}
                    onAddToBag={() =>
                      addProductToBag(product, product.sizes[0], product.colors[0], true)
                    }
                    onShowDetails={() => setQuickViewProduct(product)}
                  />
                </div>
              )
            })}
            {loadingMore
              ? Array.from({ length: loadMoreSkeletonCount }, (_, index) => (
                  <div key={`more-skeleton-${index}`} className="shop-product-grid__cell min-w-0">
                    <ProductCardSkeleton />
                  </div>
                ))
              : null}
          </div>
        )}

        {quickViewProduct ? (
          <ProductQuickView
            product={buildQuickViewProduct(quickViewProduct)}
            open
            onClose={() => setQuickViewProduct(null)}
            onAddToBag={(size, color) => {
              addProductToBag(quickViewProduct, size, color, true)
            }}
          />
        ) : null}

        <AnimatePresence initial={false}>
          {!isHomepage && filteredProducts.length > 0 ? (
            <motion.p
              key="results-footer"
              className="shop-results-footer"
              aria-live="polite"
              initial={{ opacity: 1, y: 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: GRID_EASE }}
            >
              {formatItemRange(visibleProducts.length, totalKnown)}
            </motion.p>
          ) : null}
        </AnimatePresence>

        {canLoadMore ? (
          <div className="shop-load-more-wrap mt-8">
            <button
              type="button"
              className="shop-load-more-btn"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        ) : null}

        {!showProductSkeleton &&
        filteredProducts.length === 0 &&
        catalogSource !== 'api-unavailable' ? (
          <div className="shop-empty glass-tile">
            {showComingSoon ? (
              <>
                <p className="shop-empty__eyebrow">Coming soon</p>
                <h2 className="shop-empty__title accent-script">We&apos;re adding products to this collection.</h2>
                <span className="shop-empty__rule" aria-hidden />
                <p className="shop-empty__body">
                  This collection doesn&apos;t have live pieces yet. Browse Shop, or check back shortly.
                </p>
              </>
            ) : (
              <>
                <p className="shop-empty__eyebrow">No products found</p>
                <h2 className="shop-empty__title accent-script">Nothing matches that combination.</h2>
                <span className="shop-empty__rule" aria-hidden />
                <p className="shop-empty__body">
                  Try removing a filter, or browse the full collection.
                </p>
                <button type="button" className="shop-empty__action" onClick={clearFilters}>
                  <X className="shop-empty__action-icon" aria-hidden />
                  Clear filters
                </button>
              </>
            )}
          </div>
        ) : null}
      </section>
    </>
  )
}
