import { BadRequestException } from '@nestjs/common'
import { resolveFinanceWindow } from './finance-window.util'

/**
 * Windows are Dhaka calendar days. Assertions are UTC instants so the spec
 * holds on a UTC server or CI runner as well as on a Dhaka laptop.
 */
const iso = (d: Date) => d.toISOString()

describe('resolveFinanceWindow', () => {
  const now = new Date('2026-08-10T15:30:00+06:00')
  // 01:30 on 11 Aug in Dhaka, still 10 Aug on a UTC server.
  const afterMidnight = new Date('2026-08-11T01:30:00+06:00')

  it('today runs midnight to midnight in Dhaka', () => {
    const w = resolveFinanceWindow({ preset: 'today', now })
    expect(iso(w.from)).toBe('2026-08-09T18:00:00.000Z')
    expect(iso(w.to)).toBe('2026-08-10T17:59:59.999Z')
  })

  it('counts an after-midnight moment on the new Dhaka day', () => {
    const w = resolveFinanceWindow({ preset: 'today', now: afterMidnight })
    expect(iso(w.from)).toBe('2026-08-10T18:00:00.000Z')
    expect(iso(w.to)).toBe('2026-08-11T17:59:59.999Z')
  })

  it('yesterday is the previous full Dhaka day, and compares with the day before', () => {
    const w = resolveFinanceWindow({ preset: 'yesterday', now })
    expect(iso(w.from)).toBe('2026-08-08T18:00:00.000Z')
    expect(iso(w.to)).toBe('2026-08-09T17:59:59.999Z')
    expect(iso(w.previousTo)).toBe('2026-08-08T17:59:59.999Z')
    expect(iso(w.previousFrom)).toBe('2026-08-07T18:00:00.000Z')
  })

  it('7d and 30d are whole Dhaka days ending today', () => {
    const week = resolveFinanceWindow({ preset: '7d', now })
    expect(iso(week.from)).toBe('2026-08-03T18:00:00.000Z')
    expect(iso(week.to)).toBe('2026-08-10T17:59:59.999Z')
    const month = resolveFinanceWindow({ preset: '30d', now })
    expect(iso(month.from)).toBe('2026-07-11T18:00:00.000Z')
  })

  it('this_month starts on the 1st in Dhaka', () => {
    const w = resolveFinanceWindow({ preset: 'this_month', now })
    expect(iso(w.from)).toBe('2026-07-31T18:00:00.000Z')
    expect(iso(w.to)).toBe('2026-08-10T17:59:59.999Z')
  })

  it('custom from/to name Dhaka dates', () => {
    const w = resolveFinanceWindow({ preset: 'custom', from: '2026-08-01', to: '2026-08-05', now })
    expect(iso(w.from)).toBe('2026-07-31T18:00:00.000Z')
    expect(iso(w.to)).toBe('2026-08-05T17:59:59.999Z')
  })

  it('swaps a reversed custom range into whole days', () => {
    const w = resolveFinanceWindow({ from: '2026-08-05', to: '2026-08-01', now })
    expect(iso(w.from)).toBe('2026-07-31T18:00:00.000Z')
    expect(iso(w.to)).toBe('2026-08-05T17:59:59.999Z')
  })

  it('rejects a date it cannot read instead of failing in the database', () => {
    expect(() => resolveFinanceWindow({ from: 'last tuesday', now })).toThrow(BadRequestException)
  })
})
