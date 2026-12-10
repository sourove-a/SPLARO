import { apiFetch } from './client'

/** Shopify B2B on SPLARO — companies, catalogs, terms, draft orders. */

export type PaymentTerms =
  | 'DUE_ON_RECEIPT'
  | 'DUE_ON_FULFILLMENT'
  | 'NET_7'
  | 'NET_15'
  | 'NET_30'
  | 'NET_45'
  | 'NET_60'
  | 'NET_90'

export const PAYMENT_TERMS: Array<{ value: PaymentTerms; label: string }> = [
  { value: 'DUE_ON_RECEIPT', label: 'Due on receipt' },
  { value: 'DUE_ON_FULFILLMENT', label: 'Due on fulfillment' },
  { value: 'NET_7', label: 'Net 7' },
  { value: 'NET_15', label: 'Net 15' },
  { value: 'NET_30', label: 'Net 30' },
  { value: 'NET_45', label: 'Net 45' },
  { value: 'NET_60', label: 'Net 60' },
  { value: 'NET_90', label: 'Net 90' },
]

export function termsLabel(value: string | null | undefined): string {
  return PAYMENT_TERMS.find((t) => t.value === value)?.label ?? 'Due on receipt'
}

export type CompanyStatus = 'ACTIVE' | 'PAUSED'
export type CatalogStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED'
export type ContactRole = 'ADMIN' | 'ORDERING'
export type DraftStatus = 'REQUESTED' | 'OPEN' | 'COMPLETED' | 'CANCELLED'

export interface B2bOverview {
  activeCompanies: number
  pausedCompanies: number
  activeCatalogs: number
  requestedDrafts: number
  openDrafts: number
  newRequests: number
  orders30d: number
  revenue30d: number
  overdueOrders: number
}

export interface CompanyRow {
  id: string
  name: string
  externalId: string | null
  status: CompanyStatus
  paymentTerms: PaymentTerms
  depositPercent: number
  locationCount: number
  contactCount: number
  orderCount: number
  totalSpent: number
  mainContact: { name: string; phone: string } | null
  createdAt: string
}

export interface CompanyLocation {
  id: string
  name: string
  phone: string | null
  recipient: string | null
  addressLine: string | null
  city: string | null
  district: string | null
  division: string | null
  postalCode: string | null
  country: string
  taxId: string | null
  taxExempt: boolean
  paymentTerms: PaymentTerms | null
  depositPercent: number | null
  catalogs: Array<{ id: string; title: string; status: CatalogStatus }>
}

export interface CompanyContact {
  id: string
  role: ContactRole
  isMain: boolean
  locationId: string | null
  customer: { id: string; firstName: string; lastName: string; phone: string; email: string | null }
}

export interface CompanyOrder {
  id: string
  invoiceNumber: string
  status: string
  paymentStatus: string
  total: string | number
  paymentTerms: PaymentTerms | null
  paymentDueAt: string | null
  createdAt: string
}

export interface CompanyDetail {
  id: string
  name: string
  externalId: string | null
  note: string | null
  status: CompanyStatus
  paymentTerms: PaymentTerms
  depositPercent: number
  locations: CompanyLocation[]
  contacts: CompanyContact[]
  inquiries: Array<{ id: string; referenceCode: string | null }>
  orders: CompanyOrder[]
  drafts: Array<{ id: string; code: string; status: DraftStatus; total: string | number; createdAt: string }>
  orderCount: number
  totalSpent: number
  createdAt: string
}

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
  paymentTerms?: PaymentTerms | null
  depositPercent?: number | null
  catalogIds?: string[]
}

export interface CompanyInput {
  name?: string
  externalId?: string | null
  note?: string | null
  status?: CompanyStatus
  paymentTerms?: PaymentTerms
  depositPercent?: number
  location?: LocationInput
}

export interface CatalogRow {
  id: string
  title: string
  status: CatalogStatus
  adjustmentPercent: number
  allProducts: boolean
  itemCount: number
  locations: Array<{ id: string; name: string; companyId: string; companyName: string }>
  updatedAt: string
}

export interface PriceBreak {
  minQty: number
  price: number
}

export interface CatalogItem {
  id: string
  productId: string
  variantId: string | null
  productName: string
  variantName: string | null
  image: string | null
  retailPrice: number
  fixedPrice: number | null
  minQty: number
  maxQty: number | null
  increment: number
  priceBreaks: PriceBreak[]
}

export interface CatalogDetail extends Omit<CatalogRow, 'itemCount' | 'updatedAt'> {
  items: CatalogItem[]
}

export interface CatalogInput {
  title?: string
  status?: CatalogStatus
  adjustmentPercent?: number
  allProducts?: boolean
  locationIds?: string[]
}

export interface CatalogItemInput {
  productId: string
  variantId?: string | null
  fixedPrice?: number | null
  minQty?: number
  maxQty?: number | null
  increment?: number
  priceBreaks?: PriceBreak[]
}

export interface ProductHit {
  id: string
  name: string
  image: string | null
  isPublished: boolean
  retailPrice: number
  variants: Array<{ id: string; label: string; sku: string | null; retailPrice: number; available: number }>
}

export interface CustomerHit {
  id: string
  name: string
  phone: string
  email: string | null
  company: { id: string; name: string } | null
}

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
  rule: { minQty: number; maxQty: number | null; increment: number }
  priceBreaks: PriceBreak[]
  available: number
}

export interface DraftRow {
  id: string
  code: string
  status: DraftStatus
  source: string
  company: { id: string; name: string }
  location: { id: string; name: string } | null
  order: { id: string; invoiceNumber: string } | null
  poNumber: string | null
  lineCount: number
  units: number
  total: number
  createdAt: string
}

export interface DraftDetail {
  id: string
  code: string
  status: DraftStatus
  source: string
  companyId: string
  locationId: string | null
  company: { id: string; name: string; status: CompanyStatus }
  location: CompanyLocation | null
  contact: { id: string; name: string; phone: string; email: string | null } | null
  contactCustomerId: string | null
  order: { id: string; invoiceNumber: string; status: string; paymentStatus: string } | null
  paymentTerms: PaymentTerms
  depositPercent: number
  taxExempt: boolean
  poNumber: string | null
  note: string | null
  lines: DraftLine[]
  subtotal: number
  shipping: number
  total: number
  createdAt: string
}

export interface DraftInput {
  companyId?: string
  locationId?: string | null
  contactCustomerId?: string | null
  lines?: Array<{ variantId: string; quantity: number; unitPrice?: number | null }>
  shipping?: number
  poNumber?: string | null
  note?: string | null
  paymentTerms?: PaymentTerms | null
  depositPercent?: number | null
  status?: DraftStatus
}

export interface WholesaleOrderRow {
  id: string
  invoiceNumber: string
  status: string
  paymentStatus: string
  total: number
  advanceAmount: number
  paymentTerms: PaymentTerms | null
  paymentDueAt: string | null
  purchaseOrderNumber: string | null
  overdue: boolean
  createdAt: string
  company: { id: string; name: string } | null
  companyLocation: { id: string; name: string } | null
  _count: { items: number }
}

function qs(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
  const out = search.toString()
  return out ? `?${out}` : ''
}

const json = (method: string, body?: unknown) => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
})

export const b2bApi = {
  overview: () => apiFetch<B2bOverview>('/admin/wholesale/overview'),

  companies: (params: { search?: string; status?: string } = {}) =>
    apiFetch<{ companies: CompanyRow[] }>(`/admin/wholesale/companies${qs(params)}`),
  company: (id: string) => apiFetch<CompanyDetail>(`/admin/wholesale/companies/${id}`),
  createCompany: (input: CompanyInput) =>
    apiFetch<{ id: string }>('/admin/wholesale/companies', json('POST', input)),
  updateCompany: (id: string, input: CompanyInput) =>
    apiFetch<{ id: string }>(`/admin/wholesale/companies/${id}`, json('PATCH', input)),
  deleteCompany: (id: string) =>
    apiFetch<{ ok: true }>(`/admin/wholesale/companies/${id}`, json('DELETE')),

  createLocation: (companyId: string, input: LocationInput) =>
    apiFetch<{ id: string }>(`/admin/wholesale/companies/${companyId}/locations`, json('POST', input)),
  updateLocation: (id: string, input: LocationInput) =>
    apiFetch<{ id: string }>(`/admin/wholesale/locations/${id}`, json('PATCH', input)),
  locations: () =>
    apiFetch<{
      locations: Array<{ id: string; name: string; companyId: string; companyName: string; companyStatus: CompanyStatus }>
    }>('/admin/wholesale/locations'),
  deleteLocation: (id: string) =>
    apiFetch<{ ok: true }>(`/admin/wholesale/locations/${id}`, json('DELETE')),

  customerSearch: (q: string) =>
    apiFetch<{ customers: CustomerHit[] }>(`/admin/wholesale/customer-search${qs({ q })}`),
  addContact: (
    companyId: string,
    input: { customerId: string; role: ContactRole; locationId?: string | null; isMain?: boolean },
  ) => apiFetch<{ id: string }>(`/admin/wholesale/companies/${companyId}/contacts`, json('POST', input)),
  updateContact: (id: string, input: { role?: ContactRole; locationId?: string | null; isMain?: boolean }) =>
    apiFetch<{ id: string }>(`/admin/wholesale/contacts/${id}`, json('PATCH', input)),
  removeContact: (id: string) =>
    apiFetch<{ ok: true }>(`/admin/wholesale/contacts/${id}`, json('DELETE')),

  catalogs: () => apiFetch<{ catalogs: CatalogRow[] }>('/admin/wholesale/catalogs'),
  catalog: (id: string) => apiFetch<CatalogDetail>(`/admin/wholesale/catalogs/${id}`),
  createCatalog: (input: CatalogInput) =>
    apiFetch<{ id: string }>('/admin/wholesale/catalogs', json('POST', input)),
  updateCatalog: (id: string, input: CatalogInput) =>
    apiFetch<{ id: string }>(`/admin/wholesale/catalogs/${id}`, json('PATCH', input)),
  deleteCatalog: (id: string) =>
    apiFetch<{ ok: true }>(`/admin/wholesale/catalogs/${id}`, json('DELETE')),
  upsertItem: (catalogId: string, input: CatalogItemInput) =>
    apiFetch<{ id: string }>(`/admin/wholesale/catalogs/${catalogId}/items`, json('PUT', input)),
  removeItem: (itemId: string) =>
    apiFetch<{ ok: true }>(`/admin/wholesale/catalog-items/${itemId}`, json('DELETE')),
  productSearch: (q: string) =>
    apiFetch<{ products: ProductHit[] }>(`/admin/wholesale/product-search${qs({ q })}`),

  preview: (input: { locationId?: string | null; lines: DraftInput['lines'] }) =>
    apiFetch<{ lines: PricedLine[]; subtotal: number }>(
      '/admin/wholesale/price-preview',
      json('POST', input),
    ),
  drafts: (params: { status?: string; search?: string } = {}) =>
    apiFetch<{ drafts: DraftRow[]; counts: Record<DraftStatus, number> }>(
      `/admin/wholesale/draft-orders${qs(params)}`,
    ),
  draft: (id: string) => apiFetch<DraftDetail>(`/admin/wholesale/draft-orders/${id}`),
  createDraft: (input: DraftInput) =>
    apiFetch<{ id: string; code: string }>('/admin/wholesale/draft-orders', json('POST', input)),
  updateDraft: (id: string, input: DraftInput) =>
    apiFetch<{ id: string; status: DraftStatus }>(`/admin/wholesale/draft-orders/${id}`, json('PATCH', input)),
  deleteDraft: (id: string) =>
    apiFetch<{ ok: true }>(`/admin/wholesale/draft-orders/${id}`, json('DELETE')),
  completeDraft: (id: string) =>
    apiFetch<{ id: string; invoiceNumber: string }>(
      `/admin/wholesale/draft-orders/${id}/complete`,
      json('POST'),
    ),
  orders: (params: { filter?: string; search?: string } = {}) =>
    apiFetch<{ orders: WholesaleOrderRow[] }>(`/admin/wholesale/orders${qs(params)}`),

  approveRequest: (inquiryId: string, input: { paymentTerms?: PaymentTerms }) =>
    apiFetch<{ company: { id: string; name: string }; contactLinked: boolean }>(
      `/admin/wholesale-inquiries/${inquiryId}/approve`,
      json('POST', input),
    ),
}
