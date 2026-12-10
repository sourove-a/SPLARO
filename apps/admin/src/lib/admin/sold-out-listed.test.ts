import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { hiddenMessage, listedSoldOut, unitsOnHand } from './sold-out-listed'

type P = Parameters<typeof listedSoldOut>[0][number]

const product = (name: string, over: Partial<P> = {}): P => ({
  name,
  isPublished: true,
  status: 'ACTIVE',
  inventoryPolicy: 'DENY',
  variants: [{ stock: 0 }, { stock: 0 }],
  ...over,
})

/** A product saved before inventory policies existed carries no policy at all. */
const withoutPolicy = (p: P): P => {
  const copy = { ...p }
  delete copy.inventoryPolicy
  return copy
}

describe('listedSoldOut', () => {
  it('lists every published product with nothing in stock, not just the first few', () => {
    const many = Array.from({ length: 23 }, (_, i) => product(`Dress ${String(i).padStart(2, '0')}`))
    assert.equal(listedSoldOut(many).length, 23)
  })

  it('leaves out drafts, archived products and anything with stock left', () => {
    const list = listedSoldOut([
      product('Draft', { isPublished: false }),
      product('Archived', { status: 'ARCHIVED' }),
      product('One left', { variants: [{ stock: 0 }, { stock: 1 }] }),
      product('Sold out'),
    ])
    assert.deepEqual(list.map((p) => p.name), ['Sold out'])
  })

  it('leaves out products that keep selling at zero (continue selling, pre-order)', () => {
    const list = listedSoldOut([
      product('Backorder', { inventoryPolicy: 'CONTINUE' }),
      product('Pre-order', { inventoryPolicy: 'PREORDER' }),
      withoutPolicy(product('Default policy')),
    ])
    assert.deepEqual(list.map((p) => p.name), ['Default policy'])
  })

  it('counts stockQuantity before stock, like the inventory KPIs', () => {
    assert.equal(unitsOnHand({ variants: [{ stockQuantity: 2, stock: 0 }, { stock: 3 }] }), 5)
    assert.equal(unitsOnHand({}), 0)
  })

  it('sorts by name so the list does not jump between refreshes', () => {
    const list = listedSoldOut([product('b'), product('a'), product('c')])
    assert.deepEqual(list.map((p) => p.name), ['a', 'b', 'c'])
  })
})

describe('hiddenMessage', () => {
  it('is green only when every requested product was hidden', () => {
    assert.deepEqual(hiddenMessage(23, 23), { ok: true, text: '23 products hidden from the store — moved to Draft' })
    assert.deepEqual(hiddenMessage(1, 1), { ok: true, text: '1 product hidden from the store — moved to Draft' })
    assert.equal(hiddenMessage(23, 20).ok, false)
    assert.match(hiddenMessage(23, 20).text, /Only 20 products of 23/)
    assert.equal(hiddenMessage(3, 0).ok, false)
  })
})
