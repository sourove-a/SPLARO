import type { WholesalePaymentTerms } from '@prisma/client'

/**
 * Shopify-B2B pricing rules, kept pure so they are unit-tested and shared by
 * the admin draft-order editor and the storefront buyer view.
 *
 * Order of precedence for one variant in one catalog:
 *   1. a variant-level item row, else a product-level row
 *   2. that row's fixed price, else retail minus the catalog percentage
 *   3. the deepest volume break the quantity reaches (only if it is cheaper)
 * Across several catalogs on one location the lowest price wins (Shopify).
 */

export interface PriceBreak {
  minQty: number
  price: number
}

export interface CatalogItemRule {
  productId: string
  variantId: string | null
  fixedPrice: number | null
  minQty: number
  maxQty: number | null
  increment: number
  priceBreaks: PriceBreak[]
}

export interface CatalogRule {
  id: string
  title: string
  adjustmentPercent: number
  allProducts: boolean
  items: CatalogItemRule[]
}

export interface QuantityRule {
  minQty: number
  maxQty: number | null
  increment: number
}

export interface ResolvedPrice {
  catalogId: string
  catalogTitle: string
  /** Unit price before volume breaks. */
  basePrice: number
  /** Unit price at the requested quantity. */
  unitPrice: number
  rule: QuantityRule
  priceBreaks: PriceBreak[]
}

export const DEFAULT_RULE: QuantityRule = { minQty: 1, maxQty: null, increment: 1 }

const MAX_BREAKS = 6
const MAX_QTY = 100_000

export const PAYMENT_TERMS: WholesalePaymentTerms[] = [
  'DUE_ON_RECEIPT',
  'DUE_ON_FULFILLMENT',
  'NET_7',
  'NET_15',
  'NET_30',
  'NET_45',
  'NET_60',
  'NET_90',
]

export function isPaymentTerms(value: unknown): value is WholesalePaymentTerms {
  return typeof value === 'string' && (PAYMENT_TERMS as string[]).includes(value)
}

/** Days until payment is due; null when it is due on fulfilment. */
export function termsNetDays(terms: WholesalePaymentTerms): number | null {
  if (terms === 'DUE_ON_FULFILLMENT') return null
  if (terms === 'DUE_ON_RECEIPT') return 0
  return Number(terms.slice(4))
}

export function paymentDueDate(terms: WholesalePaymentTerms, placedAt: Date): Date | null {
  const days = termsNetDays(terms)
  if (days === null) return null
  return new Date(placedAt.getTime() + days * 24 * 60 * 60 * 1000)
}

function money(value: number): number {
  return Math.round(value * 100) / 100
}

/** Whole-taka rounding, like the retail checkout. */
function roundTaka(value: number): number {
  return Math.max(0, Math.round(value))
}

/**
 * Accepts whatever is stored in the JSON column and returns clean breaks:
 * positive integers / prices, deduplicated by quantity, sorted ascending.
 */
export function normalizePriceBreaks(raw: unknown): PriceBreak[] {
  if (!Array.isArray(raw)) return []
  const byQty = new Map<number, number>()
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const minQty = Math.floor(Number((entry as { minQty?: unknown }).minQty))
    const price = money(Number((entry as { price?: unknown }).price))
    if (!Number.isFinite(minQty) || minQty < 2 || minQty > MAX_QTY) continue
    if (!Number.isFinite(price) || price <= 0) continue
    byQty.set(minQty, price)
  }
  return [...byQty.entries()]
    .map(([minQty, price]) => ({ minQty, price }))
    .sort((a, b) => a.minQty - b.minQty)
    .slice(0, MAX_BREAKS)
}

/** Validates quantity-rule input; returns a cleaned rule or a reason. */
export function normalizeQuantityRule(input: {
  minQty?: unknown
  maxQty?: unknown
  increment?: unknown
}): { rule: QuantityRule } | { error: string } {
  const minQty = input.minQty == null || input.minQty === '' ? 1 : Math.floor(Number(input.minQty))
  const increment =
    input.increment == null || input.increment === '' ? 1 : Math.floor(Number(input.increment))
  const maxQty =
    input.maxQty == null || input.maxQty === '' ? null : Math.floor(Number(input.maxQty))

  if (!Number.isFinite(minQty) || minQty < 1 || minQty > MAX_QTY) {
    return { error: 'Minimum must be a whole number from 1' }
  }
  if (!Number.isFinite(increment) || increment < 1 || increment > MAX_QTY) {
    return { error: 'Increment must be a whole number from 1' }
  }
  if (minQty % increment !== 0) {
    return { error: 'Minimum must be a multiple of the increment' }
  }
  if (maxQty !== null) {
    if (!Number.isFinite(maxQty) || maxQty < minQty || maxQty > MAX_QTY) {
      return { error: 'Maximum must be at least the minimum' }
    }
    if (maxQty % increment !== 0) {
      return { error: 'Maximum must be a multiple of the increment' }
    }
  }
  return { rule: { minQty, maxQty, increment } }
}

/** Null when the quantity is allowed, else what is wrong with it. */
export function quantityError(quantity: number, rule: QuantityRule): string | null {
  if (!Number.isInteger(quantity) || quantity < 1) return 'Quantity must be a whole number'
  if (quantity < rule.minQty) return `Minimum ${rule.minQty}`
  if (rule.maxQty !== null && quantity > rule.maxQty) return `Maximum ${rule.maxQty}`
  if (quantity % rule.increment !== 0) return `Sold in multiples of ${rule.increment}`
  return null
}

function pickItem(
  catalog: CatalogRule,
  productId: string,
  variantId: string,
): CatalogItemRule | null {
  return (
    catalog.items.find((item) => item.productId === productId && item.variantId === variantId) ??
    catalog.items.find((item) => item.productId === productId && item.variantId === null) ??
    null
  )
}

/** Price in one catalog, or null when the catalog does not sell the product. */
export function priceInCatalog(
  catalog: CatalogRule,
  input: { productId: string; variantId: string; retailPrice: number; quantity: number },
): ResolvedPrice | null {
  const item = pickItem(catalog, input.productId, input.variantId)
  if (!item && !catalog.allProducts) return null

  const pct = Math.min(100, Math.max(0, catalog.adjustmentPercent))
  const basePrice =
    item?.fixedPrice != null && item.fixedPrice > 0
      ? roundTaka(item.fixedPrice)
      : roundTaka(input.retailPrice * (1 - pct / 100))

  const breaks = item ? normalizePriceBreaks(item.priceBreaks) : []
  let unitPrice = basePrice
  for (const step of breaks) {
    if (input.quantity >= step.minQty && step.price < unitPrice) unitPrice = roundTaka(step.price)
  }

  return {
    catalogId: catalog.id,
    catalogTitle: catalog.title,
    basePrice,
    unitPrice,
    rule: item
      ? { minQty: item.minQty, maxQty: item.maxQty, increment: item.increment }
      : DEFAULT_RULE,
    priceBreaks: breaks,
  }
}

/** Lowest price across a location's active catalogs (Shopify behaviour). */
export function resolveWholesalePrice(
  catalogs: CatalogRule[],
  input: { productId: string; variantId: string; retailPrice: number; quantity: number },
): ResolvedPrice | null {
  let best: ResolvedPrice | null = null
  for (const catalog of catalogs) {
    const priced = priceInCatalog(catalog, input)
    if (!priced) continue
    if (!best || priced.unitPrice < best.unitPrice) best = priced
  }
  return best
}

export function clampPercent(value: unknown, max = 100): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.min(max, Math.max(0, Math.round(n * 100) / 100))
}
