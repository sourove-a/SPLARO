import type { ApiProduct } from '@/lib/api/products'

/** Units on hand across a product's variants — the same count the inventory KPIs use. */
export function unitsOnHand(p: Pick<ApiProduct, 'variants'>): number {
  return (p.variants ?? []).reduce((sum, v) => sum + (v.stockQuantity ?? v.stock ?? 0), 0)
}

/**
 * Products that are on the store but cannot be bought: published, not
 * archived, nothing in stock, and set to stop selling at zero.
 *
 * "Continue selling" and pre-order products still take orders at zero (the
 * cart API lets them through), so they are not sold out in any sense that
 * needs fixing and are left off the list.
 */
export function listedSoldOut<
  T extends Pick<ApiProduct, 'name' | 'isPublished' | 'status' | 'inventoryPolicy' | 'variants'>,
>(products: readonly T[]): T[] {
  return products
    .filter(
      (p) =>
        p.isPublished &&
        p.status !== 'ARCHIVED' &&
        (p.inventoryPolicy ?? 'DENY') === 'DENY' &&
        unitsOnHand(p) <= 0,
    )
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Toast after hiding: how many of the requested products the API actually changed. */
export function hiddenMessage(requested: number, updated: number): { ok: boolean; text: string } {
  const noun = (n: number) => `${n} product${n === 1 ? '' : 's'}`
  if (updated >= requested) {
    return { ok: true, text: `${noun(updated)} hidden from the store — moved to Draft` }
  }
  if (updated === 0) return { ok: false, text: 'Nothing was hidden — the store did not accept the change' }
  return { ok: false, text: `Only ${noun(updated)} of ${requested} hidden — refresh and try the rest again` }
}
