import { NextResponse } from 'next/server'
import {
  apiTrackOrders,
  getPhoneAccessToken,
  getSessionToken,
} from '@/lib/server/api-auth'
import type { StoredOrder } from '@/lib/orders'
import type { CartItem } from '@/store/cartStore'

function isTerminalOrder(order: StoredOrder) {
  const status = order.status?.toLowerCase() ?? ''
  return status === 'delivered' || status === 'cancelled'
}

function pickActiveOrder(orders: StoredOrder[]) {
  return orders.find((order) => !isTerminalOrder(order)) ?? null
}

function mapTrackItem(raw: Record<string, unknown>): CartItem {
  const name = String(raw.name ?? raw.productName ?? '').trim()
  return {
    productId: String(raw.productId ?? ''),
    ...(raw.variantId ? { variantId: String(raw.variantId) } : {}),
    quantity: Number(raw.quantity ?? 1),
    name: name || 'Item',
    price: Number(raw.price ?? 0),
    image: String(raw.image ?? ''),
    slug: String(raw.slug ?? ''),
    ...(raw.size ? { size: String(raw.size) } : {}),
    ...(raw.color ? { color: String(raw.color) } : {}),
  }
}

function mapApiOrder(raw: Record<string, unknown>): StoredOrder | null {
  const payment = raw.payment as { method?: string } | undefined
  const customer = raw.customer as StoredOrder['customer'] | undefined
  const tracking = raw.tracking as StoredOrder['tracking'] | undefined

  const publicId = String(raw.invoiceNumber ?? raw.orderCode ?? '').trim()
  if (!publicId || publicId === 'undefined') return null

  // Pass on only the key the API chose to give. The API leaves it out when the
  // asker has not shown the order is theirs; minting one here would hand them
  // the invoice — full name and address — anyway.
  const accessKeyRaw = raw.invoiceAccessKey
  const invoiceAccessKey =
    typeof accessKeyRaw === 'string' && accessKeyRaw.trim() ? accessKeyRaw.trim() : ''

  const rawItems = Array.isArray(raw.items) ? raw.items : []
  const mapped: StoredOrder = {
    id: publicId,
    invoiceNumber: publicId,
    ...(invoiceAccessKey ? { invoiceAccessKey } : {}),
    ...(raw.detailsHidden === true ? { detailsHidden: true } : {}),
    createdAt: String(raw.createdAt),
    ...(raw.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
    ...(raw.status ? { status: String(raw.status) } : {}),
    customer: {
      name: customer?.name ?? String(raw.shippingName ?? ''),
      email: customer?.email ?? String(raw.shippingEmail ?? ''),
      phone: customer?.phone ?? String(raw.shippingPhone ?? ''),
      address: customer?.address ?? String(raw.shippingAddress ?? ''),
      city: customer?.city ?? String(raw.shippingCity ?? ''),
      payment:
        (customer as { payment?: string } | undefined)?.payment ??
        payment?.method ??
        String(raw.paymentMethod ?? 'Cash on Delivery'),
    },
    items: rawItems.map((item) => mapTrackItem(item as Record<string, unknown>)),
    subtotal: Number(raw.subtotal ?? 0),
    delivery: Number(raw.delivery ?? raw.deliveryCharge ?? 0),
    discount: Number(raw.discount ?? 0),
    total: Number(raw.total ?? 0),
  }

  if (tracking && typeof tracking === 'object') {
    mapped.tracking = {
      ...(tracking.stage ? { stage: String(tracking.stage) } : {}),
      ...(tracking.trackingNumber ? { trackingNumber: String(tracking.trackingNumber) } : {}),
      ...(tracking.url ? { url: String(tracking.url) } : {}),
      ...(tracking.updatedAt ? { updatedAt: String(tracking.updatedAt) } : {}),
    }
  } else if (raw.status) {
    mapped.tracking = { stage: String(raw.status) }
  }

  return mapped
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const phone = searchParams.get('phone')?.trim()
  const orderRef =
    searchParams.get('id')?.trim() ||
    searchParams.get('order')?.trim() ||
    searchParams.get('invoice')?.trim()

  if (!phone && !orderRef) {
    return NextResponse.json(
      { error: 'Enter a phone number or order number (SPL-####)' },
      { status: 400 },
    )
  }

  const normalizedPhone = phone ? phone.replace(/\D/g, '') : ''
  if (phone && normalizedPhone.length < 10) {
    return NextResponse.json({ error: 'Enter a valid phone number' }, { status: 400 })
  }

  const sessionToken = await getSessionToken()
  const phoneAccessToken = await getPhoneAccessToken()

  const trackResult = await apiTrackOrders(phone ?? '', {
    ...(sessionToken ? { sessionToken } : {}),
    ...(phoneAccessToken ? { phoneAccessToken } : {}),
    ...(orderRef ? { invoice: orderRef } : {}),
  })

  if (!('orders' in trackResult)) {
    if (trackResult.requiresOtp) {
      return NextResponse.json({ error: trackResult.error, requiresOtp: true }, { status: 401 })
    }
    // No second, unauthenticated lookup: the old fallback asked the same API
    // again and re-minted the invoice keys the first answer withheld.
    return NextResponse.json({ error: trackResult.error }, { status: trackResult.status })
  }

  let orders = trackResult.orders
    .map(mapApiOrder)
    .filter((order): order is StoredOrder => Boolean(order))

  if (orderRef) {
    const needle = orderRef.toLowerCase()
    orders = orders.filter(
      (order) =>
        order.id.toLowerCase() === needle ||
        order.invoiceNumber?.toLowerCase() === needle,
    )
  }

  if (!orders.length) {
    return NextResponse.json(
      {
        error: orderRef
          ? 'No order found for that number'
          : 'No orders found for this phone number',
      },
      { status: 404 },
    )
  }

  const active = pickActiveOrder(orders)
  const previous = orders.filter((order) => order.id !== active?.id)

  return NextResponse.json({ orders, active, previous })
}
