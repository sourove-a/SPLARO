import { toastFail } from '@/lib/admin/feedback'
import { code128B } from '@/lib/admin/pos-receipt'

export type VariantStickerRow = {
  name: string
  size: string
  sku?: string
  barcode?: string
  /**
   * The permanent six-digit code a customer reads out on the phone.
   *
   * Optional because a legacy row may not have one, but it is the number staff
   * are asked for most often, so when it exists it is set largest on the label —
   * a sticker carrying only a scannable SKU is useless to someone on a call.
   */
  productCode?: string | null
  /** Colour, when the product has more than one. Keeps two labels apart on a shelf. */
  colour?: string | null
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** The shape every list screen already holds, so none of them need a extra fetch. */
export type StickerProduct = {
  name: string
  sku?: string | null
  productCode?: string | null
  variants?: Array<{
    sku?: string | null
    barcode?: string | null
    size?: string | null
    color?: string | null
    colorName?: string | null
  }> | null
}

/**
 * One label per variant, because a label is stuck to a physical item and the
 * physical item is a variant — a product-level sticker would be ambiguous the
 * moment a product has two sizes.
 *
 * A product with no variants still yields one label from its own SKU, which is
 * the case for a one-off piece.
 */
export function buildStickerRows(products: StickerProduct[]): VariantStickerRow[] {
  return products.flatMap((product) => {
    const variants = product.variants ?? []
    if (variants.length === 0) {
      return [
        {
          name: product.name,
          size: '',
          ...(product.sku ? { sku: product.sku } : {}),
          productCode: product.productCode ?? null,
        },
      ]
    }
    return variants.map((variant) => ({
      name: product.name,
      size: variant.size ?? '',
      ...(variant.sku ? { sku: variant.sku } : {}),
      ...(variant.barcode ? { barcode: variant.barcode } : {}),
      productCode: product.productCode ?? null,
      colour: variant.colorName ?? variant.color ?? null,
    }))
  })
}

/** Label stock the shop actually buys. Millimetres, because a label is a physical thing. */
export const STICKER_SIZES = {
  '50x30': { label: '50 × 30 mm', w: 50, h: 30 },
  '38x25': { label: '38 × 25 mm', w: 38, h: 25 },
  '50x25': { label: '50 × 25 mm', w: 50, h: 25 },
} as const

export type StickerSizeKey = keyof typeof STICKER_SIZES

/**
 * Print one label per variant on real label stock.
 *
 * This used to lay cards out on a pixel grid with a page heading above them, so
 * the output was a screenshot of a web page rather than a sheet of stickers:
 * the labels came out a different size on every printer and never lined up with
 * a die-cut sheet. Everything here is in millimetres for that reason, and the
 * heading is screen-only.
 */
export function printVariantStickers(
  rows: VariantStickerRow[],
  size: StickerSizeKey = '50x30',
): boolean {
  const printable = rows
    .map((row) => {
      const code = (row.barcode || row.sku || '').trim()
      return { ...row, code }
    })
    .filter((row) => row.code)

  if (!printable.length) {
    toastFail('Type a SKU or barcode first — nothing to print.')
    return false
  }

  const popup = window.open('', '_blank', 'width=860,height=960')
  if (!popup) {
    toastFail('Pop-up blocked — allow pop-ups to print stickers.')
    return false
  }

  const spec = STICKER_SIZES[size] ?? STICKER_SIZES['50x30']

  const labels = printable
    .map((row) => {
      const bc = code128B(row.code)
      const variant = [row.colour, row.size].filter(Boolean).join(' · ')
      return `<article class="label">
        <div class="label__brand">SPLARO</div>
        <div class="label__name">${escapeHtml(row.name || 'SPLARO')}</div>
        ${variant ? `<div class="label__variant">${escapeHtml(variant)}</div>` : ''}
        <div class="label__bc">${bc.ok ? bc.svg : ''}</div>
        <div class="label__foot">
          <span class="label__sku">${escapeHtml(row.code)}</span>
          ${row.productCode ? `<span class="label__code">${escapeHtml(row.productCode)}</span>` : ''}
        </div>
      </article>`
    })
    .join('')

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>SPLARO stickers · ${printable.length}</title>
<style>
  /* A label sheet, not a web page: every measurement is the physical one. */
  @page { size: A4 portrait; margin: 6mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    margin: 0;
    background: #f4f4f5;
    font-family: 'Plus Jakarta Sans', Inter, system-ui, sans-serif;
    color: #111;
  }

  .bar {
    position: sticky; top: 0; z-index: 2;
    display: flex; align-items: center; gap: 12px;
    padding: 12px 16px; background: #fff; border-bottom: 1px solid #e5e5e5;
  }
  .bar b { font-size: 13px; }
  .bar span { font-size: 12px; color: #666; }
  .bar button {
    margin-left: auto; height: 34px; padding: 0 16px; border: 0; border-radius: 10px;
    background: #111; color: #fff; font: 600 12.5px/1 inherit; cursor: pointer;
  }

  .sheet {
    display: grid;
    grid-template-columns: repeat(auto-fill, ${spec.w}mm);
    gap: 2mm;
    justify-content: center;
    padding: 8mm;
  }

  .label {
    width: ${spec.w}mm;
    height: ${spec.h}mm;
    padding: 1.6mm 2mm;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    background: #fff;
    /* A dashed hairline is a cut guide on screen and all but invisible on
       paper — a solid box printed a black frame around every sticker. */
    border: 0.2mm dashed #c9c9c9;
    border-radius: 1mm;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .label__brand {
    font-size: 5pt; font-weight: 700; letter-spacing: .22em; color: #8a8a8a;
  }
  .label__name {
    width: 100%;
    font-size: 7.5pt; font-weight: 600; line-height: 1.15; text-align: center;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .label__variant { font-size: 6pt; color: #555; }
  .label__bc { width: 100%; display: flex; justify-content: center; }
  .label__bc svg { width: 100%; height: ${Math.round(spec.h * 0.30)}mm; }
  .label__foot {
    width: 100%; display: flex; align-items: baseline; justify-content: center; gap: 2mm;
  }
  .label__sku {
    font: 5.5pt/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    letter-spacing: .04em; color: #555;
  }
  /* The six-digit code is what a customer reads out on the phone, so it is the
     one thing on the label legible across a counter. */
  .label__code { font: 700 11pt/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .04em; }

  @media print {
    body { background: #fff; }
    .bar { display: none; }
    .sheet { padding: 0; gap: 0; justify-content: start; }
    .label { border-color: transparent; border-radius: 0; }
  }
</style></head>
<body>
  <div class="bar">
    <b>SPLARO stickers</b>
    <span>${printable.length} label${printable.length === 1 ? '' : 's'} · ${spec.label}</span>
    <button type="button" onclick="window.print()">Print</button>
  </div>
  <div class="sheet">${labels}</div>
  <script>window.onload = function(){ window.focus(); window.print(); };</script>
</body></html>`

  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  popup.location.href = url
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}
