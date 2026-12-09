/**
 * Sample payloads for the dev-only visual harness at `/__dev/screens`.
 *
 * These exist so the DC screens can be looked at — layout, spacing, dark mode,
 * table behaviour at phone width — without an admin session. They are seeded
 * into a QueryClient that lives only inside the harness, are never imported by
 * anything under `/dashboard`, and the route they serve returns 404 in a
 * production build. No product screen ever reads them.
 */

const now = Date.now()
const iso = (daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString()

export const procurementOverview = {
  suppliers: [
    {
      id: 's1',
      name: 'Islampur wholesale',
      phone: '01711204556',
      email: 'islampur@example.com',
      dueAmount: 184000,
      paidAmount: 656000,
      isActive: true,
    },
    {
      id: 's2',
      name: 'Tangail handloom',
      phone: '01755903664',
      email: null,
      dueAmount: 0,
      paidAmount: 432000,
      isActive: true,
    },
    {
      id: 's3',
      name: 'Dhaka trims & tags',
      phone: null,
      email: null,
      dueAmount: 12000,
      paidAmount: 108000,
      isActive: false,
    },
  ],
  orders: [
    {
      id: 'p1',
      poNumber: 'PO-0121',
      status: 'ORDERED',
      total: 216000,
      createdAt: iso(3),
      supplier: { name: 'Islampur wholesale' },
      items: [{ id: 'i1' }, { id: 'i2' }, { id: 'i3' }],
    },
    {
      id: 'p2',
      poNumber: 'PO-0118',
      status: 'PENDING',
      total: 144000,
      createdAt: iso(12),
      supplier: { name: 'Tangail handloom' },
      items: [{ id: 'i4' }],
    },
    {
      id: 'p3',
      poNumber: 'PO-0116',
      status: 'RECEIVED',
      total: 96000,
      createdAt: iso(20),
      supplier: { name: 'Islampur wholesale' },
      items: [{ id: 'i5' }, { id: 'i6' }],
    },
  ],
  grns: [
    {
      id: 'g1',
      grnNumber: 'GRN-0112',
      receivedAt: iso(4),
      notes: '24 units, no shortfall',
      purchaseOrder: { poNumber: 'PO-0116', supplier: { name: 'Islampur wholesale' } },
    },
  ],
}

export const returns = [
  {
    id: 'r1',
    rmaNumber: 'RMA-0219',
    orderId: 'o1',
    orderNumber: 'SPL-1036',
    customer: 'Farhana Akter',
    reason: 'Size too small',
    items: 'Noor Embroidered Abaya · M',
    amount: 18600,
    method: 'Refund' as const,
    status: 'pending' as const,
    updated: '2 days ago',
  },
  {
    id: 'r2',
    rmaNumber: 'RMA-0218',
    orderId: 'o2',
    orderNumber: 'SPL-1033',
    customer: 'Sabbir Rahman',
    reason: 'Colour differs from photo',
    items: 'Jamdani Weave Saree',
    amount: 27900,
    method: 'Exchange' as const,
    status: 'approved' as const,
    updated: 'yesterday',
  },
  {
    id: 'r3',
    rmaNumber: 'RMA-0217',
    orderId: 'o3',
    orderNumber: 'SPL-1029',
    customer: 'Tasnia Haque',
    reason: 'Damaged in transit',
    items: 'Rimjhim Chiffon Gown',
    amount: 19400,
    method: 'Refund' as const,
    status: 'received' as const,
    updated: '3 hours ago',
  },
  {
    id: 'r4',
    rmaNumber: 'RMA-0215',
    orderId: 'o4',
    orderNumber: 'SPL-1024',
    customer: 'Zarin Tasnim',
    reason: 'Changed her mind',
    items: 'Zohra Pearl Clutch',
    amount: 0,
    method: 'Store credit' as const,
    status: 'rejected' as const,
    updated: '4 days ago',
  },
]

export const wmsOverview = {
  warehouses: [
    {
      id: 'w1',
      name: 'Banani main',
      code: 'BAN-01',
      city: 'Dhaka',
      address: null,
      isActive: true,
      zones: [
        { racks: [{ bins: [{ availableQty: 1842, reservedQty: 142, damagedQty: 11 }] }] },
        { racks: [{ bins: [{ availableQty: 240, reservedQty: 0, damagedQty: 0 }] }] },
      ],
    },
    {
      id: 'w2',
      name: 'Chattogram hub',
      code: 'CTG-04',
      city: 'Chattogram',
      address: null,
      isActive: true,
      zones: [],
    },
  ],
  movements: [
    {
      id: 'm1',
      sku: 'SPL-KFT-014',
      reason: 'SALE',
      delta: -2,
      quantityBefore: 44,
      quantityAfter: 42,
      note: 'SPL-1038 packed',
      createdAt: iso(0),
    },
    {
      id: 'm2',
      sku: 'SPL-KRT-337',
      reason: 'PURCHASE',
      delta: 36,
      quantityBefore: 0,
      quantityAfter: 36,
      note: 'GRN-0112',
      createdAt: iso(1),
    },
    {
      id: 'm3',
      sku: 'SPL-ABY-221',
      reason: 'DAMAGE',
      delta: -3,
      quantityBefore: 35,
      quantityAfter: 32,
      note: 'water damage in transit',
      createdAt: iso(2),
    },
  ],
  transfers: [
    {
      id: 't1',
      status: 'IN_TRANSIT',
      notes: '24 units, shipped 2 days ago',
      createdAt: iso(2),
      fromWarehouse: { name: 'Banani main' },
      toWarehouse: { name: 'Uttara pop-up' },
      items: [{ id: 'ti1' }],
    },
    {
      id: 't2',
      status: 'PENDING',
      notes: '36 units, not shipped yet',
      createdAt: iso(0),
      fromWarehouse: { name: 'Islampur intake' },
      toWarehouse: { name: 'Banani main' },
      items: [{ id: 'ti2' }],
    },
  ],
  stockSummary: { available: 2418, reserved: 186, damaged: 24 },
}

export const coupons = {
  total: 4,
  coupons: [
    {
      id: 'c1',
      code: 'EID10',
      type: 'PERCENTAGE' as const,
      value: 10,
      minOrderAmount: null,
      maxDiscountAmount: null,
      usageLimit: 500,
      usedCount: 218,
      isActive: true,
      startsAt: null,
      expiresAt: new Date(now + 4 * 86_400_000).toISOString(),
    },
    {
      id: 'c2',
      code: 'WELCOME2',
      type: 'FIXED_AMOUNT' as const,
      value: 300,
      minOrderAmount: 2000,
      maxDiscountAmount: null,
      usageLimit: null,
      usedCount: 92,
      isActive: true,
      startsAt: null,
      expiresAt: null,
    },
    {
      id: 'c3',
      code: 'FREEDEL',
      type: 'FREE_SHIPPING' as const,
      value: 0,
      minOrderAmount: 3000,
      maxDiscountAmount: null,
      usageLimit: 200,
      usedCount: 178,
      isActive: true,
      startsAt: null,
      expiresAt: new Date(now + 40 * 86_400_000).toISOString(),
    },
    {
      id: 'c4',
      code: 'RAMADAN20',
      type: 'PERCENTAGE' as const,
      value: 20,
      minOrderAmount: null,
      maxDiscountAmount: 2000,
      usageLimit: 400,
      usedCount: 341,
      isActive: false,
      startsAt: null,
      expiresAt: iso(90),
    },
  ],
}

export const campaigns = [
  {
    id: 'k1',
    name: 'Eid Edit launch',
    type: 'EMAIL',
    status: 'SENT',
    subject: 'The Eid Edit is live — hand-finished in Dhaka',
    recipientType: 'ALL',
    totalSent: 4820,
    totalDelivered: 4712,
    totalOpened: 1284,
    totalClicked: 342,
    scheduledAt: null,
    sentAt: iso(6),
    createdAt: iso(8),
  },
  {
    id: 'k2',
    name: 'Winter preview teaser',
    type: 'SMS',
    status: 'SCHEDULED',
    subject: 'Winter drops Thursday',
    recipientType: 'LOYAL',
    totalSent: 0,
    totalDelivered: 0,
    totalOpened: 0,
    totalClicked: 0,
    scheduledAt: new Date(now + 2 * 86_400_000).toISOString(),
    sentAt: null,
    createdAt: iso(1),
  },
  {
    id: 'k3',
    name: 'VIP early access',
    type: 'WHATSAPP',
    status: 'DRAFT',
    subject: null,
    recipientType: 'HIGH_SPENDERS',
    totalSent: 0,
    totalDelivered: 0,
    totalOpened: 0,
    totalClicked: 0,
    scheduledAt: null,
    sentAt: null,
    createdAt: iso(2),
  },
]

export const campaignStats = {
  byStatus: [{ status: 'SENT', _count: 1 }],
  byType: [{ type: 'EMAIL', _count: 1 }],
  totalSent: 4820,
  totalOpened: 1284,
  totalClicked: 342,
  openRate: 26.6,
  clickRate: 7.1,
}

export const marketingOverview = {
  affiliates: [],
  campaigns: [],
  whatsappLogs: [],
  whatsappCampaigns: [],
  emailCampaigns: [],
  emailLogs: [],
  smsLogs: [
    {
      id: 'sm1',
      recipient: '01533907221',
      subject: null,
      body: 'আপনার SPLARO অর্ডার কনফার্ম হয়েছে। COD ডেলিভারির আগে কল আসবে।',
      status: 'DELIVERED',
      createdAt: iso(0),
    },
    {
      id: 'sm2',
      recipient: '01711204556',
      subject: null,
      body: 'Your SPLARO parcel is out for delivery today.',
      status: 'SENT',
      createdAt: iso(0),
    },
    {
      id: 'sm3',
      recipient: '1755903664',
      subject: null,
      body: 'Order shipped',
      status: 'FAILED',
      createdAt: iso(1),
    },
  ],
}

export const sheetsDashboard = {
  sheets: [
    {
      sheetType: 'ORDERS',
      configured: true,
      configuredVia: 'workspace' as const,
      lastSync: iso(0),
      lastStatus: 'COMPLETED',
      lastError: null,
    },
    {
      sheetType: 'HISAB',
      configured: true,
      configuredVia: 'env' as const,
      lastSync: iso(1),
      lastStatus: 'FAILED',
      lastError: 'Google API error 429: Quota exceeded for quota metric "Write requests"',
    },
    {
      sheetType: 'STOCK',
      configured: false,
      configuredVia: null,
      lastSync: null,
      lastStatus: null,
      lastError: null,
    },
  ],
  stats: { total: 3, configured: 2, completed: 1, failed: 1, pending: 0 },
  connection: {
    workspaceConnected: true,
    spreadsheetLinked: true,
    spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/example',
    googleEmail: 'splaro.bd@gmail.com',
    autoSyncEnabled: true,
    tokenHealth: 'HEALTHY',
    setupHref: '/dashboard/all-integrations',
  },
}

export const syncLogs = {
  items: [
    {
      id: 'j1',
      jobType: 'ORDERS_EXPORT',
      sheetTab: 'Orders',
      status: 'COMPLETED',
      rowNumber: 1042,
      errorMsg: null,
      retryCount: 0,
      syncedAt: iso(0),
      triggeredBy: 'cron',
      createdAt: iso(0),
    },
    {
      id: 'j2',
      jobType: 'DAILY_FINANCE',
      sheetTab: 'Hisab',
      status: 'FAILED',
      rowNumber: null,
      errorMsg: 'Google API error 429: Quota exceeded for quota metric "Write requests"',
      retryCount: 2,
      syncedAt: null,
      triggeredBy: 'splaro.bd@gmail.com',
      createdAt: iso(1),
    },
  ],
  total: 2,
  page: 1,
}

export const financeDashboard = {
  totals: { revenue: 2140800, expense: 412600, netProfit: 682400, dailyNetProfit: 24800 },
  partners: [
    { id: 'pa1', name: 'Rifat Hasan', slug: 'rifat', currentBalance: 307080, sharePercent: 45 },
    { id: 'pa2', name: 'Mahmud Alam', slug: 'mahmud', currentBalance: 238840, sharePercent: 35 },
    { id: 'pa3', name: 'Sumaiya Khan', slug: 'sumaiya', currentBalance: -13648, sharePercent: 20 },
  ],
  pendingApprovals: 3,
  recentActivity: [],
  expensesByCategory: [
    { category: 'Salary and wages', amount: 186000 },
    { category: 'Marketing · Meta ads', amount: 112400 },
    { category: 'Packaging', amount: 48200 },
    { category: 'Rent and utilities', amount: 45000 },
    { category: 'Other khoroch', amount: 21000 },
  ],
}

export const profitLoss = {
  period: { from: iso(30), to: iso(0) },
  totals: {
    grossRevenue: 2140800,
    productCost: 918400,
    courierCost: 127400,
    packagingCost: 48200,
    paymentGatewayFee: 19640,
    discount: 184600,
    returnLoss: 96500,
    netProfit: 746060,
  },
  orderCount: 1157,
}

export const dashboardStats = {
  revenue: { value: 2140800, change: 12.6 },
  orders: { value: 1157, change: -14.2 },
  customers: { value: 842, change: 8.1 },
  avgOrderValue: { value: 1850, change: -2.1 },
  alerts: { codRiskOrders: 4, failedPayments: 2 },
}

export const dashboardInsights = {
  topCategories: [
    { id: 'cat1', name: 'Abaya · Signature', image: null, revenue: 1284000, orders: 312, share: 60 },
    { id: 'cat2', name: 'Kaftan · Eid Edit', image: null, revenue: 486000, orders: 148, share: 22.7 },
    { id: 'cat3', name: 'Saree · Heritage', image: null, revenue: 370800, orders: 96, share: 17.3 },
  ],
  topProducts: [
    {
      rank: 1,
      id: 'pr1',
      name: 'Meherjaan Silk Kaftan',
      sku: 'SPL-KFT-014',
      sold: 186,
      revenue: 684200,
      trend: 18.4,
    },
    {
      rank: 2,
      id: 'pr2',
      name: 'Noor Embroidered Abaya',
      sku: 'SPL-ABY-221',
      sold: 142,
      revenue: 512400,
      trend: -6.2,
    },
    {
      rank: 3,
      id: 'pr3',
      name: 'Rangeen Cotton Kurti',
      sku: 'SPL-KRT-337',
      sold: 98,
      revenue: 196000,
      trend: 0,
    },
  ],
  paymentMix: [
    { name: 'Cash on delivery', value: 612, revenue: 1184200, count: 612 },
    { name: 'bKash', value: 318, revenue: 612400, count: 318 },
    { name: 'SSLCommerz', value: 164, revenue: 284600, count: 164 },
  ],
  paymentMixTotal: 1094,
  recentActivities: [
    { id: 'a1', type: 'order' as const, message: 'SPL-1038 placed by Farhana Akter', at: iso(0) },
    { id: 'a2', type: 'payment' as const, message: 'bKash payment failed on SPL-1037', at: iso(0) },
    { id: 'a3', type: 'shipping' as const, message: '9 parcels handed to Steadfast', at: iso(1) },
  ],
}

export const ordersList = {
  orders: [
    {
      id: 'o1',
      invoiceNumber: 'SPL-1038',
      shippingName: 'Farhana Akter',
      shippingPhone: '01733448275',
      shippingCity: 'Dhaka',
      total: 18600,
      status: 'PROCESSING',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      isCodRisk: true,
      createdAt: iso(0),
      updatedAt: iso(0),
      items: [],
    },
    {
      id: 'o2',
      invoiceNumber: 'SPL-1037',
      shippingName: 'Sabbir Rahman',
      shippingPhone: '01755903664',
      shippingCity: 'Chattogram',
      total: 27900,
      status: 'PACKED',
      paymentMethod: 'bKash',
      paymentStatus: 'PAID',
      isCodRisk: false,
      createdAt: iso(1),
      updatedAt: iso(0),
      items: [],
    },
    {
      id: 'o3',
      invoiceNumber: 'SPL-1035',
      shippingName: 'Tasnia Haque',
      shippingPhone: '01611902774',
      shippingCity: 'Dhaka',
      total: 19400,
      status: 'SHIPPED',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      isCodRisk: false,
      createdAt: iso(2),
      updatedAt: iso(1),
      items: [],
    },
    {
      id: 'o4',
      invoiceNumber: 'SPL-1030',
      shippingName: 'Nabila Karim',
      shippingPhone: '01912330118',
      shippingCity: 'Sylhet',
      total: 6800,
      status: 'DELIVERED',
      paymentMethod: 'SSLCommerz',
      paymentStatus: 'PAID',
      isCodRisk: false,
      createdAt: iso(6),
      updatedAt: iso(3),
      items: [],
    },
  ],
  total: 4,
  page: 1,
  totalPages: 1,
}

/** Deliberately mixed: a VIP, a repeat buyer, a blocked account, and two
 *  zero-order throwaways of the kind the delete sweep exists to clear. */
export const customersList = {
  customers: [
    {
      id: 'c1',
      firstName: 'Farhana',
      lastName: 'Akter',
      phone: '01711204556',
      email: 'farhana@example.com',
      loyaltyTier: 'PLATINUM',
      totalOrders: 14,
      totalSpent: 184200,
      avgOrderValue: 13157,
      codRiskScore: 8,
      vipScore: 92,
      createdAt: iso(120),
      lastOrderDate: iso(2),
      isBlocked: false,
    },
    {
      id: 'c2',
      firstName: 'Sadia',
      lastName: 'Rahman',
      phone: '01755903664',
      email: null,
      loyaltyTier: 'GOLD',
      totalOrders: 5,
      totalSpent: 46800,
      avgOrderValue: 9360,
      codRiskScore: 22,
      vipScore: 54,
      createdAt: iso(88),
      lastOrderDate: iso(9),
      isBlocked: false,
    },
    {
      id: 'c3',
      firstName: 'Rakib',
      lastName: 'Hasan',
      phone: '01822114466',
      email: 'rakib@example.com',
      loyaltyTier: 'BRONZE',
      totalOrders: 3,
      totalSpent: 12400,
      avgOrderValue: 4133,
      codRiskScore: 71,
      vipScore: 11,
      createdAt: iso(40),
      lastOrderDate: iso(14),
      isBlocked: true,
    },
    {
      id: 'c4',
      firstName: 'Test',
      lastName: 'Order',
      phone: '01300000001',
      email: null,
      loyaltyTier: 'BRONZE',
      totalOrders: 0,
      totalSpent: 0,
      avgOrderValue: 0,
      codRiskScore: 0,
      vipScore: 0,
      createdAt: iso(3),
      lastOrderDate: null,
      isBlocked: false,
    },
    {
      id: 'c5',
      firstName: 'Asdf',
      lastName: '',
      phone: '01300000002',
      email: null,
      loyaltyTier: 'BRONZE',
      totalOrders: 0,
      totalSpent: 0,
      avgOrderValue: 0,
      codRiskScore: 0,
      vipScore: 0,
      createdAt: iso(1),
      lastOrderDate: null,
      isBlocked: false,
    },
  ],
  total: 5,
}

export const productsList = {
  products: [
    {
      id: 'pr1',
      name: 'Meherjaan Silk Kaftan',
      sku: 'SPL-KFT-014',
      basePrice: 3680,
      isPublished: true,
      status: 'PUBLISHED',
      lowStockThreshold: 5,
      category: { id: 'cat1', name: 'Kaftan · Eid Edit' },
      _count: { variants: 4 },
      variants: [{ stock: 12 }, { stock: 9 }, { stock: 6 }, { stock: 4 }],
    },
    {
      id: 'pr2',
      name: 'Noor Embroidered Abaya',
      sku: 'SPL-ABY-221',
      basePrice: 4290,
      isPublished: true,
      status: 'PUBLISHED',
      lowStockThreshold: 5,
      category: { id: 'cat2', name: 'Abaya · Signature' },
      _count: { variants: 3 },
      variants: [{ stock: 2 }, { stock: 1 }, { stock: 0 }],
    },
    {
      id: 'pr3',
      name: 'Rangeen Cotton Kurti',
      sku: 'SPL-KRT-337',
      basePrice: 1980,
      isPublished: false,
      status: 'DRAFT',
      lowStockThreshold: 5,
      category: null,
      _count: { variants: 2 },
      variants: [{ stock: 24 }, { stock: 18 }],
    },
    {
      id: 'pr4',
      name: 'Sample upload — delete me',
      sku: null,
      basePrice: 0,
      isPublished: false,
      status: 'DRAFT',
      lowStockThreshold: 5,
      category: null,
      _count: { variants: 0 },
      variants: [],
    },
  ],
  total: 4,
  page: 1,
  totalPages: 1,
}

/** One of each severity, so the tray's colour rules are all exercised. */
export const notificationsOverview = {
  logs: [
    {
      id: 'n1',
      channel: 'IN_APP',
      recipient: '/dashboard/orders/SPL-1038',
      subject: 'New order · SPL-1038',
      body: 'Farhana Akter · ৳4,290 · Cash on delivery',
      status: 'DELIVERED',
      level: 'critical' as const,
      createdAt: new Date(now - 4 * 60_000).toISOString(),
    },
    {
      id: 'n2',
      channel: 'IN_APP',
      recipient: '/dashboard/inventory',
      subject: 'Low stock: SPL-ABY-221',
      body: 'Noor Embroidered Abaya (SPL-ABY-221) — only 1 left',
      status: 'DELIVERED',
      level: 'warn' as const,
      createdAt: new Date(now - 46 * 60_000).toISOString(),
    },
    {
      id: 'n3',
      channel: 'IN_APP',
      recipient: '/dashboard/automation/google-sheets-sync',
      subject: 'Google Sheets sync failed: order',
      body: 'Request had insufficient authentication scopes',
      status: 'DELIVERED',
      level: 'critical' as const,
      createdAt: new Date(now - 2 * 3_600_000).toISOString(),
    },
    {
      id: 'n4',
      channel: 'IN_APP',
      recipient: '/dashboard/customers?search=01755903664',
      subject: 'New customer · Sadia Rahman',
      body: '01755903664 · Website signup',
      status: 'DELIVERED',
      level: 'info' as const,
      createdAt: new Date(now - 5 * 3_600_000).toISOString(),
    },
    {
      id: 'n5',
      channel: 'SMS',
      recipient: '01711204556',
      subject: 'Order shipped SPL-1035',
      body: 'Your parcel is on the way',
      status: 'FAILED',
      level: 'info' as const,
      createdAt: new Date(now - 9 * 3_600_000).toISOString(),
    },
  ],
  summary: { total: 5, sent: 4, failed: 1, pending: 0, critical: 2, deliveredRate: 80 },
}

/** 30 zero-filled days with a believable weekend rhythm, as the API returns them. */
export const revenueSeries = {
  data: Array.from({ length: 30 }, (_, i) => {
    const day = new Date(now - (29 - i) * 86_400_000)
    const weekend = day.getDay() === 5 || day.getDay() === 6
    const base = weekend ? 78_000 : 42_000
    const wobble = ((i * 37) % 23) * 1_400
    const quiet = i === 11 || i === 19
    return {
      date: day.toISOString().slice(0, 10),
      revenue: quiet ? 0 : base + wobble,
      orders: quiet ? 0 : Math.round((base + wobble) / 3_600),
    }
  }),
  period: '30d',
  group: 'day',
}

export const conversionFunnel = {
  period: '30d',
  steps: [
    { label: 'Carts created', count: 1_284 },
    { label: 'Orders placed', count: 1_157 },
    { label: 'Orders confirmed', count: 1_094 },
    { label: 'Delivered', count: 902 },
  ],
}

export const dailyGoal: {
  goal: number | null
  achieved: number
  orders: number
  percent: number | null
  remaining: number | null
} = {
  goal: 150_000,
  achieved: 124_600,
  orders: 34,
  percent: 83,
  remaining: 25_400,
}

export const inventoryAlerts = {
  lowStock: 3,
  outOfStock: 1,
}

export const courierStats = {
  byStatus: [
    { status: 'IN_TRANSIT', _count: 41 },
    { status: 'DELIVERED', _count: 38 },
  ],
  byProvider: [{ provider: 'steadfast', _count: 79 }],
  recentFailed: [
    {
      id: 'f1',
      orderId: 'o9',
      provider: 'steadfast',
      failureReason: 'Invalid recipient phone',
      order: { invoiceNumber: 'SPL-1031', shippingName: 'Rina Akter' },
    },
  ],
}

/** Settings → Payments: one gateway live, one with keys but off, one untouched. */
export const paymentIntegrations = {
  items: [
    {
      provider: 'bkash',
      configured: true,
      source: 'database' as const,
      adminManaged: true,
      fields: {
        appKey: '••••••••',
        appSecret: '••••••••',
        username: 'splaro_live',
        password: '••••••••',
      },
    },
    {
      provider: 'nagad',
      configured: true,
      source: 'env' as const,
      fields: {
        merchantId: '683002007104225',
        merchantNumber: '01905010205',
        publicKey: '••••••••',
        privateKey: '••••••••',
      },
    },
    {
      provider: 'sslcommerz',
      configured: false,
      source: 'none' as const,
      fields: {},
    },
  ],
}

/** Media library — folder tree, storage measurements and a page of assets. */
export const mediaFolders = {
  folders: [
    { name: 'media', label: 'General / Hero', count: 12, bytes: 1_140_000_000, builtIn: true, parentSlug: null },
    { name: 'men', label: 'Men', count: 41, bytes: 2_610_000_000, builtIn: true, parentSlug: null },
    { name: 'women', label: 'Women', count: 33, bytes: 1_940_000_000, builtIn: true, parentSlug: null },
    { name: 'kids', label: 'Kids', count: 14, bytes: 740_000_000, builtIn: true, parentSlug: null },
    { name: 'footwear', label: 'Footwear', count: 18, bytes: 512_000_000, builtIn: true, parentSlug: null },
    { name: 'accessories', label: 'Accessories', count: 8, bytes: 233_000_000, builtIn: true, parentSlug: null },
    { name: 'eid-2026', label: 'Eid 2026', count: 6, bytes: 96_000_000, builtIn: false, parentSlug: null },
    { name: 'eid-2026/lookbook', label: 'Lookbook', count: 4, bytes: 41_000_000, builtIn: false, parentSlug: 'eid-2026' },
    { name: 'winter-sale', label: 'Winter Sale', count: 0, bytes: 0, builtIn: false, parentSlug: null },
  ],
  tree: [] as unknown[],
}
// The rail rebuilds nesting from `parentSlug` when `tree` is empty, which is the
// same path an older API takes.

export const mediaStorage = {
  volume: {
    path: '/var/www/splaro-shared/uploads',
    totalBytes: 214_748_364_800,
    freeBytes: 152_000_000_000,
    usedBytes: 62_748_364_800,
    quotaBytes: 214_748_364_800,
  },
  disk: {
    bytes: 7_960_000_000,
    files: 4812,
    available: true,
    truncated: false,
    scannedAt: new Date(now - 120_000).toISOString(),
  },
  libraryBytes: 7_420_000_000,
  libraryAssets: 132,
  split: {
    indexedBytes: 3_140_000_000,
    derivativeBytes: 4_280_000_000,
    trashBytes: 612_000_000,
    orphanBytes: 284_000_000,
    orphanFiles: 96,
    trashAssets: 38,
  },
  byFolder: [
    { slug: 'men', label: 'Men', bytes: 2_610_000_000, count: 41 },
    { slug: 'women', label: 'Women', bytes: 1_940_000_000, count: 33 },
    { slug: 'media', label: 'General / Hero', bytes: 1_140_000_000, count: 12 },
    { slug: 'kids', label: 'Kids', bytes: 740_000_000, count: 14 },
    { slug: 'footwear', label: 'Footwear', bytes: 512_000_000, count: 18 },
    { slug: 'accessories', label: 'Accessories', bytes: 233_000_000, count: 8 },
    { slug: 'eid-2026', label: 'Eid 2026', bytes: 96_000_000, count: 6 },
  ],
  byType: [
    { kind: 'image', bytes: 6_100_000_000, count: 118 },
    { kind: 'video', bytes: 980_000_000, count: 4 },
    { kind: 'pdf', bytes: 210_000_000, count: 6 },
    { kind: 'svg', bytes: 12_000_000, count: 4 },
  ],
  byMonth: Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - (11 - index), 1))
    const cumulative = [1.1, 1.6, 2.0, 2.9, 3.3, 3.8, 4.4, 5.0, 5.4, 6.1, 6.9, 7.42][index] ?? 0
    return {
      month: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`,
      bytes: Math.round(cumulative * 1e9 * 0.08),
      count: 6 + index,
      cumulativeBytes: Math.round(cumulative * 1e9),
      cumulativeAssets: 20 + index * 9,
    }
  }),
  largest: [
    {
      id: 'm1',
      name: 'Eid hero master',
      path: '/uploads/media/1700000000000-abc123.webp',
      url: '/uploads/media/1700000000000-abc123.webp',
      publicUrl: 'https://splaro.co/uploads/media/1700000000000-abc123.webp',
      folder: 'media',
      kind: 'image',
      bytes: 184_000_000,
    },
  ],
}

export const mediaLibrary = {
  stats: { total: 132, library: 96, products: 28, banners: 6, categories: 2, missingAlt: 3 },
  assets: Array.from({ length: 12 }, (_, index) => ({
    id: `media-${index + 1}`,
    type: 'library',
    name: `Studio shot ${index + 1}`,
    url: `/uploads/media/17000000000${String(index).padStart(2, '0')}-abc123.webp`,
    altText: index % 4 === 0 ? '' : `Studio shot ${index + 1}`,
    source: iso(index),
    updated: iso(index),
    folder: ['media', 'men', 'women', 'eid-2026', 'kids'][index % 5] ?? 'media',
    mimeType: 'image/webp',
    sizeBytes: 420_000 + index * 31_000,
    width: index % 3 === 0 ? 900 : 2000,
    height: index % 3 === 0 ? 600 : 1400,
    kind: 'image',
  })),
  pageInfo: { hasMore: false, nextCursor: null },
}

export const mediaCategories = [
  { id: 'c1', name: 'Panjabi', slug: 'panjabi', isActive: true },
  { id: 'c2', name: 'Saree', slug: 'saree', isActive: true },
  { id: 'c3', name: 'Winter Sale', slug: 'winter-sale', isActive: true },
  { id: 'c4', name: 'Kids', slug: 'kids', isActive: true },
]

/** Trash / duplicate / orphan rows for the maintenance panes. */
export const mediaTrash = {
  assets: Array.from({ length: 4 }, (_, index) => ({
    id: `trash-${index + 1}`,
    storeId: 'store-1',
    name: `Retired banner ${index + 1}`,
    path: `/uploads/media/16999999999${index}-old.webp`,
    url: `/uploads/media/16999999999${index}-old.webp`,
    publicUrl: `https://splaro.co/uploads/media/16999999999${index}-old.webp`,
    altText: 'Retired banner',
    folder: 'media',
    mimeType: 'image/webp',
    sizeBytes: 900_000 + index * 40_000,
    width: 1600,
    height: 900,
    contentHash: `old-${index}`,
    kind: 'image',
    deletedAt: iso(index * 9 + 1),
    createdAt: iso(90),
    updatedAt: iso(index * 9 + 1),
  })),
  total: 4,
}

export const mediaDupes = {
  assets: [
    {
      id: 'dupe-new',
      storeId: 'store-1',
      name: 'Eid hero',
      path: '/uploads/media/1700000001111-aaa.webp',
      url: '/uploads/media/1700000001111-aaa.webp',
      publicUrl: '',
      altText: 'Eid hero',
      folder: 'media',
      mimeType: 'image/webp',
      sizeBytes: 640_000,
      width: 1600,
      height: 900,
      contentHash: 'same-hash',
      kind: 'image',
      deletedAt: null,
      createdAt: iso(1),
      updatedAt: iso(1),
    },
    {
      id: 'dupe-mid',
      storeId: 'store-1',
      name: 'Eid hero copy',
      path: '/uploads/media/1700000002222-bbb.webp',
      url: '/uploads/media/1700000002222-bbb.webp',
      publicUrl: '',
      altText: 'Eid hero',
      folder: 'men',
      mimeType: 'image/webp',
      sizeBytes: 640_000,
      width: 1600,
      height: 900,
      contentHash: 'same-hash',
      kind: 'image',
      deletedAt: null,
      createdAt: iso(12),
      updatedAt: iso(12),
    },
    {
      id: 'dupe-old',
      storeId: 'store-1',
      name: 'Eid hero old',
      path: '/uploads/media/1700000003333-ccc.webp',
      url: '/uploads/media/1700000003333-ccc.webp',
      publicUrl: '',
      altText: 'Eid hero',
      folder: 'women',
      mimeType: 'image/webp',
      sizeBytes: 640_000,
      width: 1600,
      height: 900,
      contentHash: 'same-hash',
      kind: 'image',
      deletedAt: null,
      createdAt: iso(40),
      updatedAt: iso(40),
    },
  ],
  total: 3,
}

export const mediaOrphans = {
  orphans: [
    {
      familyKey: '/uploads/products/1700000009999-zzz',
      path: '/uploads/products/1700000009999-zzz.webp',
      paths: ['/uploads/products/1700000009999-zzz.webp', '/uploads/products/1700000009999-zzz.w640.webp'],
      bytes: 184_000_000,
      files: 2,
      modifiedAt: iso(3),
      pending: false,
      purgeSafe: true,
    },
    {
      familyKey: '/uploads/media/1700000008888-yyy',
      path: '/uploads/media/1700000008888-yyy.pending',
      paths: ['/uploads/media/1700000008888-yyy.pending'],
      bytes: 2_400_000,
      files: 1,
      modifiedAt: new Date(now - 60_000).toISOString(),
      pending: true,
      purgeSafe: false,
    },
  ],
  total: 2,
  totalBytes: 186_400_000,
  returned: 2,
  scannedAt: new Date(now - 120_000).toISOString(),
  available: true,
  truncated: false,
}

/** Two universes for the funnel list, and the catalogue the editor picks from. */
export const funnelUniverses = [
  {
    id: 'fun-1',
    name: 'SPLARO Lifestyle Drop',
    slug: 'lifestyle',
    subdomain: 'lifestyle',
    domain: null,
    isActive: true,
    themePreset: 'imperial-purple',
    themeName: 'Imperial Violet Matrix',
    activeProductId: 'prd-1',
    headline: 'STEP OUT OF THE ORDINARY',
    subheadline: 'Limited Edition Masterpiece Drop · Only 100 Pieces Worldwide',
    ctaText: 'অর্ডার কনফার্ম করুন (ক্যাশ অন ডেলিভারি)',
    bulletPoints: ['100% original fabric', '3-day easy return', 'Cash on delivery'],
    whatsappNumber: '01905010205',
    deliveryInsideDhaka: 60,
    deliveryOutsideDhaka: 120,
    ordersCount: 148,
    productsCount: 1,
  },
  {
    id: 'fun-2',
    name: 'Eid Edit Drop',
    slug: 'eid-edit',
    subdomain: null,
    domain: 'eidedit.shop',
    isActive: false,
    themePreset: 'cyber-lime',
    activeProductId: 'prd-2',
    headline: 'THE EID EDIT',
    bulletPoints: [],
    ordersCount: 0,
    productsCount: 1,
  },
]

export const funnelProductPicker = [
  {
    id: 'prd-1',
    name: 'Meherjaan Silk Kaftan',
    description: 'Hand-finished silk kaftan cut for Dhaka summers.',
    schemaMarkup: { nameBn: 'মেহেরজান সিল্ক কাফতান' },
    basePrice: 3450,
    compareAtPrice: 4950,
    status: 'ACTIVE',
    sku: 'SPL-KFT-014',
    productCode: 'KFT014',
    images: [{ url: '/uploads/media/kaftan.webp' }],
    variants: [{ id: 'v1', stock: 12, size: 'M' }],
  },
  {
    id: 'prd-2',
    name: 'Noor Embroidered Abaya',
    description: 'Machine-embroidered abaya with a soft inner lining.',
    schemaMarkup: { nameBn: 'নূর এমব্রয়ডারড আবায়া' },
    basePrice: 5200,
    compareAtPrice: null,
    status: 'ACTIVE',
    sku: 'SPL-ABY-221',
    productCode: 'ABY221',
    images: [{ url: '/uploads/media/abaya.webp' }],
    variants: [{ id: 'v2', stock: 4, size: 'L' }],
  },
]

/** Orders list — enough rows to exercise every stage, courier state and tone. */
const ORDER_SEED: Array<[string, string, string, string, string, number, number, string | null]> = [
  ['SPL-1042', 'Nusrat Jahan', '01711204556', 'bKash', 'PENDING', 12400, 0, null],
  ['SPL-1041', 'Rumana Akter', '01822903661', 'COD', 'CONFIRMED', 2890, 0, null],
  ['SPL-1040', 'Tanvir Hasan', '01933115578', 'COD', 'PROCESSING', 8600, 1, null],
  ['SPL-1039', 'Sadia Islam', '01644220097', 'Nagad', 'PACKED', 14050, 1, null],
  ['SPL-1038', 'Mehedi Hasan', '01577881203', 'COD', 'SHIPPED', 9260, 2, 'STD-884102'],
  ['SPL-1037', 'Farhana Yasmin', '01311447790', 'bKash', 'DELIVERED', 6400, 3, 'STD-884077'],
  ['SPL-1036', 'Imran Kabir', '01799002244', 'COD', 'CANCELLED', 3200, 4, null],
  ['SPL-1035', 'Shabnam Ara', '01855667711', 'SSLCommerz', 'RETURNED', 11800, 6, 'STD-883901'],
]

export const orders = {
  orders: ORDER_SEED.map(([invoiceNumber, name, phone, pay, status, total, daysAgo, track], i) => ({
    id: `ord-${i + 1}`,
    invoiceNumber,
    shippingName: name,
    shippingPhone: phone,
    shippingAddress: 'Mirpur 10, Dhaka',
    paymentMethod: pay,
    paymentStatus: status === 'DELIVERED' ? 'PAID' : 'PENDING',
    status,
    total,
    subtotal: total - 80,
    deliveryCharge: 80,
    createdAt: iso(daysAgo),
    trafficSource: i === 0 ? 'D2C_FUNNEL' : 'ORGANIC',
    landingPage: i === 0 ? 'Lifestyle Drop' : null,
    items: [],
    courier: track ? { provider: 'Steadfast', consignmentId: track, trackingCode: track } : null,
  })),
  total: 1274,
  page: 1,
  limit: 25,
}

export const orderStats: { total: number; byStatus: Record<string, number> } = {
  total: 1274,
  byStatus: {
    PENDING: 9,
    CONFIRMED: 14,
    PROCESSING: 7,
    PACKED: 12,
    SHIPPED: 59,
    DELIVERED: 1121,
    CANCELLED: 34,
    RETURNED: 18,
  },
}

/** A session with full rights, so permission-gated controls are visible. */
export const adminSession = {
  id: 'harness-admin',
  email: 'harness@splaro.local',
  name: 'Harness Owner',
  role: 'SUPER_ADMIN',
  permissions: ['*'],
}

/** Tallies above the catalog table — matches `productsList` above. */
export const productStats = {
  total: 196,
  published: 168,
  draft: 24,
  outOfStock: 4,
  lowStock: 11,
}

/** Courier Hub — shipments, tallies and the provider list behind the strip. */
export const courierShipments = {
  items: [
    ['cs1', 'SPL-1038', 'Mehedi Hasan', '01577881203', 'STEADFAST', 'IN_TRANSIT', 'STD-884102'],
    ['cs2', 'SPL-1037', 'Farhana Yasmin', '01311447790', 'STEADFAST', 'DELIVERED', 'STD-884077'],
    ['cs3', 'SPL-1035', 'Shabnam Ara', '01855667711', 'PATHAO', 'RETURNED', 'PTH-55120'],
    ['cs4', 'SPL-1034', 'Jahirul Islam', '01722003311', 'REDX', 'PENDING', null],
  ].map(([id, invoiceNumber, name, phone, provider, status, track]) => ({
    id: id as string,
    orderId: `ord-${id}`,
    provider: provider as string,
    status: status as string,
    consignmentId: track as string | null,
    trackingCode: track as string | null,
    failureReason:
      status === 'RETURNED'
        ? 'Customer refused the parcel'
        : status === 'IN_TRANSIT'
          ? 'Held by Steadfast — usually an address or payment question. Contact their support.'
          : null,
    createdAt: iso(2),
    updatedAt: iso(1),
    order: {
      invoiceNumber: invoiceNumber as string,
      shippingName: name as string,
      shippingPhone: phone as string,
      shippingAddress: 'Mirpur 10, Dhaka',
      status: 'SHIPPED',
    },
  })),
  total: 4,
  page: 1,
  limit: 40,
}


export const courierProviders = {
  providers: [
    { value: 'STEADFAST', label: 'Steadfast Courier', recommended: true, configured: true },
    { value: 'PATHAO', label: 'Pathao Courier', recommended: false, configured: true },
    { value: 'REDX', label: 'REDX', recommended: false, configured: false },
    { value: 'PAPERFLY', label: 'Paperfly', recommended: false, configured: false },
    { value: 'SUNDARBAN', label: 'Sundarban Courier', recommended: false, configured: false },
    { value: 'SA_PARIBAHAN', label: 'SA Paribahan', recommended: false, configured: false },
  ],
}

/** Customer 360 — the profile component takes its customer as a prop. */
export const customerProfile = {
  id: 'cus-1',
  customerCode: 'spl-c-0042',
  firstName: 'Nusrat',
  lastName: 'Jahan',
  phone: '01711204556',
  email: 'nusrat.jahan@example.com',
  firstVisitDate: iso(210).slice(0, 10),
  signupDate: iso(200).slice(0, 10),
  lastLogin: iso(1),
  lastDevice: 'iPhone 14 · Safari',
  lastIp: '103.108.144.21',
  fraudSignals: {
    lastIp: '103.108.144.21',
    lastDeviceIdMasked: 'd4•••••a7',
    lastDeviceSummary: 'iPhone 14 · Safari 17',
    sameIpOrderCount: 3,
    sameDeviceOrderCount: 3,
    distinctPhonesOnDevice: 1,
    distinctPhonesOnIp: 2,
    firstSeenAt: iso(200),
    lastSeenAt: iso(1),
    flags: ['Two phone numbers seen on this IP'],
    captured: true,
  },
  totalOrders: 7,
  totalSpent: 68400,
  avgOrderValue: 9771,
  lastOrderDate: iso(4),
  loyaltyPoints: 1840,
  loyaltyTier: 'GOLD',
  vipScore: 84,
  codRiskScore: 22,
  tags: ['Regular Buyer', 'Prefers Phone Confirm'],
  adminNotes: 'Always confirms on WhatsApp before dispatch.',
  isBlocked: false,
  authProvider: 'google',
  googleLinked: true,
  emailVerified: true,
  addresses: [{ label: 'Home', city: 'Mirpur', district: 'Dhaka', division: 'Dhaka' }],
  orders: [
    { id: 'o1', invoiceNumber: 'SPL-1042', total: 12400, status: 'PENDING', paymentMethod: 'bKash', createdAt: iso(0) },
    { id: 'o2', invoiceNumber: 'SPL-1012', total: 9260, status: 'DELIVERED', paymentMethod: 'COD', createdAt: iso(26) },
    { id: 'o3', invoiceNumber: 'SPL-0988', total: 14050, status: 'DELIVERED', paymentMethod: 'COD', createdAt: iso(61) },
  ],
  activityNotes: [
    { id: 'a1', body: 'Asked for Jamdani restock date.', createdAt: iso(3) },
    { id: 'a2', body: 'Return collected for SPL-0975.', createdAt: iso(40) },
  ],
}

/** Product editor — one product plus the catalog lists its form reads. */
export const productDetail = {
  id: 'pr1',
  name: 'Meherjaan Silk Kaftan',
  nameBn: 'মেহেরজান সিল্ক কাফতান',
  slug: 'meherjaan-silk-kaftan',
  description: 'Hand-finished silk kaftan with a relaxed drape.',
  shortDescription: 'Hand-finished silk kaftan.',
  schemaMarkup: { descriptionBn: 'হাতে ফিনিশ করা সিল্ক কাফতান।' },
  sku: 'SPL-KFT-014',
  productCode: '895765',
  basePrice: 3680,
  compareAtPrice: 4200,
  costPrice: 1900,
  status: 'PUBLISHED',
  isPublished: true,
  isFeatured: true,
  lowStockThreshold: 5,
  fabricContent: 'Mulberry silk',
  fitType: 'Relaxed',
  occasion: 'Eid',
  categoryId: 'cat1',
  category: { id: 'cat1', name: 'Kaftan · Eid Edit', slug: 'kaftan-eid-edit' },
  brandId: null,
  collections: [],
  images: [
    { id: 'i1', url: '/images/logo/splaro-logo-black-premium.webp', position: 0, alt: 'Front' },
  ],
  variants: [
    { id: 'v1', size: 'M', color: 'var(--admin-c-111111)', colorName: 'Ink', stock: 12, price: 3680, sku: 'SPL-KFT-014-M', isActive: true },
    { id: 'v2', size: 'L', color: 'var(--admin-c-111111)', colorName: 'Ink', stock: 9, price: 3680, sku: 'SPL-KFT-014-L', isActive: true },
  ],
  metaTitle: 'Meherjaan Silk Kaftan — SPLARO',
  metaDescription: 'Hand-finished silk kaftan with a relaxed drape.',
  tags: ['eid', 'silk'],
  createdAt: iso(40),
  updatedAt: iso(2),
}

export const productVersions = [
  { id: 'pv2', version: 2, createdAt: iso(2), changeNote: 'Price updated', createdBy: 'admin' },
  { id: 'pv1', version: 1, createdAt: iso(40), changeNote: 'Created', createdBy: 'admin' },
]

export const categoryTree = [
  {
    id: 'cat1',
    name: 'Kaftan · Eid Edit',
    slug: 'kaftan-eid-edit',
    parentId: null,
    children: [],
  },
  {
    id: 'cat2',
    name: 'Abaya · Signature',
    slug: 'abaya-signature',
    parentId: null,
    children: [],
  },
]

export const collectionsList = {
  collections: [
    { id: 'col1', name: 'Festive Edit', slug: 'festive-edit' },
    { id: 'col2', name: 'Luxury Pret', slug: 'luxury-pret' },
  ],
  total: 2,
}

export const brandsList = {
  brands: [{ id: 'br1', name: 'SPLARO', slug: 'splaro' }],
  total: 1,
}

/** Product reviews — one waiting, one published, one turned down. */
export const reviewsList = {
  reviews: [
    {
      id: 'rv1',
      productId: 'pr1',
      status: 'PENDING' as const,
      rating: 5,
      title: 'Beautiful fabric',
      body: 'The silk is soft and the colour is exactly like the photos. Arrived in two days.',
      verifiedPurchase: true,
      helpfulCount: 3,
      createdAt: iso(1),
      product: { id: 'pr1', name: 'Meherjaan Silk Kaftan', slug: 'meherjaan-silk-kaftan' },
      customer: { firstName: 'Nusrat', lastName: 'Jahan', phone: '01711204556' },
    },
    {
      id: 'rv2',
      productId: 'pr2',
      status: 'APPROVED' as const,
      rating: 4,
      title: 'Good fit',
      body: 'Fits well. Sleeves a little long for me.',
      verifiedPurchase: true,
      helpfulCount: 1,
      createdAt: iso(4),
      product: { id: 'pr2', name: 'Noor Embroidered Abaya', slug: 'noor-embroidered-abaya' },
      customer: { firstName: 'Farhana', lastName: 'Yasmin', phone: '01311447790' },
    },
    {
      id: 'rv3',
      productId: 'pr3',
      status: 'REJECTED' as const,
      rating: 2,
      title: null,
      body: null,
      verifiedPurchase: false,
      helpfulCount: 0,
      createdAt: iso(9),
      product: { id: 'pr3', name: 'Rangeen Cotton Kurti', slug: 'rangeen-cotton-kurti' },
      customer: null,
    },
  ],
  total: 3,
  page: 1,
  totalPages: 1,
}
