import { BadRequestException } from '@nestjs/common'
import { DailyClosingService } from './finance-support.service'

/**
 * Locking the day posts the Telegram closing summary exactly once, and a
 * Telegram failure never touches the lock. Prisma and Telegram are stubbed.
 */

function build(opts: { existing?: unknown; telegram?: { sendDailyClosingSummary: jest.Mock } | null } = {}) {
  const created = {
    id: 'dc-1',
    storeId: 'store-1',
    closingDate: new Date('2026-12-10T00:00:00Z'),
    totalOrders: 4,
    totalRevenue: 8000,
    status: 'APPROVED',
  }
  const prisma = {
    dailyClosing: {
      findUnique: jest.fn().mockResolvedValue(opts.existing ?? null),
      create: jest.fn().mockResolvedValue(created),
    },
    order: { aggregate: jest.fn().mockResolvedValue({ _count: 4, _sum: { total: 8000 } }) },
    expense: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 500 } }) },
    partner: { findMany: jest.fn().mockResolvedValue([]) },
  }
  const audit = { log: jest.fn().mockResolvedValue(undefined) }
  const profitLoss = { getSummary: jest.fn().mockResolvedValue({ totals: { netProfit: 1200 } }) }
  const telegram =
    opts.telegram === undefined ? { sendDailyClosingSummary: jest.fn().mockResolvedValue(true) } : opts.telegram
  const service = new DailyClosingService(prisma as never, audit as never, profitLoss as never, telegram as never)
  return { service, prisma, telegram, created }
}

describe('daily closing → Telegram summary', () => {
  it('posts the new closing’s numbers once the day is locked', async () => {
    const { service, telegram, created } = build()
    const result = await service.runClosing('store-1', new Date('2026-12-10T15:00:00Z'), 'admin-1')
    expect(result).toBe(created)
    expect(telegram!.sendDailyClosingSummary).toHaveBeenCalledTimes(1)
    expect(telegram!.sendDailyClosingSummary).toHaveBeenCalledWith('store-1', created)
  })

  it('stays quiet when the day was already locked', async () => {
    const existing = { id: 'dc-0', storeId: 'store-1' }
    const { service, prisma, telegram } = build({ existing })
    expect(await service.runClosing('store-1')).toBe(existing)
    expect(prisma.dailyClosing.create).not.toHaveBeenCalled()
    expect(telegram!.sendDailyClosingSummary).not.toHaveBeenCalled()
  })

  it('still locks the day when Telegram fails', async () => {
    const telegram = { sendDailyClosingSummary: jest.fn().mockRejectedValue(new Error('ETIMEDOUT')) }
    const { service, created } = build({ telegram })
    await expect(service.runClosing('store-1')).resolves.toBe(created)
    // Let the fire-and-forget rejection settle; it must be caught, not thrown.
    await new Promise((r) => setImmediate(r))
  })

  it('locks without Telegram configured at all', async () => {
    const { service, created } = build({ telegram: null })
    await expect(service.runClosing('store-1')).resolves.toBe(created)
  })
})

describe('daily closing on the Dhaka day', () => {
  it('files a lock made after midnight under the new Dhaka date, midnight to midnight', async () => {
    const { service, prisma } = build()
    // 01:30 on 11 Dec in Dhaka, which a UTC server still calls 10 Dec.
    await service.runClosing('store-1', new Date('2026-12-10T19:30:00Z'))
    const key = prisma.dailyClosing.findUnique.mock.calls[0][0].where.storeId_closingDate
    expect(key.closingDate.toISOString()).toBe('2026-12-11T00:00:00.000Z')
    const window = prisma.order.aggregate.mock.calls[0][0].where.createdAt
    expect(window.gte.toISOString()).toBe('2026-12-10T18:00:00.000Z')
    expect(window.lte.toISOString()).toBe('2026-12-11T17:59:59.999Z')
    const expenses = prisma.expense.aggregate.mock.calls[0][0].where.expenseDate
    expect(expenses.gte.toISOString()).toBe('2026-12-10T18:00:00.000Z')
  })

  it('reads a bare closing date as that Dhaka date', async () => {
    const { service, prisma } = build()
    await service.runClosing('store-1', new Date('2026-12-10'))
    const key = prisma.dailyClosing.findUnique.mock.calls[0][0].where.storeId_closingDate
    expect(key.closingDate.toISOString()).toBe('2026-12-10T00:00:00.000Z')
  })

  it('refuses an unreadable date instead of writing a broken closing', async () => {
    const { service, prisma } = build()
    await expect(service.runClosing('store-1', new Date('nope'))).rejects.toThrow(BadRequestException)
    expect(prisma.dailyClosing.create).not.toHaveBeenCalled()
  })
})
