import { sanitiseForSteadfast } from './steadfast.service'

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
