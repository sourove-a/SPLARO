import {
  buildInvoiceAccessToken,
} from '@splaro/config/invoice-access'
import { publicOrderCode, serializePublicOrder } from './public-order.util'

type OrderItemLike = {
  productId: string
  variantId?: string | null
  productName: string
  variantName?: string | null
  image?: string | null
  price: unknown
  quantity: number
  product?: { slug?: string | null } | null
  variant?: { size?: string | null; colorName?: string | null; color?: string | null } | null
}

type CourierLike = {
  trackingCode?: string | null
  consignmentId?: string | null
  trackingUrl?: string | null
  estimatedDelivery?: Date | string | null
} | null

type OrderLike = {
  id: string
  invoiceNumber?: string | null
  status: string
  createdAt: Date | string
  updatedAt: Date | string
  shippingName: string
  shippingPhone: string
  shippingEmail?: string | null
  shippingAddress: string
  shippingCity: string
  subtotal: unknown
  deliveryCharge: unknown
  discount: unknown
  total: unknown
  paymentMethod: string
  items: OrderItemLike[]
  courier?: CourierLike
}

function toIso(value: Date | string): string {
  return typeof value === 'string' ? value : value.toISOString()
}

function mapItem(item: OrderItemLike) {
  const sizeFromVariant = item.variant?.size?.trim()
  const colorFromVariant =
    item.variant?.colorName?.trim() || item.variant?.color?.trim() || undefined
  const [sizeFromName, colorFromName] = (item.variantName ?? '')
    .split(' / ')
    .map((part) => part.trim())
    .filter(Boolean)

  return {
    productId: item.productId,
    ...(item.variantId ? { variantId: item.variantId } : {}),
    quantity: item.quantity,
    name: item.productName,
    price: Number(item.price),
    image: item.image ?? '',
    slug: item.product?.slug?.trim() || '',
    ...(sizeFromVariant || sizeFromName ? { size: sizeFromVariant || sizeFromName } : {}),
    ...(colorFromVariant || colorFromName
      ? { color: colorFromVariant || colorFromName }
      : {}),
  }
}

/** Shape + public-safe fields for storefront track / account order lists. */
export function toPublicStorefrontOrder(order: OrderLike) {
  const orderCode = publicOrderCode(order.invoiceNumber, order.id)
  const invoiceNumber = order.invoiceNumber?.trim() || orderCode
  const trackingNumber =
    order.courier?.trackingCode?.trim() || order.courier?.consignmentId?.trim() || undefined
  const trackingUrl = order.courier?.trackingUrl?.trim() || undefined
  const estimatedDelivery = order.courier?.estimatedDelivery
    ? toIso(order.courier.estimatedDelivery)
    : undefined

  const view = {
    id: order.id,
    invoiceNumber,
    orderCode,
    invoiceAccessKey: buildInvoiceAccessToken(invoiceNumber),
    createdAt: toIso(order.createdAt),
    updatedAt: toIso(order.updatedAt),
    status: order.status,
    shippingName: order.shippingName,
    shippingPhone: order.shippingPhone,
    shippingEmail: order.shippingEmail ?? '',
    shippingAddress: order.shippingAddress,
    shippingCity: order.shippingCity,
    subtotal: Number(order.subtotal),
    deliveryCharge: Number(order.deliveryCharge),
    discount: Number(order.discount),
    total: Number(order.total),
    paymentMethod: order.paymentMethod,
    items: order.items.map(mapItem),
    tracking: {
      stage: order.status,
      ...(trackingNumber ? { trackingNumber } : {}),
      ...(trackingUrl ? { url: trackingUrl } : {}),
      updatedAt: toIso(order.updatedAt),
      ...(estimatedDelivery ? { estimatedDelivery } : {}),
    },
    customer: {
      name: order.shippingName,
      email: order.shippingEmail ?? '',
      phone: order.shippingPhone,
      address: order.shippingAddress,
      city: order.shippingCity,
      payment: order.paymentMethod,
    },
  }

  return serializePublicOrder(view)
}

export function toPublicStorefrontOrders(orders: OrderLike[]) {
  return orders.map(toPublicStorefrontOrder)
}

const MASK = '\u2022' // •

/** "Sourove Ahammed" → "S•••• A••••": enough to recognise, not to identify. */
export function maskPersonName(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.length <= 1 ? word : `${word[0]}${MASK.repeat(Math.min(word.length - 1, 4))}`))
    .join(' ')
}

/** "01712345678" → "017•••••678". */
export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 7) return digits ? MASK.repeat(digits.length) : ''
  return `${digits.slice(0, 3)}${MASK.repeat(digits.length - 6)}${digits.slice(-3)}`
}

/** "sourove@gmail.com" → "s•••@gmail.com". */
export function maskEmailAddress(email: string): string {
  const trimmed = email.trim()
  const at = trimmed.lastIndexOf('@')
  if (at < 1) return trimmed ? MASK.repeat(3) : ''
  return `${trimmed[0]}${MASK.repeat(3)}${trimmed.slice(at)}`
}

/**
 * Track Order answers anyone who types a phone number or an order number, and
 * there are only 9,000 four-digit order numbers (SPL-4827), so a number alone
 * proves nothing. Unless the asker proved the
 * order is theirs, show where the parcel is — status, items, total, courier —
 * but not who it is for or where it is going, and no invoice key (the invoice
 * carries the full address).
 */
export function toMaskedTrackingOrder(order: OrderLike) {
  const { invoiceAccessKey: _key, ...view } = toPublicStorefrontOrder(order)
  const name = maskPersonName(order.shippingName)
  const phone = maskPhoneNumber(order.shippingPhone)
  const email = maskEmailAddress(order.shippingEmail ?? '')
  return {
    ...view,
    shippingName: name,
    shippingPhone: phone,
    shippingEmail: email,
    shippingAddress: '',
    customer: {
      ...view.customer,
      name,
      phone,
      email,
      address: '',
    },
    detailsHidden: true as const,
  }
}

/** Who is asking, as far as Track Order can tell. */
export type TrackingViewer = {
  /** Signed-in shopper's customer row, phone and email, if any. */
  customerId?: string | null
  phone?: string | null
  email?: string | null
  /** A phone number proven by OTP (or by the session) for this request. */
  provenPhone?: string | null
}

type OwnedOrderLike = Pick<OrderLike, 'shippingPhone' | 'shippingEmail'> & {
  customerId?: string | null
}

function phoneKey(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '').slice(-10)
}

/**
 * Same ownership rule as the account order list and the invoice route: the
 * shopper's customer row, phone or email — plus a phone proven by OTP.
 */
export function viewerOwnsOrder(order: OwnedOrderLike, viewer: TrackingViewer): boolean {
  const orderPhone = phoneKey(order.shippingPhone)
  if (viewer.customerId && order.customerId && viewer.customerId === order.customerId) return true
  for (const phone of [viewer.phone, viewer.provenPhone]) {
    const key = phoneKey(phone)
    if (key.length === 10 && key === orderPhone) return true
  }
  const email = viewer.email?.trim().toLowerCase()
  const orderEmail = order.shippingEmail?.trim().toLowerCase()
  return Boolean(email && orderEmail && email === orderEmail)
}

export function toTrackingOrders<T extends OrderLike & { customerId?: string | null }>(
  orders: T[],
  viewer: TrackingViewer,
) {
  return orders.map((order) =>
    viewerOwnsOrder(order, viewer) ? toPublicStorefrontOrder(order) : toMaskedTrackingOrder(order),
  )
}
