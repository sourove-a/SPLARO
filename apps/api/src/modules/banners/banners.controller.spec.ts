import { BadRequestException } from '@nestjs/common'
import { BannersController, bannerFocal } from './banners.controller'
import type { CacheService } from '../../common/cache.service'
import type { PrismaService } from '../../common/prisma.service'

jest.mock('../../common/revalidate-web', () => ({ revalidateStorefrontWeb: jest.fn() }))

describe('bannerFocal', () => {
  it('leaves the stored value alone when the field is not sent', () => {
    expect(bannerFocal(undefined)).toBeUndefined()
  })

  it('clears back to centre on null or an empty string', () => {
    expect(bannerFocal(null)).toBeNull()
    expect(bannerFocal('')).toBeNull()
  })

  it('keeps the 0–1 range, edges included, rounded to three places', () => {
    expect(bannerFocal(0)).toBe(0)
    expect(bannerFocal(1)).toBe(1)
    expect(bannerFocal('0.25')).toBe(0.25)
    expect(bannerFocal(0.123456)).toBe(0.123)
  })

  it('refuses anything outside 0–1 or not a number', () => {
    for (const bad of [-0.01, 1.01, 50, 'left', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => bannerFocal(bad)).toThrow(BadRequestException)
    }
  })
})

describe('BannersController focal point', () => {
  function setup() {
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'b1', ...data }))
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'b1', ...data }))
    const prisma = {
      store: { findFirst: jest.fn().mockResolvedValue({ id: 'store-1' }), findUnique: jest.fn().mockResolvedValue({ id: 'store-1' }) },
      banner: {
        findUnique: jest.fn().mockResolvedValue({ id: 'b1', storeId: 'store-1' }),
        count: jest.fn().mockResolvedValue(0),
        update,
        create,
      },
    } as unknown as PrismaService
    const cache = { invalidateStoreResource: jest.fn().mockResolvedValue(undefined) } as unknown as CacheService
    return { controller: new BannersController(prisma, cache), update, create }
  }

  it('saves a focal point on update', async () => {
    const { controller, update } = setup()
    await controller.update('b1', { focalX: 0.1, focalY: 0.5 })
    expect(update.mock.calls[0][0].data).toMatchObject({ focalX: 0.1, focalY: 0.5 })
  })

  it('does not touch the focal point when an update omits it', async () => {
    const { controller, update } = setup()
    await controller.update('b1', { title: 'Eid' })
    const data = update.mock.calls[0][0].data
    expect(data.focalX).toBeUndefined()
    expect(data.focalY).toBeUndefined()
  })

  it('rejects an out-of-range focal point before writing', async () => {
    const { controller, update } = setup()
    await expect(controller.update('b1', { focalX: 2 })).rejects.toThrow(BadRequestException)
    expect(update).not.toHaveBeenCalled()
  })
})
