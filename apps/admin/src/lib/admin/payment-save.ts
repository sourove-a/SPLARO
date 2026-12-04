import { toastFail, toastApiSaved } from './feedback'
import { verifyPaymentStatus, verifyOrderPaymentPersisted } from './mutation-verify'

export interface PaymentEvidence {
  reference: string
  amount: number
  method?: string
  note?: string
}

export async function confirmOrderPaymentSaved(
  orderId: string,
  save: () => Promise<{ paymentStatus?: string; invoiceNumber?: string }>,
  successLabel: string,
): Promise<boolean> {
  try {
    const saved = await save()
    if (!verifyPaymentStatus(saved, 'PAID')) return false
    if (!(await verifyOrderPaymentPersisted(orderId, 'PAID'))) return false
    toastApiSaved(successLabel)
    return true
  } catch (err) {
    toastFail(err instanceof Error ? err.message : 'Could not update payment status.')
    return false
  }
}

/**
 * Validate what the operator typed before an order is marked PAID.
 *
 * This used to raise two `window.prompt` dialogs of its own. A lib cannot render
 * the admin's dialog, so it now only holds the rule and the screen owns the
 * form — see the Mark paid dialog in `OrdersModulePanel`.
 */
export function validatePaymentEvidence(
  reference: string,
  amountRaw: string,
): PaymentEvidence | null {
  const trimmed = reference.trim()
  if (trimmed.length < 3) {
    toastFail('Reference must be at least 3 characters.')
    return null
  }
  const amount = Number(amountRaw.trim())
  if (!Number.isFinite(amount) || amount < 0) {
    toastFail('Enter a valid amount received.')
    return null
  }
  return { reference: trimmed, amount }
}
