import { BadRequestException } from '@nestjs/common'
import {
  dhakaDayEnd,
  dhakaDayEndOf,
  dhakaDayOf,
  dhakaDayStart,
  dhakaMonthStart,
} from '../../common/dhaka-day.util'

export type FinanceRangePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'custom'

export type FinanceWindow = { from: Date; to: Date; previousFrom: Date; previousTo: Date }

function dayStartOf(value: string, field: 'from' | 'to'): Date {
  const start = dhakaDayOf(value)
  if (!start) throw new BadRequestException(`Invalid ${field} date: ${value}`)
  return start
}

function dayEndOf(value: string, field: 'from' | 'to'): Date {
  const end = dhakaDayEndOf(value)
  if (!end) throw new BadRequestException(`Invalid ${field} date: ${value}`)
  return end
}

/**
 * The finance reporting window, cut on Dhaka calendar days (dhaka-day.util)
 * so "Today" means midnight to midnight in Bangladesh whatever the server's
 * clock is set to. A bare `YYYY-MM-DD` from/to names a Dhaka date.
 */
export function resolveFinanceWindow(opts: {
  preset?: string | null
  from?: string | null
  to?: string | null
  now?: Date
}): FinanceWindow {
  const now = opts.now ?? new Date()
  const preset = (opts.preset ?? 'today').toLowerCase().replace(/-/g, '_')

  let from: Date
  let to: Date

  if (preset === 'custom' || opts.from || opts.to) {
    from = opts.from ? dayStartOf(opts.from, 'from') : dhakaDayStart(now)
    to = opts.to ? dayEndOf(opts.to, 'to') : dhakaDayEnd(now)
    if (from > to) {
      const swap = from
      from = dhakaDayStart(to)
      to = dhakaDayEnd(swap)
    }
  } else if (preset === 'yesterday') {
    from = dhakaDayStart(now, -1)
    to = dhakaDayEnd(now, -1)
  } else if (preset === '7d') {
    from = dhakaDayStart(now, -6)
    to = dhakaDayEnd(now)
  } else if (preset === '30d') {
    from = dhakaDayStart(now, -29)
    to = dhakaDayEnd(now)
  } else if (preset === 'this_month') {
    from = dhakaMonthStart(now)
    to = dhakaDayEnd(now)
  } else {
    from = dhakaDayStart(now)
    to = dhakaDayEnd(now)
  }

  const spanMs = to.getTime() - from.getTime()
  const previousTo = new Date(from.getTime() - 1)
  const previousFrom = new Date(previousTo.getTime() - spanMs)

  return { from, to, previousFrom, previousTo }
}
