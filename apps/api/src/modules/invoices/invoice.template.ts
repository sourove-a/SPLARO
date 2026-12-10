import type { InvoiceViewModel } from './invoice.helpers'
import { buildInvoiceViewModel, escapeHtml } from './invoice.helpers'
import { InvoiceDocument } from './invoice-document.components'
import { generateInvoiceEmailBody } from './invoice-email-body.template'
import { invoiceLeatherGrainDataUri, invoiceLogoDataUri } from './invoice-assets'

export interface InvoiceTemplateOptions {
  showToolbar?: boolean
  autoPrint?: boolean
  /** `fragment` = inner invoice only (for email embed). Default `full` document. */
  mode?: 'full' | 'fragment'
}

function premiumLogoUrl(siteUrl: string): string {
  return invoiceLogoDataUri(siteUrl)
}

const invoiceFontFaces = `
  @font-face {
    font-family: "Cormorant Garamond";
    font-style: italic;
    font-weight: 500;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd58jDOjw.ttf) format("truetype");
  }
  @font-face {
    font-family: "Cormorant Garamond";
    font-style: normal;
    font-weight: 500;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_s06GnM.ttf) format("truetype");
  }
  @font-face {
    font-family: "Cormorant Garamond";
    font-style: normal;
    font-weight: 600;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_iE9GnM.ttf) format("truetype");
  }
  @font-face {
    font-family: "Manrope";
    font-style: normal;
    font-weight: 400;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/manrope/v20/xn7_YHE41ni1AdIRqAuZuw1Bx9mbZk79FO_F.ttf) format("truetype");
  }
  @font-face {
    font-family: "Manrope";
    font-style: normal;
    font-weight: 500;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/manrope/v20/xn7_YHE41ni1AdIRqAuZuw1Bx9mbZk7PFO_F.ttf) format("truetype");
  }
  @font-face {
    font-family: "Manrope";
    font-style: normal;
    font-weight: 600;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/manrope/v20/xn7_YHE41ni1AdIRqAuZuw1Bx9mbZk4jE-_F.ttf) format("truetype");
  }
  @font-face {
    font-family: "Manrope";
    font-style: normal;
    font-weight: 700;
    font-display: swap;
    src: url(https://fonts.gstatic.com/s/manrope/v20/xn7_YHE41ni1AdIRqAuZuw1Bx9mbZk4aE-_F.ttf) format("truetype");
  }
`

const invoiceStyles = `
  ${invoiceFontFaces}

  :root {
    color-scheme: light;
    --invoice-ivory: #f3ebe0;
    --invoice-pearl: #faf4eb;
    --invoice-cream: #e8dccb;
    --invoice-recess: #ebe1d3;
    --invoice-ink: #1c1510;
    --invoice-espresso: #2a1f18;
    --invoice-charcoal: #302820;
    --invoice-muted: #44382f;
    --invoice-gold: #c6a46a;
    --invoice-gold-soft: #e0c790;
    --invoice-gold-deep: #875f28;
    --invoice-thread: rgba(154, 120, 68, 0.72);
    --invoice-serif: "Cormorant Garamond", Georgia, "Times New Roman", serif;
    --invoice-sans: "Manrope", "Segoe UI", Arial, sans-serif;
    --invoice-leather: url("__LEATHER_URL__");
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }

  html, body {
    min-height: 100%;
    background: radial-gradient(ellipse at 50% -8%, #e8e0d4 0%, transparent 52%), #c8c0b4;
    color: var(--invoice-ink);
    font-family: var(--invoice-sans);
    font-size: 10px;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  body { padding: 20px 12px 28px; }

  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
  }

  .invoice-toolbar {
    position: sticky; top: 10px; z-index: 20;
    display: flex; flex-wrap: wrap; justify-content: center; gap: 8px;
    width: min(170mm, 100%); margin: 0 auto 12px;
  }

  .invoice-toolbar button.invoice-toolbar__ghost {
    background: rgba(255, 250, 242, 0.92);
    color: var(--invoice-espresso);
    box-shadow: 0 6px 16px rgba(30, 22, 16, 0.08);
  }

  .invoice-toolbar button {
    border: 1px solid rgba(198, 164, 106, 0.7);
    border-radius: 999px;
    background: var(--invoice-espresso);
    color: #fff8ee;
    cursor: pointer;
    font: 700 9px/1 var(--invoice-sans);
    letter-spacing: 0.18em;
    padding: 11px 22px;
    text-transform: uppercase;
    box-shadow: 0 8px 22px rgba(30, 22, 16, 0.14);
  }

  .invoice-toolbar button:focus-visible {
    outline: 2px solid var(--invoice-gold);
    outline-offset: 3px;
  }

  .invoice-shell { width: min(170mm, 100%); margin: 0 auto; }

  .invoice-document {
    position: relative;
    isolation: isolate;
    width: 170mm;
    overflow: hidden;
    padding: 10mm 15mm 9mm;
    border-radius: 3mm;
    background: #f4ece1;
    box-shadow:
      0 30px 70px rgba(40, 28, 18, 0.22),
      0 8px 18px rgba(40, 28, 18, 0.1),
      inset 0 1px 0 rgba(255,255,255,0.55);
  }

  .invoice-document__leather {
    position: absolute; inset: 0; z-index: 0; pointer-events: none;
    background-color: #f4ece1;
    background-image:
      linear-gradient(155deg, rgba(255,255,255,0.3), transparent 42%),
      var(--invoice-leather);
    background-size: auto, 130px 130px;
    background-repeat: no-repeat, repeat;
    mix-blend-mode: multiply;
  }

  .invoice-document__light {
    position: absolute; inset: 0; z-index: 0; pointer-events: none;
    background:
      radial-gradient(ellipse at 22% 8%, rgba(255,255,255,0.55), transparent 42%),
      radial-gradient(ellipse at 85% 90%, rgba(170,130,80,0.1), transparent 40%);
  }

  .invoice-document__stitch {
    position: absolute; pointer-events: none; z-index: 1; border-radius: 2mm;
  }

  .invoice-document__stitch--outer {
    inset: 3.4mm;
    border: 0.35mm solid rgba(150, 118, 70, 0.42);
    box-shadow: inset 0 0 0 0.15mm rgba(255,255,255,0.35);
  }

  .invoice-document__stitch--outer::after {
    content: "";
    position: absolute;
    inset: 1.4mm;
    border: 0.55mm dashed rgba(150, 118, 70, 0.62);
    border-radius: 1.4mm;
    box-shadow: 0 0.2mm 0 rgba(255,255,255,0.25);
  }

  .invoice-document__stitch--inner {
    inset: 6mm;
    border: 0.2mm solid rgba(198, 164, 106, 0.28);
  }

  .invoice-document__content {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 3.2mm;
  }

  .invoice-edge-ribbon {
    position: absolute;
    /* Behind the content layer: the ribbon shows in the gaps but never crosses text. */
    z-index: 1;
    width: 112mm;
    height: 40mm;
    overflow: visible;
    fill: none;
    pointer-events: none;
    stroke-linecap: round;
    filter: drop-shadow(0 0.35mm 0.45mm rgba(91, 61, 29, 0.16));
  }

  .invoice-edge-ribbon path:first-child {
    stroke: rgba(154, 112, 48, 0.76);
    stroke-width: 1.8;
  }

  .invoice-edge-ribbon path:last-child {
    stroke: rgba(224, 199, 144, 0.7);
    stroke-width: 0.85;
  }

  .invoice-edge-ribbon--top {
    top: -6mm;
    left: -22mm;
    transform: rotate(-5deg);
  }

  .invoice-edge-ribbon--bottom {
    right: -22mm;
    bottom: -13mm;
    transform: rotate(-5deg);
  }

  .invoice-panel {
    position: relative;
    border-radius: 2.6mm;
    background-color: #ebe1d3;
    background-image:
      linear-gradient(180deg, rgba(255,255,255,0.22), rgba(232,221,208,0.35)),
      var(--invoice-leather);
    background-size: auto, 120px 120px;
    border: 0.28mm solid rgba(150,118,70,0.42);
    box-shadow:
      inset 0 1px 0 rgba(255,255,255,0.45),
      inset 0 0 10mm rgba(90,60,30,0.05),
      0 1.5mm 4mm rgba(40,28,18,0.06);
  }

  .invoice-panel::before {
    content: "";
    position: absolute;
    inset: 1.2mm;
    border: 0.5mm dashed rgba(150,118,70,0.48);
    border-radius: 1.8mm;
    pointer-events: none;
    z-index: 0;
  }

  .invoice-header {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding-top: 0;
    margin-bottom: 0;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .invoice-header__logo {
    display: block;
    width: 50mm;
    height: auto;
    max-height: 27mm;
    object-fit: contain;
    filter: drop-shadow(0 1px 1.5px rgba(90,60,30,0.18));
  }

  .invoice-header__divider {
    display: flex;
    align-items: center;
    gap: 2mm;
    width: 32mm;
    margin-top: 1mm;
  }

  .invoice-header__divider::before,
  .invoice-header__divider::after {
    content: "";
    flex: 1;
    height: 0.2mm;
    background: linear-gradient(90deg, transparent, rgba(154, 120, 68, 0.68));
  }

  .invoice-header__divider::after {
    background: linear-gradient(90deg, rgba(154, 120, 68, 0.68), transparent);
  }

  .invoice-header__title {
    display: inline-flex;
    align-items: center;
    gap: 1.6mm;
    margin-top: 1mm;
    color: var(--invoice-gold-deep);
    font-family: var(--invoice-serif);
    font-size: 4.4mm;
    font-weight: 600;
    letter-spacing: 0.32em;
    line-height: 1;
    text-indent: 0.32em;
    text-transform: uppercase;
  }

  .invoice-spark {
    width: 2mm;
    height: 2mm;
    background: linear-gradient(135deg, #f0d9a0, #9a7844);
    clip-path: polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%);
    flex: 0 0 auto;
  }

  .invoice-header__number {
    display: inline-flex;
    align-items: center;
    gap: 0.6mm;
    margin-top: 1.2mm;
    padding: 0.8mm 3.2mm;
    border: 0.28mm solid rgba(154, 120, 68, 0.55);
    border-radius: 999px;
    background: linear-gradient(180deg, rgba(255,255,255,0.45), rgba(235,225,211,0.5));
    box-shadow: inset 0 1px 2px rgba(80,55,30,0.08), inset 0 1px 0 rgba(255,255,255,0.65);
    color: var(--invoice-gold-deep);
    font-size: 2.1mm;
    font-weight: 600;
    letter-spacing: 0.08em;
  }

  .invoice-header__number strong {
    color: var(--invoice-espresso);
    font-size: 2.4mm;
    font-weight: 700;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
  }

  .invoice-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 1.6mm;
    margin-top: 1.6mm;
  }

  .invoice-chip {
    --chip-ink: var(--invoice-gold-deep);
    --chip-line: rgba(154, 120, 68, 0.45);
    --chip-fill: rgba(255, 250, 240, 0.62);
    display: inline-flex;
    align-items: center;
    gap: 1.1mm;
    padding: 0.7mm 2.4mm 0.7mm 1.8mm;
    border: 0.22mm solid var(--chip-line);
    border-radius: 999px;
    background: var(--chip-fill);
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.7);
    color: var(--invoice-muted);
    font-size: 1.85mm;
    font-weight: 600;
    letter-spacing: 0.06em;
    line-height: 1.2;
  }

  .invoice-chip strong {
    color: var(--chip-ink);
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .invoice-chip__label { text-transform: uppercase; letter-spacing: 0.14em; font-size: 1.6mm; }

  .invoice-chip__dot {
    width: 1.5mm;
    height: 1.5mm;
    border-radius: 50%;
    background: var(--chip-ink);
    box-shadow: 0 0 0 0.5mm color-mix(in srgb, var(--chip-ink) 18%, transparent);
  }

  .invoice-chip--positive { --chip-ink: #3f6a3c; --chip-line: rgba(63, 106, 60, 0.42); --chip-fill: rgba(236, 244, 230, 0.75); }
  .invoice-chip--negative { --chip-ink: #8a3a2c; --chip-line: rgba(138, 58, 44, 0.42); --chip-fill: rgba(248, 232, 226, 0.75); }
  .invoice-chip--attention { --chip-ink: #8a5a14; --chip-line: rgba(160, 112, 40, 0.5); --chip-fill: rgba(252, 241, 216, 0.8); }

  .invoice-status {
    margin-top: 1.4mm;
    padding: 0.7mm 2.4mm;
    border-radius: 999px;
    border: 0.18mm solid rgba(154, 120, 68, 0.35);
    color: var(--invoice-charcoal);
    font-size: 1.85mm;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    background: rgba(255,252,246,0.5);
  }

  .invoice-status--paid { border-color: rgba(120,140,100,0.45); color: #3d4a36; }
  .invoice-status--pending { border-color: rgba(154,125,79,0.5); color: var(--invoice-gold-deep); }
  .invoice-status--cancelled { border-color: rgba(120,80,70,0.4); color: #5a3c36; }

  .invoice-meta {
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
    gap: 7mm;
    min-height: 34mm;
    padding: 0 3mm;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .invoice-bill {
    position: relative;
    padding: 2mm 0 2mm 7mm;
  }

  .invoice-bill::before {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 0.22mm;
    background: linear-gradient(180deg, transparent, var(--invoice-gold-deep) 18%, var(--invoice-gold-deep) 82%, transparent);
  }

  .invoice-bill::after {
    content: "✦";
    position: absolute;
    top: 50%;
    left: 0;
    color: var(--invoice-gold-deep);
    font-size: 3.4mm;
    line-height: 1;
    transform: translate(-48%, -50%);
  }

  .invoice-kicker {
    color: var(--invoice-gold-deep);
    font-size: 2mm;
    font-weight: 700;
    letter-spacing: 0.22em;
    text-transform: uppercase;
  }

  .invoice-bill h2 {
    margin-top: 1.2mm;
    color: var(--invoice-espresso);
    font-family: var(--invoice-serif);
    font-size: 5.3mm;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }

  .invoice-bill address {
    max-width: 78mm;
    margin-top: 1.2mm;
    color: var(--invoice-muted);
    font-style: normal;
    font-size: 2.55mm;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .invoice-bill__contact {
    display: flex; flex-wrap: wrap; gap: 1mm 2.8mm;
    margin-top: 1.2mm;
    color: var(--invoice-espresso);
    font-size: 2.15mm;
    font-weight: 600;
  }

  .invoice-bill__contact:empty { display: none; }

  .invoice-bill__contact span + span::before {
    content: "·"; margin-right: 2.8mm; color: var(--invoice-gold);
  }

  .invoice-facts {
    display: grid;
    align-content: start;
    padding-left: 7mm;
    border-left: 0.22mm solid rgba(154, 120, 68, 0.48);
  }

  .invoice-fact {
    display: grid;
    /* Label keeps its width; a long value (courier + tracking) wraps instead of overlapping it. */
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 3mm;
    min-height: 8.6mm;
    border-bottom: 0.2mm dashed rgba(154, 120, 68, 0.3);
  }

  .invoice-fact:last-child { border-bottom: 0; }

  .invoice-fact dt {
    display: flex; align-items: center; gap: 1.8mm;
    color: var(--invoice-muted);
    font-size: 2.15mm;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .invoice-fact dd {
    color: var(--invoice-espresso);
    font-size: 2.55mm;
    font-weight: 700;
    text-align: right;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .invoice-fact__badge {
    display: inline-block;
    padding: 0.4mm 1.6mm;
    border: 0.18mm solid rgba(154, 120, 68, 0.42);
    border-radius: 999px;
    font-size: 1.85mm;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .invoice-fact__icon {
    display: inline-flex; align-items: center; justify-content: center;
    width: 6.2mm; height: 6.2mm;
    border: 0.28mm solid rgba(198, 164, 106, 0.75);
    border-radius: 50%;
    color: var(--invoice-gold-deep);
    background: linear-gradient(160deg, rgba(255,255,255,0.55), rgba(235,225,211,0.4));
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.65), 0 0.5mm 1mm rgba(90,60,30,0.06);
    flex: 0 0 auto;
  }

  .invoice-fact__icon svg {
    width: 3.4mm; height: 3.4mm;
    fill: none; stroke: currentColor;
    stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.35;
  }

  .invoice-items { overflow: hidden; }

  .invoice-items table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
    position: relative;
    z-index: 1;
  }

  .invoice-items thead { display: table-header-group; }

  .invoice-items th {
    position: relative;
    z-index: 1;
    padding: 2.6mm 3.2mm 2.2mm;
    color: var(--invoice-charcoal);
    font-size: 2.2mm;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-align: right;
    text-transform: uppercase;
    border-top: 0.2mm solid rgba(154, 120, 68, 0.38);
    border-bottom: 0.28mm solid rgba(154, 120, 68, 0.68);
    background:
      linear-gradient(180deg, rgba(255,255,255,0.2), rgba(225,210,190,0.32)),
      var(--invoice-leather);
    background-size: auto, 120px 120px;
  }

  .invoice-items th:first-child { width: 54%; text-align: left; }
  .invoice-items th:nth-child(2) { width: 10%; }
  .invoice-items th:nth-child(3),
  .invoice-items th:nth-child(4) { width: 18%; }

  .invoice-items tbody tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .invoice-items td {
    position: relative;
    z-index: 1;
    height: 17.5mm;
    padding: 2.4mm 3.2mm;
    border-bottom: 0.2mm dashed rgba(154, 120, 68, 0.28);
    color: var(--invoice-muted);
    font-size: 2.35mm;
    vertical-align: middle;
  }

  .invoice-items tbody tr:last-child td { border-bottom: 0; }

  .invoice-items--compact td {
    height: 23mm;
  }

  .invoice-items--compact .invoice-item__thumb {
    width: 17mm;
    height: 18mm;
  }

  .invoice-items--sparse td {
    height: 28mm;
  }

  .invoice-items--sparse .invoice-item__thumb {
    width: 23mm;
    height: 24mm;
  }

  .invoice-items--balanced td {
    height: 24mm;
  }

  .invoice-items--balanced .invoice-item__thumb {
    width: 18mm;
    height: 20mm;
  }

  /* Long orders: tighter rows so ~10 lines still print on one sheet. */
  .invoice-items--dense td {
    height: 13mm;
    padding-top: 1.4mm;
    padding-bottom: 1.4mm;
  }

  .invoice-items--dense .invoice-item__thumb {
    width: 10mm;
    height: 10.5mm;
  }

  .invoice-items--dense .invoice-item__copy strong {
    font-size: 2.8mm;
    -webkit-line-clamp: 1;
  }

  .invoice-items--dense .invoice-item__copy::after { display: none; }

  .invoice-item { display: flex; align-items: center; gap: 2.8mm; }

  .invoice-item__thumb {
    position: relative;
    display: grid; place-items: center;
    width: 13.5mm; height: 14mm;
    overflow: hidden;
    border: 0.28mm solid rgba(198, 164, 106, 0.65);
    border-radius: 1.4mm;
    background: linear-gradient(145deg, #efe4d2, #faf4eb);
    box-shadow:
      inset 0 0 0 0.35mm rgba(255,255,255,0.45),
      0 0 0 0.35mm rgba(126, 87, 35, 0.26);
    flex: 0 0 auto;
  }

  .invoice-item__thumb img {
    position: absolute; inset: 0;
    display: block; width: 100%; height: 100%; object-fit: cover;
  }

  .invoice-item__fallback {
    color: rgba(154, 120, 68, 0.7);
    font-family: var(--invoice-serif);
    font-size: 4.4mm;
    font-weight: 600;
  }

  .invoice-item__copy { display: grid; min-width: 0; gap: 0.4mm; }

  .invoice-item__copy::after {
    content: "";
    width: 8mm;
    height: 0.3mm;
    margin-top: 0.4mm;
    background: linear-gradient(90deg, var(--invoice-gold-deep), transparent);
  }

  .invoice-item__copy strong {
    overflow: hidden;
    color: var(--invoice-espresso);
    font-family: var(--invoice-serif);
    font-size: 3.15mm;
    font-weight: 600;
    line-height: 1.25;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }

  .invoice-item__copy small,
  .invoice-item__sku {
    color: var(--invoice-muted);
    font-size: 1.95mm;
    font-weight: 500;
  }

  .invoice-number {
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }

  .invoice-number--strong {
    color: var(--invoice-espresso) !important;
    font-weight: 700;
  }

  .invoice-items__empty { color: var(--invoice-muted); text-align: center; }

  .invoice-closing {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
    align-items: stretch;
    gap: 4mm;
    margin-top: 0;
    padding-top: 1mm;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .invoice-thanks > * { position: relative; z-index: 1; }

  .invoice-thanks__sub {
    margin-top: 1mm;
    color: var(--invoice-muted);
    font-size: 1.85mm;
  }

  .invoice-pay-note {
    width: 100%;
    margin-top: 2.2mm;
    padding: 1.6mm 2.4mm;
    border: 0.22mm solid rgba(154, 120, 68, 0.42);
    border-left-width: 0.9mm;
    border-radius: 1.2mm;
    background: rgba(255, 251, 244, 0.78);
    color: var(--invoice-espresso);
    font-size: 2.1mm;
    font-weight: 600;
    line-height: 1.45;
    text-align: left;
  }

  .invoice-pay-note--positive { border-color: rgba(63, 106, 60, 0.5); }
  .invoice-pay-note--negative { border-color: rgba(138, 58, 44, 0.5); }
  .invoice-pay-note--attention { border-color: rgba(160, 112, 40, 0.6); }

  .invoice-note {
    width: 100%;
    margin-top: 1.4mm;
    color: var(--invoice-muted);
    font-size: 1.95mm;
    line-height: 1.45;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .invoice-note span {
    display: block;
    color: var(--invoice-gold-deep);
    font-size: 1.6mm;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .invoice-stamp {
    position: absolute;
    z-index: 4;
    top: -4mm;
    right: 4mm;
    padding: 1.2mm 3.6mm;
    border: 0.6mm double currentColor;
    border-radius: 1.4mm;
    color: rgba(63, 106, 60, 0.82);
    font-family: var(--invoice-serif);
    font-size: 4.4mm;
    font-weight: 600;
    letter-spacing: 0.24em;
    text-indent: 0.24em;
    line-height: 1;
    text-transform: uppercase;
    transform: rotate(-9deg);
    background: rgba(255, 252, 246, 0.35);
    mix-blend-mode: multiply;
    pointer-events: none;
  }

  .invoice-stamp--cancelled,
  .invoice-stamp--refunded { color: rgba(138, 58, 44, 0.8); }

  .invoice-thanks {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 3mm 3.6mm;
    max-width: none;
    min-height: 25mm;
    background-image:
      linear-gradient(90deg, rgba(150,118,70,0.1) 1px, transparent 1px),
      linear-gradient(rgba(150,118,70,0.1) 1px, transparent 1px),
      linear-gradient(160deg, rgba(255,255,255,0.28), rgba(232,221,208,0.4)),
      var(--invoice-leather);
    background-size: 4.5mm 4.5mm, 4.5mm 4.5mm, auto, 110px 110px;
  }

  .invoice-thanks--quilt {
    /* class retained for markup compatibility */
  }

  .invoice-thanks__title {
    font-family: "Snell Roundhand", "Apple Chancery", "Segoe Script", var(--invoice-serif);
    font-size: 4.6mm;
    font-style: italic;
    font-weight: 500;
    line-height: 1;
    color: var(--invoice-gold-deep);
    filter: drop-shadow(0 0.4px 0 rgba(255,255,255,0.35));
  }

  .invoice-thanks p:last-child {
    margin-top: 1mm;
    color: var(--invoice-muted);
    font-size: 1.85mm;
  }

  .invoice-summary {
    min-height: 25mm;
    overflow: hidden;
    padding: 1mm 0;
    position: relative;
    z-index: 1;
  }

  .invoice-summary > div {
    position: relative;
    z-index: 1;
    display: flex;
    justify-content: space-between;
    gap: 3mm;
    padding: 0.75mm 3mm;
    color: var(--invoice-muted);
    font-size: 2.2mm;
  }

  .invoice-summary dd {
    color: var(--invoice-espresso);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  .invoice-summary__hint {
    margin-left: 0.8mm;
    color: rgba(68, 56, 47, 0.72);
    font-size: 1.75mm;
    font-weight: 500;
  }

  .invoice-summary__hint::before { content: "· "; color: var(--invoice-gold); }

  .invoice-summary__saving dd { color: #3f6a3c; }

  .invoice-summary__subtotal dt,
  .invoice-summary__subtotal dd {
    color: var(--invoice-espresso);
    font-weight: 700;
  }

  .invoice-summary__divider {
    display: flex !important;
    justify-content: center !important;
    align-items: center;
    padding: 0.65mm 3mm !important;
  }

  .invoice-summary__divider span {
    position: relative;
    display: block;
    width: 100%;
    height: 0.2mm;
    background: linear-gradient(90deg, transparent, rgba(154,120,68,0.45), transparent);
  }

  .invoice-summary__divider span::after {
    content: "";
    position: absolute;
    left: 50%;
    top: 50%;
    width: 2.2mm;
    height: 2.2mm;
    transform: translate(-50%, -50%);
    background: linear-gradient(135deg, #f0d9a0, #9a7844);
    clip-path: polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%);
  }

  .invoice-summary__total {
    align-items: baseline;
    margin: 0.35mm 1.8mm 0;
    padding: 1.3mm 2mm 1.5mm !important;
    border: 0.18mm solid rgba(198, 164, 106, 0.55);
    border-radius: 1.1mm;
    background: linear-gradient(105deg, #21160f, #342318) !important;
  }

  .invoice-summary__total dt {
    color: #e3c184;
    font-size: 2.2mm;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .invoice-summary__total dd {
    font-family: var(--invoice-sans);
    font-size: 4.1mm;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
    background: none;
    -webkit-background-clip: border-box;
    background-clip: border-box;
    color: #ffe4ab;
    filter: none;
    text-shadow: 0 1px 0 rgba(0,0,0,0.3);
  }

  .invoice-footer-wrap {
    display: grid;
    gap: 1.6mm;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .invoice-fineprint {
    color: rgba(68, 56, 47, 0.78);
    font-size: 1.7mm;
    letter-spacing: 0.03em;
    text-align: center;
  }

  .invoice-footer {
    position: relative;
    margin-top: 0;
    padding: 2.2mm 3.5mm;
    border: 0.28mm solid rgba(150, 118, 70, 0.42);
    border-radius: 999px;
    background-color: #ebe1d3;
    background-image:
      linear-gradient(160deg, rgba(255,255,255,0.28), rgba(232,221,208,0.42)),
      var(--invoice-leather);
    background-size: auto, 100px 100px;
    box-shadow:
      inset 0 1px 0 rgba(255,255,255,0.5),
      0 1mm 2.8mm rgba(40,28,18,0.06);
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .invoice-footer::before {
    content: "";
    position: absolute;
    inset: 1mm;
    border: 0.45mm dashed rgba(150, 118, 70, 0.43);
    border-radius: 999px;
    pointer-events: none;
  }

  .invoice-footer address {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 1.5mm 4mm;
    color: var(--invoice-muted);
    font-style: normal;
    font-size: 1.9mm;
    font-weight: 600;
    letter-spacing: 0.03em;
    line-height: 1.5;
  }

  .invoice-footer__item {
    display: inline-flex;
    align-items: center;
    gap: 1.2mm;
  }

  .invoice-footer__icon {
    display: inline-flex;
    color: var(--invoice-gold-deep);
  }

  .invoice-footer__icon svg {
    width: 2.4mm;
    height: 2.4mm;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  @media (max-width: 840px) {
    html, body { overflow-x: hidden; }
    body { padding: 10px 12px 20px; }
    .invoice-shell {
      width: 170mm;
      max-width: none;
      margin: 0;
      overflow: visible;
      padding: 0;
    }
  }

  @media print {
    @page { size: A4 portrait; margin: 0; }

    html, body { background: #f4ece1 !important; }
    body { position: relative; padding: 0; }

    body::before {
      content: "";
      position: fixed;
      inset: 0;
      z-index: -20;
      background-color: #f4ece1;
      background-image:
        linear-gradient(155deg, rgba(255,255,255,0.3), transparent 42%),
        var(--invoice-leather);
      background-size: auto, 130px 130px;
      background-repeat: no-repeat, repeat;
    }

    body::after {
      content: "";
      position: fixed;
      inset: 2mm;
      z-index: -10;
      border: 0.45mm dashed rgba(150, 118, 70, 0.62);
      border-radius: 1.5mm;
      pointer-events: none;
    }

    .invoice-toolbar { display: none !important; }

    .invoice-shell {
      width: auto; margin: 0; overflow: visible; padding: 0;
      zoom: 1 !important;
    }

    .invoice-document {
      display: flex;
      flex-direction: column;
      width: 100%;
      min-height: 297mm;
      padding: 10mm 15mm 9mm;
      border-radius: 0;
      box-shadow: none;
    }

    /* Spare page height goes above the footer, so the contact strip always sits at the foot of the sheet. */
    .invoice-document__content { flex: 1 1 auto; min-height: 0; }
    .invoice-closing { margin-top: 0; }
    .invoice-footer-wrap { margin-top: auto; }

    /* Ink-saver print: white paper, no leather texture or ribbons — same layout, crisp gold lines. */
    html.invoice-ink, html.invoice-ink body { background: #fff !important; }
    html.invoice-ink body::before { background: #fff; }
    html.invoice-ink body::after { border-style: solid; border-width: 0.25mm; border-color: rgba(150, 118, 70, 0.5); }
    html.invoice-ink .invoice-document { background: #fff; }
    html.invoice-ink .invoice-document__leather,
    html.invoice-ink .invoice-document__light,
    html.invoice-ink .invoice-document__stitch--inner,
    html.invoice-ink .invoice-edge-ribbon { display: none; }
    html.invoice-ink .invoice-document__stitch--outer { display: none; }
    html.invoice-ink .invoice-panel,
    html.invoice-ink .invoice-footer,
    html.invoice-ink .invoice-items th,
    html.invoice-ink .invoice-thanks,
    html.invoice-ink .invoice-header__number,
    html.invoice-ink .invoice-pay-note {
      background: #fff !important;
      box-shadow: none !important;
    }
    html.invoice-ink .invoice-panel::before,
    html.invoice-ink .invoice-footer::before { border-style: solid; border-width: 0.15mm; border-color: rgba(150, 118, 70, 0.28); }
    html.invoice-ink .invoice-summary__total {
      background: #fff !important;
      border: 0.4mm solid var(--invoice-gold-deep);
    }
    html.invoice-ink .invoice-summary__total dt { color: var(--invoice-gold-deep); }
    html.invoice-ink .invoice-summary__total dd { color: var(--invoice-espresso); text-shadow: none; }
    html.invoice-ink .invoice-header__logo { filter: none; }
    html.invoice-ink .invoice-stamp { background: transparent; }

    .invoice-items { overflow: visible; }
    .invoice-items thead { display: table-header-group; }

    .invoice-header,
    .invoice-meta,
    .invoice-closing,
    .invoice-summary,
    .invoice-footer,
    .invoice-items tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
  }
`

/** Item row heights (mm) per table density class — mirrors `.invoice-items--*` in the styles. */
function itemRowHeightMm(count: number): number {
  if (count <= 2) return 23
  if (count === 3) return 28
  if (count === 4) return 24
  if (count >= 8) return 13
  return 17.5
}

/**
 * Sheet height for print / PDF, sized to the content so a one-item bill is not
 * a mostly blank A4 page. Every optional block that adds height is counted, and
 * a safety margin keeps a slightly taller render on one sheet — spare space
 * ends up above the footer, which is pinned to the bottom of the page. Long
 * orders cap at A4 and flow onto further A4 pages with the table head repeated.
 */
export function estimatePrintPageHeightMm(model: InvoiceViewModel): number {
  const count = Math.max(1, model.items.length)
  const BASE = 160 // header, bill-to, table head, totals, footer and page padding
  const SAFETY = 8
  let height = BASE + count * itemRowHeightMm(count) + SAFETY

  // The thank-you panel and the totals panel sit side by side, so the taller one wins.
  const partlyPaid = model.amountPaid > 0 && model.amountDue > 0
  const noteLines = model.customerNote ? Math.ceil(model.customerNote.length / 70) : 0
  const leftGrowth = (noteLines ? 4 + noteLines * 3 : 0) + (partlyPaid ? 3 : 0)
  const rightGrowth = (model.discount > 0 ? 4.5 : 0) + (partlyPaid ? 9 : 0)
  height += Math.max(leftGrowth, rightGrowth)

  // Bill-to address wraps at roughly 70 characters a line.
  if (model.customerAddress.length > 70) {
    height += 4 * Math.ceil((model.customerAddress.length - 70) / 70)
  }

  return Math.min(297, Math.ceil(height))
}

/**
 * Premium A4 invoice document. Existing service architecture remains unchanged:
 * order -> typed view model -> semantic document components -> HTML/PDF.
 */
export function generateInvoiceHTML(
  model: InvoiceViewModel,
  options: InvoiceTemplateOptions = {},
): string {
  if (options.mode === 'fragment') return generateInvoiceEmailBody(model)

  const showToolbar = options.showToolbar ?? model.showToolbar
  const autoPrint = options.autoPrint ?? model.autoPrint
  const logoUrl = premiumLogoUrl(model.siteUrl)
  const leatherUrl = invoiceLeatherGrainDataUri(model.siteUrl)
  const printPageHeightMm = estimatePrintPageHeightMm(model)
  const dynamicPrintStyles = `
    @media print {
      @page { size: 210mm ${printPageHeightMm}mm; margin: 0; }
      .invoice-document { min-height: ${printPageHeightMm}mm; }
    }
  `
  const styles =
    invoiceStyles.replace('url("__LEATHER_URL__")', `url("${leatherUrl}")`) +
    dynamicPrintStyles
  const document = InvoiceDocument({ model, logoUrl })

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Invoice ${escapeHtml(model.invoiceNumber)} - ${escapeHtml(model.brand.name)}</title>
  <style>${styles}</style>
</head>
<body>
  ${
    showToolbar
      ? `<div class="invoice-toolbar">
    <button type="button" data-print="full">Print / Save PDF</button>
    <button type="button" class="invoice-toolbar__ghost" data-print="ink" title="White paper, no texture — saves printer ink">Ink-saver print</button>
  </div>`
      : ''
  }
  <main class="invoice-shell">${document}</main>
  <script>
    (() => {
      const shell = document.querySelector('.invoice-shell');
      if (!(shell instanceof HTMLElement)) return;

      const fitInvoiceToViewport = () => {
        shell.style.zoom = '1';
        if (window.matchMedia('(max-width: 840px)').matches) {
          const availableWidth = Math.max(1, document.documentElement.clientWidth - 24);
          const scale = Math.min(1, availableWidth / shell.offsetWidth);
          shell.style.zoom = scale.toFixed(4);
        }
      };

      fitInvoiceToViewport();
      window.addEventListener('resize', fitInvoiceToViewport, { passive: true });
      window.addEventListener('orientationchange', fitInvoiceToViewport, { passive: true });

      const root = document.documentElement;
      window.addEventListener('afterprint', () => root.classList.remove('invoice-ink'));
      document.querySelectorAll('[data-print]').forEach((button) => {
        button.addEventListener('click', () => {
          root.classList.toggle('invoice-ink', button.getAttribute('data-print') === 'ink');
          window.print();
        });
      });
    })();
  </script>
  ${
    autoPrint
      ? '<script>window.addEventListener("load", () => setTimeout(() => window.print(), 400));</script>'
      : ''
  }
</body>
</html>`
}

export function generateInvoiceHTMLFromOrder(
  data: import('./invoice.helpers').InvoiceOrder & {
    invoiceNumber: string
    storeName?: string
    storeLogo?: string
    storeEmail?: string
    storePhone?: string
    siteUrl?: string
    customerEmail?: string | null
  },
  options?: InvoiceTemplateOptions,
): string {
  const model = buildInvoiceViewModel({
    order: data,
    storeName: data.storeName,
    storeLogo: data.storeLogo,
    storeEmail: data.storeEmail,
    storePhone: data.storePhone,
    siteUrl: data.siteUrl,
    customerEmail: data.customerEmail,
  })
  return generateInvoiceHTML(model, options)
}
