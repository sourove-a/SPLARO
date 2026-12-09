import { BadRequestException } from '@nestjs/common'
import { ExpensesService } from './expenses.service'
import { ProfitLossService } from './profit-loss.service'

/** P&L periods and the expense date filter use Dhaka days, not the server clock. */

describe('P&L periods on Dhaka days', () => {
  function build() {
    const service = new ProfitLossService({} as never, {} as never)
    const inner = service as unknown as Record<string, unknown>
    inner.sid = jest.fn().mockResolvedValue('store-1')
    const getSummary = jest.spyOn(service, 'getSummary').mockResolvedValue({} as never)
    return { service, getSummary }
  }

  it('daily profit covers the Dhaka day of the given moment', async () => {
    const { service, getSummary } = build()
    await service.getDailyProfit('store-1', new Date('2026-12-10T19:30:00Z'))
    const [, start, end] = getSummary.mock.calls[0]
    expect(start.toISOString()).toBe('2026-12-10T18:00:00.000Z')
    expect(end.toISOString()).toBe('2026-12-11T17:59:59.999Z')
  })

  it('monthly and yearly start on the 1st in Dhaka', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-30T19:00:00Z') }) // 01:00 on 1 Dec in Dhaka
    try {
      const { service, getSummary } = build()
      await service.getMonthlyProfit('store-1')
      await service.getYearlyProfit('store-1')
      expect(getSummary.mock.calls[0][1].toISOString()).toBe('2026-11-30T18:00:00.000Z')
      expect(getSummary.mock.calls[1][1].toISOString()).toBe('2025-12-31T18:00:00.000Z')
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('expense date filter on Dhaka days', () => {
  function build() {
    const prisma = {
      expense: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    }
    const service = new ExpensesService(prisma as never, {} as never, {} as never)
    return { service, prisma }
  }

  it('reads from/to as whole Dhaka dates', async () => {
    const { service, prisma } = build()
    await service.list('store-1', { from: '2026-12-01', to: '2026-12-10' })
    const range = prisma.expense.findMany.mock.calls[0][0].where.expenseDate
    expect(range.gte.toISOString()).toBe('2026-11-30T18:00:00.000Z')
    expect(range.lte.toISOString()).toBe('2026-12-10T17:59:59.999Z')
  })

  it('still finds an expense entered as a plain date for that day', async () => {
    // The admin form sends "2026-12-10", stored as midnight UTC: inside 10 Dec in Dhaka.
    const { service, prisma } = build()
    await service.list('store-1', { from: '2026-12-10', to: '2026-12-10' })
    const range = prisma.expense.findMany.mock.calls[0][0].where.expenseDate
    const stored = new Date('2026-12-10').getTime()
    expect(stored).toBeGreaterThanOrEqual(range.gte.getTime())
    expect(stored).toBeLessThanOrEqual(range.lte.getTime())
  })

  it('rejects an unreadable date instead of dropping the filter', async () => {
    const { service, prisma } = build()
    await expect(service.list('store-1', { from: 'soon' })).rejects.toThrow(BadRequestException)
    expect(prisma.expense.findMany).not.toHaveBeenCalled()
  })
})
