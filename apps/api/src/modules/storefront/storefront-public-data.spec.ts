import { NotFoundException } from '@nestjs/common'
import { StorefrontController, assertCartStore, storefrontSearchLimit } from './storefront.controller'
import { toPublicCart, toPublicProduct } from './public-product'

jest.mock('../../common/store.util', () => ({
  resolveStoreId: jest.fn(async (_p: unknown, raw?: string) => raw || 'store-1'),
}))

/** A product row as Prisma returns it with `include`: every scalar column. */
function rawProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: 'prod-1',
    slug: 'pink-saree',
    name: 'Pink Saree',
    basePrice: 2400,
    compareAtPrice: 3000,
    costPrice: 900,
    rmCode: 'RM-77',
    seoScore: 64,
    lowStockThreshold: 5,
    skuCategoryCode: 'SR',
    skuModelNumber: 12,
    qrCode: 'qr-internal',
    viewCount: 410,
    bagCount: 31,
    soldCount: 9,
    barcode: '8901234567890',
    productCode: 'SPL-SR-12',
    inventoryPolicy: 'DENY',
    preorderReleaseAt: null,
    images: [{ url: '/uploads/p.webp' }],
    variants: [{ id: 'var-1', size: 'Free', price: 2400, stock: 4, reservedStock: 1, qrCode: 'vq', sku: 'SR-12-F' }],
    ...overrides,
  }
}

const INTERNAL = ['costPrice', 'rmCode', 'seoScore', 'lowStockThreshold', 'skuCategoryCode', 'skuModelNumber', 'qrCode', 'viewCount', 'bagCount', 'soldCount']

function expectPublic(product: Record<string, unknown>) {
  for (const field of INTERNAL) expect(product).not.toHaveProperty(field)
  const variants = product['variants'] as Record<string, unknown>[] | undefined
  for (const variant of variants ?? []) {
    expect(variant).not.toHaveProperty('reservedStock')
    expect(variant).not.toHaveProperty('qrCode')
  }
}

describe('toPublicProduct', () => {
  it('drops cost price, internal codes and admin counters', () => {
    expectPublic(toPublicProduct(rawProduct()) as Record<string, unknown>)
  })

  it('keeps what the storefront renders', () => {
    const product = toPublicProduct(rawProduct())
    expect(product).toMatchObject({
      name: 'Pink Saree',
      basePrice: 2400,
      barcode: '8901234567890',
      productCode: 'SPL-SR-12',
      inventoryPolicy: 'DENY',
      images: [{ url: '/uploads/p.webp' }],
    })
    expect(product.variants[0]).toEqual({ id: 'var-1', size: 'Free', price: 2400, stock: 4, sku: 'SR-12-F' })
  })

  it('does not mutate the cached row it was given', () => {
    const row = rawProduct()
    toPublicProduct(row)
    expect(row.costPrice).toBe(900)
    expect(row.variants[0]?.reservedStock).toBe(1)
  })

  it('cleans cart lines, including a line without a variant', () => {
    const cart = toPublicCart({
      id: 'cart-1',
      items: [
        { id: 'line-1', product: rawProduct(), variant: rawProduct().variants[0]! },
        { id: 'line-2', product: rawProduct(), variant: null },
      ],
    })
    for (const item of cart.items) expectPublic(item.product as Record<string, unknown>)
    expect(cart.items[0]?.variant).not.toHaveProperty('reservedStock')
    expect(cart.items[1]?.variant).toBeNull()
  })
})

describe('storefrontSearchLimit', () => {
  it.each([
    [undefined, 20],
    ['', 20],
    ['abc', 20],
    ['24', 24],
    ['0', 1],
    ['-5', 1],
    ['500', 50],
    ['7.9', 7],
  ])('%p → %p', (raw, expected) => {
    expect(storefrontSearchLimit(raw)).toBe(expected)
  })
})

describe('assertCartStore', () => {
  it('passes a cart of the same store, a legacy cart without a store, and no cart', () => {
    expect(() => assertCartStore({ storeId: 'store-1' }, 'store-1')).not.toThrow()
    expect(() => assertCartStore({ storeId: null }, 'store-1')).not.toThrow()
    expect(() => assertCartStore(null, 'store-1')).not.toThrow()
  })

  it('treats a cart of another store as missing', () => {
    expect(() => assertCartStore({ storeId: 'store-2' }, 'store-1')).toThrow(NotFoundException)
  })
})

describe('StorefrontController public responses', () => {
  function build(prisma: Record<string, unknown>, cached?: unknown) {
    const cache = {
      storeKey: (...parts: string[]) => parts.join(':'),
      // A stale entry from before the filter existed comes back unfiltered.
      getOrSet: jest.fn(async (_key: string, _ttl: number, load: () => Promise<unknown>) => cached ?? load()),
    }
    const controller = Object.create(StorefrontController.prototype) as StorefrontController
    Object.assign(controller, { prisma, cache })
    return controller
  }

  it('filters the product list, even when it comes from an old cache entry', async () => {
    const controller = build({}, { products: [rawProduct()], total: 1 })
    const result = await controller.listProducts('store-1')
    expect(result.products).toHaveLength(1)
    expectPublic(result.products[0] as unknown as Record<string, unknown>)
  })

  it('filters the product list looked up by ids', async () => {
    const controller = build({}, { products: [rawProduct()], total: 1 })
    const result = await controller.listProducts('store-1', undefined, undefined, undefined, undefined, undefined, 'prod-1')
    expectPublic(result.products[0] as unknown as Record<string, unknown>)
  })

  it('filters the product page', async () => {
    const controller = build({}, { product: { ...rawProduct(), brand: null, reviews: [] } })
    const result = await controller.getProduct('store-1', 'pink-saree')
    expectPublic(result.product as unknown as Record<string, unknown>)
    expect(result.product.name).toBe('Pink Saree')
  })

  it('clamps the search limit and filters the hits', async () => {
    const findMany = jest.fn().mockResolvedValue([rawProduct()])
    const controller = build({ product: { findMany } })
    const result = await controller.search('store-1', 'saree', 'abc')
    expect(findMany.mock.calls[0][0].take).toBe(20)
    expectPublic(result.products[0] as unknown as Record<string, unknown>)
    await controller.search('store-1', 'saree', '100000')
    expect(findMany.mock.calls[1][0].take).toBe(50)
  })

  it('returns a cart with public product data only', async () => {
    const cart = { id: 'cart-1', sessionId: 'cart_abc', storeId: 'store-1', items: [{ id: 'l1', product: rawProduct(), variant: rawProduct().variants[0] }] }
    const controller = build({ cartSession: { findUnique: jest.fn().mockResolvedValue(cart), create: jest.fn() } })
    const result = await controller.getCart('store-1', 'cart_abc')
    expectPublic(result.cart.items[0]!.product as unknown as Record<string, unknown>)
    expect(result.cart.items[0]!.variant).not.toHaveProperty('reservedStock')
  })

  it('will not read a cart that belongs to another store', async () => {
    const create = jest.fn()
    const cart = { id: 'cart-9', sessionId: 'cart_abc', storeId: 'store-2', items: [] }
    const controller = build({ cartSession: { findUnique: jest.fn().mockResolvedValue(cart), create } })
    await expect(controller.getCart('store-1', 'cart_abc')).rejects.toThrow(NotFoundException)
    expect(create).not.toHaveBeenCalled()
  })

  it('will not clear a cart that belongs to another store', async () => {
    const deleteMany = jest.fn()
    const controller = build({
      cartSession: { findUnique: jest.fn().mockResolvedValue({ id: 'cart-9', storeId: 'store-2' }) },
      cartItem: { deleteMany },
    })
    await expect(controller.clearCart('cart_abc', 'store-1')).rejects.toThrow(NotFoundException)
    expect(deleteMany).not.toHaveBeenCalled()
  })
})
