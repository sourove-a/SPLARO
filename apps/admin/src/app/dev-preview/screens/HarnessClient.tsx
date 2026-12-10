'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'

import { Customer360Profile } from '@/components/customers/Customer360Profile'
import { ProductEditPanel } from '@/components/modules/ProductEditPanel'
import { DcCustomers } from '@/components/customers/DcCustomers'
import { DcDashboard } from '@/components/dashboard/DcDashboard'
import { DcCourierHub } from '@/components/courier/DcCourierHub'
import { DcShell } from '@/components/dc/DcShell'
import { DcUploadIndicator } from '@/components/dc/DcUploadIndicator'
import { useUploadProgressStore } from '@/store/uploadProgressStore'
import { DcSidebar } from '@/components/dc/DcSidebar'
import { getHandoffSidebarNavGroups } from '@/lib/navigation/handoff-sidebar'
import { DcOrders } from '@/components/orders/DcOrders'
import { DcProducts } from '@/components/products/DcProducts'
import { DcNotificationsPopover } from '@/components/dc/DcNotificationsPopover'
import { DcAiCommandBrain } from '@/components/dc/screens/DcAiCommandBrain'
import { DcAnalytics } from '@/components/dc/screens/DcAnalytics'
import { DcBulkCsv } from '@/components/dc/screens/DcBulkCsv'
import { DcCampaigns } from '@/components/dc/screens/DcCampaigns'
import { SettingsSidebar } from '@/components/settings/SettingsSidebar'
import { DcCategories } from '@/components/dc/screens/DcCategories'
import { DcCoupons } from '@/components/dc/screens/DcCoupons'
import { DcFinanceOverview } from '@/components/dc/screens/DcFinanceOverview'
import { DcGoogleSheets } from '@/components/dc/screens/DcGoogleSheets'
import { DcMediaLibrary } from '@/components/dc/screens/DcMediaLibrary'
import { DcOperationsHub } from '@/components/dc/screens/DcOperationsHub'
import { DcPosCounter } from '@/components/dc/screens/DcPosCounter'
import { DcProfitLoss } from '@/components/dc/screens/DcProfitLoss'
import { DcFunnelHub } from '@/components/dc/screens/DcFunnelHub'
import { DcPurchaseOrders } from '@/components/dc/screens/DcPurchaseOrders'
import { DcReturnsRma } from '@/components/dc/screens/DcReturnsRma'
import { DcSmsCenter } from '@/components/dc/screens/DcSmsCenter'
import { DcWarehouseStock } from '@/components/dc/screens/DcWarehouseStock'
import { EMPTY_SETTINGS } from '@/components/settings/SettingsShell'
import { PaymentsSection } from '@/components/settings/sections/PaymentsSection'
import type { AdminSettingsData } from '@/lib/api/settings'
import type { B2bOverview, CatalogRow, CompanyRow, DraftRow, DraftStatus, WholesaleOrderRow } from '@/lib/api/wholesale-b2b'
import { DcInventory } from '@/components/dc/screens/DcInventory'
import { DcProductReviews } from '@/components/dc/screens/DcProductReviews'
import { DcPackingStation } from '@/components/operations/DcPackingStation'
import { DcAdminUsers } from '@/components/dc/screens/DcAdminUsers'
import { DcHomePage } from '@/components/dc/screens/DcHomePage'
import { WholesaleRequestsScreen } from '@/components/wholesale/WholesaleRequestsScreen'
import { WholesaleCompaniesScreen } from '@/components/wholesale/WholesaleCompaniesScreen'
import { WholesaleCatalogsScreen } from '@/components/wholesale/WholesaleCatalogsScreen'
import { WholesaleOrdersScreen } from '@/components/wholesale/WholesaleOrdersScreen'
import { DcAllIntegrations } from '@/components/dc/screens/DcAllIntegrations'
import { DcSettings } from '@/components/settings/DcSettings'
import { DcProductNew } from '@/components/dc/screens/DcProductNew'
import { DcCollections } from '@/components/dc/screens/DcCollections'
import { DcMobileScreens } from '@/components/dc/DcMobileScreens'
import { DcNotificationCenter } from '@/components/dc/screens/DcNotificationCenter'
import { DcFunnelOrders } from '@/components/dc/screens/DcFunnelOrders'
import { WholesaleStorefrontScreen } from '@/components/wholesale/WholesaleStorefrontScreen'
import { DcOrderProfitability } from '@/components/dc/screens/DcOrderProfitability'
import { DcExpenses } from '@/components/dc/screens/DcExpenses'
import { DcDailyClosing } from '@/components/finance/DcDailyClosing'
import { DcPartnerHub } from '@/components/finance/DcPartnerHub'
import { DcHeroSlider } from '@/components/dc/screens/DcHeroSlider'
import { DcMenuControl } from '@/components/dc/screens/DcMenuControl'
import { DcLegalPages } from '@/components/dc/screens/DcLegalPages'
import { DcFootwearPage } from '@/components/dc/screens/DcFootwearPage'
import { DcThemeBuilder } from '@/components/dc/screens/DcThemeBuilder'
import { DcLookbooks } from '@/components/dc/screens/DcLookbooks'
import { DcReels } from '@/components/dc/screens/DcReels'
import { DcBlog } from '@/components/dc/screens/DcBlog'
import { DcCmsPages, DcLandingPages } from '@/components/dc/screens/DcSitePages'
import { DcApiHealth } from '@/components/dc/screens/DcApiHealth'
import { DcGoogleWorkspaceExtras } from '@/components/dc/screens/DcGoogleWorkspaceExtras'
import { DcWebhooks } from '@/components/dc/screens/DcWebhooks'
import { DcSeoHealth } from '@/components/dc/screens/DcSeoHealth'
import { DcAutomationRules } from '@/components/dc/screens/DcAutomationRules'
import { DcSecurityCenter } from '@/components/dc/screens/DcSecurityCenter'
import { DcExports } from '@/components/dc/screens/DcExports'
import * as fx from './fixtures'

/** Every screen the harness can mount, keyed by the `?screen=` value. */
const SCREENS: Record<string, { label: string; render: () => React.ReactElement }> = {
  dashboard: { label: 'Dashboard', render: () => <DcDashboard /> },
  customers: { label: 'Customers', render: () => <DcCustomers /> },
  products: { label: 'Products', render: () => <DcProducts /> },
  orders: { label: 'Orders', render: () => <DcOrders /> },
  courier: { label: 'Courier Hub', render: () => <DcCourierHub /> },
  // The 360 takes its customer as a prop, so the harness hands it one directly
  // rather than seeding a query.
  productEdit: {
    label: 'Product editor',
    render: () => <ProductEditPanel productId="pr1" moduleHref="/dashboard/products" embedded />,
  },
  customer360: {
    label: 'Customer 360',
    render: () => <Customer360Profile customer={fx.customerProfile} />,
  },
  // The whole chrome — sidebar, header, page body — as an operator sees it,
  // without a session. This is the view a screenshot of /dashboard shows.
  shell: {
    label: 'Shell + Dashboard',
    render: () => (
      <DcShell
        groups={getHandoffSidebarNavGroups()}
        activeHref="/dashboard"
        user={{ name: 'Harness Owner', email: 'harness@splaro.local', role: 'OWNER', initials: 'HO' }}
        header={{ apiLabel: 'LIVE · 12ms', apiTone: 'ok', onlineLabel: '1 user · 1 staff', notifications: 3 }}
      >
        <DcDashboard />
      </DcShell>
    ),
  },
  // Upload states are transient and need a live upload to see, so the harness
  // seeds the store instead.
  uploads: { label: 'Upload indicator', render: () => <UploadIndicatorHarness /> },
  // The sidebar takes plain props, so it renders here without a shell.
  sidebar: {
    label: 'Sidebar',
    render: () => (
      <div style={{ display: 'flex', height: '78vh', border: '1px solid var(--line)' }}>
        <DcSidebar
          groups={getHandoffSidebarNavGroups()}
          activeHref="/dashboard/courier-hub"
          collapsed={false}
          onToggleCollapsed={() => undefined}
          user={{ name: 'Harness Owner', email: 'harness@splaro.local', role: 'OWNER', initials: 'HO' }}
        />
      </div>
    ),
  },
  notifications: {
    label: 'Notification tray',
    // Pinned open — the tray is normally a header popover with no route.
    render: () => <DcNotificationsPopover open onClose={() => undefined} />,
  },
  procurement: { label: 'Purchase Orders', render: () => <DcPurchaseOrders /> },
  // Opens on the universe list; the '+ Launch New Universe' button in the
  // page head switches it to the full-window editor.
  funnel: { label: 'Funnel Universes', render: () => <DcFunnelHub /> },
  returns: { label: 'Returns / RMA', render: () => <DcReturnsRma /> },
  operations: { label: 'Operations Hub', render: () => <DcOperationsHub /> },
  wms: { label: 'Warehouse & Stock', render: () => <DcWarehouseStock /> },
  finance: { label: 'Profit & Cash Flow', render: () => <DcFinanceOverview /> },
  pl: { label: 'Profit & Loss', render: () => <DcProfitLoss /> },
  coupons: { label: 'Coupons', render: () => <DcCoupons /> },
  categories: { label: 'Categories', render: () => <DcCategories /> },
  // The settings rail takes plain props, so it renders without a session.
  settingsNav: {
    label: 'Settings nav',
    render: () => (
      <div style={{ width: 300, padding: 12 }}>
        <SettingsSidebar active="general" onChange={() => undefined} settingsLoaded />
      </div>
    ),
  },
  campaigns: { label: 'Campaigns', render: () => <DcCampaigns /> },
  sms: { label: 'SMS Center', render: () => <DcSmsCenter /> },
  sheets: { label: 'Google Sheets', render: () => <DcGoogleSheets /> },
  bulk: { label: 'Bulk & CSV', render: () => <DcBulkCsv /> },
  media: { label: 'Media Library', render: () => <DcMediaLibrary /> },
  analytics: { label: 'Analytics', render: () => <DcAnalytics /> },
  'ai-agent': { label: 'AI Command Brain', render: () => <DcAiCommandBrain /> },
  pos: { label: 'POS Counter', render: () => <DcPosCounter /> },
  payments: { label: 'Settings · Payments', render: () => <PaymentsHarness /> },
  collections: { label: 'Collections', render: () => <DcCollections /> },
  mobileScreens: { label: 'Mobile screens', render: () => <DcMobileScreens /> },
  notificationCenter: { label: 'Notification center', render: () => <DcNotificationCenter /> },
  funnelOrders: { label: 'Funnel orders', render: () => <DcFunnelOrders /> },
  wholesaleStorefront: { label: 'Wholesale page', render: () => <WholesaleStorefrontScreen /> },
  wholesaleCompanies: { label: 'Wholesale companies', render: () => <WholesaleCompaniesScreen /> },
  wholesaleCatalogs: { label: 'Wholesale catalogs', render: () => <WholesaleCatalogsScreen /> },
  wholesaleOrders: { label: 'Wholesale orders', render: () => <WholesaleOrdersScreen /> },
  orderProfit: { label: 'Order profitability', render: () => <DcOrderProfitability /> },
  expenses: { label: 'Expenses', render: () => <DcExpenses /> },
  dailyClosing: { label: 'Daily closing', render: () => <DcDailyClosing /> },
  partnerHub: { label: 'Partner hub', render: () => <DcPartnerHub /> },
  heroSlider: { label: 'Hero slider', render: () => <DcHeroSlider /> },
  menuControl: { label: 'Menu control', render: () => <DcMenuControl /> },
  legalPages: { label: 'Legal pages', render: () => <DcLegalPages /> },
  footwear: { label: 'Footwear page', render: () => <DcFootwearPage /> },
  branding: { label: 'Branding', render: () => <DcThemeBuilder /> },
  lookbooks: { label: 'Lookbooks', render: () => <DcLookbooks /> },
  reels: { label: 'Reels', render: () => <DcReels /> },
  blog: { label: 'Blog', render: () => <DcBlog /> },
  cms: { label: 'CMS pages', render: () => <DcCmsPages /> },
  landing: { label: 'Landing pages', render: () => <DcLandingPages /> },
  apiHealth: { label: 'API health', render: () => <DcApiHealth /> },
  workspace: { label: 'Google Workspace', render: () => <DcGoogleWorkspaceExtras tab="connect" /> },
  webhooks: { label: 'Webhooks', render: () => <DcWebhooks /> },
  seo: { label: 'SEO health', render: () => <DcSeoHealth /> },
  automation: { label: 'Automation rules', render: () => <DcAutomationRules /> },
  security: { label: 'Security center', render: () => <DcSecurityCenter /> },
  exports: { label: 'Export center', render: () => <DcExports /> },
  productNew: { label: 'Add product', render: () => <DcProductNew moduleHref="/dashboard/products" /> },
  inventory: { label: 'Inventory', render: () => <DcInventory /> },
  reviews: { label: 'Reviews', render: () => <DcProductReviews /> },
  packing: { label: 'Packing Station', render: () => <DcPackingStation /> },
  adminUsers: { label: 'Admin users', render: () => <DcAdminUsers /> },
  homePage: { label: 'Home page', render: () => <DcHomePage /> },
  wholesale: { label: 'Wholesale access requests', render: () => <WholesaleRequestsScreen /> },
  integrations: { label: 'Integrations', render: () => <DcAllIntegrations /> },
  settings: { label: 'Settings', render: () => <DcSettings /> },
}

function UploadIndicatorHarness() {
  useEffect(() => {
    const store = useUploadProgressStore.getState()
    store.start('h1', 'kaftan-front-13mb.jpg')
    store.patch('h1', { phase: 'uploading', percent: 62, savedBytes: 11_800_000 })
    store.start('h2', 'abaya-back.png')
    store.patch('h2', { phase: 'processing', percent: 100, savedBytes: 0 })
    store.start('h3', 'brand-mark.svg')
    store.patch('h3', { phase: 'done', percent: 100, savedBytes: 240_000 })
    store.start('h4', 'receipt-oct.heic')
    store.patch('h4', { phase: 'error', percent: 40, error: 'HEIC is not supported — export as JPEG' })
  }, [])
  return (
    <div style={{ minHeight: '60vh' }}>
      <p style={{ padding: 16, color: 'var(--ink-3)' }}>
        Four upload states, seeded. The indicator pins bottom-left.
      </p>
      <DcUploadIndicator />
    </div>
  )
}

/**
 * Settings sections take their draft from `SettingsShell`, which the harness has
 * no session for. This holds the draft locally so the section is interactive —
 * toggles flip, cards expand — while every save path stays a no-op.
 */
function PaymentsHarness() {
  const [draft, setDraft] = useState<AdminSettingsData>(() => ({
    ...EMPTY_SETTINGS,
    payments: { cod: true, bkash: true, sslcommerz: false, nagad: false },
  }))
  return (
    <PaymentsSection
      draft={draft}
      setDraft={setDraft}
      save={() => undefined}
      saving={false}
      apiOnline
    />
  )
}

export const HARNESS_SCREENS = Object.keys(SCREENS)

/**
 * Seeds a throwaway QueryClient so the screens render their `live` state.
 * `?state=empty` and `?state=error` exercise the other module states instead.
 */
function buildClient(state: string): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        staleTime: Infinity,
        // Nothing in the harness should ever reach the network.
        //
        // Caveat for the `notifications` screen: a hook that sets its own
        // `queryFn` and `refetchInterval` — as useNotificationsOverview does,
        // polling every 15s — outranks both of these defaults, so after ~15s
        // that screen swaps the fixture for its live-API error state. That is
        // the harness hitting its limit, not the tray misbehaving; grab the
        // screenshot in the first few seconds.
        queryFn: async () => {
          throw new Error('harness: no network')
        },
      },
    },
  })

  if (state === 'error') return client

  const empty = state === 'empty'
  const seed = <T,>(key: unknown[], live: T, blank: T) =>
    client.setQueryData(key, empty ? blank : live)

  // Media library: folder rail, storage panel and one page of the infinite list.
  seed(['media-folders'], fx.mediaFolders, { folders: [], tree: [] })
  seed(['media-storage'], fx.mediaStorage, {
    ...fx.mediaStorage,
    libraryBytes: 0,
    libraryAssets: 0,
    split: { indexedBytes: 0, derivativeBytes: 0, trashBytes: 0, orphanBytes: 0, orphanFiles: 0, trashAssets: 0 },
    byFolder: [],
    byType: [],
    largest: [],
  })
  seed(['categories'], fx.mediaCategories, [])
  for (const type of ['all', 'library', 'product', 'banner', 'category'] as const) {
    for (const folder of ['all', ...fx.mediaFolders.folders.map((row) => row.name)]) {
      seed(
        ['platform-media', { limit: 60, q: '', type, folder }],
        { pages: [fx.mediaLibrary], pageParams: [''] },
        { pages: [{ ...fx.mediaLibrary, assets: [] }], pageParams: [''] },
      )
    }
  }
  seed(['media-trash', ''], fx.mediaTrash, { assets: [], total: 0 })
  seed(['media-orphans'], fx.mediaOrphans, { ...fx.mediaOrphans, orphans: [], total: 0, totalBytes: 0, returned: 0 })
  for (const folder of ['all', ...fx.mediaFolders.folders.map((row) => row.name)]) {
    seed(['media-dupes', '', folder], fx.mediaDupes, { assets: [], total: 0 })
  }

  // Orders: the list, the stage counts and a session with full rights so the
  // selection bar's delete control is reachable.
  seed(
    ['orders', { sort: 'newest', page: 1, limit: 25 }],
    fx.orders,
    { orders: [], total: 0, page: 1, limit: 25 },
  )
  seed(['order-stats', ''], fx.orderStats, { total: 0, byStatus: {} })
  // Order drawer: each row's detail with a line item, so the Shopify-style
  // two-column order view has something to lay out.
  if (!empty) {
    for (const o of fx.orders.orders) {
      client.setQueryData(['order', o.id], {
        ...o,
        updatedAt: o.createdAt,
        items: [
          {
            id: `${o.id}-1`,
            productName: 'Noor Embroidered Abaya',
            productCode: 'SPL-ABY-221',
            sku: 'ABY-221-M-BLK',
            quantity: 1,
            price: o.subtotal,
            subtotal: o.subtotal,
            variant: { size: 'M', color: 'Black' },
          },
        ],
      })
    }
  }
  // Courier Hub: first page of shipments, the tallies and the provider strip.
  seed(
    ['courier-shipments', { page: 1, limit: 40 }],
    fx.courierShipments,
    { ...fx.courierShipments, items: [], total: 0 },
  )
  client.setQueryData(['courier-providers'], fx.courierProviders)
  // Product editor: the product plus the catalog lists its form reads.
  client.setQueryData(['product', 'pr1'], fx.productDetail)
  client.setQueryData(['product-versions', 'pr1'], fx.productVersions)
  client.setQueryData(['categories', 'tree'], fx.categoryTree)
  client.setQueryData(['collections'], fx.collectionsList)
  client.setQueryData(['brands'], fx.brandsList)
  client.setQueryData(['admin-session'], fx.adminSession)
  // Settings: a filled-in store so every section renders with real-looking values.
  client.setQueryData(['admin-settings'], {
    ...EMPTY_SETTINGS,
    store: { ...EMPTY_SETTINGS.store, name: 'SPLARO', email: 'hello@splaro.co', phone: '01700000000', domain: 'splaro.co' },
    contact: { email: 'hello@splaro.co', phone: '01700000000', whatsapp: '01700000000', address: 'Dhaka' },
    payments: { cod: true, bkash: true, sslcommerz: false, nagad: false },
    marquee: { enabled: true, items: [] },
  })

  // Settings → Infrastructure: one connected, one untested, one failed, one empty.
  client.setQueryData(['infrastructure-config', 'cloudflare_r2'], {
    configured: true,
    source: 'database',
    adminManaged: true,
    fields: { accessKey: '••••a1b2', secretKey: '••••c3d4', bucket: 'splaro-media', endpoint: 'https://r2.example.com', publicUrl: 'https://media.splaro.co' },
  })
  client.setQueryData(['infrastructure-config', 'steadfast'], {
    configured: true,
    source: 'database',
    adminManaged: true,
    lastTestStatus: 'success',
    webhookConfigured: true,
    callbackUrl: 'https://splaro.co/api/v1/webhooks/steadfast',
    callbackUrlLegacy: 'https://api.splaro.co/api/v1/courier/steadfast-webhook',
    fields: { apiKey: '••••e5f6', secretKey: '••••g7h8', baseUrl: 'https://portal.packzy.com/api/v1', webhookBearerToken: '••••i9j0' },
  })
  client.setQueryData(['infrastructure-config', 'pathao'], {
    configured: true,
    source: 'env',
    lastTestStatus: 'failed',
    fields: { clientId: 'pathao-client', clientSecret: '••••k1l2', username: 'ops@splaro.co', password: '••••', storeId: '1234' },
    fieldSources: { clientId: 'env' },
  })
  client.setQueryData(['infrastructure-config', 'redx'], { configured: false, source: 'none', fields: {} })

  seed(['procurement-overview'], fx.procurementOverview, { suppliers: [], orders: [], grns: [] })
  seed(['returns', undefined], fx.returns, [])
  seed(['returns'], fx.returns, [])
  seed(['wms-overview'], fx.wmsOverview, {
    warehouses: [],
    movements: [],
    transfers: [],
    stockSummary: { available: 0, reserved: 0, damaged: 0 },
  })
  seed(['coupons'], fx.coupons, { coupons: [], total: 0 })
  seed(['campaigns'], fx.campaigns, [])
  seed(['campaign-stats'], fx.campaignStats, {
    byStatus: [],
    byType: [],
    totalSent: 0,
    totalOpened: 0,
    totalClicked: 0,
    openRate: 0,
    clickRate: 0,
  })
  seed(['marketing-overview'], fx.marketingOverview, { ...fx.marketingOverview, smsLogs: [] })
  seed(['google-sheets-dashboard'], fx.sheetsDashboard, {
    ...fx.sheetsDashboard,
    sheets: [],
    stats: { total: 0, configured: 0, completed: 0, failed: 0, pending: 0 },
  })
  seed(['google-sync-logs'], fx.syncLogs, { items: [], total: 0, page: 1 })
  seed(['finance-dashboard'], fx.financeDashboard, {
    ...fx.financeDashboard,
    partners: [],
    expensesByCategory: [],
    pendingApprovals: 0,
  })
  for (const p of ['daily', 'weekly', 'monthly', 'yearly']) {
    seed(['profit-loss', p], fx.profitLoss, {
      ...fx.profitLoss,
      orderCount: 0,
      totals: {
        grossRevenue: 0,
        productCost: 0,
        courierCost: 0,
        packagingCost: 0,
        paymentGatewayFee: 0,
        discount: 0,
        returnLoss: 0,
        netProfit: 0,
      },
    })
  }
  for (const p of ['1d', '7d', '30d', '90d']) {
    seed(['dashboard-stats', p], fx.dashboardStats, {
      ...fx.dashboardStats,
      alerts: { codRiskOrders: 0, failedPayments: 0 },
    })
    seed(['dashboard-insights', p], fx.dashboardInsights, {
      topCategories: [],
      topProducts: [],
      paymentMix: [],
      paymentMixTotal: 0,
      recentActivities: [],
    })
  }
  seed(['orders', { limit: 50, page: 1 }], fx.ordersList, { ...fx.ordersList, orders: [], total: 0 })
  seed(['orders', { limit: 50 }], fx.ordersList, { ...fx.ordersList, orders: [], total: 0 })
  seed(['orders', { limit: 100 }], fx.ordersList, { ...fx.ordersList, orders: [], total: 0 })
  seed(['products', { limit: 200 }], fx.productsList, { ...fx.productsList, products: [], total: 0 })
  // Inventory reads the same catalog at its own page size; reviews have their own list.
  seed(['products', { limit: 100 }], fx.productsList, { ...fx.productsList, products: [], total: 0 })
  seed(['reviews', 'all'], fx.reviewsList, { reviews: [], total: 0, page: 1, totalPages: 1 })
  // Catalog screen: its own page params, plus the tallies above the table.
  seed(
    ['products', { sort: 'newest', page: 1, limit: 25 }],
    fx.productsList,
    { ...fx.productsList, products: [], total: 0 },
  )
  seed(['product-stats', '', ''], fx.productStats, {
    total: 0,
    published: 0,
    draft: 0,
    outOfStock: 0,
    lowStock: 0,
  })
  seed(['customers', { limit: 200, staff: 'hide' }], fx.customersList, { customers: [], total: 0 })
  seed(['inventory-alerts'], fx.inventoryAlerts, { lowStock: 0, outOfStock: 0 })
  for (const p of ['7d', '30d', '90d']) {
    seed(['revenue-series', p], fx.revenueSeries, { ...fx.revenueSeries, data: [] })
  }
  seed(['conversion-funnel', '30d'], fx.conversionFunnel, {
    ...fx.conversionFunnel,
    steps: fx.conversionFunnel.steps.map((s) => ({ ...s, count: 0 })),
  })
  seed(['daily-goal'], fx.dailyGoal, {
    goal: null,
    achieved: 0,
    orders: 0,
    percent: null,
    remaining: null,
  })
  seed(['courier-stats', 30], fx.courierStats, {
    byStatus: [],
    byProvider: [],
    recentFailed: [],
  })
  seed(['courier-stats'], fx.courierStats, { byStatus: [], byProvider: [], recentFailed: [] })
  seed(['payment-integrations'], fx.paymentIntegrations, { items: [] })
  // Funnel hub: the universe list, plus the catalogue its editor picks from.
  seed(['admin-funnels'], fx.funnelUniverses, [])
  seed(['admin-products-picker'], fx.funnelProductPicker, [])
  seed(['notifications-overview'], fx.notificationsOverview, {
    logs: [],
    summary: { total: 0, sent: 0, failed: 0, pending: 0, critical: 0, deliveredRate: 0 },
  })

  // Wholesale B2B: list views only (detail screens need the live API).
  const b2bOverview: B2bOverview = {
    activeCompanies: 2, pausedCompanies: 1, activeCatalogs: 2, requestedDrafts: 1, openDrafts: 1,
    newRequests: 3, orders30d: 4, revenue30d: 486_000, overdueOrders: 1,
  }
  const b2bCompanies: CompanyRow[] = [
    { id: 'c1', name: 'Aarong Fashion House', externalId: 'AFH-01', status: 'ACTIVE', paymentTerms: 'NET_30', depositPercent: 30, locationCount: 2, contactCount: 3, orderCount: 6, totalSpent: 912_000, mainContact: { name: 'Rafiq Hasan', phone: '01711000000' }, createdAt: '2026-11-02T10:00:00Z' },
    { id: 'c2', name: 'Chittagong Boutique Co.', externalId: null, status: 'ACTIVE', paymentTerms: 'DUE_ON_RECEIPT', depositPercent: 0, locationCount: 1, contactCount: 1, orderCount: 1, totalSpent: 64_000, mainContact: { name: 'Nusrat Jahan', phone: '01811000000' }, createdAt: '2026-11-20T10:00:00Z' },
    { id: 'c3', name: 'Dubai Modest Wear LLC', externalId: 'EXP-7', status: 'PAUSED', paymentTerms: 'NET_60', depositPercent: 50, locationCount: 1, contactCount: 0, orderCount: 0, totalSpent: 0, mainContact: null, createdAt: '2026-12-01T10:00:00Z' },
  ]
  const b2bCatalogs: CatalogRow[] = [
    { id: 'k1', title: 'Retail partners — 25% off', status: 'ACTIVE', adjustmentPercent: 25, allProducts: true, itemCount: 4, locations: [{ id: 'l1', name: 'Gulshan store', companyId: 'c1', companyName: 'Aarong Fashion House' }], updatedAt: '2026-12-05T10:00:00Z' },
    { id: 'k2', title: 'Export FOB list', status: 'DRAFT', adjustmentPercent: 35, allProducts: false, itemCount: 12, locations: [], updatedAt: '2026-12-08T10:00:00Z' },
  ]
  const b2bDrafts: DraftRow[] = [
    { id: 'd1', code: 'WD-1003', status: 'REQUESTED', source: 'STOREFRONT', company: { id: 'c1', name: 'Aarong Fashion House' }, location: { id: 'l1', name: 'Gulshan store' }, order: null, poNumber: 'PO-5521', lineCount: 3, units: 120, total: 148_800, createdAt: '2026-12-09T10:00:00Z' },
    { id: 'd2', code: 'WD-1002', status: 'OPEN', source: 'ADMIN', company: { id: 'c2', name: 'Chittagong Boutique Co.' }, location: { id: 'l3', name: 'GEC branch' }, order: null, poNumber: null, lineCount: 2, units: 40, total: 52_000, createdAt: '2026-12-07T10:00:00Z' },
    { id: 'd3', code: 'WD-1001', status: 'COMPLETED', source: 'ADMIN', company: { id: 'c1', name: 'Aarong Fashion House' }, location: { id: 'l1', name: 'Gulshan store' }, order: { id: 'o1', invoiceNumber: 'SPL-1042' }, poNumber: 'PO-5510', lineCount: 4, units: 200, total: 236_000, createdAt: '2026-11-28T10:00:00Z' },
  ]
  const draftCounts: Record<DraftStatus, number> = { REQUESTED: 1, OPEN: 1, COMPLETED: 1, CANCELLED: 0 }
  const b2bOrders: WholesaleOrderRow[] = [
    { id: 'o1', invoiceNumber: 'SPL-1042', status: 'CONFIRMED', paymentStatus: 'UNPAID', total: 236_000, advanceAmount: 70_800, paymentTerms: 'NET_30', paymentDueAt: '2026-12-01T10:00:00Z', purchaseOrderNumber: 'PO-5510', overdue: true, createdAt: '2026-11-01T10:00:00Z', company: { id: 'c1', name: 'Aarong Fashion House' }, companyLocation: { id: 'l1', name: 'Gulshan store' }, _count: { items: 4 } },
  ]
  seed(['b2b', 'overview'], b2bOverview, { ...b2bOverview, activeCompanies: 0, pausedCompanies: 0, activeCatalogs: 0, requestedDrafts: 0, openDrafts: 0, newRequests: 0, orders30d: 0, revenue30d: 0, overdueOrders: 0 })
  seed(['b2b', 'companies', 'all', ''], { companies: b2bCompanies }, { companies: [] })
  seed(['b2b', 'catalogs'], { catalogs: b2bCatalogs }, { catalogs: [] })
  seed(['b2b', 'drafts', 'all', ''], { drafts: b2bDrafts, counts: draftCounts }, { drafts: [], counts: { REQUESTED: 0, OPEN: 0, COMPLETED: 0, CANCELLED: 0 } })
  seed(['b2b', 'orders', 'all', ''], { orders: b2bOrders }, { orders: [] })

  return client
}

/**
 * `?sweep=1` walks every screen on its own, measuring layout overflow after
 * paint and parking the result in sessionStorage before hopping to the next.
 * The admin sends frame-blocking headers, so iframes cannot be used for this.
 */
function useSweep(screen: string, state: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const KEY = 'dc-sweep-results'
    const timer = window.setTimeout(() => {
      const width = document.documentElement.clientWidth
      const offenders: Array<{ tag: string; right: number; text: string }> = []
      document.querySelectorAll('.dc-root *').forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.right > width + 1) {
          offenders.push({
            tag: el.tagName,
            right: Math.round(r.right),
            text: (el.textContent ?? '').trim().slice(0, 40),
          })
        }
      })
      const crashed = document.body.innerText.includes('Admin panel error')
      const prev = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
      prev[`${screen}@${width}`] = {
        crashed,
        docScrollWidth: document.documentElement.scrollWidth,
        overflows: document.documentElement.scrollWidth > width + 1,
        offenders: offenders.length,
        worst: offenders.slice(0, 3),
        tables: document.querySelectorAll('table').length,
      }
      sessionStorage.setItem(KEY, JSON.stringify(prev))

      const order = Object.keys(SCREENS)
      const next = order[order.indexOf(screen) + 1]
      if (next) {
        window.location.href = `/dev-preview/screens?screen=${next}&state=${state}&sweep=1`
      } else {
        sessionStorage.setItem('dc-sweep-done', '1')
      }
    }, 1400)
    return () => window.clearTimeout(timer)
  }, [screen, state, enabled])
}

export function HarnessClient() {
  const params = useSearchParams()
  const screen = params.get('screen') ?? 'procurement'
  const state = params.get('state') ?? 'live'
  const entry = SCREENS[screen]

  const client = useMemo(() => buildClient(state), [state])
  useSweep(screen, state, params.get('sweep') === '1')

  return (
    <QueryClientProvider client={client}>
      {/* Same root class the real shell puts on, so the DC tokens resolve. */}
      <div
        className="dc-root"
        style={{
          minHeight: '100vh',
          background: 'var(--bg)',
          color: 'var(--ink)',
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
            paddingBottom: 12,
            borderBottom: '1px solid var(--line)',
          }}
        >
          {Object.entries(SCREENS).map(([key, s]) => (
            <a
              key={key}
              href={`/dev-preview/screens?screen=${key}&state=${state}`}
              style={{
                padding: '5px 10px',
                borderRadius: 99,
                border: `1px solid ${key === screen ? 'var(--violet-solid)' : 'var(--line)'}`,
                background: key === screen ? 'var(--violet-solid)' : 'transparent',
                color: key === screen ? 'var(--on-violet)' : 'var(--ink-2)',
                font: '600 11px/1.4 Inter, sans-serif',
              }}
            >
              {s.label}
            </a>
          ))}
        </div>
        {/* One screen per page on purpose: the screens each own page-level
            chrome, so stacking them is not a state the product ever renders. */}
        {entry ? entry.render() : <p>Unknown screen “{screen}”.</p>}
      </div>
    </QueryClientProvider>
  )
}
