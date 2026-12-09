/**
 * Shopify product CSV → SPLARO catalog rows.
 *
 * Shopify's export (Products → Export) writes one row per variant, grouped by
 * `Handle`. Only the first row of a handle carries the title, description,
 * type and tags; later rows carry just the variant, and rows with nothing but
 * `Image Src` add more photos. Headers arrive normalised by `sheet-io`
 * ("Variant SKU" → `variant_sku`, "Body (HTML)" → `body_(html)`).
 *
 * The result uses the same column names as the SPLARO catalog template, so it
 * goes through the existing dry run and `bulkUpsertCatalog` unchanged.
 */

type Row = Record<string, string>

const SHOPIFY_MARKERS = ['handle', 'title', 'variant_price'] as const

/** True when the sheet is a Shopify product export rather than our template. */
export function isShopifyProductSheet(objects: Row[]): boolean {
  const first = objects[0]
  if (!first) return false
  const keys = new Set(Object.keys(first))
  return SHOPIFY_MARKERS.every((key) => keys.has(key)) && !keys.has('product_sku')
}

function get(row: Row, key: string): string {
  return (row[key] ?? '').trim()
}

/** Shopify stores descriptions as HTML; the catalog keeps plain text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Shopify options are named freely; map the ones we understand to size and colour. */
function optionValues(row: Row, header: Row): { size: string; color: string } {
  let size = ''
  let color = ''
  for (const n of [1, 2, 3]) {
    const name = get(header, `option${n}_name`).toLowerCase()
    const value = get(row, `option${n}_value`)
    if (!value || value.toLowerCase() === 'default title') continue
    if (/size|সাইজ/.test(name)) size = value
    else if (/colou?r|রং|রঙ/.test(name)) color = value
  }
  return { size, color }
}

function isPublished(header: Row): string {
  const status = get(header, 'status').toLowerCase()
  if (status && status !== 'active') return 'false'
  const published = get(header, 'published').toLowerCase()
  if (!published) return status === 'active' ? 'true' : ''
  return published === 'true' ? 'true' : 'false'
}

export interface ShopifyConversion {
  objects: Row[]
  products: number
  variants: number
}

/** Convert a Shopify product export into catalog-template rows (one per variant). */
export function shopifyToCatalogObjects(objects: Row[]): ShopifyConversion {
  // Group by handle, keeping the order products appear in the file.
  const groups = new Map<string, Row[]>()
  for (const row of objects) {
    const handle = get(row, 'handle')
    if (!handle) continue
    const list = groups.get(handle)
    if (list) list.push(row)
    else groups.set(handle, [row])
  }

  const out: Row[] = []
  let variants = 0
  for (const [handle, rows] of groups) {
    const header = rows.find((r) => get(r, 'title')) ?? rows[0]!
    const images: string[] = []
    for (const r of rows) {
      for (const key of ['image_src', 'variant_image']) {
        const src = get(r, key)
        if (src && !images.includes(src)) images.push(src)
      }
    }
    // A variant row has a price or a SKU; image-only rows have neither.
    const variantRows = rows.filter((r) => get(r, 'variant_price') || get(r, 'variant_sku'))
    const firstPrice = get(variantRows[0] ?? header, 'variant_price')
    const type = get(header, 'type')
    const category = type || get(header, 'product_category').split('>').pop()?.trim() || ''
    const base: Row = {
      name: get(header, 'title'),
      product_sku: handle,
      slug: handle,
      category,
      category_slug: category ? slugify(category) : '',
      description: htmlToText(get(header, 'body_(html)')),
      short_description: get(header, 'seo_description'),
      base_price: firstPrice,
      published: isPublished(header),
      tags: get(header, 'tags'),
      image_url: images[0] ?? '',
      image_urls: images.slice(1).join(' | '),
    }

    if (variantRows.length === 0) {
      out.push(base)
      continue
    }
    for (const r of variantRows) {
      const { size, color } = optionValues(r, header)
      out.push({
        ...base,
        size,
        color,
        variant_sku: get(r, 'variant_sku'),
        barcode: get(r, 'variant_barcode'),
        price: get(r, 'variant_price'),
        compare_at_price: get(r, 'variant_compare_at_price'),
        cost_price: get(r, 'cost_per_item'),
        stock: get(r, 'variant_inventory_qty'),
      })
      variants += 1
    }
  }
  return { objects: out, products: groups.size, variants }
}
