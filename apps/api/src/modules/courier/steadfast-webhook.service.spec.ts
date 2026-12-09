import type { PrismaService } from '../../common/prisma.service'
import type { OrderStatusService } from '../orders/order-status.service'
import {
  SteadfastWebhookService,
  mapSteadfastDeliveryStatus,
  steadfastAttentionReason,
} from './steadfast-webhook.service'

describe('mapSteadfastDeliveryStatus', () => {
  it('maps confirmed delivery to DELIVERED', () => {
    expect(mapSteadfastDeliveryStatus('delivered')).toBe('DELIVERED')
    expect(mapSteadfastDeliveryStatus('partial_delivered')).toBe('DELIVERED')
  })

  it('maps confirmed cancellation to RETURNED', () => {
    expect(mapSteadfastDeliveryStatus('cancelled')).toBe('RETURNED')
  })

  /*
   * The rider's word is not Steadfast's. Settling on it recognised COD that
   * accounts could still reverse, so nothing awaiting approval is final.
   */
  it('never settles a status that is still awaiting approval', () => {
    expect(mapSteadfastDeliveryStatus('delivered_approval_pending')).toBe('IN_TRANSIT')
    expect(mapSteadfastDeliveryStatus('partial_delivered_approval_pending')).toBe('IN_TRANSIT')
    expect(mapSteadfastDeliveryStatus('cancelled_approval_pending')).toBe('IN_TRANSIT')
    // Including one Steadfast has not documented yet.
    expect(mapSteadfastDeliveryStatus('rescheduled_approval_pending')).toBe('IN_TRANSIT')
  })

  it('maps exceptional to FAILED so it reaches a person', () => {
    expect(mapSteadfastDeliveryStatus('exceptional')).toBe('FAILED')
  })

  it('maps early lifecycle to BOOKED / IN_TRANSIT', () => {
    expect(mapSteadfastDeliveryStatus('in_review')).toBe('BOOKED')
    expect(mapSteadfastDeliveryStatus('pending')).toBe('BOOKED')
    expect(mapSteadfastDeliveryStatus('hold')).toBe('IN_TRANSIT')
  })

  it('returns null for unknown / empty', () => {
    expect(mapSteadfastDeliveryStatus('unknown')).toBeNull()
    expect(mapSteadfastDeliveryStatus('')).toBeNull()
    expect(mapSteadfastDeliveryStatus(undefined)).toBeNull()
  })
})

describe('steadfastAttentionReason', () => {
  /*
   * A held parcel looked like ordinary progress in the list, so nobody called
   * support about it. The state alone could not say that.
   */
  it('explains the states that need a person', () => {
    expect(steadfastAttentionReason('hold')).toMatch(/Contact their support/)
    expect(steadfastAttentionReason('exceptional')).toMatch(/Contact their support/)
    expect(steadfastAttentionReason('delivered_approval_pending')).toMatch(/not confirmed it yet/)
  })

  it('says nothing about a clean state, so a stale reason is cleared', () => {
    expect(steadfastAttentionReason('delivered')).toBeNull()
    expect(steadfastAttentionReason('in_review')).toBeNull()
    expect(steadfastAttentionReason(undefined)).toBeNull()
  })
})

describe('SteadfastWebhookService.handle', () => {
  function setup(status: string, failureReason: string | null = null) {
    const updateShipment = jest.fn().mockResolvedValue({})
    const applyStatusChange = jest.fn().mockResolvedValue({})
    const prisma = {
      courierShipment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ship-1',
          orderId: 'ord-1',
          provider: 'STEADFAST',
          status,
          failureReason,
          consignmentId: '42',
          trackingCode: 'TRK',
          order: { storeId: 'store-1', invoiceNumber: 'SPL-1001' },
        }),
        update: updateShipment,
      },
      courierWebhookEvent: {
        create: jest.fn().mockResolvedValue({ id: 'evt-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService
    const service = new SteadfastWebhookService(prisma, {
      applyStatusChange,
    } as unknown as OrderStatusService)
    const send = (delivery_status: string) =>
      service.handle({ consignment_id: 42, delivery_status })
    return { send, updateShipment, applyStatusChange }
  }

  /*
   * `_approval_pending` became IN_TRANSIT, which meant a late one could pull a
   * finished parcel — and its order — back into transit.
   */
  it.each(['DELIVERED', 'RETURNED', 'CANCELLED'])(
    'leaves a %s parcel alone when an in-progress status arrives late',
    async (status) => {
      for (const late of ['delivered_approval_pending', 'hold', 'pending', 'exceptional']) {
        const { send, updateShipment, applyStatusChange } = setup(status)
        const result = await send(late)
        expect(result.reason).toBe('already_settled')
        expect(updateShipment).not.toHaveBeenCalled()
        expect(applyStatusChange).not.toHaveBeenCalled()
      }
    },
  )

  it('still lets one confirmed outcome replace another', async () => {
    const { send, updateShipment } = setup('DELIVERED')
    await send('cancelled')
    expect(updateShipment.mock.calls[0][0].data.status).toBe('RETURNED')
  })

  it('records why a parcel is held even though its status does not change', async () => {
    const { send, updateShipment } = setup('IN_TRANSIT')
    const result = await send('hold')
    expect(result.reason).toBe('already_current')
    expect(updateShipment).toHaveBeenCalledWith({
      where: { id: 'ship-1' },
      data: { failureReason: expect.stringMatching(/Held by Steadfast/) },
    })
  })

  it('clears its own reason once the parcel moves again', async () => {
    const { send, updateShipment } = setup('IN_TRANSIT', steadfastAttentionReason('hold'))
    await send('in_transit')
    expect(updateShipment).toHaveBeenCalledWith({
      where: { id: 'ship-1' },
      data: { failureReason: null },
    })
  })

  it('keeps a note an operator typed', async () => {
    const { send, updateShipment } = setup('IN_TRANSIT', 'Customer asked for Friday')
    await send('in_transit')
    expect(updateShipment).not.toHaveBeenCalled()
  })

  it('clears the reason when the outcome is confirmed', async () => {
    const { send, updateShipment } = setup(
      'IN_TRANSIT',
      steadfastAttentionReason('delivered_approval_pending'),
    )
    await send('delivered')
    expect(updateShipment.mock.calls[0][0].data).toMatchObject({
      status: 'DELIVERED',
      failureReason: null,
    })
  })
})
