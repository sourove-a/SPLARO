import { mapSteadfastDeliveryStatus } from './steadfast-webhook.service'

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
