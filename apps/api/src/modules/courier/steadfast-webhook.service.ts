import { Injectable, Logger } from '@nestjs/common'
import type { CourierStatus, OrderStatus, Prisma } from '@prisma/client'
import { PrismaService } from '../../common/prisma.service'
import { OrderStatusService } from '../orders/order-status.service'

/**
 * Steadfast portal webhook payloads (Webhook Integration panel).
 * Docs: delivery_status notification with consignment_id / invoice / tracking_code.
 */
export type SteadfastWebhookBody = {
  notification_type?: string
  consignment_id?: number | string
  invoice?: string
  tracking_code?: string
  delivery_status?: string
  status?: string
  [key: string]: unknown
}

const COURIER_TO_ORDER: Partial<Record<CourierStatus, OrderStatus>> = {
  PICKED_UP: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  RETURNED: 'RETURNED',
  CANCELLED: 'CANCELLED',
}

const ATTENTION = {
  hold: 'Held by Steadfast — usually an address or payment question. Contact their support.',
  exceptional:
    'Steadfast flagged this parcel as exceptional — lost, damaged or off the normal path. Contact their support.',
  unconfirmed: 'The rider reported an outcome; Steadfast accounts have not confirmed it yet.',
} as const

/** Reasons this file wrote, as opposed to a note an operator typed. */
const OWN_REASONS: ReadonlySet<string> = new Set(Object.values(ATTENTION))

/**
 * Why a parcel is stuck, in words an operator can act on.
 *
 * `hold` and `exceptional` both leave a parcel sitting somewhere needing a
 * person, and a held parcel looked like ordinary progress in the list. The
 * reason rides in `failureReason`, shown under the status in the Courier Hub,
 * and is cleared the moment a clean status arrives.
 */
export function steadfastAttentionReason(raw: string | undefined): string | null {
  const s = (raw ?? '').trim().toLowerCase()
  if (s === 'hold') return ATTENTION.hold
  if (s === 'exceptional') return ATTENTION.exceptional
  if (s.endsWith('_approval_pending')) return ATTENTION.unconfirmed
  return null
}

/** A parcel whose story is over. Only another final status may rewrite it. */
const SETTLED: ReadonlySet<CourierStatus> = new Set<CourierStatus>([
  'DELIVERED',
  'RETURNED',
  'CANCELLED',
])

/** Map Steadfast delivery_status strings → our CourierStatus (null = log only). */
export function mapSteadfastDeliveryStatus(raw: string | undefined): CourierStatus | null {
  const s = (raw ?? '').trim().toLowerCase()
  if (!s) return null

  switch (s) {
    case 'in_review':
    case 'pending':
      return 'BOOKED'
    case 'hold':
      return 'IN_TRANSIT'
    case 'delivered':
    case 'partial_delivered':
      return 'DELIVERED'
    case 'cancelled':
      return 'RETURNED'
    /*
     * `_approval_pending` is the rider's word, not Steadfast's. Their own guide
     * says not to settle books on it — accounts can still reverse it. Treated
     * as delivered, a reversal left us having recognised COD that was never
     * owed, with `deliveredAt` stamped and the order closed. The parcel is
     * still in play until the confirmed status arrives.
     */
    case 'delivered_approval_pending':
    case 'partial_delivered_approval_pending':
    case 'cancelled_approval_pending':
      return 'IN_TRANSIT'
    case 'exceptional':
      // Lost, damaged or off the normal path — needs a person, not a retry.
      return 'FAILED'
    case 'unknown':
    case 'unknown_approval_pending':
      return null
    default:
      // Future / undocumented Steadfast statuses — try soft match. Anything
      // still awaiting approval is never final, whatever the prefix says.
      if (s.endsWith('_approval_pending')) return 'IN_TRANSIT'
      if (s.includes('deliver')) return 'DELIVERED'
      if (s.includes('cancel') || s.includes('return')) return 'RETURNED'
      if (s.includes('transit') || s.includes('pick')) return 'IN_TRANSIT'
      return null
  }
}

@Injectable()
export class SteadfastWebhookService {
  private readonly logger = new Logger(SteadfastWebhookService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderStatus: OrderStatusService,
  ) {}

  async handle(body: SteadfastWebhookBody): Promise<{
    ok: boolean
    processed: boolean
    reason?: string
    shipmentId?: string
    courierStatus?: CourierStatus
  }> {
    const notificationType = String(body.notification_type ?? 'delivery_status').trim()
    const deliveryStatus = String(body.delivery_status ?? body.status ?? '').trim()
    const consignmentId =
      body.consignment_id != null && String(body.consignment_id).trim()
        ? String(body.consignment_id).trim()
        : null
    const invoice = body.invoice?.trim() || null
    const trackingCode = body.tracking_code?.trim() || null

    const shipment = await this.findShipment({ consignmentId, invoice, trackingCode })
    if (!shipment) {
      this.logger.warn(
        `Steadfast webhook: no shipment for consignment=${consignmentId ?? '-'} invoice=${invoice ?? '-'} tracking=${trackingCode ?? '-'}`,
      )
      return { ok: true, processed: false, reason: 'shipment_not_found' }
    }

    const event = await this.prisma.courierWebhookEvent.create({
      data: {
        shipmentId: shipment.id,
        provider: 'STEADFAST',
        eventType: notificationType || 'delivery_status',
        payload: body as Prisma.InputJsonValue,
      },
    })

    const mapped = mapSteadfastDeliveryStatus(deliveryStatus)
    if (!mapped) {
      await this.prisma.courierWebhookEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date() },
      })
      return {
        ok: true,
        processed: true,
        reason: 'status_unmapped',
        shipmentId: shipment.id,
      }
    }

    /*
     * Webhooks can arrive late or out of order. A `_approval_pending` (or any
     * other in-progress status) landing after the confirmed one must not pull a
     * delivered, returned or cancelled parcel back into transit.
     */
    if (SETTLED.has(shipment.status) && !SETTLED.has(mapped)) {
      this.logger.warn(
        `Steadfast webhook: ignored late "${deliveryStatus}" for shipment ${shipment.id}, already ${shipment.status}`,
      )
      await this.prisma.courierWebhookEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date() },
      })
      return {
        ok: true,
        processed: true,
        reason: 'already_settled',
        shipmentId: shipment.id,
        courierStatus: shipment.status,
      }
    }

    const attention = steadfastAttentionReason(deliveryStatus)

    // Idempotent: skip if already at mapped status
    if (shipment.status === mapped) {
      // Several Steadfast statuses share one of ours — `hold` arrives while the
      // parcel is already IN_TRANSIT — so the reason can change when the status
      // does not. Only our own reason is cleared; an operator's note stays.
      const current = shipment.failureReason ?? null
      const stale = attention === null && current !== null && OWN_REASONS.has(current)
      if ((attention !== null && attention !== current) || stale) {
        await this.prisma.courierShipment.update({
          where: { id: shipment.id },
          data: { failureReason: attention },
        })
      }
      await this.prisma.courierWebhookEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date() },
      })
      return {
        ok: true,
        processed: true,
        reason: 'already_current',
        shipmentId: shipment.id,
        courierStatus: mapped,
      }
    }

    await this.prisma.courierShipment.update({
      where: { id: shipment.id },
      data: {
        status: mapped,
        // Written on every update, so a reason never outlives the state it
        // described.
        failureReason: attention,
        ...(mapped === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
        ...(mapped === 'PICKED_UP' ? { pickedUpAt: new Date() } : {}),
        ...(mapped === 'RETURNED' || mapped === 'CANCELLED' ? { returnedAt: new Date() } : {}),
        ...(consignmentId && !shipment.consignmentId ? { consignmentId } : {}),
        ...(trackingCode && !shipment.trackingCode ? { trackingCode } : {}),
      },
    })

    const orderMapped = COURIER_TO_ORDER[mapped]
    if (orderMapped) {
      try {
        await this.orderStatus.applyStatusChange(
          shipment.orderId,
          orderMapped,
          `Steadfast webhook · ${deliveryStatus || mapped}`,
          shipment.order.storeId,
          { notePrefix: '[Courier webhook] ' },
        )
      } catch (err) {
        // Shipment updated; order transition may be illegal (already delivered, etc.)
        this.logger.warn(
          `Steadfast webhook: order status skip for ${shipment.orderId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }

    await this.prisma.courierWebhookEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date() },
    })

    return {
      ok: true,
      processed: true,
      shipmentId: shipment.id,
      courierStatus: mapped,
    }
  }

  private async findShipment(keys: {
    consignmentId: string | null
    invoice: string | null
    trackingCode: string | null
  }) {
    if (keys.consignmentId) {
      const byCid = await this.prisma.courierShipment.findFirst({
        where: { consignmentId: keys.consignmentId, provider: 'STEADFAST' },
        include: { order: { select: { storeId: true, invoiceNumber: true } } },
      })
      if (byCid) return byCid
    }

    if (keys.trackingCode) {
      const byTrack = await this.prisma.courierShipment.findFirst({
        where: { trackingCode: keys.trackingCode, provider: 'STEADFAST' },
        include: { order: { select: { storeId: true, invoiceNumber: true } } },
      })
      if (byTrack) return byTrack
    }

    if (keys.invoice) {
      const order = await this.prisma.order.findFirst({
        where: {
          OR: [{ invoiceNumber: keys.invoice }, { id: keys.invoice }],
        },
        select: {
          id: true,
          storeId: true,
          invoiceNumber: true,
          courier: true,
        },
      })
      if (order?.courier?.provider === 'STEADFAST') {
        return {
          ...order.courier,
          order: { storeId: order.storeId, invoiceNumber: order.invoiceNumber },
        }
      }
    }

    return null
  }
}
