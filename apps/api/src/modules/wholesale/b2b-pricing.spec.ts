import {
  normalizePriceBreaks,
  normalizeQuantityRule,
  paymentDueDate,
  priceInCatalog,
  quantityError,
  resolveWholesalePrice,
  termsNetDays,
  type CatalogRule,
} from './b2b-pricing'

const base: CatalogRule = {
  id: 'c1',
  title: 'Retailers',
  adjustmentPercent: 30,
  allProducts: true,
  items: [],
}

const line = { productId: 'p1', variantId: 'v1', retailPrice: 1000, quantity: 10 }

describe('b2b pricing', () => {
  it('takes the catalog percentage off retail when no item row exists', () => {
    expect(priceInCatalog(base, line)?.unitPrice).toBe(700)
  })

  it('skips products a fixed-list catalog does not include', () => {
    expect(priceInCatalog({ ...base, allProducts: false }, line)).toBeNull()
  })

  it('prefers a variant row over a product row, and a fixed price over the percentage', () => {
    const catalog: CatalogRule = {
      ...base,
      items: [
        { productId: 'p1', variantId: null, fixedPrice: 650, minQty: 1, maxQty: null, increment: 1, priceBreaks: [] },
        { productId: 'p1', variantId: 'v1', fixedPrice: 600, minQty: 6, maxQty: 60, increment: 6, priceBreaks: [] },
      ],
    }
    const priced = priceInCatalog(catalog, line)
    expect(priced?.unitPrice).toBe(600)
    expect(priced?.rule).toEqual({ minQty: 6, maxQty: 60, increment: 6 })
    expect(priceInCatalog(catalog, { ...line, variantId: 'v2' })?.unitPrice).toBe(650)
  })

  it('applies the deepest volume break reached, never a dearer one', () => {
    const catalog: CatalogRule = {
      ...base,
      items: [
        {
          productId: 'p1',
          variantId: null,
          fixedPrice: null,
          minQty: 1,
          maxQty: null,
          increment: 1,
          priceBreaks: [
            { minQty: 50, price: 600 },
            { minQty: 100, price: 550 },
            { minQty: 20, price: 900 },
          ],
        },
      ],
    }
    expect(priceInCatalog(catalog, { ...line, quantity: 49 })?.unitPrice).toBe(700)
    expect(priceInCatalog(catalog, { ...line, quantity: 50 })?.unitPrice).toBe(600)
    expect(priceInCatalog(catalog, { ...line, quantity: 120 })?.unitPrice).toBe(550)
  })

  it('picks the lowest price across catalogs', () => {
    const cheaper: CatalogRule = { ...base, id: 'c2', title: 'VIP', adjustmentPercent: 40 }
    const priced = resolveWholesalePrice([base, cheaper], line)
    expect(priced?.catalogId).toBe('c2')
    expect(priced?.unitPrice).toBe(600)
  })

  it('cleans stored breaks', () => {
    expect(
      normalizePriceBreaks([{ minQty: 1, price: 5 }, { minQty: 10, price: -1 }, { minQty: 12, price: 9 }, 'x']),
    ).toEqual([{ minQty: 12, price: 9 }])
  })

  it('validates quantity rules and quantities', () => {
    expect(normalizeQuantityRule({ minQty: 5, increment: 2 })).toEqual({
      error: 'Minimum must be a multiple of the increment',
    })
    expect(normalizeQuantityRule({ minQty: 6, maxQty: 4, increment: 2 })).toEqual({
      error: 'Maximum must be at least the minimum',
    })
    const ok = normalizeQuantityRule({ minQty: 6, maxQty: 60, increment: 6 })
    expect(ok).toEqual({ rule: { minQty: 6, maxQty: 60, increment: 6 } })
    const rule = { minQty: 6, maxQty: 60, increment: 6 }
    expect(quantityError(4, rule)).toBe('Minimum 6')
    expect(quantityError(66, rule)).toBe('Maximum 60')
    expect(quantityError(10, rule)).toBe('Sold in multiples of 6')
    expect(quantityError(12, rule)).toBeNull()
  })

  it('computes payment due dates from terms', () => {
    const placed = new Date('2026-12-01T00:00:00Z')
    expect(termsNetDays('NET_30')).toBe(30)
    expect(termsNetDays('DUE_ON_FULFILLMENT')).toBeNull()
    expect(paymentDueDate('NET_15', placed)?.toISOString()).toBe('2026-12-16T00:00:00.000Z')
    expect(paymentDueDate('DUE_ON_RECEIPT', placed)?.toISOString()).toBe(placed.toISOString())
  })
})
