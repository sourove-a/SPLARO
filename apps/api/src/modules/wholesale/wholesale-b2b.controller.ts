import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UnauthorizedException,
} from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { Public } from '../../common/auth/public.decorator'
import { PrismaService } from '../../common/prisma.service'
import { resolveStoreId } from '../../common/store.util'
import { StorefrontAuthService } from '../storefront/storefront-auth.service'
import {
  WholesaleB2bService,
  type CatalogInput,
  type CatalogItemInput,
  type CompanyInput,
  type DraftInput,
  type DraftLineInput,
  type LocationInput,
} from './wholesale-b2b.service'

function sessionToken(authorization?: string, sessionHeader?: string): string | undefined {
  return sessionHeader?.trim() || authorization?.replace(/^Bearer\s+/i, '').trim() || undefined
}

/**
 * Shopify-style B2B: companies, locations, contacts, catalogs (price lists,
 * volume pricing, quantity rules), payment terms, draft orders and the
 * signed-in buyer's wholesale view. Access requests stay on WholesaleController.
 */
@ApiTags('wholesale')
@Controller()
export class WholesaleB2bController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly b2b: WholesaleB2bService,
    private readonly storefrontAuth: StorefrontAuthService,
  ) {}

  private sid(storeId?: string) {
    return resolveStoreId(this.prisma, storeId)
  }

  @Get('admin/wholesale/overview')
  async overview(@Query('storeId') storeId: string) {
    return this.b2b.overview(await this.sid(storeId))
  }

  // ── Companies ───────────────────────────────────────────────────────────

  @Get('admin/wholesale/companies')
  async companies(
    @Query('storeId') storeId: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    return this.b2b.listCompanies(await this.sid(storeId), {
      ...(search ? { search } : {}),
      ...(status ? { status } : {}),
    })
  }

  @Post('admin/wholesale/companies')
  async createCompany(@Query('storeId') storeId: string, @Body() body: CompanyInput) {
    return this.b2b.createCompany(await this.sid(storeId), body ?? {})
  }

  @Get('admin/wholesale/companies/:id')
  async company(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.getCompany(await this.sid(storeId), id)
  }

  @Patch('admin/wholesale/companies/:id')
  async updateCompany(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: CompanyInput,
  ) {
    return this.b2b.updateCompany(await this.sid(storeId), id, body ?? {})
  }

  @Delete('admin/wholesale/companies/:id')
  async deleteCompany(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.deleteCompany(await this.sid(storeId), id)
  }

  @Post('admin/wholesale/companies/:id/locations')
  async createLocation(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: LocationInput,
  ) {
    return this.b2b.createLocation(await this.sid(storeId), id, body ?? {})
  }

  @Get('admin/wholesale/locations')
  async locations(@Query('storeId') storeId: string) {
    return this.b2b.listLocations(await this.sid(storeId))
  }

  @Patch('admin/wholesale/locations/:id')
  async updateLocation(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: LocationInput,
  ) {
    return this.b2b.updateLocation(await this.sid(storeId), id, body ?? {})
  }

  @Delete('admin/wholesale/locations/:id')
  async deleteLocation(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.deleteLocation(await this.sid(storeId), id)
  }

  @Get('admin/wholesale/customer-search')
  async customerSearch(@Query('storeId') storeId: string, @Query('q') q?: string) {
    return this.b2b.searchCustomers(await this.sid(storeId), q ?? '')
  }

  @Post('admin/wholesale/companies/:id/contacts')
  async addContact(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: { customerId?: string; role?: string; locationId?: string | null; isMain?: boolean },
  ) {
    return this.b2b.addContact(await this.sid(storeId), id, body ?? {})
  }

  @Patch('admin/wholesale/contacts/:id')
  async updateContact(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: { role?: string; locationId?: string | null; isMain?: boolean },
  ) {
    return this.b2b.updateContact(await this.sid(storeId), id, body ?? {})
  }

  @Delete('admin/wholesale/contacts/:id')
  async removeContact(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.removeContact(await this.sid(storeId), id)
  }

  // ── Catalogs ────────────────────────────────────────────────────────────

  @Get('admin/wholesale/catalogs')
  async catalogs(@Query('storeId') storeId: string) {
    return this.b2b.listCatalogs(await this.sid(storeId))
  }

  @Post('admin/wholesale/catalogs')
  async createCatalog(@Query('storeId') storeId: string, @Body() body: CatalogInput) {
    return this.b2b.createCatalog(await this.sid(storeId), body ?? {})
  }

  @Get('admin/wholesale/catalogs/:id')
  async catalog(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.getCatalog(await this.sid(storeId), id)
  }

  @Patch('admin/wholesale/catalogs/:id')
  async updateCatalog(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: CatalogInput,
  ) {
    return this.b2b.updateCatalog(await this.sid(storeId), id, body ?? {})
  }

  @Delete('admin/wholesale/catalogs/:id')
  async deleteCatalog(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.deleteCatalog(await this.sid(storeId), id)
  }

  @Put('admin/wholesale/catalogs/:id/items')
  async upsertItem(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: CatalogItemInput,
  ) {
    return this.b2b.upsertCatalogItem(await this.sid(storeId), id, body ?? {})
  }

  @Delete('admin/wholesale/catalog-items/:id')
  async removeItem(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.removeCatalogItem(await this.sid(storeId), id)
  }

  @Get('admin/wholesale/product-search')
  async productSearch(@Query('storeId') storeId: string, @Query('q') q?: string) {
    return this.b2b.searchProducts(await this.sid(storeId), q ?? '')
  }

  // ── Draft orders + orders ───────────────────────────────────────────────

  @Post('admin/wholesale/price-preview')
  async preview(
    @Query('storeId') storeId: string,
    @Body() body: { locationId?: string | null; lines?: DraftLineInput[] },
  ) {
    return this.b2b.preview(await this.sid(storeId), body ?? {})
  }

  @Get('admin/wholesale/draft-orders')
  async drafts(
    @Query('storeId') storeId: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.b2b.listDrafts(await this.sid(storeId), {
      ...(status ? { status } : {}),
      ...(search ? { search } : {}),
    })
  }

  @Post('admin/wholesale/draft-orders')
  async createDraft(@Query('storeId') storeId: string, @Body() body: DraftInput) {
    return this.b2b.createDraft(await this.sid(storeId), body ?? {}, 'ADMIN')
  }

  @Get('admin/wholesale/draft-orders/:id')
  async draft(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.getDraft(await this.sid(storeId), id)
  }

  @Patch('admin/wholesale/draft-orders/:id')
  async updateDraft(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: DraftInput,
  ) {
    return this.b2b.updateDraft(await this.sid(storeId), id, body ?? {})
  }

  @Delete('admin/wholesale/draft-orders/:id')
  async deleteDraft(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.deleteDraft(await this.sid(storeId), id)
  }

  @Post('admin/wholesale/draft-orders/:id/complete')
  async completeDraft(@Param('id') id: string, @Query('storeId') storeId: string) {
    return this.b2b.completeDraft(await this.sid(storeId), id)
  }

  @Get('admin/wholesale/orders')
  async orders(
    @Query('storeId') storeId: string,
    @Query('filter') filter?: string,
    @Query('search') search?: string,
  ) {
    return this.b2b.listOrders(await this.sid(storeId), {
      ...(filter ? { filter } : {}),
      ...(search ? { search } : {}),
    })
  }

  @Post('admin/wholesale-inquiries/:id/approve')
  async approve(
    @Param('id') id: string,
    @Query('storeId') storeId: string,
    @Body() body: { paymentTerms?: string },
  ) {
    return this.b2b.approveInquiry(await this.sid(storeId), id, body ?? {})
  }

  // ── Signed-in buyer (storefront) ────────────────────────────────────────

  private async buyer(storeId: string, authorization?: string, sessionHeader?: string) {
    const token = sessionToken(authorization, sessionHeader)
    if (!token) throw new UnauthorizedException('Not signed in')
    const user = await this.storefrontAuth.validateSession(token)
    if (!user) throw new UnauthorizedException('Session expired')
    const sid = await this.sid(storeId)
    const customerId = await this.storefrontAuth.ensureCustomerId(user, sid)
    return { sid, customerId }
  }

  @Public()
  @Get('storefront/wholesale/account')
  async buyerAccount(
    @Query('storeId') storeId: string,
    @Query('locationId') locationId?: string,
    @Query('search') search?: string,
    @Headers('authorization') authorization?: string,
    @Headers('x-splaro-session') sessionHeader?: string,
  ) {
    const { sid, customerId } = await this.buyer(storeId, authorization, sessionHeader)
    return this.b2b.buyerAccount(sid, customerId, {
      ...(locationId ? { locationId } : {}),
      ...(search ? { search } : {}),
    })
  }

  @Public()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('storefront/wholesale/draft-orders')
  async buyerSubmit(
    @Query('storeId') storeId: string,
    @Body() body: { locationId?: string; lines?: DraftLineInput[]; poNumber?: string; note?: string },
    @Headers('authorization') authorization?: string,
    @Headers('x-splaro-session') sessionHeader?: string,
  ) {
    const { sid, customerId } = await this.buyer(storeId, authorization, sessionHeader)
    const draft = await this.b2b.buyerSubmitDraft(sid, customerId, body ?? {})
    return { ok: true as const, code: draft.code, total: Number(draft.total) }
  }
}
