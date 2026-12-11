import {
  BadRequestException,
  Controller,
  Logger,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  NotFoundException,
  Optional,
  Inject,
  Req,
} from '@nestjs/common'
import type { Request } from 'express'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../common/prisma.service'
import { CacheService } from '../../common/cache.service'
import { ProductAdvancedService } from './product-advanced.service'
import {
  VariantSkuService,
  buildIdentityCodes,
  resolveColourSerials,
  usesNumericIdentity,
} from './variant-sku.service'
import { issueProductCode, linkProductCode, ensureProductCode } from './product-code.service'
import { BarcodeSequenceService } from './barcode-sequence.service'
import { ProductTranslateService } from './product-translate.service'
import { productSearchFilters } from '../../common/identifier-search.util'
import { MediaService } from '../media/media.service'
import { SearchService } from '../search/search.service'
import { assertStoreBrandId } from '../../common/assert-store-brand'
import { assertStoreCategoryId } from '../../common/assert-store-category'
import { collectDescendantIds } from '../../common/category-tree.util'
import { resolveStoreId, slugify } from '../../common/store.util'
import { createdAtRange } from '../../common/created-at-range.util'
import { assertJhingephoolSareeOnly } from '../collections/jhingephool.util'
import { resolveAdminPagination } from '../../common/admin-pagination.util'
import { fireAndForget } from '../../common/fire-and-forget'
import {
  buildProductMetaDescription,
  buildProductMetaTitle,
  collapseDuplicateAdjacentWords,
  hasMetaValue,
} from '../../common/seo-meta.util'
import { normalizeProductHex, productHexOrDefault } from '../../common/color-hex.util'
import { revalidateStorefrontWeb } from '../../common/revalidate-web'
import { mergeStorefrontConfig } from '../settings/storefront-config'
import { CreateAdminProductDto, AdminProductPatchDto } from '../../common/dtos/admin-products.dto'
import type { AdminSessionPayload } from '../../common/auth/admin-session.util'
import {
  categoryCode,
  resolveCustomerFacingSiteUrl,
  toStoredMediaUrl,
  normalizeStoredSize,
} from '@splaro/config'
import {
  CATALOG_BULK_MAX_ROWS,
  loadCatalogExportRows,
  upsertCatalogRowsBatch,
  type CatalogBulkRowInput,
} from './product-bulk-catalog.util'

type AdminRequest = Request & { adminUser?: AdminSessionPayload }

/**
 * A product counts as out of stock when nothing it sells has any left — which
 * for a product with no variants at all is vacuously true, matching the admin's
 * own `stockOf() === 0` rule.
 */
const OUT_OF_STOCK_WHERE: Prisma.ProductWhereInput = {
  variants: { every: { stock: { lte: 0 } } },
}

/** Default reorder point, mirroring `lowStockThreshold ?? 5` on the client. */
const LOW_STOCK_FLOOR = 5

const MAX_PRODUCT_IMAGES = 10
const MEDIA_VIDEO_ALT = 'media:video'
const MEDIA_IMAGE_ALT = 'media:image'

const VISIBILITY_ONLY_PATCH_KEYS = new Set([
  'isPublished',
  'isHidden',
  'status',
  'isFeatured',
  'isNewArrival',
  'isBestSeller',
  'skipVersionSnapshot',
])

function shouldSkipVersionSnapshot(body: AdminProductPatchDto): boolean {
  if (body.skipVersionSnapshot === true) return true
  const keys = Object.keys(body).filter(
    (key) => body[key as keyof AdminProductPatchDto] !== undefined,
  )
  return keys.length > 0 && keys.every((key) => VISIBILITY_ONLY_PATCH_KEYS.has(key))
}

function resolvePublishState(body: {
  isPublished?: boolean
  status?: string
  publishAt?: string | null
}): { isPublished: boolean; status: string; publishAt: Date | null } {
  const publishAtRaw = body.publishAt?.trim()
  const publishAt = publishAtRaw ? new Date(publishAtRaw) : null
  const publishAtValid = publishAt && !Number.isNaN(publishAt.getTime()) ? publishAt : null

  if (body.status === 'ARCHIVED') {
    return { isPublished: false, status: 'ARCHIVED', publishAt: null }
  }

  if (publishAtValid && publishAtValid.getTime() > Date.now()) {
    return { isPublished: false, status: 'SCHEDULED', publishAt: publishAtValid }
  }

  if (publishAtValid && publishAtValid.getTime() <= Date.now()) {
    return { isPublished: true, status: 'PUBLISHED', publishAt: publishAtValid }
  }

  if (body.status === 'SCHEDULED') {
    return { isPublished: false, status: 'SCHEDULED', publishAt: publishAtValid }
  }

  const isPublished =
    typeof body.isPublished === 'boolean' ? body.isPublished : body.status === 'PUBLISHED'

  return {
    isPublished,
    status: isPublished ? 'PUBLISHED' : 'DRAFT',
    publishAt: publishAtValid,
  }
}

function optionalSize(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined
  return normalizeStoredSize(value)
}

function optionalTrimmed(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

/**
 * Product fields kept in `schemaMarkup` rather than their own columns —
 * Bangla copy and the weaving label. Adding a key here is all it takes to
 * make a new extra field round-trip through create, update and read.
 */
const SCHEMA_EXTRA_KEYS = ['nameBn', 'descriptionBn', 'weavingType'] as const
type SchemaExtraKey = (typeof SCHEMA_EXTRA_KEYS)[number]
type SchemaExtras = Partial<Record<SchemaExtraKey, string | undefined>>

function pickSchemaExtras(body: SchemaExtras): SchemaExtras {
  const picked: SchemaExtras = {}
  for (const key of SCHEMA_EXTRA_KEYS) {
    if (body[key] !== undefined) picked[key] = body[key]
  }
  return picked
}

function buildSchemaMarkup(extras: SchemaExtras): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of SCHEMA_EXTRA_KEYS) {
    const value = extras[key]?.trim()
    if (value) out[key] = value
  }
  return out
}

/** An explicitly cleared field is removed; an absent field is left untouched. */
function mergeSchemaMarkup(
  existing: unknown,
  extras: SchemaExtras,
): Record<string, string> | undefined {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...(existing as Record<string, string>) }
      : {}
  for (const key of SCHEMA_EXTRA_KEYS) {
    const value = extras[key]
    if (value === undefined) continue
    if (value.trim()) base[key] = value.trim()
    else delete base[key]
  }
  return Object.keys(base).length ? base : undefined
}

@Controller('admin/products')
export class ProductsController {
  private readonly logger = new Logger(ProductsController.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly productAdvanced: ProductAdvancedService,
    private readonly variantSku: VariantSkuService,
    private readonly barcodes: BarcodeSequenceService,
    private readonly translator: ProductTranslateService,
    @Inject(CacheService) private readonly cache: CacheService,
    @Optional() private readonly search?: SearchService,
    @Optional() private readonly media?: MediaService,
  ) {}

  /**
   * Give every variant its final SKU and internal barcode.
   *
   *   Category Code  410            frozen when the product was created
   *   Style serial   0123           this product's serial inside that category
   *   Colour serial  01             stored on the variant, never recomputed
   *   Variant SKU    410-0123-01-42
   *   Barcode        4100123010184  the same identity, in digits
   *
   * The Product Code is deliberately not part of this: it names the product a
   * shopper sees, while this names the physical thing in a bin, on a packing
   * slip and in a return.
   *
   * Nothing here is typed by an operator. The admin panel sends a preview for
   * display only — it is built before the save and is stale by definition, so
   * the stored value is always rebuilt from the product's own identity. A SKU
   * the operator did deliberately type is kept, normalized and checked.
   *
   * Products created before this scheme keep their SPL-{CAT}-{MODEL} codes and
   * counter-issued barcodes: those labels are already printed.
   */
  private async assignVariantCodes<
    T extends {
      size?: string | null
      color?: string | null
      colorName?: string | null
      sku?: string | null
      barcode?: string | null
      colorSerial?: number | null
    },
  >(
    tx: Prisma.TransactionClient,
    identity: { categoryCode: string; modelNumber: number },
    variants: T[],
    codes?: { productId?: string | null },
  ): Promise<T[]> {
    if (!variants.length) return variants

    const numericCategory = usesNumericIdentity(identity)
    const manualSkus = variants.map((variant) => this.variantSku.normalizeManual(variant.sku))
    const serials = numericCategory
      ? await resolveColourSerials(
          tx,
          codes?.productId ?? null,
          variants.map((variant) => variant.colorName ?? variant.color ?? null),
        )
      : null

    // Legacy products still draw from the standalone barcode counter; the new
    // scheme derives the barcode, so nothing is consumed for them.
    const needsCounterBarcode = numericCategory
      ? 0
      : variants.filter((variant) => !variant.barcode?.trim()).length
    const minted = await this.barcodes.nextBatch(tx, needsCounterBarcode)
    let mintedIndex = 0

    const out: T[] = []
    for (const [index, variant] of variants.entries()) {
      const manual = manualSkus[index]
      const colourKey = ((variant.colorName ?? variant.color) ?? '').trim().toLowerCase() || '\u2014'
      const serial = serials?.get(colourKey) ?? 1
      const generated = buildIdentityCodes(
        identity,
        { ...variant, colourSerial: serial },
        numericCategory ? null : (minted[mintedIndex++] ?? null),
      )

      let sku: string
      if (manual) {
        await this.variantSku.assertAvailable(tx, manual)
        sku = manual
      } else {
        sku = await this.variantSku.uniqueGenerated(tx, generated.sku)
      }

      /*
       * A variant must never reach the database without a barcode: it cannot be
       * scanned, it cannot be labelled, and nothing on the shop floor can find
       * it. `buildIdentityCodes` returns null for the legacy scheme whenever the
       * minted batch runs short, which is how existing rows ended up bare — so
       * the last resort is one more draw from the counter rather than a null.
       */
      let barcode = variant.barcode?.trim() || generated.barcode
      if (!barcode?.trim()) {
        barcode = await this.barcodes.next(tx)
        this.logger.warn(
          `[identity] variant "${sku}" had no derived barcode — issued ${barcode} from the counter`,
        )
      }

      out.push({
        ...variant,
        sku,
        barcode,
        ...(generated.colorSerial != null ? { colorSerial: generated.colorSerial } : {}),
      })
    }
    return out
  }

  /**
   * Delegates to the shared identifier rule so the catalogue, the POS and the
   * orders screen all accept the same thing when an operator types a code.
   */
  private buildProductSearchFilters(term: string): Prisma.ProductWhereInput[] {
    return productSearchFilters(term)
  }

  private async bustProductCache(storeId: string): Promise<void> {
    await Promise.all([
      this.cache.invalidateStoreResource(storeId, 'products'),
      this.cache.invalidateStoreResource(storeId, 'product'),
    ])
    void revalidateStorefrontWeb(['storefront-products'])
  }

  /** Confirms a product exists and belongs to the caller's store — prevents cross-store IDOR via :id. */
  private async assertOwnedProduct(id: string, req: AdminRequest): Promise<void> {
    const product = await this.prisma.product.findUnique({ where: { id }, select: { storeId: true } })
    if (!product) throw new NotFoundException('Product not found')
    if (req.adminUser?.storeId && product.storeId !== req.adminUser.storeId) {
      throw new NotFoundException('Product not found')
    }
  }

  /**
   * Sort keys the catalog list accepts. The value comes from a URL the operator
   * can edit, so anything unrecognised falls back to newest-first rather than
   * reaching Prisma as a column name.
   */
  private productListSort(sort?: string): Prisma.ProductOrderByWithRelationInput {
    switch (sort) {
      case 'oldest':
        return { createdAt: 'asc' }
      case 'name-asc':
        return { name: 'asc' }
      case 'name-desc':
        return { name: 'desc' }
      case 'price-desc':
        return { basePrice: 'desc' }
      case 'price-asc':
        return { basePrice: 'asc' }
      default:
        return { createdAt: 'desc' }
    }
  }

  private async resolveCategoryFilter(
    storeId: string,
    categoryId?: string,
  ): Promise<{ ids?: string[]; isUncategorized?: boolean } | null> {
    if (!categoryId?.trim() || categoryId.trim().toLowerCase() === 'all') return null
    const target = categoryId.trim()
    if (target.toLowerCase() === 'uncategorized') {
      return { isUncategorized: true }
    }
    const allCategories = await this.prisma.category.findMany({
      where: { storeId },
      select: { id: true, parentId: true, slug: true },
    })
    const matched = allCategories.find(
      (c) =>
        c.id === target ||
        c.slug.toLowerCase() === target.toLowerCase() ||
        c.slug.toLowerCase() === target.replace(/^dept:/, '').toLowerCase(),
    )
    if (matched) {
      const ids = collectDescendantIds(allCategories, matched.id)
      return { ids }
    }
    return { ids: [target] }
  }

  @Get()
  async list(
    @Query('storeId') storeId: string,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('sort') sort?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const { page: pageNum, limit: take, skip } = resolveAdminPagination(page, limit)
    const catFilter = await this.resolveCategoryFilter(sid, categoryId)
    const where: Prisma.ProductWhereInput = {
      storeId: sid,
      ...(catFilter?.isUncategorized
        ? { categoryId: null }
        : catFilter?.ids?.length
          ? { categoryId: { in: catFilter.ids } }
          : {}),
      ...(status === 'published'
        ? { isPublished: true }
        : status === 'draft'
          ? { isPublished: false }
          : // "Out of stock" used to be worked out on the client from the rows it
            // had, so the tab only ever searched the first page of the catalogue.
            status === 'out-of-stock'
            ? OUT_OF_STOCK_WHERE
            : {}),
      // Support types whatever is in front of them: the Product Code a customer
      // read out, a variant SKU or a scanned barcode off a packing slip, or
      // just the product name. The digit-only branches are added only when the
      // query actually contains digits — Postgres rejects a NUL sentinel, and
      // an empty `contains` would match every row.
      ...(search ? { OR: this.buildProductSearchFilters(search) } : {}),
    }

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: {
          images: {
            where: { NOT: { altText: MEDIA_VIDEO_ALT } },
            orderBy: { position: 'asc' },
            take: 1,
          },
          category: { select: { id: true, name: true, slug: true } },
          variants: { select: { id: true, stock: true, reservedStock: true, sku: true, size: true, color: true, colorName: true, price: true, isActive: true } },
          _count: { select: { variants: true } },
        },
        orderBy: this.productListSort(sort),
        skip,
        take,
      }),
      this.prisma.product.count({ where }),
    ])

    return { products, total, page: pageNum, totalPages: Math.ceil(total / take) }
  }

  /**
   * Catalog tallies for the whole store.
   *
   * The admin counted the rows it was holding, and a list response is capped at
   * 100 — so a shop with more than a hundred products saw "100 SKUs" forever,
   * and every KPI beside it (drafts, low stock, out of stock) was a count of
   * the first page rather than the catalogue.
   *
   * Registered before `:id` so it is not read as a product id.
   */
  /**
   * Products with stock left but at or under their own reorder point.
   *
   * This has to match the rule the admin used to apply in JavaScript —
   * `sum(variant stock) > 0 && <= (lowStockThreshold ?? 5)` — which compares a
   * per-product aggregate against a per-product column. Prisma's count cannot
   * compare two columns, and approximating it with a fixed floor would quietly
   * report a different number than the screen did before, so the aggregate is
   * expressed directly in SQL.
   */
  private async countLowStock(
    storeId: string,
    catFilter?: { ids?: string[]; isUncategorized?: boolean } | null,
  ): Promise<number> {
    const categoryClause = catFilter?.isUncategorized
      ? Prisma.sql`AND p."categoryId" IS NULL`
      : catFilter?.ids && catFilter.ids.length > 0
        ? Prisma.sql`AND p."categoryId" IN (${Prisma.join(catFilter.ids)})`
        : Prisma.empty

    const rows = await this.prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM (
        SELECT p.id
        FROM "Product" p
        JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE p."storeId" = ${storeId}
          ${categoryClause}
        GROUP BY p.id, p."lowStockThreshold"
        HAVING SUM(v.stock) > 0
           AND SUM(v.stock) <= COALESCE(p."lowStockThreshold", ${LOW_STOCK_FLOOR})
      ) low
    `
    return Number(rows[0]?.count ?? 0)
  }

  @Get('stats')
  async stats(
    @Query('storeId') storeId: string,
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const catFilter = await this.resolveCategoryFilter(sid, categoryId)
    const base: Prisma.ProductWhereInput = {
      storeId: sid,
      ...(catFilter?.isUncategorized
        ? { categoryId: null }
        : catFilter?.ids?.length
          ? { categoryId: { in: catFilter.ids } }
          : {}),
      ...(search ? { OR: this.buildProductSearchFilters(search) } : {}),
    }

    const [total, published, outOfStock, lowStock] = await Promise.all([
      this.prisma.product.count({ where: base }),
      this.prisma.product.count({ where: { ...base, isPublished: true } }),
      this.prisma.product.count({ where: { ...base, ...OUT_OF_STOCK_WHERE } }),
      this.countLowStock(sid, catFilter),
    ])

    return {
      total,
      published,
      draft: total - published,
      outOfStock,
      lowStock,
    }
  }

  // ── Reviews (admin) — must be registered before :id routes ──

  @Get('reviews')
  async listReviews(
    @Query('storeId') storeId: string,
    @Query('status') status?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const { page: pageNum, limit: take, skip } = resolveAdminPagination(page, limit, 50)
    const where = {
      product: { storeId: sid },
      ...(status ? { status: status as never } : {}),
    }
    const [reviews, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        include: {
          product: { select: { id: true, name: true, slug: true } },
          customer: { select: { firstName: true, lastName: true, phone: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.review.count({ where }),
    ])
    return { reviews, total, page: pageNum, totalPages: Math.ceil(total / take) }
  }

  @Patch('reviews/:id')
  async updateReview(
    @Param('id') id: string,
    @Body() body: {
      status?: 'APPROVED' | 'REJECTED' | 'PENDING'
      adminReply?: string | null
    },
  ) {
    const data: {
      status?: 'APPROVED' | 'REJECTED' | 'PENDING'
      adminReply?: string | null
      adminReplyAt?: Date | null
    } = {}

    if (body.status) data.status = body.status
    if (body.adminReply !== undefined) {
      const reply = body.adminReply?.trim() || null
      data.adminReply = reply
      data.adminReplyAt = reply ? new Date() : null
    }

    const review = await this.prisma.review.update({ where: { id }, data })
    const product = await this.prisma.product.findUnique({
      where: { id: review.productId },
      select: { storeId: true },
    })
    if (body.status === 'APPROVED' || body.status === 'REJECTED') {
      const stats = await this.prisma.review.aggregate({
        where: { productId: review.productId, status: 'APPROVED' },
        _avg: { rating: true },
        _count: { id: true },
      })
      await this.prisma.product.update({
        where: { id: review.productId },
        data: {
          rating: Number((stats._avg.rating ?? 0).toFixed(2)),
          reviewCount: stats._count.id,
        },
      })
    }
    if (product) await this.bustProductCache(product.storeId)
    return review
  }

  @Delete('reviews/:id')
  async deleteReview(@Param('id') id: string) {
    const review = await this.prisma.review.delete({ where: { id } })
    const product = await this.prisma.product.findUnique({
      where: { id: review.productId },
      select: { storeId: true },
    })
    const stats = await this.prisma.review.aggregate({
      where: { productId: review.productId, status: 'APPROVED' },
      _avg: { rating: true },
      _count: { id: true },
    })
    await this.prisma.product.update({
      where: { id: review.productId },
      data: {
        rating: Number((stats._avg.rating ?? 0).toFixed(2)),
        reviewCount: stats._count.id,
      },
    })
    if (product) await this.bustProductCache(product.storeId)
    return { deleted: true }
  }

  /**
   * English product copy → Bangla, for the bilingual fields on the product form.
   *
   * Declared above the `:id` POST routes so `translate` is not read as a
   * product id.
   */
  @Post('translate')
  async translate(
    @Query('storeId') storeId: string,
    @Body() body: { name?: string; description?: string },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    return this.translator.translate({
      storeId: sid,
      ...(body?.name ? { name: body.name } : {}),
      ...(body?.description ? { description: body.description } : {}),
    })
  }

  @Post()
  async create(
    @Query('storeId') storeId: string,
    @Body() body: CreateAdminProductDto,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const publishState = resolvePublishState(body)
    const categoryId = await assertStoreCategoryId(this.prisma, sid, body.categoryId, {
      required: publishState.status !== 'DRAFT',
    })
    // Optional: most products have no brand. Store scope is still enforced.
    const brandId = await assertStoreBrandId(this.prisma, sid, body.brandId)
    let slug = slugify(body.slug?.trim() || body.name)
    const clash = await this.prisma.product.findFirst({ where: { storeId: sid, slug } })
    if (clash) slug = `${slug}-${Date.now().toString(36)}`

    const sizes = (body.sizes?.length ? body.sizes : ['M', 'L']).map(
      (size) => normalizeStoredSize(size) ?? size,
    )
    const variantStock = Math.max(0, Math.min(9999, Number(body.defaultStock) || 10))
    const legacyImageUrls = Array.from(new Set([body.imageUrl, ...(body.imageUrls ?? [])]
      .map((url) => toStoredMediaUrl(url))
      .filter(Boolean) as string[])).slice(0, MAX_PRODUCT_IMAGES)
    const requestedMedia = body.media?.length
      ? body.media
          .map((row, index) => ({
            url: toStoredMediaUrl(row.url),
            type: row.type,
            altText: row.altText?.trim(),
            isDefault: row.isDefault === true,
            position: row.position ?? index,
          }))
          .filter((row): row is typeof row & { url: string } => Boolean(row.url))
          .slice(0, MAX_PRODUCT_IMAGES + 1)
      : []
    const imageUrls = requestedMedia.length
      ? requestedMedia.filter((row) => row.type === 'image').map((row) => row.url).slice(0, MAX_PRODUCT_IMAGES)
      : legacyImageUrls
    const primaryImage = imageUrls[0]
    const videoUrl = toStoredMediaUrl(body.videoUrl) || undefined
    const mediaRows = requestedMedia.length
      ? requestedMedia.map((row, index) => ({
          url: row.url,
          altText: row.type === 'video' ? MEDIA_VIDEO_ALT : row.altText || body.name,
          isDefault: row.type === 'image' && (row.isDefault || (!requestedMedia.some((item) => item.isDefault) && index === 0)),
          position: row.type === 'video' ? -1 : row.position,
        }))
      : [
          ...(videoUrl ? [{ url: videoUrl, altText: MEDIA_VIDEO_ALT, isDefault: imageUrls.length === 0, position: -1 }] : []),
          ...imageUrls.map((url, index) => ({
            url,
            altText: body.name,
            isDefault: index === 0,
            position: index,
          })),
        ]
    type ColorDef = string | { name: string; hex: string; image?: string }
    const colorDefs: ColorDef[] = body.colors?.length ? body.colors : [{ name: 'Default', hex: '#111111' }]
    const normalizedColors = colorDefs.map((color, index) => {
      if (typeof color === 'string') {
        return {
          name: color,
          hex: productHexOrDefault(undefined),
          image: imageUrls[index] ?? primaryImage,
        }
      }
      return {
        name: color.name,
        hex: productHexOrDefault(color.hex),
        image: toStoredMediaUrl(color.image) || imageUrls[index] || primaryImage,
      }
    })

    const schemaExtras = buildSchemaMarkup(body)

    const productSku =
      body.sku?.trim() ||
      `SPL-${slug
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`.slice(0, 48)

    const requestedVariants = body.variants?.map((variant) => ({
      size: optionalSize(variant.size) ?? null,
      color: optionalTrimmed(variant.colorName) ?? 'Default',
      colorName: optionalTrimmed(variant.colorName) ?? 'Default',
      colorHex: productHexOrDefault(variant.colorHex),
      image: toStoredMediaUrl(variant.image) || primaryImage,
      sku: optionalTrimmed(variant.sku) ?? null,
      barcode: optionalTrimmed(variant.barcode) ?? null,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice ?? null,
      stock: variant.stock,
      isActive: variant.isActive ?? true,
    })) ?? []

    const legacyVariants = sizes.flatMap((size) =>
      normalizedColors.map((color) => ({
        size,
        color: color.name,
        colorHex: color.hex,
        colorName: color.name,
        price: body.basePrice,
        compareAtPrice: body.compareAtPrice ?? null,
        stock: variantStock,
        image: color.image ?? primaryImage,
        isActive: true,
        // Left blank on purpose — assignVariantCodes() mints the canonical
        // SPL-{CAT}-{MODEL}-{COLOR}-{SIZE} code and the internal barcode.
        sku: null,
        barcode: null,
      })),
    )
    const variants = body.variants !== undefined ? requestedVariants : legacyVariants
    const combinationKeys = variants.map((variant) =>
      `${variant.size ?? ''}::${variant.colorName ?? ''}`.toLocaleLowerCase(),
    )
    if (new Set(combinationKeys).size !== combinationKeys.length) {
      throw new BadRequestException({
        message: 'Duplicate size and colour combinations are not allowed',
        fieldErrors: { variants: 'Each size and colour combination must be unique.' },
      })
    }
    const variantSkus = variants.map((variant) => variant.sku?.toLocaleLowerCase()).filter(Boolean)
    if (new Set(variantSkus).size !== variantSkus.length) {
      throw new BadRequestException({
        message: 'Duplicate variant SKUs are not allowed',
        fieldErrors: { variants: 'Each variant SKU must be unique.' },
      })
    }
    if (publishState.status !== 'DRAFT') {
      const fieldErrors: Record<string, string> = {}
      if (!categoryId) fieldErrors.categoryId = 'Category is required to publish.'
      if (!imageUrls.length) fieldErrors.media = 'Add at least one product image to publish.'
      if (!variants.some((variant) => variant.isActive && Number(variant.price) > 0)) {
        fieldErrors.variants = 'Add at least one active variant with a valid price.'
      }
      if (Object.keys(fieldErrors).length) {
        throw new BadRequestException({ message: 'Product is not ready to publish', fieldErrors })
      }
    }

    const categoryRow = categoryId
      ? await this.prisma.category.findUnique({
          where: { id: categoryId },
          select: { name: true, slug: true, code: true },
        })
      : null
    const categoryLabel = [categoryRow?.name, categoryRow?.slug].filter(Boolean).join(' ')

    const product = await this.prisma.$transaction(async (tx) => {
      // Allocate the product's SPL-{CAT}-{MODEL} identity first so every variant
      // row can be inserted with its final SKU + barcode in one statement.
      const identity = await this.variantSku.allocateIdentity(tx, {
        storeId: sid,
        categoryLabel,
        categoryCodeOverride: categoryRow?.code ?? null,
      })
      // The permanent customer-facing code. Issued through the ledger inside
      // this transaction, so a concurrent create cannot land on the same number
      // and a rollback here does not leave the product without one.
      const productCode = await issueProductCode(tx, { storeId: sid })
      const codedVariants = await this.assignVariantCodes(tx, identity, variants, {
        productId: null,
      })

      const created = await tx.product.create({
        data: {
        storeId: sid,
        name: body.name,
        slug,
        productCode,
        skuCategoryCode: identity.categoryCode,
        skuModelNumber: identity.modelNumber,
        description: body.description,
        shortDescription: body.shortDescription,
        basePrice: body.basePrice,
        compareAtPrice: body.compareAtPrice,
        isOnSale: body.compareAtPrice != null && Number(body.compareAtPrice) > Number(body.basePrice),
        costPrice: body.costPrice,
        sku: productSku || undefined,
        rmCode: optionalTrimmed(body.rmCode) ?? undefined,
        barcode: optionalTrimmed(body.barcode) ?? undefined,
        qrCode: optionalTrimmed(body.qrCode) ?? undefined,
        weight: body.weight != null ? body.weight : undefined,
        lengthCm: body.lengthCm != null ? body.lengthCm : undefined,
        widthCm: body.widthCm != null ? body.widthCm : undefined,
        heightCm: body.heightCm != null ? body.heightCm : undefined,
        productType: optionalTrimmed(body.productType) ?? undefined,
        inventoryPolicy: body.inventoryPolicy ?? 'DENY',
        preorderReleaseAt: body.preorderReleaseAt ? new Date(body.preorderReleaseAt) : undefined,
        additionalDetails: body.additionalDetails?.length
          ? (body.additionalDetails as unknown as Prisma.InputJsonValue)
          : undefined,
        origin: optionalTrimmed(body.origin) ?? 'Bangladesh',
        badge: optionalTrimmed(body.badge) ?? undefined,
        lowStockThreshold: body.lowStockThreshold ?? 5,
        tags: body.tags ?? [],
        categoryId,
        brandId,
        isPublished: publishState.isPublished,
        isHidden: body.isHidden ?? false,
        status: publishState.status,
        publishAt: publishState.publishAt,
        fabricContent: body.fabricContent,
        fitType: body.fitType,
        occasion: body.occasion,
        season: body.season,
        careInstructions: body.careInstructions,
        metaTitle: hasMetaValue(body.metaTitle)
          ? collapseDuplicateAdjacentWords(body.metaTitle!.trim())
          : buildProductMetaTitle(body.name),
        metaDescription: hasMetaValue(body.metaDescription)
          ? collapseDuplicateAdjacentWords(body.metaDescription!.trim())
          : buildProductMetaDescription(body.name, body.description, body.shortDescription),
        isFeatured: body.isFeatured ?? false,
        isNewArrival: body.isNewArrival ?? false,
        isBestSeller: body.isBestSeller ?? false,
        ...(Object.keys(schemaExtras).length ? { schemaMarkup: schemaExtras } : {}),
        images: mediaRows.length
          ? { create: mediaRows }
          : undefined,
        variants: {
          create: codedVariants,
        },
      },
      include: { images: true, variants: true, category: true },
      })
      if (body.collectionId) {
        const collection = await tx.collection.findFirst({
          where: { id: body.collectionId, storeId: sid },
          select: { id: true },
        })
        if (!collection) throw new BadRequestException('Collection does not belong to this store')
        await assertJhingephoolSareeOnly(this.prisma, body.collectionId, categoryId)
        await tx.collectionProduct.create({
          data: { collectionId: body.collectionId, productId: created.id },
        })
      }
      // Point the ledger row at the product it belongs to. The code was already
      // reserved above; this only records the owner for later audits.
      await linkProductCode(tx, productCode, created.id)
      return created
    })

    if (this.search) fireAndForget(this.search.indexProducts(sid), 'search.indexProducts')
    await this.bustProductCache(sid)

    // SKUs + barcodes were minted inside the transaction above.
    const refreshed = await this.prisma.product.findUnique({
      where: { id: product.id },
      include: { images: true, variants: true, category: true },
    })
    return refreshed ?? product
  }

  /**
   * SKU identity the next product in this category will receive.
   *
   * Read-only peek — it never advances the counter, so opening the create form
   * cannot burn a model number. The value can shift by one if another admin
   * saves first, which is why this drives a *preview* and the authoritative SKU
   * is still minted server-side on save.
   */
  @Get('sku-preview')
  async skuPreview(
    @Query('storeId') storeId: string,
    @Query('categoryId') categoryId?: string,
    @Query('productId') productId?: string,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)

    if (productId?.trim()) {
      const product = await this.prisma.product.findFirst({
        where: { id: productId.trim(), storeId: sid },
        select: {
          skuCategoryCode: true,
          skuModelNumber: true,
          category: { select: { name: true, slug: true, code: true } },
        },
      })
      if (product?.skuCategoryCode && product.skuModelNumber) {
        return {
          categoryCode: product.skuCategoryCode,
          modelNumber: product.skuModelNumber,
          exact: true,
        }
      }
      if (product) {
        const code =
          product.category?.code ??
          categoryCode([product.category?.name, product.category?.slug].filter(Boolean).join(' '))
        return { categoryCode: code, modelNumber: await this.peekModel(sid, code), exact: false }
      }
    }

    const category = categoryId?.trim()
      ? await this.prisma.category.findFirst({
          where: { id: categoryId.trim(), storeId: sid },
          select: { name: true, slug: true, code: true },
        })
      : null
    // The category's permanent numeric code drives the preview, exactly as it
    // drives the SKU the server will mint on save.
    const code =
      category?.code ?? categoryCode([category?.name, category?.slug].filter(Boolean).join(' '))
    return { categoryCode: code, modelNumber: await this.peekModel(sid, code), exact: false }
  }

  private async peekModel(storeId: string, code: string): Promise<number> {
    const [counter, highest] = await Promise.all([
      this.prisma.codeSequence.findUnique({
        where: { key: `model:${storeId}:${code}` },
        select: { nextValue: true },
      }),
      this.prisma.product.aggregate({
        where: { storeId, skuCategoryCode: code },
        _max: { skuModelNumber: true },
      }),
    ])
    const fromCounter = counter ? Number(counter.nextValue) : 0
    const fromProducts = (highest._max.skuModelNumber ?? 0) + 1
    return Math.max(fromCounter, fromProducts, 1)
  }

  /**
   * Report-only view of variant code hygiene: how many variants still have no
   * SKU/barcode, and any duplicates. Read-only on purpose — existing merchant
   * codes are never rewritten automatically.
   */
  @Get('code-audit')
  async codeAudit(@Query('storeId') storeId: string) {
    const sid = await resolveStoreId(this.prisma, storeId)
    return this.variantSku.audit(sid)
  }

  @Get('export')
  async exportCatalog(
    @Query('storeId') storeId: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const rows = await loadCatalogExportRows(this.prisma, sid, status, createdAtRange(from, to))
    return { rows, total: rows.length }
  }

  @Get('lookup-by-code')
  async lookupProductByCode(
    @Query('storeId') storeId: string,
    @Query('code') code: string,
  ) {
    const raw = code?.trim()
    if (!raw) throw new BadRequestException('Code is required')
    const sid = await resolveStoreId(this.prisma, storeId)
    const product = await this.prisma.product.findFirst({
      where: {
        storeId: sid,
        OR: [
          { productCode: raw },
          { sku: { equals: raw, mode: 'insensitive' } },
          { barcode: raw },
          { variants: { some: { OR: [{ sku: raw }, { barcode: raw }] } } },
        ],
      },
      include: {
        variants: {
          select: {
            id: true,
            stock: true,
            reservedStock: true,
            size: true,
            color: true,
            colorName: true,
            colorHex: true,
            sku: true,
            price: true,
            isActive: true,
          },
        },
        images: {
          select: { url: true, isDefault: true, position: true },
          orderBy: { position: 'asc' },
        },
        category: { select: { id: true, name: true } },
      },
    })
    if (!product) throw new NotFoundException(`No product found with code "${raw}"`)
    return product
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Query('storeId') storeId: string) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const product = await this.prisma.product.findFirst({
      where: { id, storeId: sid },
      include: { images: true, variants: true, category: true, collections: true },
    })
    if (!product) throw new NotFoundException('Product not found')
    return product
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: AdminProductPatchDto, @Req() req: AdminRequest) {
    const existing = await this.prisma.product.findUnique({
      where: { id },
      select: {
        storeId: true,
        schemaMarkup: true,
        basePrice: true,
        compareAtPrice: true,
        categoryId: true,
      },
    })
    if (!existing) throw new NotFoundException('Product not found')
    if (req.adminUser?.storeId && existing.storeId !== req.adminUser.storeId) {
      throw new NotFoundException('Product not found')
    }

    const changedBy = req.adminUser?.email ?? req.adminUser?.name ?? 'admin'
    if (!shouldSkipVersionSnapshot(body)) {
      await this.productAdvanced.trySaveProductVersion(id, changedBy)
    }

    const publishPatch =
      body.isPublished !== undefined || body.status !== undefined || body.publishAt !== undefined
        ? resolvePublishState({
            isPublished: body.isPublished,
            status: body.status,
            publishAt: body.publishAt,
          })
        : null

    const schemaExtraUpdates = pickSchemaExtras(body)
    const schemaMarkup =
      Object.keys(schemaExtraUpdates).length > 0
        ? mergeSchemaMarkup(existing.schemaMarkup, schemaExtraUpdates)
        : undefined

    const imageUrls = Array.from(
      new Set(
        [body.imageUrl, ...(body.imageUrls ?? [])]
          .map((url) => toStoredMediaUrl(url))
          .filter(Boolean) as string[],
      ),
    ).slice(0, MAX_PRODUCT_IMAGES)
    const videoUrl = body.videoUrl !== undefined ? (toStoredMediaUrl(body.videoUrl) || undefined) : undefined
    const mediaUpdateRequested =
      body.imageUrls !== undefined || body.videoUrl !== undefined || body.imageUrl !== undefined

    const nextCategoryId =
      body.categoryId !== undefined
        ? await assertStoreCategoryId(this.prisma, existing.storeId, body.categoryId, {
            keepId: existing.categoryId,
          })
        : undefined

    // `null` clears the brand; omitting the key leaves it untouched.
    const nextBrandId =
      body.brandId !== undefined
        ? await assertStoreBrandId(this.prisma, existing.storeId, body.brandId)
        : undefined

    const product = await this.prisma.product.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.slug !== undefined ? { slug: slugify(body.slug) } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.shortDescription !== undefined ? { shortDescription: body.shortDescription } : {}),
        ...(body.basePrice !== undefined ? { basePrice: body.basePrice } : {}),
        ...(body.compareAtPrice !== undefined ? { compareAtPrice: body.compareAtPrice } : {}),
        ...(body.compareAtPrice !== undefined || body.basePrice !== undefined
          ? {
              isOnSale:
                Number(body.compareAtPrice ?? existing.compareAtPrice ?? 0) >
                Number(body.basePrice ?? existing.basePrice),
            }
          : {}),
        ...(body.costPrice !== undefined ? { costPrice: body.costPrice } : {}),
        ...(body.sku !== undefined ? { sku: body.sku.trim() || null } : {}),
        ...(body.lowStockThreshold !== undefined ? { lowStockThreshold: body.lowStockThreshold } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(schemaMarkup !== undefined ? { schemaMarkup } : {}),
        ...(nextCategoryId !== undefined ? { categoryId: nextCategoryId } : {}),
        ...(body.brandId !== undefined ? { brandId: nextBrandId } : {}),
        ...(publishPatch
          ? {
              isPublished: publishPatch.isPublished,
              status: publishPatch.status,
              publishAt: publishPatch.publishAt,
            }
          : {}),
        ...(body.weight !== undefined ? { weight: body.weight } : {}),
        ...(body.lengthCm !== undefined ? { lengthCm: body.lengthCm } : {}),
        ...(body.widthCm !== undefined ? { widthCm: body.widthCm } : {}),
        ...(body.heightCm !== undefined ? { heightCm: body.heightCm } : {}),
        ...(body.productType !== undefined ? { productType: optionalTrimmed(body.productType) } : {}),
        ...(body.inventoryPolicy !== undefined ? { inventoryPolicy: body.inventoryPolicy } : {}),
        ...(body.preorderReleaseAt !== undefined
          ? { preorderReleaseAt: body.preorderReleaseAt ? new Date(body.preorderReleaseAt) : null }
          : {}),
        ...(body.additionalDetails !== undefined
          ? { additionalDetails: body.additionalDetails as unknown as Prisma.InputJsonValue }
          : {}),
        ...(body.origin !== undefined ? { origin: optionalTrimmed(body.origin) } : {}),
        ...(body.badge !== undefined ? { badge: optionalTrimmed(body.badge) } : {}),
        ...(body.rmCode !== undefined ? { rmCode: optionalTrimmed(body.rmCode) } : {}),
        ...(body.barcode !== undefined ? { barcode: optionalTrimmed(body.barcode) } : {}),
        ...(body.qrCode !== undefined ? { qrCode: optionalTrimmed(body.qrCode) } : {}),
        ...(body.isHidden !== undefined ? { isHidden: body.isHidden } : {}),
        ...(body.fabricContent !== undefined ? { fabricContent: body.fabricContent } : {}),
        ...(body.fitType !== undefined ? { fitType: body.fitType } : {}),
        ...(body.occasion !== undefined ? { occasion: body.occasion } : {}),
        ...(body.careInstructions !== undefined ? { careInstructions: body.careInstructions } : {}),
        ...(body.season !== undefined ? { season: body.season } : {}),
        ...(body.metaTitle !== undefined ? { metaTitle: body.metaTitle } : {}),
        ...(body.metaDescription !== undefined ? { metaDescription: body.metaDescription } : {}),
        ...(body.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
        ...(body.isNewArrival !== undefined ? { isNewArrival: body.isNewArrival } : {}),
        ...(body.isBestSeller !== undefined ? { isBestSeller: body.isBestSeller } : {}),
      },
      include: { images: true, variants: true, category: true, collections: true },
    })

    if (body.collectionId !== undefined) {
      await this.prisma.collectionProduct.deleteMany({ where: { productId: id } })
      if (body.collectionId) {
        await assertJhingephoolSareeOnly(
          this.prisma,
          body.collectionId,
          nextCategoryId ?? existing.categoryId,
        )
        await this.prisma.collectionProduct.create({
          data: { collectionId: body.collectionId, productId: id },
        })
      }
    }

    if (body.basePrice !== undefined) {
      await this.prisma.productVariant.updateMany({
        where: { productId: id },
        data: { price: body.basePrice },
      })
    }

    if (mediaUpdateRequested) {
      await this.prisma.productImage.deleteMany({ where: { productId: id } })
      const mediaRows = [
        ...(videoUrl
          ? [{ url: videoUrl, altText: MEDIA_VIDEO_ALT, isDefault: imageUrls.length === 0, position: -1 }]
          : []),
        ...imageUrls.map((url, index) => ({
          url,
          altText: MEDIA_IMAGE_ALT,
          isDefault: index === 0,
          position: index,
        })),
      ]
      if (mediaRows.length) {
        await this.prisma.productImage.createMany({
          data: mediaRows.map((row) => ({
            productId: id,
            url: row.url,
            altText: row.altText,
            isDefault: row.isDefault,
            position: row.position,
          })),
        })
      }
    } else if (body.imageUrl) {
      await this.prisma.productImage.deleteMany({ where: { productId: id } })
      const stored = toStoredMediaUrl(body.imageUrl)
      if (stored) {
        await this.prisma.productImage.create({
          data: { productId: id, url: stored, isDefault: true, position: 0 },
        })
      }
    }

    if (this.search) fireAndForget(this.search.indexProducts(product.storeId), 'search.indexProducts')
    await this.bustProductCache(product.storeId)
    return this.prisma.product.findUnique({
      where: { id },
      include: { images: true, variants: true, category: true, collections: true },
    })
  }

  @Post(':id/variants')
  async createVariant(
    @Param('id') productId: string,
    @Body()
    body: {
      size?: string
      color?: string
      colorName?: string
      colorHex?: string
      image?: string
      sku?: string
      barcode?: string
      price: number
      compareAtPrice?: number
      stock?: number
    },
  ) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true, storeId: true } })
    if (!product) throw new NotFoundException('Product not found')

    if (body.price === undefined || body.price === null || Number(body.price) < 0) {
      throw new BadRequestException('Price is required and cannot be negative')
    }
    const stock = body.stock !== undefined ? Number(body.stock) : 0
    if (stock < 0) throw new BadRequestException('Stock cannot be negative')

    const size = body.size?.trim() || null
    const color = body.color?.trim() || null
    const comboClash = await this.prisma.productVariant.findFirst({
      where: { productId, size, color },
    })
    if (comboClash) {
      throw new BadRequestException(
        `A variant with size "${size ?? '—'}" and color "${color ?? '—'}" already exists on this product`,
      )
    }

    const colorName = body.colorName?.trim() || color || null

    // Reuse the product's existing SPL-{CAT}-{MODEL} identity so a colour added
    // months later still belongs to the same model number.
    const variant = await this.prisma.$transaction(async (tx) => {
      const identity = await this.variantSku.ensureProductIdentity(tx, {
        productId,
        storeId: product.storeId,
      })
      // A product created before Product Codes existed gets one here rather
      // than a second colour in the old scheme — the codes it already printed
      // keep working either way, because existing variant SKUs are untouched.
      const { code: productCode } = await ensureProductCode(tx, {
        productId,
        storeId: product.storeId,
      })
      const [coded] = await this.assignVariantCodes(
        tx,
        identity,
        [
          {
            size,
            color,
            colorName,
            sku: body.sku ?? null,
            barcode: body.barcode ?? null,
            colorSerial: null as number | null,
          },
        ],
        { productId },
      )

      return tx.productVariant.create({
        data: {
          productId,
          size,
          color,
          colorName,
          colorHex: body.colorHex?.trim() ? productHexOrDefault(body.colorHex) : null,
          image: body.image?.trim() || null,
          sku: coded!.sku,
          barcode: coded!.barcode,
          colorSerial: coded!.colorSerial ?? null,
          price: body.price,
          compareAtPrice: body.compareAtPrice ?? null,
          stock,
        },
      })
    })

    if (stock > 0) {
      await this.prisma.inventoryLog.create({
        data: {
          productId,
          variantId: variant.id,
          action: 'ADJUSTMENT',
          quantity: stock,
          stockBefore: 0,
          stockAfter: stock,
          note: 'Variant created',
        },
      })
    }

    if (this.search) fireAndForget(this.search.indexProducts(product.storeId), 'search.indexProducts')
    await this.bustProductCache(product.storeId)
    return variant
  }

  @Patch(':id/variants/:variantId')
  async updateVariant(
    @Param('id') productId: string,
    @Param('variantId') variantId: string,
    @Body()
    body: {
      stock?: number
      price?: number
      compareAtPrice?: number | null
      isActive?: boolean
      sku?: string
      barcode?: string
      size?: string
      color?: string
      colorName?: string
      colorHex?: string
      image?: string
      stockReason?: string
      stockNote?: string
    },
  ) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true, storeId: true } })
    if (!product) throw new NotFoundException('Product not found')

    const variant = await this.prisma.productVariant.findFirst({ where: { id: variantId, productId } })
    if (!variant) throw new NotFoundException('Variant not found')

    if (body.stock !== undefined && body.stock < 0) {
      throw new BadRequestException('Stock cannot be negative')
    }
    if (body.price !== undefined && body.price < 0) {
      throw new BadRequestException('Price cannot be negative')
    }

    const barcode = body.barcode !== undefined ? body.barcode.trim() : undefined
    if (barcode) {
      const barcodeClash = await this.prisma.productVariant.findFirst({
        where: { barcode, NOT: { id: variantId } },
      })
      if (barcodeClash) {
        throw new BadRequestException(`Barcode "${barcode}" is already used by another variant`)
      }
    }

    const nextSize = body.size !== undefined ? optionalSize(body.size) ?? null : variant.size
    const nextColor = body.color !== undefined ? body.color.trim() || null : variant.color
    const nextColorName =
      body.colorName !== undefined ? body.colorName.trim() || null : variant.colorName
    if (body.size !== undefined || body.color !== undefined) {
      const comboClash = await this.prisma.productVariant.findFirst({
        where: { productId, size: nextSize, color: nextColor, NOT: { id: variantId } },
      })
      if (comboClash) {
        throw new BadRequestException(
          `A variant with size "${nextSize ?? '—'}" and color "${nextColor ?? '—'}" already exists on this product`,
        )
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // The SKU follows the variant's attributes; the barcode does not. Once a
      // number is printed on a label it must keep pointing at the same variant,
      // so it is only ever replaced by an explicit operator-supplied value.
      const identity = await this.variantSku.ensureProductIdentity(tx, {
        productId,
        storeId: product.storeId,
      })
      const manualSku = this.variantSku.normalizeManual(body.sku)
      let nextSku: string | undefined
      if (manualSku) {
        await this.variantSku.assertAvailable(tx, manualSku, variantId)
        nextSku = manualSku
      } else if (body.sku !== undefined || body.size !== undefined || body.color !== undefined) {
        nextSku = await this.variantSku.uniqueGenerated(
          tx,
          this.variantSku.build(identity, {
            size: nextSize,
            color: nextColor,
            colorName: nextColorName,
          }),
          variantId,
        )
      }

      return tx.productVariant.update({
        where: { id: variantId },
        data: {
          ...(body.stock !== undefined ? { stock: body.stock } : {}),
          ...(body.price !== undefined ? { price: body.price } : {}),
          ...(body.compareAtPrice !== undefined ? { compareAtPrice: body.compareAtPrice } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          ...(nextSku !== undefined ? { sku: nextSku } : {}),
          ...(barcode ? { barcode } : {}),
          ...(body.size !== undefined ? { size: nextSize } : {}),
          ...(body.color !== undefined ? { color: nextColor } : {}),
          ...(body.colorName !== undefined ? { colorName: nextColorName } : {}),
          ...(body.colorHex !== undefined
            ? { colorHex: body.colorHex.trim() ? normalizeProductHex(body.colorHex) : null }
            : {}),
          ...(body.image !== undefined ? { image: body.image.trim() || null } : {}),
        },
      })
    })

    if (body.stock !== undefined && body.stock !== variant.stock) {
      const reason = body.stockReason?.trim() || 'Admin manual update'
      const detail = body.stockNote?.trim()
      const note = detail ? `${reason}: ${detail}` : reason
      await this.prisma.inventoryLog.create({
        data: {
          productId,
          variantId,
          action: 'ADJUSTMENT',
          quantity: body.stock - variant.stock,
          stockBefore: variant.stock,
          stockAfter: body.stock,
          note,
        },
      })
    }

    if (this.search) fireAndForget(this.search.indexProducts(product.storeId), 'search.indexProducts')
    await this.bustProductCache(product.storeId)
    return updated
  }

  @Patch(':id/variants/:variantId/archive')
  async archiveVariant(@Param('id') productId: string, @Param('variantId') variantId: string) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true, storeId: true } })
    if (!product) throw new NotFoundException('Product not found')

    const variant = await this.prisma.productVariant.findFirst({ where: { id: variantId, productId } })
    if (!variant) throw new NotFoundException('Variant not found')

    const updated = await this.prisma.productVariant.update({
      where: { id: variantId },
      data: { isActive: false },
    })

    if (this.search) fireAndForget(this.search.indexProducts(product.storeId), 'search.indexProducts')
    await this.bustProductCache(product.storeId)
    return updated
  }

  /**
   * Erase one size for good — the row that was typed in by mistake and never
   * existed in the stockroom. Refused once the size appears on an order, where
   * deleting it would rewrite what a customer was actually shipped; archiving
   * hides it from the storefront and keeps the books true. Deleting the row is
   * what frees the (product, size, colour) pair so the size can be added again.
   */
  @Delete(':id/variants/:variantId')
  async destroyVariant(
    @Param('id') productId: string,
    @Param('variantId') variantId: string,
    @Req() req: AdminRequest,
  ) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, storeId: true },
    })
    if (!product) throw new NotFoundException('Product not found')
    if (req.adminUser?.storeId && product.storeId !== req.adminUser.storeId) {
      throw new NotFoundException('Product not found')
    }

    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId },
      select: { id: true, size: true, colorName: true, color: true },
    })
    if (!variant) throw new NotFoundException('Variant not found')

    const label = [variant.size, variant.colorName ?? variant.color]
      .filter(Boolean)
      .join(' / ') || 'This size'
    // Three commitments outlive a typo: a customer order, a supplier line, and
    // stock a live checkout is holding. Each one means the size existed for
    // someone outside this form, so it is archived rather than erased.
    const [soldCount, purchasedCount, reservedCount] = await Promise.all([
      this.prisma.orderItem.count({ where: { variantId } }),
      this.prisma.purchaseOrderItem.count({ where: { variantId } }),
      this.prisma.stockReservationItem.count({
        where: { variantId, reservation: { status: 'ACTIVE' } },
      }),
    ])
    if (soldCount > 0) {
      throw new BadRequestException(
        `${label} appears on ${soldCount} order item${soldCount === 1 ? '' : 's'}. ` +
          'Archive it instead — deleting it would rewrite what those orders shipped.',
      )
    }
    if (purchasedCount > 0) {
      throw new BadRequestException(
        `${label} is on ${purchasedCount} purchase order line${purchasedCount === 1 ? '' : 's'}. ` +
          'Archive it instead, so the supplier record keeps pointing at a real size.',
      )
    }
    if (reservedCount > 0) {
      throw new BadRequestException(
        `${label} is reserved for a checkout in progress. Try again once that order settles, or archive it.`,
      )
    }

    await this.prisma.$transaction(async (tx) => {
      // Only StockReservationItem restricts the delete, and the live ones are
      // refused above — what is left here is spent or released. A cart line
      // would survive with a null variant, which is worse than dropping it;
      // InventoryLog is left alone on purpose, so the stock ledger keeps its
      // rows against the product with the variant column nulled by the FK.
      await tx.stockReservationItem.deleteMany({ where: { variantId } })
      await tx.cartItem.deleteMany({ where: { variantId } })
      await tx.productVariant.delete({ where: { id: variantId } })
    })

    if (this.search) fireAndForget(this.search.indexProducts(product.storeId), 'search.indexProducts')
    await this.bustProductCache(product.storeId)
    return { success: true, deleted: variantId }
  }

  @Delete(':id')
  async archive(@Param('id') id: string, @Req() req: AdminRequest) {
    const existing = await this.prisma.product.findUnique({ where: { id }, select: { storeId: true } })
    if (!existing) throw new NotFoundException('Product not found')
    if (req.adminUser?.storeId && existing.storeId !== req.adminUser.storeId) {
      throw new NotFoundException('Product not found')
    }

    const product = await this.prisma.product.update({
      where: { id },
      data: { isPublished: false, status: 'ARCHIVED' },
    })
    if (this.search) fireAndForget(this.search.deleteFromIndex(id), 'search.deleteFromIndex')
    await this.bustProductCache(product.storeId)
    return product
  }

  /**
   * Erase a product for good — for test rows and mistaken uploads that should
   * never have existed. Refused once the product carries order history, because
   * deleting it there would rewrite past invoices and the revenue they report.
   * Archive that product instead: it leaves the storefront but the books stay true.
   */
  @Delete(':id/permanent')
  async destroy(@Param('id') id: string, @Req() req: AdminRequest) {
    const existing = await this.prisma.product.findUnique({
      where: { id },
      select: { id: true, storeId: true, name: true },
    })
    if (!existing) throw new NotFoundException('Product not found')
    if (req.adminUser?.storeId && existing.storeId !== req.adminUser.storeId) {
      throw new NotFoundException('Product not found')
    }

    const soldCount = await this.prisma.orderItem.count({ where: { productId: id } })
    if (soldCount > 0) {
      throw new BadRequestException(
        `"${existing.name}" appears on ${soldCount} order item${soldCount === 1 ? '' : 's'}. ` +
          'Delete those orders first, or archive the product to hide it without touching the books.',
      )
    }

    await this.prisma.$transaction(async (tx) => {
      // Variants, images, versions, collection links and wishlist entries all
      // cascade. Everything below holds the product — or one of its variants —
      // by a restricting FK, so it has to go first or Postgres refuses.
      await tx.stockReservationItem.deleteMany({
        where: { variant: { productId: id } },
      })
      // Matched on the variant as well as the product: these rows carry both
      // keys, and a row whose two keys disagree would otherwise survive the
      // product sweep and then block the variant cascade.
      await tx.cartItem.deleteMany({
        where: { OR: [{ productId: id }, { variant: { productId: id } }] },
      })
      await tx.inventoryLog.deleteMany({
        where: { OR: [{ productId: id }, { variant: { productId: id } }] },
      })
      await tx.review.deleteMany({ where: { productId: id } })
      await tx.aIJob.deleteMany({ where: { productId: id } })
      await tx.product.delete({ where: { id } })
      // The ledger row stays — that is what stops this Product Code from being
      // handed to a different product later — but it no longer points anywhere.
      await tx.$executeRaw`
        UPDATE "IssuedProductCode" SET "productId" = NULL WHERE "productId" = ${id}
      `
    })

    if (this.search) fireAndForget(this.search.deleteFromIndex(id), 'search.deleteFromIndex')
    await this.bustProductCache(existing.storeId)
    return { success: true, deleted: id }
  }

  @Post(':id/generate-skus')
  async generateSKUs(@Param('id') id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      select: { storeId: true },
    })
    if (!product) throw new NotFoundException('Product not found')

    const settings = await this.prisma.siteSettings.findUnique({
      where: { storeId: product.storeId },
      select: { storefrontConfig: true },
    })
    const config = mergeStorefrontConfig(settings?.storefrontConfig)
    if (config.catalog?.autoGenerateSku === false) {
      throw new BadRequestException(
        'SKU auto-generation is off. Enter SKUs manually in product edit or SKU manager.',
      )
    }

    const updated = await this.productAdvanced.ensureVariantSKUs(id)
    return { updated }
  }

  @Get(':id/qr')
  async generateQR(@Param('id') id: string, @Query('siteUrl') siteUrl: string, @Req() req: AdminRequest) {
    await this.assertOwnedProduct(id, req)
    const qr = await this.productAdvanced.generateProductQR(id, resolveCustomerFacingSiteUrl(siteUrl))
    return { qr }
  }

  @Get(':id/barcode')
  async generateBarcode(
    @Param('id') id: string,
    @Query('format') format: string | undefined,
    @Req() req: AdminRequest,
  ) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      select: { sku: true, barcode: true, storeId: true },
    })
    if (!product) throw new NotFoundException('Product not found')
    if (req.adminUser?.storeId && product.storeId !== req.adminUser.storeId) {
      throw new NotFoundException('Product not found')
    }

    const code = product.barcode?.trim() ?? product.sku?.trim()
    if (!code) {
      throw new BadRequestException(
        'Product has no barcode or SKU to encode — add a variant first, then print stickers',
      )
    }

    const fmt = (format ?? 'CODE128').toUpperCase()
    if (fmt !== 'CODE128' && fmt !== 'EAN13' && fmt !== 'EAN8') {
      throw new BadRequestException('Invalid barcode format — use CODE128, EAN13, or EAN8')
    }

    const barcode = await this.productAdvanced.generateBarcode(
      code,
      fmt as 'CODE128' | 'EAN13' | 'EAN8',
    )
    return { barcode }
  }

  @Get(':id/inventory')
  async inventoryLog(
    @Param('id') id: string,
    @Query('variantId') variantId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AdminRequest,
  ) {
    await this.assertOwnedProduct(id, req)
    const take = Math.min(Math.max(Number(limit) || 20, 1), 100)
    const items = await this.prisma.inventoryLog.findMany({
      where: {
        productId: id,
        ...(variantId?.trim() ? { variantId: variantId.trim() } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        variant: { select: { id: true, size: true, color: true, colorName: true } },
      },
    })
    return {
      items: items.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        action: row.action,
        quantity: row.quantity,
        stockBefore: row.stockBefore,
        stockAfter: row.stockAfter,
        note: row.note,
        variantId: row.variantId,
        size: row.variant?.size ?? null,
        color: row.variant?.colorName ?? row.variant?.color ?? null,
      })),
    }
  }

  @Get(':id/versions')
  async getVersions(@Param('id') id: string, @Req() req: AdminRequest) {
    await this.assertOwnedProduct(id, req)
    return this.productAdvanced.getProductVersionHistory(id)
  }

  @Post(':id/versions/:versionId/restore')
  async restoreVersion(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Body('restoredBy') restoredBy: string,
    @Req() req: AdminRequest,
  ) {
    await this.assertOwnedProduct(id, req)
    const { storeId } = await this.productAdvanced.restoreProductVersion(
      id,
      versionId,
      restoredBy ?? 'admin',
    )
    if (this.search) fireAndForget(this.search.indexProducts(storeId), 'search.indexProducts')
    await this.bustProductCache(storeId)
    return { success: true }
  }

  // ── Tags ────────────────────────────────────────────────────

  @Patch(':id/tags')
  async updateTags(@Param('id') id: string, @Body('tags') tags: string[], @Req() req: AdminRequest) {
    await this.assertOwnedProduct(id, req)
    const product = await this.prisma.product.update({
      where: { id },
      data: { tags: tags ?? [] },
      select: { id: true, tags: true, storeId: true },
    })
    if (this.search) fireAndForget(this.search.indexProducts(product.storeId), 'search.indexProducts')
    await this.bustProductCache(product.storeId)
    return product
  }

  // ── Images ──────────────────────────────────────────────────

  @Post(':id/images')
  async addImage(
    @Param('id') id: string,
    @Body() body: { url: string; altText?: string; isDefault?: boolean },
  ) {
    const owner = await this.prisma.product.findUnique({ where: { id }, select: { storeId: true } })
    if (!owner) throw new NotFoundException('Product not found')

    const mediaType = body.altText === MEDIA_VIDEO_ALT ? 'video' : 'image'
    if (mediaType === 'image') {
      const imageCount = await this.prisma.productImage.count({
        where: { productId: id, NOT: { altText: MEDIA_VIDEO_ALT } },
      })
      if (imageCount >= MAX_PRODUCT_IMAGES) {
        throw new BadRequestException(`Maximum ${MAX_PRODUCT_IMAGES} product images allowed`)
      }
    }
    if (body.isDefault) {
      await this.prisma.productImage.updateMany({ where: { productId: id }, data: { isDefault: false } })
    }
    const count = await this.prisma.productImage.count({ where: { productId: id } })
    const created = await this.prisma.productImage.create({
      data: {
        productId: id,
        url: toStoredMediaUrl(body.url) || body.url.trim(),
        altText: body.altText ?? (mediaType === 'video' ? MEDIA_VIDEO_ALT : MEDIA_IMAGE_ALT),
        isDefault: body.isDefault ?? count === 0,
        position: mediaType === 'video' ? -1 : count,
      },
    })
    await this.bustProductCache(owner.storeId)
    return created
  }

  @Patch(':id/images/:imageId')
  async updateImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Body() body: { altText?: string; position?: number; isDefault?: boolean },
  ) {
    if (body.isDefault) {
      await this.prisma.productImage.updateMany({ where: { productId: id }, data: { isDefault: false } })
    }
    return this.prisma.productImage.update({ where: { id: imageId, productId: id }, data: body })
  }

  @Delete(':id/images/:imageId')
  async removeImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Req() req: AdminRequest,
  ) {
    await this.assertOwnedProduct(id, req)
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId: id },
      select: { id: true, url: true, product: { select: { storeId: true } } },
    })
    if (!image) throw new NotFoundException('Product image not found')

    await this.prisma.productImage.delete({ where: { id: imageId, productId: id } })
    await this.bustProductCache(image.product.storeId)

    let fileDeleted = false
    let warning: string | undefined
    if (this.media) {
      const cleanup = await this.media.deleteUploadIfUnreferenced(image.product.storeId, image.url)
      fileDeleted = cleanup.fileDeleted
      warning = cleanup.warning
    }

    return { deleted: true, fileDeleted, ...(warning ? { warning } : {}) }
  }

  // ── Bulk operations ─────────────────────────────────────────

  @Post('bulk/stock')
  async bulkUpdateStock(@Body() body: { updates: { variantId: string; stock: number }[] }) {
    const results = await Promise.allSettled(
      body.updates.map(async ({ variantId, stock }) => {
        const variant = await this.prisma.productVariant.findUnique({ where: { id: variantId } })
        if (!variant) throw new Error(`Variant ${variantId} not found`)
        await this.prisma.productVariant.update({ where: { id: variantId }, data: { stock } })
        await this.prisma.inventoryLog.create({
          data: {
            productId: variant.productId,
            variantId,
            action: 'ADJUSTMENT',
            quantity: stock - variant.stock,
            stockBefore: variant.stock,
            stockAfter: stock,
            note: 'Bulk stock update',
          },
        })
      }),
    )
    const updated = results.filter((r) => r.status === 'fulfilled').length
    return { updated, failed: body.updates.length - updated }
  }

  @Post('zero-stock-by-code')
  async zeroStockByCode(
    @Query('storeId') storeId: string,
    @Body() body: { code: string; reason?: string },
  ) {
    const raw = body?.code?.trim()
    if (!raw) throw new BadRequestException('Product code or barcode is required')
    const sid = await resolveStoreId(this.prisma, storeId)
    const product = await this.prisma.product.findFirst({
      where: {
        storeId: sid,
        OR: [
          { productCode: raw },
          { sku: { equals: raw, mode: 'insensitive' } },
          { barcode: raw },
          { variants: { some: { OR: [{ sku: raw }, { barcode: raw }] } } },
        ],
      },
      include: {
        variants: {
          select: { id: true, stock: true },
        },
      },
    })

    if (!product) throw new NotFoundException(`No product found with code "${raw}"`)

    const reason = body?.reason?.trim() || 'Physical shop stock out (code lookup zero stock)'
    const inStockVariants = product.variants.filter((v) => (v.stock ?? 0) > 0)

    if (inStockVariants.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        for (const variant of inStockVariants) {
          await tx.productVariant.update({
            where: { id: variant.id },
            data: { stock: 0 },
          })
          await tx.inventoryLog.create({
            data: {
              productId: product.id,
              variantId: variant.id,
              action: 'ADJUSTMENT',
              quantity: -variant.stock,
              stockBefore: variant.stock,
              stockAfter: 0,
              note: reason,
            },
          })
        }
      })
    }

    if (this.search) fireAndForget(this.search.indexProducts(sid), 'search.indexProducts')
    await this.bustProductCache(sid)

    return {
      ok: true,
      productId: product.id,
      productName: product.name,
      productCode: product.productCode,
      variantsZeroed: inStockVariants.length,
      totalVariants: product.variants.length,
    }
  }

  @Post(':id/zero-stock')
  async zeroProductStock(
    @Query('storeId') storeId: string,
    @Param('id') id: string,
    @Body() body?: { reason?: string },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const product = await this.prisma.product.findFirst({
      where: {
        storeId: sid,
        OR: [{ id }, { productCode: id }],
      },
      include: {
        variants: {
          select: { id: true, stock: true },
        },
      },
    })

    if (!product) throw new NotFoundException('Product not found')

    const reason = body?.reason?.trim() || 'Physical shop stock out (1-click zero stock)'
    const inStockVariants = product.variants.filter((v) => (v.stock ?? 0) > 0)

    if (inStockVariants.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        for (const variant of inStockVariants) {
          await tx.productVariant.update({
            where: { id: variant.id },
            data: { stock: 0 },
          })
          await tx.inventoryLog.create({
            data: {
              productId: product.id,
              variantId: variant.id,
              action: 'ADJUSTMENT',
              quantity: -variant.stock,
              stockBefore: variant.stock,
              stockAfter: 0,
              note: reason,
            },
          })
        }
      })
    }

    if (this.search) fireAndForget(this.search.indexProducts(sid), 'search.indexProducts')
    await this.bustProductCache(sid)

    return {
      ok: true,
      productId: product.id,
      productName: product.name,
      productCode: product.productCode,
      variantsZeroed: inStockVariants.length,
      totalVariants: product.variants.length,
    }
  }

  @Post('bulk/publish')
  async bulkPublish(
    @Query('storeId') storeId: string,
    @Body() body: { ids: string[]; isPublished: boolean },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const ids = Array.isArray(body?.ids)
      ? body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
    if (!ids.length || typeof body?.isPublished !== 'boolean') {
      throw new BadRequestException('ids and isPublished are required')
    }
    // Same meaning as the product page's Status card: Show = Active (live now),
    // Hide = Draft (kept with all its data, just off the shop). Draft also stops
    // a pending schedule and drops the product from status-keyed surfaces such
    // as the funnel drop. Archived products are left archived.
    const where: Prisma.ProductWhereInput = {
      id: { in: ids },
      storeId: sid,
      status: { not: 'ARCHIVED' },
    }
    const count = body.isPublished
      ? (
          await this.prisma.$transaction([
            this.prisma.product.updateMany({
              where,
              data: { isPublished: true, isHidden: false, status: 'PUBLISHED' },
            }),
            // "Show" means live now — a future publish date would keep it off.
            this.prisma.product.updateMany({
              where: { ...where, publishAt: { gt: new Date() } },
              data: { publishAt: null },
            }),
          ])
        )[0].count
      : (
          await this.prisma.product.updateMany({
            where,
            data: { isPublished: false, status: 'DRAFT' },
          })
        ).count
    if (this.search) fireAndForget(this.search.indexProducts(sid), 'search.indexProducts')
    await this.bustProductCache(sid)
    return { updated: count }
  }

  @Post('bulk/price')
  async bulkUpdatePrice(
    @Query('storeId') storeId: string,
    @Body()
    body: {
      updates: {
        variantId?: string
        sku?: string
        productId?: string
        price: number
        compareAtPrice?: number | null
      }[]
    },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const results: { key: string; ok: boolean; error?: string }[] = []

    for (const row of body.updates ?? []) {
      const key = row.sku ?? row.variantId ?? row.productId ?? 'unknown'
      try {
        if (row.price < 0) throw new Error('Price cannot be negative')

        let variant = row.variantId
          ? await this.prisma.productVariant.findFirst({
              where: { id: row.variantId, product: { storeId: sid } },
              include: { product: { select: { id: true } } },
            })
          : null

        if (!variant && row.sku) {
          variant = await this.prisma.productVariant.findFirst({
            where: { sku: row.sku.trim(), product: { storeId: sid } },
            include: { product: { select: { id: true } } },
          })
        }

        if (!variant && row.productId) {
          variant = await this.prisma.productVariant.findFirst({
            where: { productId: row.productId, product: { storeId: sid } },
            orderBy: { createdAt: 'asc' },
            include: { product: { select: { id: true } } },
          })
        }

        if (!variant) throw new Error(`SKU or variant not found: ${key}`)

        await this.prisma.productVariant.update({
          where: { id: variant.id },
          data: {
            price: row.price,
            ...(row.compareAtPrice !== undefined ? { compareAtPrice: row.compareAtPrice } : {}),
          },
        })

        const defaultVariant = await this.prisma.productVariant.findFirst({
          where: { productId: variant.product.id },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        })
        if (defaultVariant?.id === variant.id) {
          await this.prisma.product.update({
            where: { id: variant.product.id },
            data: {
              basePrice: row.price,
              ...(row.compareAtPrice !== undefined ? { compareAtPrice: row.compareAtPrice } : {}),
            },
          })
        }

        results.push({ key, ok: true })
      } catch (err) {
        results.push({
          key,
          ok: false,
          error: err instanceof Error ? err.message : 'Update failed',
        })
      }
    }

    if (this.search) fireAndForget(this.search.indexProducts(sid), 'search.indexProducts')
    await this.bustProductCache(sid)
    const updated = results.filter((r) => r.ok).length
    return { updated, failed: results.length - updated, results }
  }

  @Post('bulk/catalog')
  async bulkCatalogUpsert(
    @Query('storeId') storeId: string,
    @Body() body: { rows?: CatalogBulkRowInput[] },
  ) {
    const sid = await resolveStoreId(this.prisma, storeId)
    const rows = body.rows ?? []
    if (rows.length === 0) {
      throw new BadRequestException('rows required')
    }
    if (rows.length > CATALOG_BULK_MAX_ROWS) {
      throw new BadRequestException(
        `At most ${CATALOG_BULK_MAX_ROWS} rows per request — split the file and retry.`,
      )
    }

    const results = await upsertCatalogRowsBatch(this.prisma, sid, rows)
    let created = 0
    let updated = 0
    for (const result of results) {
      if (result.ok && result.action === 'created') created += 1
      if (result.ok && result.action === 'updated') updated += 1
    }

    const touchedProductIds = [
      ...new Set(results.filter((r) => r.ok && r.productId).map((r) => r.productId!)),
    ]
    for (const productId of touchedProductIds) {
      await this.productAdvanced.ensureVariantSKUs(productId)
    }

    if (this.search) fireAndForget(this.search.indexProducts(sid), 'search.indexProducts')
    await this.bustProductCache(sid)
    const failed = results.filter((r) => !r.ok).length
    return { created, updated, failed, results }
  }
}
