import { BadRequestException, Inject, Injectable, Logger, NotFoundException, Optional, forwardRef } from '@nestjs/common'
import { InjectQueue } from '@nestjs/bullmq'
import type { Queue } from 'bullmq'
import { PrismaService } from '../../common/prisma.service'
import { RedisService } from '../../common/redis.service'
import { withDistributedLock } from '../../common/redis-lock.util'
import { redisQueuesEnabled } from '../../common/noop-queue.providers'
import { SteadfastService } from './providers/steadfast.service'
import { PathaoService } from './providers/pathao.service'
import { RedxService } from './providers/redx.service'
import { PaperflyService } from './providers/paperfly.service'
import { SundarbanService } from './providers/sundarban.service'
import { SaParibahonService } from './providers/sa-paribahan.service'
import { NotificationsService } from '../notifications/notifications.service'
import { TelegramService } from '../telegram/telegram.service'
import { OrderStatusService } from '../orders/order-status.service'
import { formatCleanAddress } from '@splaro/config'
import type { CourierProvider, Order } from '@prisma/client'
import { withCourierProviderAvailability } from './courier-providers'

export interface BookCourierOptions {
  fromRetry?: boolean
  storeId?: string
}

const NON_BOOKABLE_ORDER_STATUSES = new Set([
  'CANCELLED',
  'REFUNDED',
  'DELIVERED',
  'RETURNED',
])

export interface CourierBookingResult {
  success: boolean
  consignmentId?: string
  trackingCode?: string
  trackingUrl?: string
  error?: string
  /** True when booking was simulated (dev stub), not sent to courier API */
  simulated?: boolean
  /** True when order already had a consignment — no new booking attempted */
  alreadyBooked?: boolean
  /** False when Redis queues are off — caller must re-book manually */
  retryScheduled?: boolean
  /**
   * False when retrying cannot help: bad credentials, a refused field, a
   * duplicate invoice. Steadfast counts repeated failures from one key and
   * locks the client out for an hour once ten land in five minutes — correct
   * keys included — so retrying a 401 turns a typo into an outage.
   */
  retryable?: boolean
}

@Injectable()
export class CourierService {
  private readonly logger = new Logger(CourierService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly steadfast: SteadfastService,
    private readonly pathao: PathaoService,
    private readonly redx: RedxService,
    private readonly paperfly: PaperflyService,
    private readonly sundarban: SundarbanService,
    private readonly saParibahon: SaParibahonService,
    private readonly notifications: NotificationsService,
    @Inject(forwardRef(() => TelegramService))
    @Optional()
    private readonly telegram: TelegramService | null,
    @InjectQueue('courier') private readonly courierQueue: Queue,
    private readonly redis: RedisService,
    private readonly orderStatus: OrderStatusService,
  ) {}

  /**
   * Primary entry point — auto-books courier on order confirm.
   * Falls back to retry queue on failure.
   */
  async bookCourier(
    orderId: string,
    provider?: CourierProvider,
    opts?: BookCourierOptions,
  ): Promise<CourierBookingResult> {
    const lockKey = `splaro:courier:booking:${orderId}`
    const locked = await withDistributedLock(this.redis, lockKey, 180, async () =>
      this.bookCourierUnderLock(orderId, provider, opts),
    )

    if (locked !== null) return locked

    const existing = await this.prisma.courierShipment.findUnique({
      where: { orderId },
      select: { consignmentId: true, trackingCode: true, trackingUrl: true, status: true },
    })
    // Locally cancelled bookings may still hold a stale consignmentId — allow rebook.
    if (existing?.consignmentId && existing.status !== 'CANCELLED') {
      return {
        success: true,
        alreadyBooked: true,
        consignmentId: existing.consignmentId,
        trackingCode: existing.trackingCode ?? undefined,
        trackingUrl: existing.trackingUrl ?? undefined,
      }
    }

    this.logger.warn(`Courier booking for ${orderId} skipped — another request holds the lock`)
    return {
      success: false,
      error: 'Courier booking already in progress',
    }
  }

  private async bookCourierUnderLock(
    orderId: string,
    provider?: CourierProvider,
    opts?: BookCourierOptions,
  ): Promise<CourierBookingResult> {
    const order = await this.prisma.order.findFirst({
      where: {
        OR: [{ id: orderId }, { invoiceNumber: orderId }],
        ...(opts?.storeId ? { storeId: opts.storeId } : {}),
      },
      include: { items: true, courier: true },
    })

    if (!order) throw new NotFoundException(`Order ${orderId} not found`)
    if (NON_BOOKABLE_ORDER_STATUSES.has(order.status)) {
      return {
        success: false,
        error: `Cannot book courier for ${order.status.toLowerCase()} orders`,
      }
    }
    if (order.courier?.consignmentId && order.courier.status !== 'CANCELLED') {
      this.logger.warn(`Order ${orderId} already has courier booking`)
      return {
        success: true,
        alreadyBooked: true,
        consignmentId: order.courier.consignmentId,
        trackingCode: order.courier.trackingCode ?? undefined,
        trackingUrl: order.courier.trackingUrl ?? undefined,
      }
    }

    const selectedProvider = provider ?? this.selectProvider(order)

    if (!(await this.isProviderConfigured(order.storeId, selectedProvider))) {
      return {
        success: false,
        error: `${selectedProvider} is not configured — save credentials in Settings → Infrastructure`,
      }
    }

    this.logger.log(`Booking courier ${selectedProvider} for order ${orderId}`)

    const result = await this.dispatchToProvider(order, selectedProvider)

    // Never persist simulated / DEV-* as live BOOKED — ops must not see a fake parcel.
    if (result.success && result.simulated) {
      this.logger.warn(
        `Simulated courier booking for ${orderId} (${result.consignmentId}) — not persisted as live BOOKED`,
      )
      return {
        success: false,
        simulated: true,
        consignmentId: result.consignmentId,
        trackingCode: result.trackingCode,
        trackingUrl: result.trackingUrl,
        error:
          'Simulated booking only (COURIER_DEV_STUB) — not saved. Configure real Steadfast keys in Settings → Infrastructure.',
      }
    }

    if (result.success) {
      await this.prisma.courierShipment.upsert({
        where: { orderId },
        create: {
          orderId,
          provider: selectedProvider,
          status: 'BOOKED',
          consignmentId: result.consignmentId,
          trackingCode: result.trackingCode,
          trackingUrl: result.trackingUrl,
          deliveryCharge: order.deliveryCharge,
          codAmount: order.paymentMethod === 'CASH_ON_DELIVERY' ? order.total : 0,
          bookedAt: new Date(),
        },
        update: {
          provider: selectedProvider,
          status: 'BOOKED',
          consignmentId: result.consignmentId,
          trackingCode: result.trackingCode,
          trackingUrl: result.trackingUrl,
          bookedAt: new Date(),
          // A booking that went through has no failure left to explain.
          failureReason: null,
          retryCount: { increment: 0 },
        },
      })
      // Shared transition + history (never bypass OrderStatusService)
      await this.orderStatus.applyStatusChange(
        orderId,
        'COURIER_BOOKED',
        `Booked via ${selectedProvider}`,
        order.storeId,
      )

      this.logger.log(`Courier booked for order ${orderId}: ${result.consignmentId}`)

      void this.telegram
        ?.notifyCourierBooked(order.storeId, {
          invoiceNumber: order.invoiceNumber,
          provider: selectedProvider,
          consignmentId: result.consignmentId,
          trackingCode: result.trackingCode,
          trackingUrl: result.trackingUrl,
        })
        .catch((err) =>
          this.logger.warn(
            `Telegram courier booked notify failed: ${err instanceof Error ? err.message : 'unknown'}`,
          ),
        )
    } else {
      this.logger.error(`Courier booking failed for order ${orderId}: ${result.error}`)

      await this.prisma.courierShipment.upsert({
        where: { orderId },
        create: {
          orderId,
          provider: selectedProvider,
          status: 'FAILED',
          deliveryCharge: order.deliveryCharge,
          failureReason: result.error,
          retryCount: 1,
          lastRetryAt: new Date(),
        },
        update: {
          status: 'FAILED',
          failureReason: result.error,
          retryCount: { increment: 1 },
          lastRetryAt: new Date(),
        },
      })

      const queuesLive = redisQueuesEnabled()
      let retryScheduled = false
      if (!opts?.fromRetry && queuesLive && !result.simulated && result.retryable !== false) {
        await this.courierQueue.add(
          'retry-booking',
          { orderId, provider: selectedProvider, attempt: 1 },
          {
            delay: 5 * 60 * 1000,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5 * 60 * 1000 },
          },
        )
        retryScheduled = true
      }

      await this.notifications.notifyAdmin({
        storeId: order.storeId,
        subject: `Courier booking failed: ${order.invoiceNumber}`,
        body: `Order ${order.invoiceNumber} (${orderId}) courier booking failed via ${selectedProvider}. Error: ${result.error}.${
          retryScheduled
            ? ' Added to retry queue.'
            : result.retryable === false
              ? ' Not retried — retrying cannot fix this. Check the courier keys or the address, then re-book.'
              : queuesLive
                ? ''
                : ' Retry queue unavailable (Redis off) — re-book manually.'
        }`,
        level: 'error',
      })

      void this.telegram
        ?.notifyCourierFailed(order.storeId, {
          invoiceNumber: order.invoiceNumber,
          provider: selectedProvider,
          error: result.error ?? 'Unknown error',
        })
        .catch((err) =>
          this.logger.warn(
            `Telegram courier failed notify failed: ${err instanceof Error ? err.message : 'unknown'}`,
          ),
        )

      return { ...result, retryScheduled }
    }

    return result
  }

  async listProviders(storeId: string) {
    const [steadfast, pathao, redx] = await Promise.all([
      this.steadfast.hasRealCredentials(storeId),
      this.pathao.isConfigured(storeId),
      this.redx.isConfigured(storeId),
    ])
    return withCourierProviderAvailability({
      STEADFAST: steadfast,
      PATHAO: pathao,
      REDX: redx,
      PAPERFLY: this.paperfly.isConfigured(),
      SUNDARBAN: this.sundarban.isConfigured(),
      SA_PARIBAHAN: this.saParibahon.isConfigured(),
    })
  }

  private async isProviderConfigured(storeId: string, provider: CourierProvider): Promise<boolean> {
    switch (provider) {
      case 'STEADFAST':
        return this.steadfast.hasRealCredentials(storeId)
      case 'PATHAO':
        return this.pathao.isConfigured(storeId)
      case 'REDX':
        return this.redx.isConfigured(storeId)
      case 'PAPERFLY':
        return this.paperfly.isConfigured()
      case 'SUNDARBAN':
        return this.sundarban.isConfigured()
      case 'SA_PARIBAHAN':
        return this.saParibahon.isConfigured()
      case 'MANUAL':
        return true
      default:
        return false
    }
  }

  /**
   * Select courier provider based on delivery zone and store settings
   */
  private selectProvider(order: Order): CourierProvider {
    const configured = process.env.DEFAULT_COURIER_PROVIDER?.trim().toUpperCase()
    if (configured && this.isValidProvider(configured)) {
      return configured as CourierProvider
    }
    if (order.isInsideDhaka) return 'STEADFAST'
    return 'STEADFAST'
  }

  private isValidProvider(value: string): boolean {
    return [
      'STEADFAST',
      'PATHAO',
      'REDX',
      'PAPERFLY',
      'SUNDARBAN',
      'SA_PARIBAHAN',
      'MANUAL',
    ].includes(value)
  }

  private async dispatchToProvider(
    order: Order & { items: unknown[] },
    provider: CourierProvider,
  ): Promise<CourierBookingResult> {
    const payload = {
      invoiceNumber: order.invoiceNumber,
      recipientName: order.shippingName,
      recipientPhone: order.shippingPhone,
      recipientAddress: formatCleanAddress(order.shippingAddress, order.shippingCity, order.shippingDistrict),
      recipientCity: order.shippingCity,
      recipientDistrict: order.shippingDistrict,
      codAmount: order.paymentMethod === 'CASH_ON_DELIVERY' ? Number(order.total) : 0,
      totalAmount: Number(order.total),
      recipientCityId: 1,
      recipientZoneId: 1,
      weight: 0.5, // default 500g; real weight from product
      note: order.notes ?? '',
      remarks: order.notes ?? '',
    }

    try {
      switch (provider) {
        case 'STEADFAST':
          return await this.steadfast.createParcel(order.storeId, payload)
        case 'PATHAO': {
          const created = await this.pathao.createOrder(order.storeId, payload)
          return {
            success: true,
            consignmentId: created.consignment_id,
            trackingCode: created.tracking_code,
            trackingUrl: `https://merchant.pathao.com/tracking?consignment_id=${created.consignment_id}`,
          }
        }
        case 'REDX': {
          const created = await this.redx.createParcel(order.storeId, payload)
          return {
            success: true,
            consignmentId: created.trackingId,
            trackingCode: created.trackingId,
            trackingUrl: `https://redx.com.bd/track-parcel/?trackingId=${created.trackingId}`,
          }
        }
        case 'PAPERFLY': {
          const created = await this.paperfly.createParcel(payload)
          return {
            success: created.success,
            consignmentId: created.tracking_code,
            trackingCode: created.tracking_code,
            ...(created.message ? { error: created.message } : {}),
          }
        }
        case 'SUNDARBAN':
          return await this.sundarban.createParcel({
            ...payload,
            recipientDistrict: payload.recipientDistrict ?? payload.recipientCity,
          })
        case 'SA_PARIBAHAN':
          return await this.saParibahon.createParcel(payload)
        case 'MANUAL':
          return {
            success: true,
            consignmentId: `MANUAL-${payload.invoiceNumber}`,
            trackingCode: `MANUAL-${payload.invoiceNumber}`,
            trackingUrl: undefined,
          }
        default:
          return { success: false, error: `Unknown provider: ${String(provider)}` }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      return { success: false, error: message }
    }
  }

  async getTrackingStatus(orderId: string): Promise<string | null> {
    const shipment = await this.prisma.courierShipment.findUnique({
      where: { orderId },
      include: { order: { select: { storeId: true } } },
    })
    if (!shipment?.consignmentId) return null

    try {
      switch (shipment.provider) {
        case 'STEADFAST':
          return await this.steadfast.trackParcel(shipment.order.storeId, shipment.consignmentId)
        case 'PATHAO':
          return (await this.pathao.trackOrder(shipment.order.storeId, shipment.consignmentId)).status
        case 'REDX':
          return (await this.redx.trackParcel(shipment.order.storeId, shipment.consignmentId)).status
        case 'SUNDARBAN':
          return await this.sundarban.trackParcel(shipment.consignmentId)
        case 'SA_PARIBAHAN':
          return await this.saParibahon.trackParcel(shipment.consignmentId)
        case 'MANUAL':
          return shipment.status
        default:
          return shipment.status
      }
    } catch {
      return shipment.status
    }
  }

  async manualRetry(orderId: string, provider?: CourierProvider): Promise<CourierBookingResult> {
    return this.bookCourier(orderId, provider)
  }

  /**
   * Local cancel only — Steadfast has no public cancel API.
   * Marks CourierShipment CANCELLED + order history note. Owner must also
   * cancel in the Steadfast merchant panel if the parcel was live-booked.
   */
  async cancelBookingLocal(
    orderId: string,
    opts?: { note?: string; storeId?: string },
  ): Promise<{
    ok: boolean
    localOnly: true
    consignmentId: string | null
    trackingCode: string | null
    provider: string
    message: string
  }> {
    const order = await this.prisma.order.findFirst({
      where: {
        OR: [{ id: orderId }, { invoiceNumber: orderId }],
        ...(opts?.storeId ? { storeId: opts.storeId } : {}),
      },
      include: { courier: true },
    })
    if (!order) throw new NotFoundException('Order not found')
    if (!order.courier) {
      throw new BadRequestException('No courier booking on this order')
    }
    if (order.courier.status === 'CANCELLED') {
      return {
        ok: true,
        localOnly: true,
        consignmentId: order.courier.consignmentId,
        trackingCode: order.courier.trackingCode,
        provider: order.courier.provider,
        message: 'Booking already marked cancelled locally',
      }
    }

    const note =
      opts?.note?.trim() ||
      'Courier booking cancelled locally — also cancel in Steadfast merchant panel if live.'

    await this.prisma.courierShipment.update({
      where: { orderId: order.id },
      data: {
        status: 'CANCELLED',
        failureReason: note,
        // Clear ids so a later book is not blocked as "already booked".
        consignmentId: null,
        trackingCode: null,
        trackingUrl: null,
      },
    })

    await this.prisma.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: order.status,
        note: `[Courier] ${note}`,
      },
    })

    return {
      ok: true,
      localOnly: true,
      consignmentId: order.courier.consignmentId,
      trackingCode: order.courier.trackingCode,
      provider: order.courier.provider,
      message:
        'Marked cancelled in SPLARO only. Steadfast has no cancel API — cancel the consignment in the Steadfast merchant panel if it was live-booked.',
    }
  }

  /**
   * Check customer delivery history / return rate across Steadfast network.
   */
  async checkCustomerFraud(
    storeId: string,
    phone: string,
  ): Promise<{
    totalParcels: number
    delivered: number
    cancelled: number
    successRate: number
  } | null> {
    return this.steadfast.checkCustomerFraud(storeId, phone)
  }
}

