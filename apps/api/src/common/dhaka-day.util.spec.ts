import {
  dhakaCalendarDate,
  dhakaDayEnd,
  dhakaDayEndOf,
  dhakaDayOf,
  dhakaDayStart,
  dhakaIsoDate,
  dhakaMonthStart,
  dhakaYearStart,
} from './dhaka-day.util'

/**
 * Every assertion is an absolute UTC instant, so this spec means the same on a
 * Dhaka laptop and on a UTC server or CI runner.
 */
const iso = (d: Date | null) => d?.toISOString()

describe('Dhaka business day', () => {
  // 01:30 on 11 Dec in Dhaka — the server-clock bug's blind spot (still 10 Dec in UTC).
  const afterMidnight = new Date('2026-12-10T19:30:00Z')
  const afternoon = new Date('2026-12-10T10:00:00Z') // 16:00 on 10 Dec in Dhaka

  it('runs midnight to midnight in Dhaka', () => {
    expect(iso(dhakaDayStart(afternoon))).toBe('2026-12-09T18:00:00.000Z')
    expect(iso(dhakaDayEnd(afternoon))).toBe('2026-12-10T17:59:59.999Z')
  })

  it('puts an after-midnight order on the new Dhaka day', () => {
    expect(iso(dhakaDayStart(afterMidnight))).toBe('2026-12-10T18:00:00.000Z')
    expect(dhakaIsoDate(afterMidnight)).toBe('2026-12-11')
  })

  it('moves by whole days, across month and year ends', () => {
    expect(iso(dhakaDayStart(afternoon, -1))).toBe('2026-12-08T18:00:00.000Z')
    expect(iso(dhakaDayEnd(new Date('2026-12-31T12:00:00Z'), 1))).toBe('2027-01-01T17:59:59.999Z')
  })

  it('starts months and years on the 1st in Dhaka', () => {
    const firstOfMonthDhaka = new Date('2026-11-30T19:00:00Z') // 01:00 on 1 Dec in Dhaka
    expect(iso(dhakaMonthStart(firstOfMonthDhaka))).toBe('2026-11-30T18:00:00.000Z')
    expect(iso(dhakaYearStart(new Date('2026-12-31T19:00:00Z')))).toBe('2026-12-31T18:00:00.000Z')
  })

  it('files a @db.Date under the Dhaka date as midnight UTC', () => {
    expect(iso(dhakaCalendarDate(afternoon))).toBe('2026-12-10T00:00:00.000Z')
    expect(iso(dhakaCalendarDate(afterMidnight))).toBe('2026-12-11T00:00:00.000Z')
  })
})

describe('Dhaka day from a query value', () => {
  it('reads a bare date as that Dhaka date', () => {
    expect(iso(dhakaDayOf('2026-12-10'))).toBe('2026-12-09T18:00:00.000Z')
    expect(iso(dhakaDayEndOf('2026-12-10'))).toBe('2026-12-10T17:59:59.999Z')
  })

  it('maps a full timestamp to the Dhaka day it falls in', () => {
    expect(iso(dhakaDayOf('2026-12-10T19:30:00Z'))).toBe('2026-12-10T18:00:00.000Z')
    expect(iso(dhakaDayOf(new Date('2026-12-10T19:30:00Z')))).toBe('2026-12-10T18:00:00.000Z')
  })

  it('rejects what is not a date instead of guessing', () => {
    expect(dhakaDayOf('yesterday')).toBeNull()
    expect(dhakaDayOf('2026-02-31')).toBeNull()
    expect(dhakaDayEndOf('2026-13-01')).toBeNull()
    expect(dhakaDayOf(new Date('nope'))).toBeNull()
  })
})
