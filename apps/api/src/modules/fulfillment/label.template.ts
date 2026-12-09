import { barcodeBlock, code128Svg, escapeLabelHtml } from './barcode.util'

export interface ShippingLabelItem {
  productName: string
  sku: string
  size: string
  color: string
  quantity: number
}

export interface ShippingLabelModel {
  brandName: string
  invoiceNumber: string
  trackingCode: string
  consignmentId: string
  courierProvider: string
  customerName: string
  customerPhone: string
  fullAddress: string
  codAmount: number
  isCod: boolean
  paymentMethod: string
  items: ShippingLabelItem[]
  autoPrint: boolean
}

export interface ProductStickerModel {
  invoiceNumber: string
  productName: string
  sku: string
  /** Variant/product barcode when present — shown on the sticker. */
  barcode?: string
  /** Value encoded in the barcode (barcode → SKU → invoice fallback). */
  scanCode?: string
  size: string
  color: string
  quantity: number
  autoPrint: boolean
}

/**
 * What the print tab looks like before it is printed.
 *
 * These pages used to open as bare white labels on a white tab, so nothing on
 * screen showed where a label ended. The paper now sits on a grey desk under a
 * bar that names what is about to print. All of it is screen-only: the printed
 * page is the label and nothing else.
 */
const PREVIEW_CSS = `
    @media screen {
      html, body { width: auto; height: auto; min-height: 100vh; background: #efefef; }
      .desk {
        display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start;
        gap: 28px; padding: 36px 20px 56px;
      }
      .paper {
        background: #fff; border-radius: 6px;
        box-shadow: 0 1px 2px rgba(0, 0, 0, .08), 0 10px 30px rgba(0, 0, 0, .10);
      }
    }
    .bar {
      position: sticky; top: 0; z-index: 20;
      display: flex; align-items: center; gap: 12px;
      padding: 12px 20px; background: #fff; border-bottom: 1px solid #e4e4e4;
      font-family: 'Plus Jakarta Sans', Inter, system-ui, -apple-system, sans-serif;
    }
    .bar b { font-size: 15px; font-weight: 800; color: #111; }
    .bar span { font-size: 13px; font-weight: 500; color: #6b6b6b; }
    .bar button {
      margin-left: auto; height: 40px; padding: 0 20px; border: 0; border-radius: 10px;
      background: #111; color: #fff; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
    }
    .bar button:hover { background: #333; }
    .bar button:focus-visible { outline: 3px solid #9a9a9a; outline-offset: 2px; }
    @media print { .bar { display: none !important; } }`

function printBar(title: string, meta: string, cta: string): string {
  return `<div class="bar"><b>${escapeLabelHtml(title)}</b><span>${escapeLabelHtml(meta)}</span><button type="button" onclick="window.print()">${escapeLabelHtml(cta)}</button></div>`
}

function formatBdt(amount: number): string {
  return `৳${amount.toLocaleString('en-BD', { maximumFractionDigits: 0 })}`
}

function itemsSummary(items: ShippingLabelItem[]): string {
  return items
    .map((item) => {
      const meta = [item.size !== '—' ? item.size : '', item.color !== '—' ? item.color : '']
        .filter(Boolean)
        .join('/')
      const sku = item.sku !== '—' ? ` (${item.sku})` : ''
      return `${item.quantity}× ${item.productName}${meta ? ` · ${meta}` : ''}${sku}`
    })
    .join('<br/>')
}

/**
 * 4×6 inch thermal shipping label — courier parcel exterior.
 * Browser print dialog: paper size 4×6 / 100×150mm, margins none.
 */
export function generateShippingLabelHtml(model: ShippingLabelModel): string {
  const tracking = model.trackingCode.trim() || model.consignmentId.trim()
  const booked = Boolean(tracking)
  const codLine = model.isCod
    ? `<div class="cod"><span>COD</span><strong>${formatBdt(model.codAmount)}</strong></div>`
    : `<div class="cod cod--paid"><span>PAYMENT</span><strong>PAID · ${escapeLabelHtml(model.paymentMethod)}</strong></div>`

  const trackingBlock = booked
    ? `<div class="track">
        <div class="track__label">TRACKING</div>
        <div class="track__code">${escapeLabelHtml(tracking)}</div>
        ${barcodeBlock(tracking, 'barcode barcode--track', 8)}
        ${model.courierProvider ? `<div class="track__provider">${escapeLabelHtml(model.courierProvider)}</div>` : ''}
      </div>`
    : `<div class="track track--pending">
        <div class="track__label">TRACKING</div>
        <div class="track__code">NOT BOOKED</div>
        <p class="track__hint">Book courier, then reprint label</p>
      </div>`

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Label · ${escapeLabelHtml(model.invoiceNumber)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: 4in 6in; margin: 0; }
    html, body { width: 4in; height: 6in; }
    body {
      font-family: Inter, system-ui, -apple-system, sans-serif;
      color: #0a0a0a;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label {
      width: 4in;
      height: 6in;
      padding: 0.18in 0.2in 0.16in;
      display: flex;
      flex-direction: column;
      gap: 0.1in;
      overflow: hidden;
    }
    .brand {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      border-bottom: 2.5px solid #0a0a0a;
      padding-bottom: 0.06in;
    }
    .brand__name {
      font-size: 18px;
      font-weight: 900;
      letter-spacing: 0.14em;
    }
    .brand__tag {
      font-size: 8px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #444;
    }
    .order-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.1in;
    }
    .order-id {
      font-size: 16px;
      font-weight: 900;
      letter-spacing: 0.04em;
    }
    .barcode { width: 100%; line-height: 0; }
    .barcode svg { width: 100%; height: auto; max-height: 0.55in; }
    .barcode--track svg { max-height: 0.42in; }
    .barcode--fallback {
      padding: 4px 0;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
    }
    .ship-to .label-k {
      font-size: 8px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #555;
      margin-bottom: 2px;
    }
    .ship-to .name {
      font-size: 14px;
      font-weight: 900;
      line-height: 1.2;
    }
    .ship-to .phone {
      font-size: 12px;
      font-weight: 700;
      margin-top: 2px;
    }
    .ship-to .addr {
      font-size: 11px;
      font-weight: 600;
      line-height: 1.35;
      margin-top: 4px;
    }
    .cod {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.08in 0.1in;
      border: 2px solid #0a0a0a;
      background: #0a0a0a;
      color: #fff;
    }
    .cod span { font-size: 9px; font-weight: 800; letter-spacing: 0.12em; }
    .cod strong { font-size: 18px; font-weight: 900; }
    .cod--paid { background: #fff; color: #0a0a0a; }
    .track {
      border: 1.5px solid #0a0a0a;
      padding: 0.08in 0.1in;
      text-align: center;
    }
    .track__label { font-size: 8px; font-weight: 800; letter-spacing: 0.12em; color: #555; }
    .track__code { font-size: 13px; font-weight: 900; margin: 2px 0 4px; letter-spacing: 0.03em; }
    .track__provider { font-size: 8px; font-weight: 700; color: #555; margin-top: 2px; text-transform: uppercase; }
    .track--pending { border-style: dashed; }
    .track__hint { font-size: 8px; color: #777; margin-top: 2px; }
    .items {
      flex: 1;
      font-size: 9.5px;
      font-weight: 600;
      line-height: 1.4;
      border-top: 1px solid #ccc;
      padding-top: 0.06in;
      overflow: hidden;
    }
    .items__k {
      font-size: 8px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #555;
      margin-bottom: 2px;
    }
    ${PREVIEW_CSS}
    @media print {
      html, body, .label { width: 4in; height: 6in; }
    }
  </style>
</head>
<body>
  ${printBar(`Order ${model.invoiceNumber}`, 'Shipping label · 4 × 6 in', 'Print label')}
  <div class="desk"><div class="paper">
  <article class="label">
    <header class="brand">
      <span class="brand__name">${escapeLabelHtml(model.brandName)}</span>
      <span class="brand__tag">Shipping label</span>
    </header>

    <div class="order-row">
      <div class="order-id">Order: ${escapeLabelHtml(model.invoiceNumber)}</div>
    </div>
    ${barcodeBlock(model.invoiceNumber, 'barcode barcode--order', 10)}

    <section class="ship-to">
      <div class="label-k">SHIP TO</div>
      <div class="name">${escapeLabelHtml(model.customerName)}</div>
      <div class="phone">${escapeLabelHtml(model.customerPhone)}</div>
      <div class="addr">${escapeLabelHtml(model.fullAddress)}</div>
    </section>

    ${codLine}
    ${trackingBlock}

    <section class="items">
      <div class="items__k">PRODUCTS</div>
      ${itemsSummary(model.items)}
    </section>
  </article>
  </div></div>
  ${model.autoPrint ? '<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),180));</script>' : ''}
</body>
</html>`
}

/** A size has to be readable at arm's length, so it is set as large as it fits. */
function sizeClass(size: string): string {
  if (size.length <= 3) return 'sticker__size'
  if (size.length <= 5) return 'sticker__size sticker__size--md'
  return 'sticker__size sticker__size--sm'
}

/**
 * Product stickers — one 62 × 40 mm label per line item, for inner packaging.
 *
 * Read in the order a packer works: the size first, because it is the thing
 * picked wrong, then what it is, then the barcode to confirm it.
 *
 * Everything is ink on paper. A filled black box would print as white text on
 * nothing when the print dialog has background graphics turned off.
 */
export function generateProductStickersHtml(stickers: ProductStickerModel[], autoPrint: boolean): string {
  const pages = stickers
    .map((s) => {
      const hasSku = s.sku !== '—' && s.sku.trim() !== ''
      const size = s.size !== '—' ? s.size.trim() : ''
      const color = s.color !== '—' ? s.color.trim() : ''
      const scanCode = (s.scanCode || s.barcode || (hasSku ? s.sku : s.invoiceNumber)).trim()
      // Drawn without its own caption: the bars stretch to the label, and a
      // caption inside the SVG would stretch with them.
      const bars = code128Svg(scanCode, { includetext: false }).replace(
        '<svg ',
        '<svg preserveAspectRatio="none" ',
      )
      return `<article class="sticker paper">
        <header class="sticker__top">
          <span class="sticker__brand">SPLARO</span>
          <span class="sticker__order">${escapeLabelHtml(s.invoiceNumber)}</span>
        </header>
        <div class="sticker__body">
          <div class="sticker__what">
            <div class="sticker__name">${escapeLabelHtml(s.productName)}</div>
            ${color ? `<div class="sticker__color">${escapeLabelHtml(color)}</div>` : ''}
          </div>
          ${size ? `<div class="${sizeClass(size)}">${escapeLabelHtml(size)}</div>` : ''}
        </div>
        ${bars ? `<div class="sticker__bars">${bars}</div>` : ''}
        <footer class="sticker__foot">
          <span class="sticker__code">${escapeLabelHtml(scanCode)}</span>
          ${hasSku && s.sku !== scanCode ? `<span class="sticker__sku">${escapeLabelHtml(s.sku)}</span>` : ''}
          <span class="sticker__qty">Qty ${s.quantity}</span>
        </footer>
      </article>`
    })
    .join('\n')

  const invoice = stickers[0]?.invoiceNumber ?? 'SPLARO'
  const count = `${stickers.length} sticker${stickers.length === 1 ? '' : 's'}`

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Product stickers · ${escapeLabelHtml(invoice)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: 62mm 40mm; margin: 0; }
    body {
      font-family: 'Plus Jakarta Sans', Inter, system-ui, -apple-system, sans-serif;
      color: #000;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sticker {
      width: 62mm;
      height: 40mm;
      padding: 2.6mm 3.5mm 2.4mm;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      break-inside: avoid;
    }
    .sticker__top {
      display: flex; align-items: baseline; justify-content: space-between;
      padding-bottom: 1mm;
      border-bottom: 0.35mm solid #000;
    }
    .sticker__brand { font-size: 8.5pt; line-height: 1; font-weight: 800; letter-spacing: .2em; }
    .sticker__order { font-size: 8pt; line-height: 1; font-weight: 700; font-variant-numeric: tabular-nums; }
    .sticker__body {
      flex: 1; min-height: 0;
      display: flex; align-items: center; justify-content: space-between; gap: 2.5mm;
      padding: 1.2mm 0;
    }
    .sticker__what { min-width: 0; }
    .sticker__name {
      font-size: 8.5pt; font-weight: 700; line-height: 1.18;
      overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
      overflow-wrap: anywhere;
    }
    .sticker__color {
      margin-top: .6mm; font-size: 7.5pt; line-height: 1.15; font-weight: 500;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .sticker__size {
      flex: none;
      min-width: 11mm; max-width: 19mm; height: 10mm; padding: 0 1.6mm;
      display: flex; align-items: center; justify-content: center; text-align: center;
      border: 0.5mm solid #000; border-radius: 1.6mm;
      font-size: 16pt; line-height: 1; font-weight: 800;
    }
    .sticker__size--md { font-size: 11pt; }
    .sticker__size--sm { font-size: 7.5pt; line-height: 1.1; }
    /* The bars need clear paper either side or a scanner cannot find the start. */
    .sticker__bars { height: 10mm; padding: 0 1.5mm; line-height: 0; }
    .sticker__bars svg { display: block; width: 100%; height: 100%; overflow: visible; }
    .sticker__foot {
      display: flex; align-items: baseline; gap: 2mm;
      padding-top: 1mm;
      font-size: 6.5pt; line-height: 1.1; font-weight: 600; white-space: nowrap;
    }
    .sticker__code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .04em; }
    .sticker__code, .sticker__sku { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .sticker__sku { font-weight: 500; }
    .sticker__qty { margin-left: auto; flex: none; font-size: 8pt; font-weight: 800; }
    ${PREVIEW_CSS}
    @media screen { .sticker { zoom: 1.6; border-radius: 2mm; } }
    @media print {
      .sticker { break-after: page; page-break-after: always; }
      .sticker:last-child { break-after: auto; page-break-after: auto; }
    }
  </style>
</head>
<body>
  ${printBar(`Order ${invoice}`, `${count} · 62 × 40 mm`, 'Print stickers')}
  <div class="desk">${pages || '<p style="padding:24px">No line items on this order.</p>'}</div>
  ${autoPrint ? '<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),180));</script>' : ''}
</body>
</html>`
}

/** Bulk 4×6 labels — one page per order. */
export function generateBulkShippingLabelsHtml(models: ShippingLabelModel[], autoPrint: boolean): string {
  const extracted = models
    .map((m) => {
      const html = generateShippingLabelHtml({ ...m, autoPrint: false })
      const match = html.match(/<article class="label">[\s\S]*?<\/article>/)
      return match ? `<div class="sheet paper">${match[0]}</div>` : null
    })
  const sheets = extracted.filter(Boolean).join('\n')
  const dropped = models.length - extracted.filter(Boolean).length
  const notice =
    dropped > 0
      ? `<p class="bulk-notice" style="padding:16px;font-family:system-ui;font-size:13px;font-weight:700;color:#b45309;background:#fffbeb;border-bottom:1px solid #f59e0b">
          Warning: ${dropped} of ${models.length} label(s) could not be rendered and were skipped.
        </p>`
      : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Bulk shipping labels · SPLARO</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: 4in 6in; margin: 0; }
    body { font-family: Inter, system-ui, sans-serif; color: #0a0a0a; background: #fff; }
    .sheet {
      width: 4in; height: 6in;
      page-break-after: always; break-after: page;
      overflow: hidden;
    }
    .sheet:last-child { page-break-after: auto; }
    .label {
      width: 4in; height: 6in;
      padding: 0.18in 0.2in 0.16in;
      display: flex; flex-direction: column; gap: 0.1in; overflow: hidden;
    }
    .brand { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 2.5px solid #0a0a0a; padding-bottom: 0.06in; }
    .brand__name { font-size: 18px; font-weight: 900; letter-spacing: 0.14em; }
    .brand__tag { font-size: 8px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #444; }
    .order-id { font-size: 16px; font-weight: 900; letter-spacing: 0.04em; }
    .barcode { width: 100%; line-height: 0; }
    .barcode svg { width: 100%; height: auto; max-height: 0.55in; }
    .barcode--track svg { max-height: 0.42in; }
    .ship-to .label-k { font-size: 8px; font-weight: 800; letter-spacing: 0.1em; color: #555; margin-bottom: 2px; }
    .ship-to .name { font-size: 14px; font-weight: 900; }
    .ship-to .phone { font-size: 12px; font-weight: 700; margin-top: 2px; }
    .ship-to .addr { font-size: 11px; font-weight: 600; line-height: 1.35; margin-top: 4px; }
    .cod { display: flex; align-items: center; justify-content: space-between; padding: 0.08in 0.1in; border: 2px solid #0a0a0a; background: #0a0a0a; color: #fff; }
    .cod span { font-size: 9px; font-weight: 800; letter-spacing: 0.12em; }
    .cod strong { font-size: 18px; font-weight: 900; }
    .cod--paid { background: #fff; color: #0a0a0a; }
    .track { border: 1.5px solid #0a0a0a; padding: 0.08in 0.1in; text-align: center; }
    .track__label { font-size: 8px; font-weight: 800; letter-spacing: 0.12em; color: #555; }
    .track__code { font-size: 13px; font-weight: 900; margin: 2px 0 4px; }
    .track__provider { font-size: 8px; font-weight: 700; color: #555; margin-top: 2px; text-transform: uppercase; }
    .track--pending { border-style: dashed; }
    .track__hint { font-size: 8px; color: #777; margin-top: 2px; }
    .items { flex: 1; font-size: 9.5px; font-weight: 600; line-height: 1.4; border-top: 1px solid #ccc; padding-top: 0.06in; overflow: hidden; }
    .items__k { font-size: 8px; font-weight: 800; letter-spacing: 0.1em; color: #555; margin-bottom: 2px; }
    ${PREVIEW_CSS}
    @media print { .bulk-notice { display: none !important; } }
  </style>
</head>
<body>
  ${printBar('Shipping labels', `${models.length - dropped} label${models.length - dropped === 1 ? '' : 's'} · 4 × 6 in`, 'Print all labels')}
  ${notice}
  <div class="desk">${sheets || '<p style="padding:24px">No orders selected.</p>'}</div>
  ${autoPrint ? '<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),220));</script>' : ''}
</body>
</html>`
}
