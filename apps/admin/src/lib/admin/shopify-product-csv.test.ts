import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { matrixToObjects } from './sheet-io'
import { htmlToText, isShopifyProductSheet, shopifyToCatalogObjects } from './shopify-product-csv'

const SHOPIFY = [
  ['Handle', 'Title', 'Body (HTML)', 'Type', 'Tags', 'Published', 'Option1 Name', 'Option1 Value', 'Option2 Name', 'Option2 Value', 'Variant SKU', 'Variant Inventory Qty', 'Variant Price', 'Variant Compare At Price', 'Image Src', 'Status'],
  ['retro-sneaker', 'Retro Sneaker', '<p>Soft <b>leather</b></p><p>Rubber sole</p>', 'Sneakers', 'men, shoes', 'TRUE', 'Size', '40', 'Color', 'White', 'RS-40-W', '5', '1990', '2500', 'https://cdn/a.jpg', 'active'],
  ['retro-sneaker', '', '', '', '', '', '', '41', '', 'White', 'RS-41-W', '3', '1990', '2500', 'https://cdn/b.jpg', ''],
  ['retro-sneaker', '', '', '', '', '', '', '', '', '', '', '', '', '', 'https://cdn/c.jpg', ''],
  ['plain-cap', 'Plain Cap', '', 'Caps', '', 'FALSE', 'Title', 'Default Title', '', '', '', '7', '590', '', '', 'draft'],
]

describe('Shopify product CSV', () => {
  const objects = matrixToObjects(SHOPIFY)

  it('recognises a Shopify export but not our own template', () => {
    assert.equal(isShopifyProductSheet(objects), true)
    assert.equal(isShopifyProductSheet([{ product_sku: 'X', name: 'Y' }]), false)
  })

  it('writes one catalog row per variant, carrying product fields down', () => {
    const { objects: rows, products, variants } = shopifyToCatalogObjects(objects)
    assert.equal(products, 2)
    assert.equal(variants, 3)
    const [a, b, cap] = rows
    assert.equal(a?.name, 'Retro Sneaker')
    assert.equal(b?.name, 'Retro Sneaker')
    assert.equal(a?.product_sku, 'retro-sneaker')
    assert.equal(a?.size, '40')
    assert.equal(b?.size, '41')
    assert.equal(a?.color, 'White')
    assert.equal(a?.variant_sku, 'RS-40-W')
    assert.equal(a?.stock, '5')
    assert.equal(a?.compare_at_price, '2500')
    assert.equal(a?.category_slug, 'sneakers')
    assert.equal(a?.published, 'true')
    assert.equal(a?.image_url, 'https://cdn/a.jpg')
    assert.equal(a?.image_urls, 'https://cdn/b.jpg | https://cdn/c.jpg')
    assert.equal(cap?.size, '')
    assert.equal(cap?.published, 'false')
  })

  it('turns description HTML into plain text', () => {
    assert.equal(htmlToText('<p>Soft <b>leather</b></p><p>Rubber sole</p>'), 'Soft leather\nRubber sole')
  })
})
