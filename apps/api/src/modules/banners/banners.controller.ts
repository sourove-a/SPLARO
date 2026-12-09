import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common'
import { PrismaService } from '../../common/prisma.service'
import { resolveStoreId } from '../../common/store.util'
import { CacheService } from '../../common/cache.service'
import { revalidateStorefrontWeb } from '../../common/revalidate-web'

/**
 * Focal point of a hero image, 0–1 from the left / top. `undefined` leaves the
 * stored value alone, `null` (or '') clears it back to centre.
 */
export function bannerFocal(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw new BadRequestException('Focal point must be between 0 and 1')
  }
  return Math.round(number * 1000) / 1000
}

@Controller('admin/banners')
export class BannersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  private async bustBannerCache(storeId: string) {
    await this.cache.invalidateStoreResource(storeId, 'banners')
    void revalidateStorefrontWeb(['storefront-banners', 'hero-banners'])
  }

  @Get()
  async list(
    @Query('storeId') storeId: string,
    @Query('position') position?: string,
    @Query('active') active?: string,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const banners = await this.prisma.banner.findMany({
      where: {
        storeId: sid,
        ...(position ? { position } : {}),
        ...(active !== undefined ? { isActive: active === 'true' } : {}),
      },
      orderBy: [{ position: 'asc' }, { sortOrder: 'asc' }],
    })
    return { banners, total: banners.length }
  }

  @Get('stats')
  async stats(@Query('storeId') storeId: string) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const [byPosition, active, scheduled] = await Promise.all([
      this.prisma.banner.groupBy({ by: ['position'], where: { storeId: sid }, _count: true }),
      this.prisma.banner.count({ where: { storeId: sid, isActive: true } }),
      this.prisma.banner.count({ where: { storeId: sid, startsAt: { gt: new Date() } } }),
    ])
    return { byPosition, active, scheduled }
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.prisma.banner.findUnique({ where: { id } })
  }

  @Post()
  async create(
    @Query('storeId') storeId: string,
    @Body()
    body: {
      image: string
      mobileImage?: string
      focalX?: number | null
      focalY?: number | null
      title?: string
      subtitle?: string
      linkUrl?: string
      linkText?: string
      position?: string
      sortOrder?: number
      isActive?: boolean
      startsAt?: string
      expiresAt?: string
    },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const focalX = bannerFocal(body.focalX)
    const focalY = bannerFocal(body.focalY)
    const count = await this.prisma.banner.count({ where: { storeId: sid } })
    const banner = await this.prisma.banner.create({
      data: {
        storeId: sid,
        image: body.image,
        mobileImage: body.mobileImage,
        ...(focalX !== undefined ? { focalX } : {}),
        ...(focalY !== undefined ? { focalY } : {}),
        title: body.title,
        subtitle: body.subtitle,
        linkUrl: body.linkUrl,
        linkText: body.linkText,
        position: body.position ?? 'hero',
        sortOrder: body.sortOrder ?? count,
        isActive: body.isActive ?? true,
        startsAt: body.startsAt ? new Date(body.startsAt) : undefined,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
      },
    })
    await this.bustBannerCache(sid)
    return banner
  }

  @Patch('bulk/sort')
  async bulkSort(
    @Query('storeId') storeId: string,
    @Body() body: { items: { id: string; sortOrder: number }[] },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    await Promise.all(
      body.items.map((item) =>
        this.prisma.banner.update({ where: { id: item.id }, data: { sortOrder: item.sortOrder } }),
      ),
    )
    await this.bustBannerCache(sid)
    return { ok: true, updated: body.items.length }
  }

  @Patch('bulk/toggle')
  async bulkToggle(
    @Query('storeId') storeId: string,
    @Body() body: { position?: string; isActive: boolean },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const result = await this.prisma.banner.updateMany({
      where: { storeId: sid, ...(body.position ? { position: body.position } : {}) },
      data: { isActive: body.isActive },
    })
    await this.bustBannerCache(sid)
    return { ok: true, updated: result.count }
  }

  @Post('expire')
  async expireBanners(@Query('storeId') storeId: string) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const result = await this.prisma.banner.updateMany({
      where: { storeId: sid, expiresAt: { lt: new Date() }, isActive: true },
      data: { isActive: false },
    })
    if (result.count > 0) await this.bustBannerCache(sid)
    return { expired: result.count }
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body()
    body: {
      image?: string
      mobileImage?: string
      focalX?: number | null
      focalY?: number | null
      title?: string
      subtitle?: string
      linkUrl?: string
      linkText?: string
      position?: string
      isActive?: boolean
      sortOrder?: number
      startsAt?: string
      expiresAt?: string
    },
  ) {
    const focalX = bannerFocal(body.focalX)
    const focalY = bannerFocal(body.focalY)
    const existing = await this.prisma.banner.findUnique({ where: { id } })
    const banner = await this.prisma.banner.update({
      where: { id },
      data: {
        ...body,
        focalX,
        focalY,
        ...(body.title !== undefined ? { title: body.title.trim() || null } : {}),
        ...(body.subtitle !== undefined ? { subtitle: body.subtitle.trim() || null } : {}),
        ...(body.linkUrl !== undefined ? { linkUrl: body.linkUrl.trim() || null } : {}),
        startsAt: body.startsAt ? new Date(body.startsAt) : undefined,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
      },
    })
    if (existing) await this.bustBannerCache(existing.storeId)
    return banner
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    const existing = await this.prisma.banner.findUnique({ where: { id } })
    await this.prisma.banner.delete({ where: { id } })
    if (existing) await this.bustBannerCache(existing.storeId)
    return { deleted: true }
  }
}
