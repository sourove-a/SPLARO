/**
 * SPLARO's business day is the calendar day in Dhaka (Asia/Dhaka, UTC+6 all
 * year — Bangladesh has no daylight saving). Every "today", "this month" or
 * daily-closing window is cut here, never with Date#setHours, which follows
 * the server's own clock: on a UTC host that turned each day into
 * 06:00 → 05:59 Dhaka time and left after-midnight orders out of the closing.
 *
 * All helpers are pure and independent of the process timezone.
 */

export const DHAKA_UTC_OFFSET_MS = 6 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

/** The Dhaka calendar date of an instant (month is 1-based). */
export function dhakaYmd(at: Date): { year: number; month: number; day: number } {
  const shifted = new Date(at.getTime() + DHAKA_UTC_OFFSET_MS)
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() }
}

/** "2026-12-10" — the Dhaka calendar date of an instant. */
export function dhakaIsoDate(at: Date = new Date()): string {
  return new Date(at.getTime() + DHAKA_UTC_OFFSET_MS).toISOString().slice(0, 10)
}

/** First instant of the Dhaka day containing `at`, moved by `offsetDays`. */
export function dhakaDayStart(at: Date = new Date(), offsetDays = 0): Date {
  const { year, month, day } = dhakaYmd(at)
  return new Date(Date.UTC(year, month - 1, day + offsetDays) - DHAKA_UTC_OFFSET_MS)
}

/** Last millisecond of the Dhaka day containing `at`, moved by `offsetDays`. */
export function dhakaDayEnd(at: Date = new Date(), offsetDays = 0): Date {
  return new Date(dhakaDayStart(at, offsetDays + 1).getTime() - 1)
}

/** First instant of the Dhaka month containing `at`. */
export function dhakaMonthStart(at: Date = new Date()): Date {
  const { year, month } = dhakaYmd(at)
  return new Date(Date.UTC(year, month - 1, 1) - DHAKA_UTC_OFFSET_MS)
}

/** First instant of the Dhaka year containing `at`. */
export function dhakaYearStart(at: Date = new Date()): Date {
  return new Date(Date.UTC(dhakaYmd(at).year, 0, 1) - DHAKA_UTC_OFFSET_MS)
}

/**
 * Value for a `@db.Date` column holding the Dhaka day of `at`: midnight UTC
 * of that calendar date, which Postgres stores as exactly that date.
 */
export function dhakaCalendarDate(at: Date = new Date()): Date {
  return new Date(dhakaDayStart(at).getTime() + DHAKA_UTC_OFFSET_MS)
}

/**
 * The Dhaka day a query value names. A bare `YYYY-MM-DD` is that Dhaka date;
 * anything else is parsed as an instant and mapped to its Dhaka day. Returns
 * null for a value that is not a date, so callers can reject it.
 */
export function dhakaDayOf(value: string | Date): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : dhakaDayStart(value)
  const v = value.trim()
  const m = YMD.exec(v)
  if (m) {
    const [, y, mo, d] = m
    const start = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)) - DHAKA_UTC_OFFSET_MS)
    // Reject roll-overs such as 2026-02-31 instead of quietly meaning 3 March.
    return dhakaIsoDate(start) === v ? start : null
  }
  const parsed = new Date(v)
  return Number.isNaN(parsed.getTime()) ? null : dhakaDayStart(parsed)
}

/** Last millisecond of the Dhaka day a query value names, or null. */
export function dhakaDayEndOf(value: string | Date): Date | null {
  const start = dhakaDayOf(value)
  return start ? new Date(start.getTime() + DAY_MS - 1) : null
}
