import { hiddenMessage } from './sold-out-listed'

export type ProductVisibilityAction = 'hide' | 'show'

export interface ProductVisibilityMessage {
  /** ok = every product changed · warn = some did · fail = none did. */
  tone: 'ok' | 'warn' | 'fail'
  text: string
}

/**
 * Toast after Hide from store / Show on store. Built only from the count the
 * API says it actually changed — never from what was requested.
 *
 * Hide moves a product to Draft: it keeps every photo, variant, price and
 * order, it is just off the shop. Show makes it Active (live now). Archived
 * products are never touched, so they can make `updated` lower than asked.
 */
export function productVisibilityMessage(
  action: ProductVisibilityAction,
  requested: number,
  updated: number,
): ProductVisibilityMessage {
  if (action === 'hide') {
    const msg = hiddenMessage(requested, updated)
    return { tone: msg.ok ? 'ok' : updated === 0 ? 'fail' : 'warn', text: msg.text }
  }
  const noun = (n: number) => `${n} product${n === 1 ? '' : 's'}`
  if (updated >= requested) {
    return { tone: 'ok', text: `${noun(updated)} back on the store — now Active` }
  }
  if (updated === 0) {
    return {
      tone: 'fail',
      text: 'Nothing was shown — archived products stay archived, or the store did not accept the change',
    }
  }
  return {
    tone: 'warn',
    text: `Only ${noun(updated)} of ${requested} shown — archived ones stay archived`,
  }
}
