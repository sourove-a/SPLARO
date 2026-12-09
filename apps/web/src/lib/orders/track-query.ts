import { getBdPhoneError, normalizeBdPhone } from '@/lib/checkout/phone'

/**
 * Track Order takes one box: whatever number the customer has to hand.
 * A Bangladesh mobile finds every order placed with it; an order number
 * (SPL-1001, or a legacy funnel DROP-1001) finds that one order.
 *
 * A bare "1001" is refused on purpose: SPL and DROP each count up from 1001,
 * so the digits alone can name two different customers' orders.
 */
export type TrackQuery =
  | { kind: 'phone'; phone: string }
  | { kind: 'order'; ref: string }
  | { kind: 'invalid'; error: string }

const EMPTY_ERROR = 'Enter your phone number or order number.'
const UNKNOWN_ERROR = 'Enter your phone number, or an order number like SPL-1001.'
const BARE_ORDER_ERROR = 'Add the letters of the order number too — for example SPL-1001.'

/** Digits and the punctuation people type in phone numbers: +880 1712-345 678. */
const PHONE_LIKE_RE = /^\+?[\d\s\-().]+$/
const ORDER_RE = /^#?\s*([a-z]{2,8})[\s\-_]*(\d+)$/i

export function parseTrackQuery(input: string): TrackQuery {
  const value = input.trim()
  if (!value) return { kind: 'invalid', error: EMPTY_ERROR }

  const order = value.match(ORDER_RE)
  if (order?.[1] && order[2]) {
    return { kind: 'order', ref: `${order[1].toUpperCase()}-${Number.parseInt(order[2], 10)}` }
  }

  const digits = value.replace(/\D/g, '')
  if (!PHONE_LIKE_RE.test(value) || !digits) return { kind: 'invalid', error: UNKNOWN_ERROR }

  // Short and not starting with 0 is an order number typed without its letters.
  // A mobile always has 10+ digits; a local one starts with 0.
  if (digits.length <= 9 && !digits.startsWith('0')) {
    return { kind: 'invalid', error: BARE_ORDER_ERROR }
  }

  const error = getBdPhoneError(value)
  if (error) return { kind: 'invalid', error }
  return { kind: 'phone', phone: normalizeBdPhone(value) }
}
