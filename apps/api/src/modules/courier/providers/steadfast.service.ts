import { Injectable, Logger } from '@nestjs/common'
import axios from 'axios'
import type { CourierBookingResult } from '../courier.service'
import { InfrastructureIntegrationService } from '../../integrations/infrastructure-integration.service'

function axiosErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { message?: string | string[]; error?: string; errors?: Record<string, string[]> }
      | string
      | undefined
    const status = err.response?.status
    let detail = ''
    if (typeof data === 'string' && data.trim()) {
      detail = data.trim().slice(0, 400)
    } else if (data && typeof data === 'object') {
      if (typeof data.message === 'string') detail = data.message
      else if (Array.isArray(data.message)) detail = data.message.join(', ')
      else if (typeof data.error === 'string') detail = data.error
      else if (data.errors) detail = Object.values(data.errors).flat().join(', ')
    }
    if (detail) return status ? `Steadfast ${status}: ${detail}` : detail
    if (status) return `Steadfast request failed (${status})`
  }
  return err instanceof Error ? err.message : 'Steadfast API error'
}

interface SteadfastParcelPayload {
  invoiceNumber: string
  recipientName: string
  recipientPhone: string
  recipientAddress: string
  recipientCity: string
  recipientDistrict: string
  codAmount: number
  weight: number
  note: string
}

type SteadfastRuntime = Awaited<
  ReturnType<InfrastructureIntegrationService['resolveRuntimeCredentials']>
>

/**
 * Steadfast rewrites what we send before storing it, so we do the same first —
 * otherwise our copy of an address and theirs quietly disagree.
 *
 * They replace each of { } ; < > $ with a space, and truncate over-long values
 * rather than refusing them. Doing it here means what we show an operator is
 * what the rider will actually read.
 */
const STEADFAST_FIELD_LIMITS = {
  invoice: 100,
  recipient_name: 100,
  recipient_phone: 40,
  recipient_address: 490,
  note: 480,
} as const

export function sanitiseForSteadfast(value: string | undefined | null, limit: number): string {
  if (!value) return ''
  return value.replace(/[{};<>$]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit)
}

/**
 * The eleven-digit local number Steadfast expects (`01XXXXXXXXX`).
 *
 * Callers hold a phone three ways — `+8801…`, `01…`, and the bare ten digits
 * the Telegram customer search keys on, which lost its leading zero.
 */
export function steadfastPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('880')) return digits.slice(2)
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`
  return digits
}

/** Read a fraud-check answer, or null when it is not one we understand. */
export function parseSteadfastFraud(raw: unknown): {
  totalParcels: number
  delivered: number
  cancelled: number
  successRate: number
} | null {
  if (!raw || typeof raw !== 'object') return null
  const outer = raw as Record<string, unknown>
  const body =
    outer.data && typeof outer.data === 'object' && !Array.isArray(outer.data)
      ? (outer.data as Record<string, unknown>)
      : outer

  const pick = (...keys: string[]): number | null => {
    for (const key of keys) {
      const value = body[key]
      if (value === undefined || value === null || value === '') continue
      const n = Number(value)
      if (Number.isFinite(n)) return n
    }
    return null
  }

  const delivered = pick('total_delivered', 'delivered')
  const cancelled = pick('total_cancelled', 'cancelled', 'total_return')
  const total =
    pick('total_parcels', 'total_parcel', 'total') ??
    (delivered !== null && cancelled !== null ? delivered + cancelled : null)
  if (total === null) return null

  // Without a delivered count the rate would read 0% — a customer branded a
  // refuser because a field was missing. Better to say nothing.
  if (delivered === null && total > 0) return null

  return {
    totalParcels: total,
    delivered: delivered ?? 0,
    cancelled: cancelled ?? 0,
    successRate: total > 0 ? Math.round(((delivered ?? 0) / total) * 100) : 0,
  }
}

@Injectable()
export class SteadfastService {
  private readonly logger = new Logger(SteadfastService.name)

  constructor(private readonly infrastructure: InfrastructureIntegrationService) {}

  private async getCredentials(storeId: string): Promise<SteadfastRuntime> {
    return this.infrastructure.resolveRuntimeCredentials(storeId, 'steadfast')
  }

  private shouldUseDevStub(creds: SteadfastRuntime): boolean {
    if (process.env.COURIER_DEV_STUB === 'true') return true
    const placeholderKeys = new Set([
      '',
      'local-dev-steadfast-key',
      'local-dev-steadfast-secret',
      'your-steadfast-api-key',
      'your-steadfast-secret-key',
    ])
    return placeholderKeys.has(creds.apiKey ?? '') || placeholderKeys.has(creds.secretKey ?? '')
  }

  async createParcel(storeId: string, payload: SteadfastParcelPayload): Promise<CourierBookingResult> {
    const creds = await this.getCredentials(storeId)

    if (this.shouldUseDevStub(creds)) {
      if (process.env.COURIER_DEV_STUB === 'true') {
        const trackingCode = `DEV${Date.now().toString(36).toUpperCase()}`
        this.logger.warn(
          `Steadfast dev stub (COURIER_DEV_STUB=true) — simulated booking for ${payload.invoiceNumber}`,
        )
        return {
          success: true,
          simulated: true,
          consignmentId: `DEV-SF-${payload.invoiceNumber}`,
          trackingCode,
          trackingUrl: `https://steadfast.com.bd/t/${trackingCode}`,
        }
      }
      this.logger.warn(`Steadfast not configured — refusing fake booking for ${payload.invoiceNumber}`)
      return {
        success: false,
        error:
          'Steadfast not connected. Save API keys in Admin → Settings → Infrastructure, or set STEADFAST_* in .env.',
      }
    }

    try {
      const response = await axios.post(
        `${creds.baseUrl}/create_order`,
        {
          invoice: sanitiseForSteadfast(payload.invoiceNumber, STEADFAST_FIELD_LIMITS.invoice),
          recipient_name: sanitiseForSteadfast(
            payload.recipientName,
            STEADFAST_FIELD_LIMITS.recipient_name,
          ),
          recipient_phone: sanitiseForSteadfast(
            payload.recipientPhone,
            STEADFAST_FIELD_LIMITS.recipient_phone,
          ),
          recipient_address: sanitiseForSteadfast(
            payload.recipientAddress,
            STEADFAST_FIELD_LIMITS.recipient_address,
          ),
          cod_amount: payload.codAmount,
          note: sanitiseForSteadfast(payload.note, STEADFAST_FIELD_LIMITS.note),
        },
        {
          headers: {
            'Api-Key': creds.apiKey,
            'Secret-Key': creds.secretKey,
            'Content-Type': 'application/json',
          },
          timeout: 15000,
        },
      )

      const data = response.data as {
        status: number
        consignment?: { consignment_id: string; tracking_code: string }
        message?: string
      }

      if (data.status === 200 && data.consignment) {
        return {
          success: true,
          consignmentId: data.consignment.consignment_id,
          trackingCode: data.consignment.tracking_code,
          trackingUrl: `https://steadfast.com.bd/t/${data.consignment.tracking_code}`,
        }
      }

      return { success: false, error: data.message ?? 'Steadfast booking failed' }
    } catch (err) {
      const message = axiosErrorMessage(err)
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      // 401/403 is the keys, 422 is the payload, 429 is already a lockout.
      // None of them get better by asking again, and asking again is what
      // turns a wrong key into an hour of refusals for the right one.
      const retryable = !(status === 401 || status === 403 || status === 422 || status === 429)
      this.logger.error(`Steadfast createParcel failed${status ? ` (${status})` : ''}: ${message}`)
      return { success: false, error: message, retryable }
    }
  }

  /** True when real Steadfast API keys are configured (not placeholders). */
  async isConfigured(storeId: string): Promise<boolean> {
    return this.hasRealCredentials(storeId)
  }

  async hasRealCredentials(storeId: string): Promise<boolean> {
    const creds = await this.getCredentials(storeId)
    if (process.env.COURIER_DEV_STUB === 'true') return false
    return !this.shouldUseDevStub(creds)
  }

  async trackParcel(storeId: string, consignmentId: string): Promise<string> {
    const creds = await this.getCredentials(storeId)
    if (this.shouldUseDevStub(creds)) return 'Unknown'

    try {
      const response = await axios.get(`${creds.baseUrl}/status_by_cid/${consignmentId}`, {
        headers: { 'Api-Key': creds.apiKey, 'Secret-Key': creds.secretKey },
        timeout: 10000,
      })
      const data = response.data as { delivery_status?: string }
      return data.delivery_status ?? 'Unknown'
    } catch {
      return 'Unknown'
    }
  }

  /**
   * Check customer delivery history / fraud rating across Steadfast network.
   * Returns total parcels, delivered count, return count, and success rate percentage.
   *
   * Steadfast's guide lists `/fraud_check/score/{phone}`; `/fraud_check/{phone}`
   * is the older address this used to call. The guide publishes no response
   * body, so the new address is tried first and the old one answers whenever
   * the new one is missing or says nothing we can read.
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
    const creds = await this.getCredentials(storeId)
    if (this.shouldUseDevStub(creds)) return null

    const phoneParam = steadfastPhone(phone)
    if (!phoneParam) return null

    for (const path of ['fraud_check/score', 'fraud_check']) {
      try {
        const response = await axios.get(`${creds.baseUrl}/${path}/${encodeURIComponent(phoneParam)}`, {
          headers: {
            'Api-Key': creds.apiKey,
            'Secret-Key': creds.secretKey,
            'Content-Type': 'application/json',
          },
          timeout: 4000,
        })
        const record = parseSteadfastFraud(response.data)
        if (record) return record.totalParcels > 0 ? record : null
        this.logger.warn(`Steadfast /${path} answered in a shape we do not recognise`)
      } catch (err) {
        const status = axios.isAxiosError(err) ? err.response?.status : undefined
        // The keys or the rate limit, not the address. A second call with the
        // same keys only moves the account closer to Steadfast's lockout.
        if (status === 401 || status === 403 || status === 429) {
          this.logger.warn(`Steadfast fraud check refused (${status})`)
          return null
        }
        // No answer at all: the other address would only time out as well.
        if (status === undefined) return null
      }
    }
    return null
  }
}
