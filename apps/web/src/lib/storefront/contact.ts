import type { StorefrontSettings } from '@/lib/storefront/settings'
import { DEFAULT_SUPPORT_PHONE_E164 } from '@/lib/storefront/defaults'

const ENV_WHATSAPP = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? ''
const ENV_PHONE = process.env.NEXT_PUBLIC_SUPPORT_PHONE ?? ''

export function resolveWhatsAppNumber(settings: Pick<StorefrontSettings, 'social' | 'store'>): string {
  // 1:1 with the admin "Contact & Social → WhatsApp" field; falls back to store phone only
  // when that field is empty. What the admin shows is exactly what the footer shows.
  return (
    settings.social.whatsapp?.trim() ||
    settings.store.phone?.trim() ||
    ENV_WHATSAPP ||
    DEFAULT_SUPPORT_PHONE_E164
  )
}

export function resolveSupportPhone(settings: Pick<StorefrontSettings, 'store'>): string {
  return settings.store.phone?.trim() || ENV_PHONE || DEFAULT_SUPPORT_PHONE_E164
}

/**
 * `tel:` link that dials from any phone. An 880… number needs its "+", or the
 * handset treats it as a local number and the call fails; a local 01… number
 * dials as is.
 */
export function telHref(number: string): string {
  const raw = number.replace(/[^0-9]/g, '')
  const digits = raw.startsWith('00') ? raw.slice(2) : raw
  if (!digits) return '#'
  return digits.startsWith('0') ? `tel:${digits}` : `tel:+${digits}`
}

export function whatsAppHref(number: string, message = "Hi SPLARO! I'm interested in ordering, can you help me?"): string {
  const rawDigits = number.replace(/[^0-9]/g, '')
  const digits = rawDigits.startsWith('00')
    ? rawDigits.slice(2)
    : rawDigits.startsWith('0')
      ? `88${rawDigits}`
      : rawDigits
  if (!digits) return '#'
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}
