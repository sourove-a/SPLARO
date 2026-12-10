import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import type {
  Prisma,
  WholesaleCatalogStatus,
  WholesaleCompanyStatus,
  WholesaleContactRole,
  WholesaleDraftStatus,
  WholesalePaymentTerms,
} from '@prisma/client'
import { formatCleanAddress, toStoredMediaUrl } from '@splaro/config'
import { normalizeBdPhone } from '../../common/bd-phone.util'
import { isDhakaDistrict } from '../../common/delivery-charge.util'
import { fireAndForget } from '../../common/fire-and-forget'
import { generateOrderCode } from '../../common/order-code.util'
import { generatePaymentCode } from '../../common/payment-code.util'
import { PrismaService } from '../../common/prisma.service'
import { OrderEventsService } from '../orders/order-events.service'
import { StockReservationService } from '../payments/stock-reservation.service'
import {
  DEFAULT_RULE,
  clampPercent,
  isPaymentTerms,
  normalizePriceBreaks,
  normalizeQuantityRule,
  paymentDueDate,
  quantityError,
  resolveWholesalePrice,
  type CatalogRule,
  type PriceBreak,
  type QuantityRule,
} from './b2b-pricing'

// ── Inputs ────────────────────────────────────────────────────────────────

export interface LocationInput {
  name?: string
  phone?: string | null
  recipient?: string | null
  addressLine?: string | null
  city?: string | null
  district?: string | null
  division?: string | null
  postalCode?: string | null
  country?: string | null
  taxId?: string | null
  taxExempt?: boolean
  paymentTerms?: string | null
  depositPercent?: number | null
  catalogIds?: string[]
}

export interface CompanyInput {
  name?: string
  externalId?: string | null
  note?: string | null
  status?: string
  paymentTerms?: string
  depositPercent?: number
  location?: LocationInput
}

export interface CatalogInput {
  title?: string
  status?: string
  adjustmentPercent?: number
  allProducts?: boolean
  locationIds?: string[]
}

export interface CatalogItemInput {
  productId?: string
  variantId?: string | null
  fixedPrice?: number | null
  minQty?: number | string | null
  maxQty?: number | string | null
  increment?: number | string | null
  priceBreaks?: unknown
}

export interface DraftLineInput {
  variantId?: string
  quantity?: number
  /** Admin-only custom unit price (Shopify draft orders allow it). */
  unitPrice?: number | null
}

export interface DraftInput {
  companyId?: string
  locationId?: string | null
  contactCustomerId?: string | null
  lines?: DraftLineInput[]
  shipping?: number
  poNumber?: string | null
  note?: string | null
  paymentTerms?: string | null
  depositPercent?: number | null
  status?: string
}

/** One priced line as stored on a draft. */
export interface DraftLine {
  productId: string
  variantId: string
  name: string
  variantName: string | null
  sku: string | null
  image: string | null
  quantity: number
  unitPrice: number
  retailPrice: number
  catalogTitle: string | null
  customPrice: boolean
}

export interface PricedLine extends DraftLine {
  error: string | null
  rule: QuantityRule
  priceBreaks: PriceBreak[]
  available: number
}

const COMPANY_STATUSES: WholesaleCompanyStatus[] = ['ACTIVE', 'PAUSED']
const CATALOG_STATUSES: WholesaleCatalogStatus[] = ['ACTIVE', 'DRAFT', 'ARCHIVED']
const CONTACT_ROLES: WholesaleContactRole[] = ['ADMIN', 'ORDERING']
const DRAFT_STATUSES: WholesaleDraftStatus[] = ['REQUESTED', 'OPEN', 'COMPLETED', 'CANCELLED']
const MAX_LINES = 80
const DRAFT_SEQUENCE_KEY = 'wholesale-draft'

function text(value: unknown, max = 200): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

function wholeNumber(value: unknown, min: number, max: number): number | null {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n < min || n > max) return null
  return n
}

function money(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

function variantLabel(variant: {
  size: string | null
  colorName: string | null
  color: string | null
}): string | null {
  const parts = [variant.colorName || variant.color, variant.size].filter(Boolean)
  return parts.length ? parts.join(' / ') : null
}

function retailOf(variant: { price: Prisma.Decimal }, product: { basePrice: Prisma.Decimal }) {
  const price = Number(variant.price)
  return price > 0 ? price : Number(product.basePrice)
}

export function parseDraftLines(raw: unknown): DraftLine[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (line): line is DraftLine =>
      Boolean(line) &&
      typeof line === 'object' &&
      typeof (line as DraftLine).variantId === 'string' &&
      typeof (line as DraftLine).productId === 'string',
  )
}

function locationAddressMissing(location: {
  phone: string | null
  addressLine: string | null
  district: string | null
}): string | null {
  if (!location.phone?.trim()) return 'phone number'
  if (!location.addressLine?.trim()) return 'street address'
  if (!location.district?.trim()) return 'district'
  return null
}

@Injectable()
export class WholesaleB2bService {
  private readonly logger = new Logger(WholesaleB2bService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: StockReservationService,
    @Optional() private readonly orderEvents?: OrderEventsService,
  ) {}

  // ── Overview ────────────────────────────────────────────────────────────

  async overview(storeId: string) {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    const now = new Date()
    const [companies, catalogs, drafts, requests, orders30, overdue] = await Promise.all([
      this.prisma.wholesaleCompany.groupBy({
        by: ['status'],
        where: { storeId },
        _count: { _all: true },
      }),
      this.prisma.wholesaleCatalog.count({ where: { storeId, status: 'ACTIVE' } }),
      this.prisma.wholesaleDraftOrder.groupBy({
        by: ['status'],
        where: { storeId, status: { in: ['REQUESTED', 'OPEN'] } },
        _count: { _all: true },
      }),
      this.prisma.wholesaleInquiry.count({ where: { storeId, status: 'NEW' } }),
      this.prisma.order.aggregate({
        where: { storeId, companyId: { not: null }, createdAt: { gte: since }, status: { not: 'CANCELLED' } },
        _count: { _all: true },
        _sum: { total: true },
      }),
      this.prisma.order.count({
        where: {
          storeId,
          companyId: { not: null },
          paymentStatus: { in: ['UNPAID', 'PENDING'] },
          paymentDueAt: { lt: now },
          status: { notIn: ['CANCELLED', 'RETURNED'] },
        },
      }),
    ])
    const companyCount = (status: WholesaleCompanyStatus) =>
      companies.find((row) => row.status === status)?._count._all ?? 0
    const draftCount = (status: WholesaleDraftStatus) =>
      drafts.find((row) => row.status === status)?._count._all ?? 0
    return {
      activeCompanies: companyCount('ACTIVE'),
      pausedCompanies: companyCount('PAUSED'),
      activeCatalogs: catalogs,
      requestedDrafts: draftCount('REQUESTED'),
      openDrafts: draftCount('OPEN'),
      newRequests: requests,
      orders30d: orders30._count._all,
      revenue30d: Number(orders30._sum.total ?? 0),
      overdueOrders: overdue,
    }
  }

  // ── Companies ───────────────────────────────────────────────────────────

  async listCompanies(storeId: string, opts: { search?: string; status?: string }) {
    const search = opts.search?.trim()
    const where: Prisma.WholesaleCompanyWhereInput = {
      storeId,
      ...(opts.status && (COMPANY_STATUSES as string[]).includes(opts.status)
        ? { status: opts.status as WholesaleCompanyStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { externalId: { contains: search, mode: 'insensitive' } },
              {
                contacts: {
                  some: {
                    customer: {
                      OR: [
                        { phone: { contains: search } },
                        { email: { contains: search, mode: 'insensitive' } },
                        { firstName: { contains: search, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
    }
    const companies = await this.prisma.wholesaleCompany.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        _count: { select: { locations: true, contacts: true } },
        contacts: {
          where: { isMain: true },
          take: 1,
          include: { customer: { select: { firstName: true, lastName: true, phone: true } } },
        },
      },
    })
    const totals = companies.length
      ? await this.prisma.order.groupBy({
          by: ['companyId'],
          where: {
            storeId,
            companyId: { in: companies.map((c) => c.id) },
            status: { not: 'CANCELLED' },
          },
          _count: { _all: true },
          _sum: { total: true },
        })
      : []
    return {
      companies: companies.map((company) => {
        const total = totals.find((row) => row.companyId === company.id)
        const main = company.contacts[0]?.customer
        return {
          id: company.id,
          name: company.name,
          externalId: company.externalId,
          status: company.status,
          paymentTerms: company.paymentTerms,
          depositPercent: company.depositPercent,
          locationCount: company._count.locations,
          contactCount: company._count.contacts,
          orderCount: total?._count._all ?? 0,
          totalSpent: Number(total?._sum.total ?? 0),
          mainContact: main
            ? { name: `${main.firstName} ${main.lastName}`.trim(), phone: main.phone }
            : null,
          createdAt: company.createdAt,
        }
      }),
    }
  }

  private async requireCompany(storeId: string, id: string) {
    const company = await this.prisma.wholesaleCompany.findFirst({ where: { id, storeId } })
    if (!company) throw new NotFoundException('Company not found')
    return company
  }

  private async requireLocation(storeId: string, id: string) {
    const location = await this.prisma.wholesaleCompanyLocation.findFirst({
      where: { id, company: { storeId } },
      include: { company: true },
    })
    if (!location) throw new NotFoundException('Location not found')
    return location
  }

  async getCompany(storeId: string, id: string) {
    const company = await this.prisma.wholesaleCompany.findFirst({
      where: { id, storeId },
      include: {
        locations: {
          orderBy: { createdAt: 'asc' },
          include: {
            catalogs: { include: { catalog: { select: { id: true, title: true, status: true } } } },
          },
        },
        contacts: {
          orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
          include: {
            customer: {
              select: { id: true, firstName: true, lastName: true, phone: true, email: true },
            },
          },
        },
        inquiries: { select: { id: true, referenceCode: true }, take: 3 },
      },
    })
    if (!company) throw new NotFoundException('Company not found')
    const [orders, drafts, totals] = await Promise.all([
      this.prisma.order.findMany({
        where: { storeId, companyId: id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          paymentStatus: true,
          total: true,
          paymentTerms: true,
          paymentDueAt: true,
          createdAt: true,
        },
      }),
      this.prisma.wholesaleDraftOrder.findMany({
        where: { storeId, companyId: id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, code: true, status: true, total: true, createdAt: true },
      }),
      this.prisma.order.aggregate({
        where: { storeId, companyId: id, status: { not: 'CANCELLED' } },
        _count: { _all: true },
        _sum: { total: true },
      }),
    ])
    return {
      ...company,
      locations: company.locations.map((location) => ({
        ...location,
        catalogs: location.catalogs.map((row) => row.catalog),
      })),
      orders,
      drafts,
      orderCount: totals._count._all,
      totalSpent: Number(totals._sum.total ?? 0),
    }
  }

  private locationData(input: LocationInput, partial: boolean) {
    const data: Prisma.WholesaleCompanyLocationUncheckedUpdateInput = {}
    if (input.name !== undefined || !partial) {
      const name = text(input.name, 120)
      if (!name && !partial) throw new BadRequestException('Location name is required')
      if (name) data.name = name
    }
    const optional = [
      'recipient',
      'addressLine',
      'city',
      'district',
      'division',
      'postalCode',
      'taxId',
    ] as const
    for (const key of optional) {
      if (input[key] !== undefined) data[key] = text(input[key], 240)
    }
    if (input.phone !== undefined) {
      const phone = text(input.phone, 30)
      data.phone = phone ? normalizeBdPhone(phone) || phone : null
    }
    if (input.country !== undefined) data.country = text(input.country, 80) ?? 'Bangladesh'
    if (input.taxExempt !== undefined) data.taxExempt = Boolean(input.taxExempt)
    if (input.paymentTerms !== undefined) {
      if (input.paymentTerms === null || input.paymentTerms === '') data.paymentTerms = null
      else if (isPaymentTerms(input.paymentTerms)) data.paymentTerms = input.paymentTerms
      else throw new BadRequestException('Unknown payment terms')
    }
    if (input.depositPercent !== undefined) {
      data.depositPercent =
        input.depositPercent === null ? null : Math.round(clampPercent(input.depositPercent))
    }
    return data
  }

  async createCompany(storeId: string, input: CompanyInput) {
    const name = text(input.name, 160)
    if (!name) throw new BadRequestException('Company name is required')
    const terms = input.paymentTerms ?? 'DUE_ON_RECEIPT'
    if (!isPaymentTerms(terms)) throw new BadRequestException('Unknown payment terms')
    const location = this.locationData(
      { ...(input.location ?? {}), name: input.location?.name || 'Main location' },
      false,
    ) as Prisma.WholesaleCompanyLocationUncheckedCreateWithoutCompanyInput
    return this.prisma.wholesaleCompany.create({
      data: {
        storeId,
        name,
        externalId: text(input.externalId, 60),
        note: text(input.note, 2000),
        paymentTerms: terms,
        depositPercent: Math.round(clampPercent(input.depositPercent ?? 0)),
        locations: { create: location },
      },
      include: { locations: true },
    })
  }

  async updateCompany(storeId: string, id: string, input: CompanyInput) {
    await this.requireCompany(storeId, id)
    const data: Prisma.WholesaleCompanyUpdateInput = {}
    if (input.name !== undefined) {
      const name = text(input.name, 160)
      if (!name) throw new BadRequestException('Company name is required')
      data.name = name
    }
    if (input.externalId !== undefined) data.externalId = text(input.externalId, 60)
    if (input.note !== undefined) data.note = text(input.note, 2000)
    if (input.status !== undefined) {
      if (!(COMPANY_STATUSES as string[]).includes(input.status)) {
        throw new BadRequestException('Unknown status')
      }
      data.status = input.status as WholesaleCompanyStatus
    }
    if (input.paymentTerms !== undefined) {
      if (!isPaymentTerms(input.paymentTerms)) throw new BadRequestException('Unknown payment terms')
      data.paymentTerms = input.paymentTerms
    }
    if (input.depositPercent !== undefined) {
      data.depositPercent = Math.round(clampPercent(input.depositPercent))
    }
    return this.prisma.wholesaleCompany.update({ where: { id }, data })
  }

  async deleteCompany(storeId: string, id: string) {
    await this.requireCompany(storeId, id)
    const orders = await this.prisma.order.count({ where: { storeId, companyId: id } })
    if (orders > 0) {
      throw new ConflictException(
        `This company has ${orders} order${orders === 1 ? '' : 's'}. Pause it instead so its history stays intact.`,
      )
    }
    await this.prisma.wholesaleCompany.delete({ where: { id } })
    return { ok: true as const }
  }

  // ── Locations ───────────────────────────────────────────────────────────

  private async setLocationCatalogs(storeId: string, locationId: string, catalogIds: string[]) {
    const unique = [...new Set(catalogIds.filter((id) => typeof id === 'string' && id))]
    const valid = unique.length
      ? await this.prisma.wholesaleCatalog.findMany({
          where: { storeId, id: { in: unique } },
          select: { id: true },
        })
      : []
    if (valid.length !== unique.length) throw new BadRequestException('Unknown catalog')
    await this.prisma.$transaction([
      this.prisma.wholesaleCatalogLocation.deleteMany({ where: { locationId } }),
      ...(valid.length
        ? [
            this.prisma.wholesaleCatalogLocation.createMany({
              data: valid.map((row) => ({ catalogId: row.id, locationId })),
            }),
          ]
        : []),
    ])
  }

  async createLocation(storeId: string, companyId: string, input: LocationInput) {
    await this.requireCompany(storeId, companyId)
    const data = this.locationData(input, false)
    const location = await this.prisma.wholesaleCompanyLocation.create({
      data: { ...(data as Prisma.WholesaleCompanyLocationUncheckedCreateWithoutCompanyInput), companyId },
    })
    if (input.catalogIds) await this.setLocationCatalogs(storeId, location.id, input.catalogIds)
    return location
  }

  async updateLocation(storeId: string, id: string, input: LocationInput) {
    await this.requireLocation(storeId, id)
    const location = await this.prisma.wholesaleCompanyLocation.update({
      where: { id },
      data: this.locationData(input, true),
    })
    if (input.catalogIds) await this.setLocationCatalogs(storeId, id, input.catalogIds)
    return location
  }

  /** Every location with its company — for assigning catalogs. */
  async listLocations(storeId: string) {
    const locations = await this.prisma.wholesaleCompanyLocation.findMany({
      where: { company: { storeId } },
      orderBy: [{ company: { name: 'asc' } }, { createdAt: 'asc' }],
      take: 500,
      select: {
        id: true,
        name: true,
        company: { select: { id: true, name: true, status: true } },
      },
    })
    return {
      locations: locations.map((loc) => ({
        id: loc.id,
        name: loc.name,
        companyId: loc.company.id,
        companyName: loc.company.name,
        companyStatus: loc.company.status,
      })),
    }
  }

  async deleteLocation(storeId: string, id: string) {
    const location = await this.requireLocation(storeId, id)
    const siblings = await this.prisma.wholesaleCompanyLocation.count({
      where: { companyId: location.companyId },
    })
    if (siblings <= 1) {
      throw new ConflictException('A company needs at least one location')
    }
    await this.prisma.wholesaleCompanyLocation.delete({ where: { id } })
    return { ok: true as const }
  }

  // ── Contacts ────────────────────────────────────────────────────────────

  async searchCustomers(storeId: string, q: string) {
    const query = q.trim()
    if (query.length < 2) return { customers: [] }
    const customers = await this.prisma.customer.findMany({
      where: {
        storeId,
        OR: [
          { phone: { contains: query } },
          { email: { contains: query, mode: 'insensitive' } },
          { firstName: { contains: query, mode: 'insensitive' } },
          { lastName: { contains: query, mode: 'insensitive' } },
        ],
      },
      take: 8,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
        wholesaleContact: { select: { company: { select: { id: true, name: true } } } },
      },
    })
    return {
      customers: customers.map((c) => ({
        id: c.id,
        name: `${c.firstName} ${c.lastName}`.trim(),
        phone: c.phone,
        email: c.email,
        company: c.wholesaleContact?.company ?? null,
      })),
    }
  }

  private async assertLocationOfCompany(companyId: string, locationId: string | null | undefined) {
    if (!locationId) return null
    const location = await this.prisma.wholesaleCompanyLocation.findFirst({
      where: { id: locationId, companyId },
      select: { id: true },
    })
    if (!location) throw new BadRequestException('Location does not belong to this company')
    return location.id
  }

  async addContact(
    storeId: string,
    companyId: string,
    input: { customerId?: string; role?: string; locationId?: string | null; isMain?: boolean },
  ) {
    await this.requireCompany(storeId, companyId)
    const customer = input.customerId
      ? await this.prisma.customer.findFirst({
          where: { id: input.customerId, storeId },
          select: { id: true, wholesaleContact: { select: { companyId: true } } },
        })
      : null
    if (!customer) throw new BadRequestException('Pick a customer to add')
    if (customer.wholesaleContact) {
      throw new ConflictException(
        customer.wholesaleContact.companyId === companyId
          ? 'This customer is already a contact here'
          : 'This customer already buys for another company',
      )
    }
    const role = input.role && (CONTACT_ROLES as string[]).includes(input.role) ? input.role : 'ORDERING'
    const locationId = await this.assertLocationOfCompany(companyId, input.locationId)
    const hasMain = await this.prisma.wholesaleCompanyContact.count({
      where: { companyId, isMain: true },
    })
    const isMain = Boolean(input.isMain) || hasMain === 0
    return this.prisma.$transaction(async (tx) => {
      if (isMain) {
        await tx.wholesaleCompanyContact.updateMany({ where: { companyId }, data: { isMain: false } })
      }
      return tx.wholesaleCompanyContact.create({
        data: {
          companyId,
          customerId: customer.id,
          role: role as WholesaleContactRole,
          locationId,
          isMain,
        },
      })
    })
  }

  async updateContact(
    storeId: string,
    id: string,
    input: { role?: string; locationId?: string | null; isMain?: boolean },
  ) {
    const contact = await this.prisma.wholesaleCompanyContact.findFirst({
      where: { id, company: { storeId } },
    })
    if (!contact) throw new NotFoundException('Contact not found')
    const data: Prisma.WholesaleCompanyContactUncheckedUpdateInput = {}
    if (input.role !== undefined) {
      if (!(CONTACT_ROLES as string[]).includes(input.role)) throw new BadRequestException('Unknown role')
      data.role = input.role as WholesaleContactRole
    }
    if (input.locationId !== undefined) {
      data.locationId = await this.assertLocationOfCompany(contact.companyId, input.locationId)
    }
    return this.prisma.$transaction(async (tx) => {
      if (input.isMain === true) {
        await tx.wholesaleCompanyContact.updateMany({
          where: { companyId: contact.companyId },
          data: { isMain: false },
        })
        data.isMain = true
      }
      return tx.wholesaleCompanyContact.update({ where: { id }, data })
    })
  }

  async removeContact(storeId: string, id: string) {
    const contact = await this.prisma.wholesaleCompanyContact.findFirst({
      where: { id, company: { storeId } },
    })
    if (!contact) throw new NotFoundException('Contact not found')
    await this.prisma.wholesaleCompanyContact.delete({ where: { id } })
    return { ok: true as const }
  }

  // ── Catalogs ────────────────────────────────────────────────────────────

  async listCatalogs(storeId: string) {
    const catalogs = await this.prisma.wholesaleCatalog.findMany({
      where: { storeId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        _count: { select: { items: true } },
        locations: {
          include: {
            location: { select: { id: true, name: true, company: { select: { id: true, name: true } } } },
          },
        },
      },
    })
    return {
      catalogs: catalogs.map((catalog) => ({
        id: catalog.id,
        title: catalog.title,
        status: catalog.status,
        adjustmentPercent: Number(catalog.adjustmentPercent),
        allProducts: catalog.allProducts,
        itemCount: catalog._count.items,
        locations: catalog.locations.map((row) => ({
          id: row.location.id,
          name: row.location.name,
          companyId: row.location.company.id,
          companyName: row.location.company.name,
        })),
        updatedAt: catalog.updatedAt,
      })),
    }
  }

  private async requireCatalog(storeId: string, id: string) {
    const catalog = await this.prisma.wholesaleCatalog.findFirst({ where: { id, storeId } })
    if (!catalog) throw new NotFoundException('Catalog not found')
    return catalog
  }

  async getCatalog(storeId: string, id: string) {
    await this.requireCatalog(storeId, id)
    const catalog = await this.prisma.wholesaleCatalog.findUniqueOrThrow({
      where: { id },
      include: {
        items: {
          orderBy: { createdAt: 'asc' },
          include: {
            product: {
              select: {
                id: true,
                name: true,
                basePrice: true,
                images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } },
                variants: {
                  select: { id: true, size: true, color: true, colorName: true, price: true, sku: true },
                },
              },
            },
          },
        },
        locations: {
          include: {
            location: { select: { id: true, name: true, company: { select: { id: true, name: true } } } },
          },
        },
      },
    })
    return {
      id: catalog.id,
      title: catalog.title,
      status: catalog.status,
      adjustmentPercent: Number(catalog.adjustmentPercent),
      allProducts: catalog.allProducts,
      locations: catalog.locations.map((row) => ({
        id: row.location.id,
        name: row.location.name,
        companyId: row.location.company.id,
        companyName: row.location.company.name,
      })),
      items: catalog.items.map((item) => {
        const variant = item.variantId
          ? item.product.variants.find((v) => v.id === item.variantId) ?? null
          : null
        const retail = variant
          ? retailOf(variant, item.product)
          : Number(item.product.basePrice)
        return {
          id: item.id,
          productId: item.productId,
          variantId: item.variantId,
          productName: item.product.name,
          variantName: variant ? variantLabel(variant) : null,
          image: item.product.images[0]?.url ?? null,
          retailPrice: retail,
          fixedPrice: item.fixedPrice == null ? null : Number(item.fixedPrice),
          minQty: item.minQty,
          maxQty: item.maxQty,
          increment: item.increment,
          priceBreaks: normalizePriceBreaks(item.priceBreaks),
        }
      }),
    }
  }

  private async assertLocationIds(storeId: string, ids: string[]) {
    const unique = [...new Set(ids.filter((id) => typeof id === 'string' && id))]
    if (!unique.length) return unique
    const found = await this.prisma.wholesaleCompanyLocation.count({
      where: { id: { in: unique }, company: { storeId } },
    })
    if (found !== unique.length) throw new BadRequestException('Unknown location')
    return unique
  }

  async createCatalog(storeId: string, input: CatalogInput) {
    const title = text(input.title, 120)
    if (!title) throw new BadRequestException('Catalog title is required')
    const status =
      input.status && (CATALOG_STATUSES as string[]).includes(input.status) ? input.status : 'DRAFT'
    const locationIds = await this.assertLocationIds(storeId, input.locationIds ?? [])
    return this.prisma.wholesaleCatalog.create({
      data: {
        storeId,
        title,
        status: status as WholesaleCatalogStatus,
        adjustmentPercent: clampPercent(input.adjustmentPercent ?? 0, 90),
        allProducts: input.allProducts ?? true,
        locations: { create: locationIds.map((locationId) => ({ locationId })) },
      },
    })
  }

  async updateCatalog(storeId: string, id: string, input: CatalogInput) {
    await this.requireCatalog(storeId, id)
    const data: Prisma.WholesaleCatalogUpdateInput = {}
    if (input.title !== undefined) {
      const title = text(input.title, 120)
      if (!title) throw new BadRequestException('Catalog title is required')
      data.title = title
    }
    if (input.status !== undefined) {
      if (!(CATALOG_STATUSES as string[]).includes(input.status)) {
        throw new BadRequestException('Unknown status')
      }
      data.status = input.status as WholesaleCatalogStatus
    }
    if (input.adjustmentPercent !== undefined) {
      data.adjustmentPercent = clampPercent(input.adjustmentPercent, 90)
    }
    if (input.allProducts !== undefined) data.allProducts = Boolean(input.allProducts)
    const locationIds =
      input.locationIds !== undefined ? await this.assertLocationIds(storeId, input.locationIds) : null
    return this.prisma.$transaction(async (tx) => {
      if (locationIds) {
        await tx.wholesaleCatalogLocation.deleteMany({ where: { catalogId: id } })
        if (locationIds.length) {
          await tx.wholesaleCatalogLocation.createMany({
            data: locationIds.map((locationId) => ({ catalogId: id, locationId })),
          })
        }
      }
      return tx.wholesaleCatalog.update({ where: { id }, data })
    })
  }

  async deleteCatalog(storeId: string, id: string) {
    await this.requireCatalog(storeId, id)
    await this.prisma.wholesaleCatalog.delete({ where: { id } })
    return { ok: true as const }
  }

  async upsertCatalogItem(storeId: string, catalogId: string, input: CatalogItemInput) {
    await this.requireCatalog(storeId, catalogId)
    const product = input.productId
      ? await this.prisma.product.findFirst({
          where: { id: input.productId, storeId },
          select: { id: true, variants: { select: { id: true } } },
        })
      : null
    if (!product) throw new BadRequestException('Pick a product')
    const variantId = input.variantId || null
    if (variantId && !product.variants.some((v) => v.id === variantId)) {
      throw new BadRequestException('Variant does not belong to this product')
    }
    const rule = normalizeQuantityRule(input)
    if ('error' in rule) throw new BadRequestException(rule.error)
    const fixed = input.fixedPrice == null || input.fixedPrice === ('' as unknown) ? null : money(input.fixedPrice)
    if (fixed !== null && fixed <= 0) throw new BadRequestException('Fixed price must be above zero')
    const data = {
      fixedPrice: fixed,
      minQty: rule.rule.minQty,
      maxQty: rule.rule.maxQty,
      increment: rule.rule.increment,
      priceBreaks: normalizePriceBreaks(input.priceBreaks) as unknown as Prisma.InputJsonValue,
    }
    const existing = await this.prisma.wholesaleCatalogItem.findFirst({
      where: { catalogId, productId: product.id, variantId },
      select: { id: true },
    })
    const item = existing
      ? await this.prisma.wholesaleCatalogItem.update({ where: { id: existing.id }, data })
      : await this.prisma.wholesaleCatalogItem.create({
          data: { ...data, catalogId, productId: product.id, variantId },
        })
    await this.prisma.wholesaleCatalog.update({ where: { id: catalogId }, data: { updatedAt: new Date() } })
    return item
  }

  async removeCatalogItem(storeId: string, itemId: string) {
    const item = await this.prisma.wholesaleCatalogItem.findFirst({
      where: { id: itemId, catalog: { storeId } },
      select: { id: true },
    })
    if (!item) throw new NotFoundException('Item not found')
    await this.prisma.wholesaleCatalogItem.delete({ where: { id: itemId } })
    return { ok: true as const }
  }

  async searchProducts(storeId: string, q: string) {
    const query = q.trim()
    const products = await this.prisma.product.findMany({
      where: {
        storeId,
        ...(query
          ? {
              OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { sku: { contains: query, mode: 'insensitive' } },
                { productCode: { contains: query } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 12,
      select: {
        id: true,
        name: true,
        basePrice: true,
        isPublished: true,
        images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } },
        variants: {
          where: { isActive: true },
          select: {
            id: true,
            size: true,
            color: true,
            colorName: true,
            price: true,
            sku: true,
            stock: true,
            reservedStock: true,
          },
        },
      },
    })
    return {
      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        image: product.images[0]?.url ?? null,
        isPublished: product.isPublished,
        retailPrice: Number(product.basePrice),
        variants: product.variants.map((variant) => ({
          id: variant.id,
          label: variantLabel(variant) ?? 'Default',
          sku: variant.sku,
          retailPrice: retailOf(variant, product),
          available: Math.max(0, variant.stock - variant.reservedStock),
        })),
      })),
    }
  }

  // ── Pricing ─────────────────────────────────────────────────────────────

  private async catalogRulesForLocation(locationId: string): Promise<CatalogRule[]> {
    const catalogs = await this.prisma.wholesaleCatalog.findMany({
      where: { status: 'ACTIVE', locations: { some: { locationId } } },
      include: { items: true },
    })
    return catalogs.map((catalog) => ({
      id: catalog.id,
      title: catalog.title,
      adjustmentPercent: Number(catalog.adjustmentPercent),
      allProducts: catalog.allProducts,
      items: catalog.items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        fixedPrice: item.fixedPrice == null ? null : Number(item.fixedPrice),
        minQty: item.minQty,
        maxQty: item.maxQty,
        increment: item.increment,
        priceBreaks: normalizePriceBreaks(item.priceBreaks),
      })),
    }))
  }

  /**
   * Prices lines for a location. `mode: 'buyer'` requires a catalog price and
   * ignores custom prices; `mode: 'admin'` falls back to retail when no catalog
   * covers a product and honours a custom unit price.
   */
  async priceLines(
    storeId: string,
    locationId: string | null,
    lines: DraftLineInput[],
    mode: 'admin' | 'buyer',
  ): Promise<PricedLine[]> {
    if (!Array.isArray(lines) || lines.length === 0) return []
    if (lines.length > MAX_LINES) throw new BadRequestException(`At most ${MAX_LINES} lines`)
    const variantIds = [...new Set(lines.map((line) => line.variantId).filter(Boolean))] as string[]
    const [variants, catalogs] = await Promise.all([
      this.prisma.productVariant.findMany({
        where: { id: { in: variantIds }, product: { storeId } },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              basePrice: true,
              isPublished: true,
              images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } },
            },
          },
        },
      }),
      locationId ? this.catalogRulesForLocation(locationId) : Promise.resolve([] as CatalogRule[]),
    ])

    const merged = new Map<string, DraftLineInput & { quantity: number }>()
    for (const line of lines) {
      if (!line.variantId) continue
      const qty = Math.floor(Number(line.quantity))
      const prev = merged.get(line.variantId)
      merged.set(line.variantId, {
        ...line,
        quantity: (prev?.quantity ?? 0) + (Number.isFinite(qty) ? qty : 0),
      })
    }

    const priced: PricedLine[] = []
    for (const line of merged.values()) {
      const variant = variants.find((v) => v.id === line.variantId)
      if (!variant || !variant.isActive) {
        throw new BadRequestException('A product on this order is no longer available')
      }
      const retail = retailOf(variant, variant.product)
      const resolved = resolveWholesalePrice(catalogs, {
        productId: variant.productId,
        variantId: variant.id,
        retailPrice: retail,
        quantity: line.quantity,
      })
      const rule = resolved?.rule ?? DEFAULT_RULE
      let error = quantityError(line.quantity, rule)
      if (mode === 'buyer' && !resolved) error = 'Not in your wholesale catalog'
      const custom =
        mode === 'admin' && line.unitPrice != null && Number.isFinite(Number(line.unitPrice))
          ? Math.max(0, Math.round(Number(line.unitPrice)))
          : null
      priced.push({
        productId: variant.productId,
        variantId: variant.id,
        name: variant.product.name,
        variantName: variantLabel(variant),
        sku: variant.sku,
        image: toStoredMediaUrl(variant.image) || variant.product.images[0]?.url || null,
        quantity: line.quantity,
        unitPrice: custom ?? resolved?.unitPrice ?? Math.round(retail),
        retailPrice: retail,
        catalogTitle: resolved?.catalogTitle ?? null,
        customPrice: custom !== null,
        error,
        rule,
        priceBreaks: resolved?.priceBreaks ?? [],
        available: Math.max(0, variant.stock - variant.reservedStock),
      })
    }
    return priced
  }

  async preview(storeId: string, input: { locationId?: string | null; lines?: DraftLineInput[] }) {
    if (input.locationId) await this.requireLocation(storeId, input.locationId)
    const lines = await this.priceLines(storeId, input.locationId ?? null, input.lines ?? [], 'admin')
    const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
    return { lines, subtotal }
  }

  // ── Draft orders ────────────────────────────────────────────────────────

  private async reserveDraftCode(tx: Prisma.TransactionClient): Promise<string> {
    await tx.$executeRaw`
      INSERT INTO "CodeSequence" ("key", "nextValue", "updatedAt")
      VALUES (${DRAFT_SEQUENCE_KEY}, 1001, NOW())
      ON CONFLICT ("key") DO NOTHING
    `
    const rows = await tx.$queryRaw<{ nextValue: bigint }[]>`
      UPDATE "CodeSequence"
      SET "nextValue" = "nextValue" + 1, "updatedAt" = NOW()
      WHERE "key" = ${DRAFT_SEQUENCE_KEY}
      RETURNING "nextValue"
    `
    const after = rows[0]?.nextValue
    if (after === undefined) throw new Error('Draft order counter row is missing')
    return `WD-${String(after - 1n)}`
  }

  async listDrafts(storeId: string, opts: { status?: string; search?: string }) {
    const search = opts.search?.trim()
    const drafts = await this.prisma.wholesaleDraftOrder.findMany({
      where: {
        storeId,
        ...(opts.status && (DRAFT_STATUSES as string[]).includes(opts.status)
          ? { status: opts.status as WholesaleDraftStatus }
          : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { poNumber: { contains: search, mode: 'insensitive' } },
                { company: { name: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        company: { select: { id: true, name: true } },
        location: { select: { id: true, name: true } },
        order: { select: { id: true, invoiceNumber: true } },
      },
    })
    const counts = await this.prisma.wholesaleDraftOrder.groupBy({
      by: ['status'],
      where: { storeId },
      _count: { _all: true },
    })
    return {
      drafts: drafts.map((draft) => ({
        ...draft,
        lineCount: parseDraftLines(draft.lines).length,
        units: parseDraftLines(draft.lines).reduce((sum, line) => sum + line.quantity, 0),
        subtotal: Number(draft.subtotal),
        shipping: Number(draft.shipping),
        total: Number(draft.total),
      })),
      counts: Object.fromEntries(
        DRAFT_STATUSES.map((status) => [
          status,
          counts.find((row) => row.status === status)?._count._all ?? 0,
        ]),
      ) as Record<WholesaleDraftStatus, number>,
    }
  }

  async getDraft(storeId: string, id: string) {
    const draft = await this.prisma.wholesaleDraftOrder.findFirst({
      where: { id, storeId },
      include: {
        company: { select: { id: true, name: true, status: true } },
        location: true,
        order: { select: { id: true, invoiceNumber: true, status: true, paymentStatus: true } },
      },
    })
    if (!draft) throw new NotFoundException('Draft order not found')
    const contact = draft.contactCustomerId
      ? await this.prisma.customer.findUnique({
          where: { id: draft.contactCustomerId },
          select: { id: true, firstName: true, lastName: true, phone: true, email: true },
        })
      : null
    return {
      ...draft,
      lines: parseDraftLines(draft.lines),
      subtotal: Number(draft.subtotal),
      shipping: Number(draft.shipping),
      total: Number(draft.total),
      contact: contact
        ? { ...contact, name: `${contact.firstName} ${contact.lastName}`.trim() }
        : null,
    }
  }

  private toStoredLines(lines: PricedLine[]): DraftLine[] {
    return lines.map(
      ({ error: _e, rule: _r, priceBreaks: _p, available: _a, ...line }) => line,
    )
  }

  private async resolveDraftContext(storeId: string, input: DraftInput) {
    if (!input.companyId) throw new BadRequestException('Pick a company')
    const company = await this.requireCompany(storeId, input.companyId)
    const locationId = await this.assertLocationOfCompany(company.id, input.locationId)
    const location = locationId
      ? await this.prisma.wholesaleCompanyLocation.findUniqueOrThrow({ where: { id: locationId } })
      : null
    return { company, location }
  }

  async createDraft(
    storeId: string,
    input: DraftInput,
    source: 'ADMIN' | 'STOREFRONT' = 'ADMIN',
  ) {
    const { company, location } = await this.resolveDraftContext(storeId, input)
    const mode = source === 'STOREFRONT' ? 'buyer' : 'admin'
    const lines = await this.priceLines(storeId, location?.id ?? null, input.lines ?? [], mode)
    if (!lines.length) throw new BadRequestException('Add at least one product')
    const blocked = lines.find((line) => line.error)
    if (blocked) throw new BadRequestException(`${blocked.name}: ${blocked.error}`)

    const terms =
      input.paymentTerms && isPaymentTerms(input.paymentTerms) && source === 'ADMIN'
        ? input.paymentTerms
        : (location?.paymentTerms ?? company.paymentTerms)
    const deposit =
      source === 'ADMIN' && input.depositPercent != null
        ? Math.round(clampPercent(input.depositPercent))
        : (location?.depositPercent ?? company.depositPercent)
    const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
    const shipping = source === 'ADMIN' ? Math.max(0, Math.round(money(input.shipping))) : 0

    return this.prisma.$transaction(async (tx) => {
      const code = await this.reserveDraftCode(tx)
      return tx.wholesaleDraftOrder.create({
        data: {
          storeId,
          code,
          companyId: company.id,
          locationId: location?.id ?? null,
          contactCustomerId: input.contactCustomerId ?? null,
          status: source === 'STOREFRONT' ? 'REQUESTED' : 'OPEN',
          source,
          paymentTerms: terms as WholesalePaymentTerms,
          depositPercent: deposit,
          taxExempt: location?.taxExempt ?? false,
          poNumber: text(input.poNumber, 60),
          note: text(input.note, 2000),
          lines: this.toStoredLines(lines) as unknown as Prisma.InputJsonValue,
          subtotal,
          shipping,
          total: subtotal + shipping,
        },
      })
    })
  }

  async updateDraft(storeId: string, id: string, input: DraftInput) {
    const draft = await this.prisma.wholesaleDraftOrder.findFirst({ where: { id, storeId } })
    if (!draft) throw new NotFoundException('Draft order not found')

    // Status-only moves first: accept a buyer request, cancel, reopen.
    if (input.status !== undefined) {
      const next = input.status as WholesaleDraftStatus
      const allowed: Record<WholesaleDraftStatus, WholesaleDraftStatus[]> = {
        REQUESTED: ['OPEN', 'CANCELLED'],
        OPEN: ['CANCELLED'],
        CANCELLED: ['OPEN'],
        COMPLETED: [],
      }
      if (!allowed[draft.status].includes(next)) {
        throw new BadRequestException('That status change is not allowed')
      }
    } else if (draft.status === 'COMPLETED' || draft.status === 'CANCELLED') {
      throw new BadRequestException('Reopen this draft before editing it')
    }

    const data: Prisma.WholesaleDraftOrderUncheckedUpdateInput = {}
    if (input.status !== undefined) data.status = input.status as WholesaleDraftStatus

    const wantsReprice =
      input.lines !== undefined || input.locationId !== undefined || input.shipping !== undefined
    let locationId = draft.locationId
    let location = draft.locationId
      ? await this.prisma.wholesaleCompanyLocation.findUnique({ where: { id: draft.locationId } })
      : null
    if (input.locationId !== undefined) {
      locationId = await this.assertLocationOfCompany(draft.companyId, input.locationId)
      location = locationId
        ? await this.prisma.wholesaleCompanyLocation.findUnique({ where: { id: locationId } })
        : null
      data.locationId = locationId
      data.taxExempt = location?.taxExempt ?? false
    }
    if (wantsReprice) {
      const source = input.lines ?? parseDraftLines(draft.lines).map((line) => ({
        variantId: line.variantId,
        quantity: line.quantity,
        unitPrice: line.customPrice ? line.unitPrice : null,
      }))
      const lines = await this.priceLines(storeId, locationId, source, 'admin')
      if (!lines.length) throw new BadRequestException('Add at least one product')
      const blocked = lines.find((line) => line.error)
      if (blocked) throw new BadRequestException(`${blocked.name}: ${blocked.error}`)
      const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
      const shipping =
        input.shipping !== undefined
          ? Math.max(0, Math.round(money(input.shipping)))
          : Number(draft.shipping)
      data.lines = this.toStoredLines(lines) as unknown as Prisma.InputJsonValue
      data.subtotal = subtotal
      data.shipping = shipping
      data.total = subtotal + shipping
    }
    if (input.contactCustomerId !== undefined) data.contactCustomerId = input.contactCustomerId || null
    if (input.poNumber !== undefined) data.poNumber = text(input.poNumber, 60)
    if (input.note !== undefined) data.note = text(input.note, 2000)
    if (input.paymentTerms !== undefined && input.paymentTerms !== null) {
      if (!isPaymentTerms(input.paymentTerms)) throw new BadRequestException('Unknown payment terms')
      data.paymentTerms = input.paymentTerms
    }
    if (input.depositPercent !== undefined && input.depositPercent !== null) {
      data.depositPercent = Math.round(clampPercent(input.depositPercent))
    }
    return this.prisma.wholesaleDraftOrder.update({ where: { id }, data })
  }

  async deleteDraft(storeId: string, id: string) {
    const draft = await this.prisma.wholesaleDraftOrder.findFirst({ where: { id, storeId } })
    if (!draft) throw new NotFoundException('Draft order not found')
    if (draft.status === 'COMPLETED') {
      throw new ConflictException('A completed draft belongs to its order and cannot be deleted')
    }
    await this.prisma.wholesaleDraftOrder.delete({ where: { id } })
    return { ok: true as const }
  }

  /**
   * Shopify "Create order" from a draft: a real Order with the company,
   * location, terms, due date and deposit, stock taken like a COD order.
   * The order starts PENDING so staff confirm it through the normal flow.
   */
  async completeDraft(storeId: string, id: string) {
    const draft = await this.prisma.wholesaleDraftOrder.findFirst({
      where: { id, storeId },
      include: { company: true, location: true },
    })
    if (!draft) throw new NotFoundException('Draft order not found')
    if (draft.status !== 'OPEN') {
      throw new BadRequestException(
        draft.status === 'REQUESTED'
          ? 'Accept this request before creating the order'
          : 'Only an open draft can become an order',
      )
    }
    if (draft.company.status !== 'ACTIVE') {
      throw new BadRequestException('This company is paused — reactivate it first')
    }
    const location = draft.location
    if (!location) throw new BadRequestException('Pick a shipping location first')
    const missing = locationAddressMissing(location)
    if (missing) throw new BadRequestException(`The location needs a ${missing} before it can ship`)

    const lines = parseDraftLines(draft.lines)
    if (!lines.length) throw new BadRequestException('This draft has no products')
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: lines.map((line) => line.variantId) }, product: { storeId } },
      select: {
        id: true,
        isActive: true,
        product: { select: { id: true, inventoryPolicy: true, productCode: true } },
      },
    })
    for (const line of lines) {
      const variant = variants.find((v) => v.id === line.variantId)
      if (!variant?.isActive) throw new BadRequestException(`${line.name}: no longer available`)
    }

    const placedAt = new Date()
    const subtotal = Number(draft.subtotal)
    const shipping = Number(draft.shipping)
    const total = Number(draft.total)
    const advance = Math.round((total * draft.depositPercent) / 100)
    const district = location.district!.trim()
    const stockLines = lines.map((line) => ({
      variantId: line.variantId,
      quantity: line.quantity,
      name: line.name,
      allowOversell:
        variants.find((v) => v.id === line.variantId)?.product.inventoryPolicy !== 'DENY',
    }))

    let order: { id: string; invoiceNumber: string } | null = null
    for (let attempt = 0; attempt < 6 && !order; attempt++) {
      try {
        order = await this.prisma.$transaction(async (tx) => {
          const claimed = await tx.wholesaleDraftOrder.updateMany({
            where: { id: draft.id, status: 'OPEN' },
            data: { status: 'COMPLETED', completedAt: placedAt },
          })
          if (claimed.count !== 1) throw new ConflictException('This draft was already completed')

          const invoiceNumber = await generateOrderCode(tx, storeId)
          const paymentNumber = await generatePaymentCode(tx, storeId)
          const created = await tx.order.create({
            data: {
              storeId,
              invoiceNumber,
              ...(draft.contactCustomerId ? { customerId: draft.contactCustomerId } : {}),
              status: 'PENDING',
              paymentStatus: 'UNPAID',
              paymentMethod: 'BANK_TRANSFER',
              subtotal,
              deliveryCharge: shipping,
              discount: 0,
              total,
              advanceAmount: advance,
              requireAdvancePayment: advance > 0,
              notes: draft.note,
              adminNotes: `Wholesale ${draft.code} · ${draft.company.name}${draft.taxExempt ? ' · tax exempt' : ''}`,
              shippingName: location.recipient?.trim() || draft.company.name,
              shippingPhone: location.phone!.trim(),
              shippingAddress: formatCleanAddress(location.addressLine!.trim()),
              shippingCity: location.city?.trim() || district,
              shippingDistrict: district,
              shippingDivision: location.division?.trim() || 'Dhaka',
              shippingPostal: location.postalCode,
              isInsideDhaka: isDhakaDistrict(district),
              companyId: draft.companyId,
              companyLocationId: location.id,
              paymentTerms: draft.paymentTerms,
              paymentDueAt: paymentDueDate(draft.paymentTerms, placedAt),
              purchaseOrderNumber: draft.poNumber,
              trafficSource: 'wholesale',
              items: {
                create: lines.map((line) => ({
                  product: { connect: { id: line.productId } },
                  variant: { connect: { id: line.variantId } },
                  productName: line.name,
                  variantName: line.variantName,
                  sku: line.sku,
                  productCode:
                    variants.find((v) => v.id === line.variantId)?.product.productCode ?? null,
                  image: line.image,
                  price: line.unitPrice,
                  quantity: line.quantity,
                  subtotal: line.unitPrice * line.quantity,
                })),
              },
              statusHistory: {
                create: { status: 'PENDING', note: `Wholesale order from draft ${draft.code}` },
              },
              payments: {
                create: {
                  paymentNumber,
                  method: 'BANK_TRANSFER',
                  status: 'PENDING',
                  amount: total,
                  currency: 'BDT',
                },
              },
            },
            select: { id: true, invoiceNumber: true },
          })
          await this.reservations.decrementCodStock(tx, stockLines)
          await tx.wholesaleDraftOrder.update({
            where: { id: draft.id },
            data: { orderId: created.id },
          })
          return created
        })
      } catch (error) {
        const unique =
          error && typeof error === 'object' && 'code' in error && (error as { code: string }).code === 'P2002'
        if (!unique || attempt === 5) throw error
      }
    }
    if (!order) throw new BadRequestException('Could not create the order — try again')

    if (this.orderEvents) {
      fireAndForget(this.orderEvents.onOrderPlaced(storeId, order.id), 'wholesale.onOrderPlaced')
    }
    return order
  }

  // ── Wholesale orders ────────────────────────────────────────────────────

  async listOrders(storeId: string, opts: { filter?: string; search?: string }) {
    const now = new Date()
    const search = opts.search?.trim()
    const where: Prisma.OrderWhereInput = {
      storeId,
      companyId: { not: null },
      ...(opts.filter === 'unpaid'
        ? { paymentStatus: { in: ['UNPAID', 'PENDING'] }, status: { notIn: ['CANCELLED', 'RETURNED'] } }
        : {}),
      ...(opts.filter === 'overdue'
        ? {
            paymentStatus: { in: ['UNPAID', 'PENDING'] },
            paymentDueAt: { lt: now },
            status: { notIn: ['CANCELLED', 'RETURNED'] },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { invoiceNumber: { contains: search, mode: 'insensitive' } },
              { purchaseOrderNumber: { contains: search, mode: 'insensitive' } },
              { company: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    }
    const orders = await this.prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        invoiceNumber: true,
        status: true,
        paymentStatus: true,
        total: true,
        advanceAmount: true,
        paymentTerms: true,
        paymentDueAt: true,
        purchaseOrderNumber: true,
        createdAt: true,
        company: { select: { id: true, name: true } },
        companyLocation: { select: { id: true, name: true } },
        _count: { select: { items: true } },
      },
    })
    return {
      orders: orders.map((order) => ({
        ...order,
        total: Number(order.total),
        advanceAmount: Number(order.advanceAmount),
        overdue:
          Boolean(order.paymentDueAt) &&
          order.paymentDueAt!.getTime() < now.getTime() &&
          (order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING') &&
          order.status !== 'CANCELLED' &&
          order.status !== 'RETURNED',
      })),
    }
  }

  // ── Access request → company ────────────────────────────────────────────

  async approveInquiry(storeId: string, inquiryId: string, input: { paymentTerms?: string }) {
    const inquiry = await this.prisma.wholesaleInquiry.findFirst({
      where: { id: inquiryId, storeId },
    })
    if (!inquiry) throw new NotFoundException('Request not found')
    if (inquiry.companyId) throw new ConflictException('This request already has a company')
    const terms = input.paymentTerms && isPaymentTerms(input.paymentTerms) ? input.paymentTerms : 'DUE_ON_RECEIPT'

    const phone = normalizeBdPhone(inquiry.phone) || inquiry.phone
    const customer = await this.prisma.customer.findFirst({
      where: { storeId, phone },
      select: { id: true, wholesaleContact: { select: { id: true } } },
    })
    const canLink = Boolean(customer && !customer.wholesaleContact)

    const company = await this.prisma.$transaction(async (tx) => {
      const created = await tx.wholesaleCompany.create({
        data: {
          storeId,
          name: inquiry.companyName?.trim() || inquiry.fullName,
          note: [inquiry.industry, inquiry.productInterest, inquiry.referenceCode]
            .filter(Boolean)
            .join(' · '),
          paymentTerms: terms,
          locations: {
            create: {
              name: 'Main location',
              recipient: inquiry.fullName,
              phone,
              country: inquiry.country || 'Bangladesh',
            },
          },
        },
      })
      if (canLink && customer) {
        await tx.wholesaleCompanyContact.create({
          data: { companyId: created.id, customerId: customer.id, role: 'ADMIN', isMain: true },
        })
      }
      await tx.wholesaleInquiry.update({
        where: { id: inquiry.id },
        data: { companyId: created.id, status: 'WON', handledAt: new Date() },
      })
      return created
    })
    return { company, contactLinked: canLink }
  }

  // ── Storefront buyer ────────────────────────────────────────────────────

  private async buyerContext(storeId: string, customerId: string) {
    const contact = await this.prisma.wholesaleCompanyContact.findUnique({
      where: { customerId },
      include: {
        company: { include: { locations: { orderBy: { createdAt: 'asc' } } } },
      },
    })
    if (!contact || contact.company.storeId !== storeId) return null
    const locations = contact.locationId
      ? contact.company.locations.filter((loc) => loc.id === contact.locationId)
      : contact.company.locations
    return { contact, company: contact.company, locations }
  }

  async buyerAccount(
    storeId: string,
    customerId: string,
    opts: { locationId?: string; search?: string },
  ) {
    const ctx = await this.buyerContext(storeId, customerId)
    if (!ctx) return { member: false as const }
    const location =
      ctx.locations.find((loc) => loc.id === opts.locationId) ?? ctx.locations[0] ?? null
    const catalogs = location ? await this.catalogRulesForLocation(location.id) : []
    const search = opts.search?.trim()

    const listedIds = [...new Set(catalogs.flatMap((c) => c.items.map((i) => i.productId)))]
    const anyAll = catalogs.some((c) => c.allProducts)
    const products =
      catalogs.length && (anyAll || listedIds.length)
        ? await this.prisma.product.findMany({
            where: {
              storeId,
              isPublished: true,
              ...(anyAll ? {} : { id: { in: listedIds } }),
              ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
            },
            orderBy: { updatedAt: 'desc' },
            take: 36,
            select: {
              id: true,
              slug: true,
              name: true,
              basePrice: true,
              images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } },
              variants: {
                where: { isActive: true },
                select: {
                  id: true,
                  size: true,
                  color: true,
                  colorName: true,
                  price: true,
                  stock: true,
                  reservedStock: true,
                },
              },
            },
          })
        : []

    const priced = products
      .map((product) => ({
        id: product.id,
        slug: product.slug,
        name: product.name,
        image: product.images[0]?.url ?? null,
        variants: product.variants
          .map((variant) => {
            const retail = retailOf(variant, product)
            const atOne = resolveWholesalePrice(catalogs, {
              productId: product.id,
              variantId: variant.id,
              retailPrice: retail,
              quantity: 1,
            })
            if (!atOne) return null
            const atMin = resolveWholesalePrice(catalogs, {
              productId: product.id,
              variantId: variant.id,
              retailPrice: retail,
              quantity: atOne.rule.minQty,
            })
            return {
              id: variant.id,
              label: variantLabel(variant) ?? 'Default',
              retailPrice: Math.round(retail),
              unitPrice: atMin?.unitPrice ?? atOne.unitPrice,
              rule: atOne.rule,
              priceBreaks: atOne.priceBreaks,
              available: Math.max(0, variant.stock - variant.reservedStock),
            }
          })
          .filter((v): v is NonNullable<typeof v> => v !== null),
      }))
      .filter((product) => product.variants.length > 0)

    const [drafts, orders] = await Promise.all([
      this.prisma.wholesaleDraftOrder.findMany({
        where: { storeId, companyId: ctx.company.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, code: true, status: true, total: true, poNumber: true, createdAt: true },
      }),
      this.prisma.order.findMany({
        where: { storeId, companyId: ctx.company.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          paymentStatus: true,
          total: true,
          paymentDueAt: true,
          createdAt: true,
        },
      }),
    ])

    return {
      member: true as const,
      company: { id: ctx.company.id, name: ctx.company.name, status: ctx.company.status },
      role: ctx.contact.role,
      locations: ctx.locations.map((loc) => ({ id: loc.id, name: loc.name })),
      location: location
        ? {
            id: location.id,
            name: location.name,
            taxExempt: location.taxExempt,
            paymentTerms: location.paymentTerms ?? ctx.company.paymentTerms,
            depositPercent: location.depositPercent ?? ctx.company.depositPercent,
          }
        : null,
      catalogs: catalogs.map((c) => ({ id: c.id, title: c.title })),
      products: priced,
      drafts: drafts.map((d) => ({ ...d, total: Number(d.total) })),
      orders: orders.map((o) => ({ ...o, total: Number(o.total) })),
    }
  }

  async buyerSubmitDraft(
    storeId: string,
    customerId: string,
    input: { locationId?: string; lines?: DraftLineInput[]; poNumber?: string; note?: string },
  ) {
    const ctx = await this.buyerContext(storeId, customerId)
    if (!ctx) throw new ForbiddenException('This account is not linked to a wholesale company')
    if (ctx.company.status !== 'ACTIVE') {
      throw new ForbiddenException('Your company account is paused — contact SPLARO wholesale')
    }
    const location =
      ctx.locations.find((loc) => loc.id === input.locationId) ?? ctx.locations[0] ?? null
    if (!location) throw new BadRequestException('Your company has no location to ship to')
    const lines = (input.lines ?? []).map((line) => ({
      variantId: line.variantId,
      quantity: line.quantity,
    }))
    return this.createDraft(
      storeId,
      {
        companyId: ctx.company.id,
        locationId: location.id,
        contactCustomerId: customerId,
        lines,
        poNumber: input.poNumber ?? null,
        note: input.note ?? null,
      },
      'STOREFRONT',
    )
  }
}
