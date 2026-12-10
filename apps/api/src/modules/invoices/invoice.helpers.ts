import type { CourierShipment, Order, OrderItem, ProductVariant } from '@prisma/client'
import {
  SPLARO_INVOICE_BRAND,
  formatCleanAddress,
  resolveCustomerFacingAssetUrl,
  resolveCustomerFacingSiteUrl,
  resolveInvoiceLogoUrl,
} from '@splaro/config'

export type InvoiceOrder = Order & {
  items: (OrderItem & { variant?: ProductVariant | null })[]
  courier: CourierShipment | null
  customer?: { email: string | null } | null
}

export interface InvoiceLineItem {
  productName: string
  sku: string
  /** Parent Product Code, snapshotted on the order line. Blank on older orders. */
  productCode: string
  size: string
  color: string
  quantity: number
  unitPrice: number
  discount: number
  lineTotal: number
  imageUrl: string
}

export interface InvoiceViewModel {
  brand: typeof SPLARO_INVOICE_BRAND
  logoUrl: string
  siteUrl: string
  invoiceNumber: string
  orderId: string
  issueDate: string
  dueDate: string
  orderStatus: string
  orderStatusKey: string
  paymentStatus: string
  paymentStatusKey: string
  paymentMethod: string
  paymentTerms: string
  customerName: string
  customerPhone: string
  customerEmail: string
  customerAddress: string
  shippingName: string
  shippingPhone: string
  shippingAddress: string
  shippingCityArea: string
  deliveryArea: string
  courierPartner: string
  courierTracking: string
  estimatedDelivery: string
  items: InvoiceLineItem[]
  subtotal: number
  deliveryCharge: number
  discount: number
  couponDiscount: number
  couponCode: string
  advancePaid: number
  dueAmount: number
  grandTotal: number
  customerNote: string
  adminNote: string
  showToolbar: boolean
  autoPrint: boolean
  /** Units across every line (a line with quantity 3 counts 3). */
  itemCount: number
  /** "Inside Dhaka", "Outside Dhaka · Same day", … */
  deliveryLabel: string
  /** Provider + tracking, only for a real booking (never DEV-* stubs or failed bookings). */
  courierLabel: string
  /** Short customer-facing payment state, e.g. "Pay on delivery", "Paid". */
  paymentLabel: string
  paymentTone: InvoiceTone
  orderTone: InvoiceTone
  /** What the customer has actually paid towards this invoice. */
  amountPaid: number
  /** What is still owed. 0 for settled, cancelled and refunded orders. */
  amountDue: number
  /** Plain-English payment instruction shown beside the totals. */
  paymentNote: string
  /** Big stamp over the totals, only for a final state the data proves. */
  stamp: '' | 'Paid' | 'Cancelled' | 'Refunded'
  isCashOnDelivery: boolean
}

export type InvoiceTone = 'positive' | 'neutral' | 'attention' | 'negative'

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH_ON_DELIVERY: 'Cash on Delivery',
  BKASH: 'bKash',
  NAGAD: 'Nagad',
  SSLCOMMERZ: 'SSLCommerz',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank Transfer',
}

export function escapeHtml(str: string | null | undefined): string {
  if (!str) return ''
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function formatBdt(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0
  return `৳ ${n.toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

export function formatInvoiceDate(value: Date | string): string {
  return new Date(value).toLocaleDateString('en-BD', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function humanizeEnum(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function parseVariantFields(
  item: OrderItem & { variant?: ProductVariant | null },
): { size: string; color: string } {
  const size = item.variant?.size?.trim() || ''
  const color =
    item.variant?.colorName?.trim() ||
    item.variant?.color?.trim() ||
    ''

  if (size || color) return { size: size || '—', color: color || '—' }

  const parts = item.variantName?.split('/').map((part) => part.trim()) ?? []
  return {
    size: parts[0] || '—',
    color: parts[1] || '—',
  }
}

function normalizeAddressToken(value: string): string {
  return value.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Lowercased words of a locality, punctuation dropped. Unicode-aware so Bangla works too. */
function localityWords(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * True when the street line already names this place as whole words —
 * "…Uttara, Dhaka 1230" already says "Dhaka", so appending the district again
 * printed "…Dhaka 1230, Bangladesh, Dhaka" on the invoice.
 *
 * Kept local to the invoice on purpose: the shared `formatCleanAddress` treats
 * "Dhaka 1230" and "Dhaka" as different places, which is right for courier
 * address composition and is covered by its own tests.
 */
function streetAlreadyNames(street: string, place: string | null | undefined): boolean {
  const needle = localityWords(place ?? '')
  if (!needle) return true
  return ` ${localityWords(street)} `.includes(` ${needle} `)
}

/** Dedupe street / city / district crumbs so invoice addresses stay readable. */
function formatShippingAddress(order: InvoiceOrder): string {
  const street = order.shippingAddress ?? ''
  const extras = [
    order.shippingCity,
    order.shippingDistrict,
    order.shippingDivision,
    order.shippingPostal,
  ].filter((place) => !streetAlreadyNames(street, place))
  return formatCleanAddress(street, ...extras)
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  PROCESSING: 'Processing',
  PACKED: 'Packed',
  SHIPPED: 'Shipped',
  COURIER_BOOKED: 'Handed to courier',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  RETURNED: 'Returned',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
}

function orderTone(status: string): InvoiceTone {
  if (status === 'DELIVERED') return 'positive'
  if (status === 'CANCELLED' || status === 'RETURNED' || status === 'REFUNDED') return 'negative'
  if (status === 'PENDING') return 'attention'
  return 'neutral'
}

const COURIER_LABELS: Record<string, string> = {
  STEADFAST: 'Steadfast',
  PATHAO: 'Pathao',
  REDX: 'RedX',
  PAPERFLY: 'Paperfly',
  SUNDARBAN: 'Sundarban',
  SA_PARIBAHAN: 'SA Paribahan',
  MANUAL: 'Courier',
}

/** Real courier booking only: a DEV-* stub or a failed booking is not a tracking number. */
function courierLabel(order: InvoiceOrder): string {
  const courier = order.courier
  if (!courier) return ''
  if (courier.status === 'FAILED' || courier.status === 'CANCELLED') return ''
  const tracking = courier.trackingCode?.trim() || courier.consignmentId?.trim() || ''
  if (!tracking || /^DEV-/i.test(tracking)) return ''
  const provider = COURIER_LABELS[courier.provider] ?? humanizeEnum(courier.provider.toLowerCase())
  return `${provider} · ${tracking}`
}

interface PaymentPicture {
  amountPaid: number
  amountDue: number
  paymentLabel: string
  paymentTone: InvoiceTone
  paymentNote: string
  stamp: InvoiceViewModel['stamp']
}

/**
 * One honest reading of "what is paid, what is owed" for the invoice.
 *
 * Gateway orders (bKash, SSLCommerz…) are marked PAID without an advance
 * amount, so PAID alone means the whole total was received. A COD order can
 * carry an advance (usually the delivery charge) while still UNPAID.
 */
function paymentPicture(order: InvoiceOrder, grandTotal: number, method: string): PaymentPicture {
  const advance = Math.max(0, Number(order.advanceAmount ?? 0))
  const isCod = order.paymentMethod === 'CASH_ON_DELIVERY'
  const cancelled = order.status === 'CANCELLED'
  const refunded = order.paymentStatus === 'REFUNDED' || order.status === 'REFUNDED'

  if (cancelled) {
    return {
      amountPaid: 0,
      amountDue: 0,
      paymentLabel: refunded ? 'Refunded' : 'Cancelled',
      paymentTone: 'negative',
      paymentNote: refunded
        ? 'This order was cancelled and the payment refunded. Nothing is payable.'
        : 'This order was cancelled. Nothing is payable on this invoice.',
      stamp: 'Cancelled',
    }
  }

  if (refunded) {
    return {
      amountPaid: 0,
      amountDue: 0,
      paymentLabel: 'Refunded',
      paymentTone: 'negative',
      paymentNote: 'The payment for this order was refunded. Nothing is payable.',
      stamp: 'Refunded',
    }
  }

  const paidInFull = order.paymentStatus === 'PAID' || (advance > 0 && advance >= grandTotal)
  if (paidInFull) {
    return {
      amountPaid: grandTotal,
      amountDue: 0,
      paymentLabel: 'Paid',
      paymentTone: 'positive',
      paymentNote: isCod
        ? 'Paid in full. Nothing to pay on delivery.'
        : `Paid in full via ${method}. Nothing to pay on delivery.`,
      stamp: 'Paid',
    }
  }

  const amountPaid = Math.min(advance, grandTotal)
  const amountDue = Math.max(0, grandTotal - amountPaid)
  const due = formatBdt(amountDue)

  if (amountPaid > 0) {
    return {
      amountPaid,
      amountDue,
      paymentLabel: 'Advance paid',
      paymentTone: 'attention',
      paymentNote: isCod
        ? `${formatBdt(amountPaid)} advance received. Please pay the remaining ${due} in cash when your parcel arrives.`
        : `${formatBdt(amountPaid)} advance received. ${due} is still due.`,
      stamp: '',
    }
  }

  if (order.paymentStatus === 'FAILED') {
    return {
      amountPaid: 0,
      amountDue,
      paymentLabel: 'Payment failed',
      paymentTone: 'negative',
      paymentNote: `The ${method} payment did not go through. ${due} is still due.`,
      stamp: '',
    }
  }

  if (isCod) {
    return {
      amountPaid: 0,
      amountDue,
      paymentLabel: 'Pay on delivery',
      paymentTone: 'attention',
      paymentNote: `Please pay ${due} in cash when you receive your parcel.`,
      stamp: '',
    }
  }

  return {
    amountPaid: 0,
    amountDue,
    paymentLabel: order.paymentStatus === 'PENDING' ? 'Payment pending' : 'Unpaid',
    paymentTone: 'attention',
    paymentNote: `${due} is due via ${method}.`,
    stamp: '',
  }
}

function formatShippingCityArea(order: InvoiceOrder): string {
  const city = order.shippingCity?.trim()
  const district = order.shippingDistrict?.trim()
  if (!city) return district ?? ''
  if (!district || district.toLowerCase() === city.toLowerCase()) return city
  return `${city}, ${district}`
}

export function buildInvoiceViewModel(input: {
  order: InvoiceOrder
  storeName?: string
  storeLogo?: string | null
  storeEmail?: string | null
  storePhone?: string | null
  customerEmail?: string | null
  siteUrl?: string
  showToolbar?: boolean
  autoPrint?: boolean
}): InvoiceViewModel {
  const siteUrl = resolveCustomerFacingSiteUrl(input.siteUrl ?? SPLARO_INVOICE_BRAND.website)
  const order = input.order
  const subtotal = Number(order.subtotal)
  const deliveryCharge = Number(order.deliveryCharge)
  const discount = Number(order.discount)
  const grandTotal = Number(order.total)
  const advancePaid = Number(order.advanceAmount ?? 0)
  const dueAmount = Math.max(0, grandTotal - advancePaid)
  const paymentMethod = PAYMENT_METHOD_LABELS[order.paymentMethod] ?? humanizeEnum(order.paymentMethod)
  const paymentTerms =
    order.paymentMethod === 'CASH_ON_DELIVERY'
      ? SPLARO_INVOICE_BRAND.codPaymentTerms
      : 'Payment as selected at checkout'

  const items: InvoiceLineItem[] = order.items.map((item) => {
    const { size, color } = parseVariantFields(item)
    const unitPrice = Number(item.price)
    const quantity = item.quantity
    const lineTotal = Number(item.subtotal)
    return {
      productName: item.productName,
      sku: item.sku?.trim() || '—',
      productCode: item.productCode?.trim() || '',
      size,
      color,
      quantity,
      unitPrice,
      discount: 0,
      lineTotal,
      imageUrl: resolveCustomerFacingAssetUrl(item.image),
    }
  })

  const shippingAddress = formatShippingAddress(order)
  const shippingCityArea = formatShippingCityArea(order)
  const payment = paymentPicture(order, grandTotal, paymentMethod)
  const deliveryArea = order.isInsideDhaka ? 'Inside Dhaka' : 'Outside Dhaka'

  return {
    brand: SPLARO_INVOICE_BRAND,
    logoUrl: resolveInvoiceLogoUrl(siteUrl, input.storeLogo),
    siteUrl,
    invoiceNumber: order.invoiceNumber,
    orderId: order.id,
    issueDate: formatInvoiceDate(order.createdAt),
    dueDate: formatInvoiceDate(order.createdAt),
    orderStatus: ORDER_STATUS_LABELS[order.status] ?? humanizeEnum(order.status.toLowerCase()),
    orderStatusKey: order.status,
    paymentStatus: humanizeEnum(order.paymentStatus),
    paymentStatusKey: order.paymentStatus,
    paymentMethod,
    paymentTerms,
    customerName: order.shippingName,
    customerPhone: order.shippingPhone,
    customerEmail: input.customerEmail?.trim() || '—',
    customerAddress: shippingAddress,
    shippingName: order.shippingName,
    shippingPhone: order.shippingPhone,
    shippingAddress,
    shippingCityArea: shippingCityArea || order.shippingCity,
    deliveryArea,
    courierPartner: order.courier?.provider ? humanizeEnum(order.courier.provider) : '—',
    courierTracking:
      order.courier?.trackingCode?.trim() ||
      order.courier?.consignmentId?.trim() ||
      '',
    estimatedDelivery: order.courier?.trackingCode ? 'Courier booked' : 'Processing',
    items,
    subtotal,
    deliveryCharge,
    discount,
    couponDiscount: order.couponCode ? discount : 0,
    couponCode: order.couponCode ?? '',
    advancePaid,
    dueAmount,
    grandTotal,
    customerNote: order.notes?.trim() || '',
    adminNote: order.adminNotes?.trim() || '',
    showToolbar: input.showToolbar ?? true,
    autoPrint: input.autoPrint ?? false,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    deliveryLabel: order.isSameDay ? `${deliveryArea} · Same day` : deliveryArea,
    courierLabel: courierLabel(order),
    paymentLabel: payment.paymentLabel,
    paymentTone: payment.paymentTone,
    orderTone: orderTone(order.status),
    amountPaid: payment.amountPaid,
    amountDue: payment.amountDue,
    paymentNote: payment.paymentNote,
    stamp: payment.stamp,
    isCashOnDelivery: order.paymentMethod === 'CASH_ON_DELIVERY',
  }
}

export function statusBadgeClass(kind: 'order' | 'payment', key: string): string {
  if (kind === 'payment') {
    if (key === 'PAID') return 'badge badge--paid'
    if (key === 'PENDING') return 'badge badge--pending'
    if (key === 'FAILED') return 'badge badge--cancelled'
    return 'badge badge--pending'
  }

  if (key === 'DELIVERED') return 'badge badge--paid'
  if (key === 'CANCELLED' || key === 'REFUNDED') return 'badge badge--cancelled'
  if (key === 'PENDING') return 'badge badge--pending'
  return 'badge badge--processing'
}

export function paymentStatusLabel(key: string): 'Paid' | 'Unpaid' | 'Pending' | 'Cancelled' {
  if (key === 'PAID') return 'Paid'
  if (key === 'FAILED' || key === 'REFUNDED') return 'Cancelled'
  if (key === 'PENDING') return 'Pending'
  return 'Unpaid'
}
