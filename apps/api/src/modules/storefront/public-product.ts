/**
 * Storefront routes are `@Public()`, and product queries there use `include`,
 * so Prisma returns every scalar column. Without this filter any visitor could
 * read the cost price, internal tracking codes and admin counters straight off
 * the API response.
 *
 * Only fields the storefront never reads are removed. `barcode` (structured
 * data / catalog feed), `productCode`, `inventoryPolicy`, `preorderReleaseAt`
 * and variant `stock` are used by `apps/web` and stay.
 */
export const PRODUCT_INTERNAL_FIELDS = [
  'costPrice',
  'rmCode',
  'seoScore',
  'lowStockThreshold',
  'skuCategoryCode',
  'skuModelNumber',
  'qrCode',
  'viewCount',
  'bagCount',
  'soldCount',
] as const

export const VARIANT_INTERNAL_FIELDS = ['qrCode', 'reservedStock'] as const

type ProductInternalField = (typeof PRODUCT_INTERNAL_FIELDS)[number]
type VariantInternalField = (typeof VARIANT_INTERNAL_FIELDS)[number]

export type PublicVariant<V> = Omit<V, VariantInternalField>

export type PublicProduct<P> = P extends { variants: (infer V)[] }
  ? Omit<P, ProductInternalField | 'variants'> & { variants: PublicVariant<V>[] }
  : Omit<P, ProductInternalField>

function without(record: object, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record }
  for (const field of fields) delete out[field]
  return out
}

export function toPublicVariant<V extends object>(variant: V): PublicVariant<V> {
  return without(variant, VARIANT_INTERNAL_FIELDS) as PublicVariant<V>
}

export function toPublicProduct<P extends object>(product: P): PublicProduct<P> {
  const out = without(product, PRODUCT_INTERNAL_FIELDS)
  if (Array.isArray(out['variants'])) {
    out['variants'] = (out['variants'] as unknown[]).map((variant) =>
      variant && typeof variant === 'object' ? toPublicVariant(variant) : variant,
    )
  }
  return out as PublicProduct<P>
}

/** Cart lines carry the full product and variant rows; strip both. */
export function toPublicCart<
  C extends { items: { product: object; variant: object | null }[] },
>(cart: C) {
  return {
    ...cart,
    items: cart.items.map((item) => ({
      ...item,
      product: toPublicProduct(item.product),
      variant: item.variant ? toPublicVariant(item.variant) : null,
    })),
  }
}
