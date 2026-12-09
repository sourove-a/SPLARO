import axios from 'axios'
import type { InfrastructureIntegrationService } from '../../integrations/infrastructure-integration.service'
import {
  SteadfastService,
  parseSteadfastFraud,
  sanitiseForSteadfast,
  steadfastPhone,
} from './steadfast.service'

describe('sanitiseForSteadfast', () => {
  /*
   * Steadfast replaces { } ; < > $ with a space and truncates over-long values
   * before storing them. Doing it first means our copy of an address and the
   * one on the rider's sheet are the same string.
   */
  it('replaces the characters Steadfast strips', () => {
    expect(sanitiseForSteadfast('House <12>; Road $5 {A}', 490)).toBe('House 12 Road 5 A')
  })

  it('truncates to the documented limit rather than letting them do it', () => {
    expect(sanitiseForSteadfast('x'.repeat(600), 490)).toHaveLength(490)
  })

  it('returns an empty string for nothing', () => {
    expect(sanitiseForSteadfast(undefined, 100)).toBe('')
    expect(sanitiseForSteadfast(null, 100)).toBe('')
  })
})

describe('steadfastPhone', () => {
  it('always yields the eleven-digit local number', () => {
    expect(steadfastPhone('+880 1712-345678')).toBe('01712345678')
    expect(steadfastPhone('01712345678')).toBe('01712345678')
    // The Telegram customer search keys on the bare ten digits.
    expect(steadfastPhone('1712345678')).toBe('01712345678')
  })
})

describe('parseSteadfastFraud', () => {
  it('reads a record flat or wrapped in data', () => {
    const body = { total_parcels: 10, total_delivered: 8, total_cancelled: 2 }
    const expected = { totalParcels: 10, delivered: 8, cancelled: 2, successRate: 80 }
    expect(parseSteadfastFraud(body)).toEqual(expected)
    expect(parseSteadfastFraud({ status: 200, data: body })).toEqual(expected)
  })

  it('says nothing rather than reporting a 0% customer from a missing field', () => {
    expect(parseSteadfastFraud({ total_parcels: 10 })).toBeNull()
    expect(parseSteadfastFraud({ score: 91 })).toBeNull()
    expect(parseSteadfastFraud('<html>')).toBeNull()
  })
})

describe('SteadfastService.checkCustomerFraud', () => {
  const infra = {
    resolveRuntimeCredentials: jest
      .fn()
      .mockResolvedValue({ apiKey: 'test-a', secretKey: 'test-b', baseUrl: 'https://courier.test/api/v1' }),
  } as unknown as InfrastructureIntegrationService
  const refused = (status: number) =>
    Object.assign(new Error(String(status)), { isAxiosError: true, response: { status } })

  let get: jest.SpyInstance
  beforeEach(() => {
    get = jest.spyOn(axios, 'get')
  })
  afterEach(() => get.mockRestore())

  it('falls back to the older address when the new one is missing', async () => {
    get.mockRejectedValueOnce(refused(404)).mockResolvedValueOnce({
      data: { total_parcels: 4, total_delivered: 3, total_cancelled: 1 },
    })
    const result = await new SteadfastService(infra).checkCustomerFraud('store-1', '01712345678')
    expect(result?.successRate).toBe(75)
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      'https://courier.test/api/v1/fraud_check/score/01712345678',
      'https://courier.test/api/v1/fraud_check/01712345678',
    ])
  })

  it.each([401, 403, 429])('does not ask twice after a %i', async (status) => {
    get.mockRejectedValueOnce(refused(status))
    expect(await new SteadfastService(infra).checkCustomerFraud('store-1', '01712345678')).toBeNull()
    expect(get).toHaveBeenCalledTimes(1)
  })
})
