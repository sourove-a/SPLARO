import {
  TG_NAV,
  TG_PROMPTS,
  confirmOrderActionMessage,
  courierQueueMessage,
  courierResultBanner,
  dailyClosingMessage,
  dhakaDayStart,
  dhakaMonthStart,
  homeMessage,
  loadingFrame,
  lowStockMessage,
  navRow,
  orderCardMessage,
  orderProgressBar,
  orderTimeline,
  pagerRow,
  parsePromptCallback,
  pendingQueueMessage,
  promptCallback,
  promptKindFromText,
  promptMarkup,
  promptMessage,
  salesSummaryMessage,
  stockCardMessage,
  type TgOrderCardInput,
  type TgPromptKind,
} from './telegram-screens'
import { toClassicHtml, toRichHtml } from './telegram-rich'
import {
  courierQueueKeyboard,
  inlineAdminMenu,
  inlineAiMenu,
  inlineCourierMenu,
  inlineCustomersMenu,
  inlineFinanceMenu,
  inlineInventoryMenu,
  inlineMainMenu,
  inlineOrdersMenu,
  lowStockKeyboard,
  orderActionKeyboard,
  orderConfirmKeyboard,
  parseOrderCallback,
  parseStockCallback,
  pendingQueueKeyboard,
  stockCallback,
  todayKeyboard,
} from './telegram-ui'
import { stripTelegramHtml } from './telegram.util'

const ASCII_CHROME = /[┌┐└┘│─━]/

type Button = { text: string; callback_data?: string; style?: string }
const flat = (rows: unknown[][]): Button[] => rows.flat() as Button[]
const labels = (rows: unknown[][]): string[] => flat(rows).map((b) => b.text)
const callbacks = (rows: unknown[][]): string[] =>
  flat(rows)
    .map((b) => b.callback_data)
    .filter((d): d is string => Boolean(d))

describe('navigation rows', () => {
  it('puts Refresh first and always ends on Home', () => {
    expect(labels([navRow({ refresh: 'x', back: { label: 'Orders', data: 'menu:orders' } })])).toEqual([
      '🔄 Refresh',
      '◀️ Orders',
      '🏠 Home',
    ])
  })

  it('drops a Back button that would only lead Home again', () => {
    expect(labels([navRow({ back: { label: 'Main', data: TG_NAV.HOME } })])).toEqual(['🏠 Home'])
  })

  it('draws no pager for a single page, and an inert indicator otherwise', () => {
    expect(pagerRow((p) => `l:${p}`, 0, { pages: 1 })).toEqual([])
    const row = pagerRow((p) => `l:${p}`, 1, { pages: 3 })
    expect(row.map((b) => b.text)).toEqual(['◀️', '2 / 3', '▶️'])
    expect(row.map((b) => (b as Button).callback_data)).toEqual(['l:0', TG_NAV.NOOP, 'l:2'])
  })
})

describe('typed-input prompts', () => {
  const kinds = Object.keys(TG_PROMPTS) as TgPromptKind[]

  it.each(kinds)('recognises a reply to the %s prompt from the prompt text alone', (kind) => {
    // Telegram hands back the prompt without markup — exactly what stripTelegramHtml produces.
    expect(promptKindFromText(stripTelegramHtml(promptMessage(kind)))).toBe(kind)
    expect(parsePromptCallback(promptCallback(kind))).toBe(kind)
  })

  it('keeps every placeholder inside Telegram’s 64-character limit', () => {
    for (const kind of kinds) {
      expect(promptMarkup(kind).input_field_placeholder!.length).toBeLessThanOrEqual(64)
      expect(promptMarkup(kind).force_reply).toBe(true)
    }
  })

  it('ignores unrelated text and unknown prompt kinds', () => {
    expect(promptKindFromText('Hello there')).toBeNull()
    expect(promptKindFromText(undefined)).toBeNull()
    expect(parsePromptCallback('ask:drop_tables')).toBeNull()
    expect(parsePromptCallback('menu:main')).toBeNull()
  })
})

describe('loading frame', () => {
  it('sweeps without ever claiming a percentage', () => {
    const frames = Array.from({ length: 10 }, (_, i) => loadingFrame('Booking', 'Steadfast', i, i))
    for (const f of frames) expect(f).not.toMatch(/%/)
    expect(new Set(frames.map((f) => f.split('\n').pop())).size).toBeGreaterThan(4)
  })

  it('escapes the title', () => {
    expect(loadingFrame('<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
})

describe('Dhaka business day', () => {
  it('starts at midnight in Dhaka, not on the server clock', () => {
    // 01:30 on 11 Dec in Dhaka is still 10 Dec in UTC.
    expect(dhakaDayStart(new Date('2026-12-10T19:30:00Z')).toISOString()).toBe('2026-12-10T18:00:00.000Z')
    expect(dhakaDayStart(new Date('2026-12-10T10:00:00Z')).toISOString()).toBe('2026-12-09T18:00:00.000Z')
    expect(dhakaDayStart(new Date('2026-12-10T10:00:00Z'), -1).toISOString()).toBe('2026-12-08T18:00:00.000Z')
  })

  it('starts the month on the 1st in Dhaka', () => {
    expect(dhakaMonthStart(new Date('2026-11-30T19:00:00Z')).toISOString()).toBe('2026-11-30T18:00:00.000Z')
  })
})

describe('home board', () => {
  const stats = { ordersToday: 7, revenueToday: 15400, pending: 2, toBook: 1, lowStock: 0 }

  it('shows the numbers and what needs the operator', () => {
    const html = homeMessage(stats)
    expect(html).toContain('Orders today')
    expect(html).toContain('2 orders</b> waiting to confirm')
    expect(html).toContain('1 parcel</b> ready to book')
    expect(html).not.toContain('low on stock')
  })

  it('draws no store numbers for a chat that is not linked', () => {
    const html = homeMessage(stats, new Date(), { locked: true })
    expect(html).not.toContain('Orders today')
    expect(html).toContain('Link my Telegram')
  })

  it('hides the money row when revenue is withheld', () => {
    expect(homeMessage({ ...stats, revenueToday: null })).not.toContain('Revenue')
  })

  it('carries the live counts on the quick buttons', () => {
    const quick = labels(inlineMainMenu(stats).inline_keyboard)
    expect(quick).toContain('⏳ Pending · 2')
    expect(quick).toContain('🚚 To book · 1')
  })
})

describe('order progress and timeline', () => {
  it('maps the flow to a bar and stops for closed orders', () => {
    expect(orderProgressBar('PENDING')).toContain('20%')
    expect(orderProgressBar('COURIER_BOOKED')).toContain('60%')
    expect(orderProgressBar('DELIVERED')).toContain('100%')
    expect(orderProgressBar('CANCELLED')).toBeNull()
  })

  it('never draws a Packed step that did not happen', () => {
    const lines = orderTimeline({
      status: 'COURIER_BOOKED',
      createdAt: new Date('2026-12-10T04:00:00Z'),
      history: [
        { status: 'CONFIRMED', createdAt: new Date('2026-12-10T05:00:00Z') },
        { status: 'COURIER_BOOKED', createdAt: new Date('2026-12-10T06:00:00Z') },
      ],
    })
    expect(lines.join('\n')).not.toContain('Packed')
    expect(lines.find((l) => l.includes('Courier booked'))).toContain('<b>')
    // Not reached yet: On the way and Delivered, drawn as open checklist items.
    expect(lines.filter((l) => l.startsWith('<input type="checkbox"/>'))).toHaveLength(2)
  })

  it('ends a cancelled order where it stopped', () => {
    const lines = orderTimeline({
      status: 'CANCELLED',
      createdAt: new Date('2026-12-10T04:00:00Z'),
      history: [{ status: 'CANCELLED', createdAt: new Date('2026-12-10T05:00:00Z') }],
    })
    expect(lines[lines.length - 1]).toContain('Cancelled')
    expect(lines.join('\n')).not.toContain('Delivered')
  })
})

const ORDER: TgOrderCardInput = {
  invoiceNumber: 'SPL-1001',
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  paymentMethod: 'CASH_ON_DELIVERY',
  subtotal: 2050,
  deliveryCharge: 120,
  discount: 100,
  total: 2070,
  couponCode: 'EID10',
  shippingName: 'Rahim <Admin>',
  shippingPhone: '01712345678',
  address: 'House 4, Road 2, Banani, Dhaka',
  isInsideDhaka: true,
  isCodRisk: true,
  notes: null,
  createdAt: new Date('2026-12-10T04:00:00Z'),
  items: [{ productName: 'Cotton Saree', variantName: 'Red', quantity: 1, price: 2050, subtotal: 2050 }],
  courier: null,
  history: [{ status: 'CONFIRMED', createdAt: new Date('2026-12-10T05:00:00Z') }],
}

describe('live order card', () => {
  it('shows status, progress, banner, buyer, money and timeline', () => {
    const html = orderCardMessage(ORDER, { banner: '✅ <b>Confirmed</b>' })
    expect(html).toContain('SPL-1001')
    expect(html).toContain('40%')
    expect(html).toContain('✅ <b>Confirmed</b>')
    expect(html).toContain('COD risk')
    expect(html).toContain('Discount · EID10')
    expect(html).toContain('Courier not booked yet')
    expect(html).toContain('<b>Timeline</b>')
    expect(html).not.toMatch(ASCII_CHROME)
  })

  it('escapes buyer text so Telegram cannot reject the card', () => {
    const html = orderCardMessage(ORDER)
    expect(html).not.toContain('<Admin>')
    expect(html).toContain('&lt;Admin&gt;')
  })

  it('fits Telegram’s limits with a long order, rich or classic', () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      productName: `Hand-woven Jamdani Saree number ${i}`,
      variantName: 'Royal Blue / Free size',
      quantity: 2,
      price: 4500,
      subtotal: 9000,
    }))
    const card = orderCardMessage({ ...ORDER, items })
    // Classic text counts visible characters (4096); a rich message allows 32768 with markup.
    expect(stripTelegramHtml(toClassicHtml(card)).length).toBeLessThan(4096)
    expect(toRichHtml(card).length).toBeLessThan(32768)
  })
})

describe('order keyboards', () => {
  it('offers Mark returned only once the parcel is on the road', () => {
    const onRoad = labels(orderActionKeyboard('SPL-1', { status: 'IN_TRANSIT', nav: true }).inline_keyboard)
    const confirmed = labels(orderActionKeyboard('SPL-1', { status: 'CONFIRMED', nav: true }).inline_keyboard)
    expect(onRoad).toContain('↩️ Mark returned')
    expect(confirmed).not.toContain('↩️ Mark returned')
  })

  it('puts the stock-moving change behind a red Yes and a way back', () => {
    const rows = orderConfirmKeyboard('cancel', 'SPL-9').inline_keyboard
    const [yes, no] = flat(rows)
    expect(parseOrderCallback(yes!.callback_data!)).toEqual({ action: 'cancel_yes', invoice: 'SPL-9' })
    expect(yes!.style).toBe('danger')
    expect(parseOrderCallback(no!.callback_data!)).toEqual({ action: 'open', invoice: 'SPL-9' })
  })

  it('gives each queued order its own act + open buttons', () => {
    const pending = callbacks(pendingQueueKeyboard(['SPL-1', 'SPL-2'], 0, 1).inline_keyboard)
    expect(pending).toContain('order:qconfirm:SPL-1')
    expect(pending).toContain('order:open:SPL-2')
    const courier = callbacks(courierQueueKeyboard(['SPL-3'], 0, 2).inline_keyboard)
    expect(courier).toContain('order:qbook:SPL-3')
    expect(courier).toContain('list:courier:1')
  })

  it('lists each low-stock product once and round-trips its id', () => {
    const rows = lowStockKeyboard(
      [
        { id: 'cm1abc', name: 'Saree' },
        { id: 'cm1abc', name: 'Saree' },
        { id: 'cm2def', name: 'Panjabi' },
      ],
      0,
      1,
    ).inline_keyboard
    const stock = callbacks(rows).filter((d) => d.startsWith('stock:'))
    expect(stock).toEqual([stockCallback('cm1abc'), stockCallback('cm2def')])
    expect(parseStockCallback(stock[0]!)).toBe('cm1abc')
  })

  it('keeps every callback inside Telegram’s 64-byte limit', () => {
    const keyboards = [
      inlineMainMenu({ ordersToday: 999, revenueToday: 1e7, pending: 999, toBook: 999, lowStock: 999 }),
      inlineOrdersMenu(),
      inlineCourierMenu(),
      inlineFinanceMenu(),
      inlineInventoryMenu(),
      inlineCustomersMenu(),
      inlineAdminMenu(),
      inlineAiMenu(),
      todayKeyboard({ pending: 3, toBook: 4 }),
      pendingQueueKeyboard(['SPL-123456'], 4, 9),
      courierQueueKeyboard(['SPL-123456'], 4, 9),
      orderActionKeyboard('SPL-123456', { status: 'IN_TRANSIT', nav: true, phone: '+8801712345678', photo: true }),
    ]
    for (const k of keyboards) {
      for (const data of callbacks(k.inline_keyboard)) {
        expect(Buffer.byteLength(data, 'utf8')).toBeLessThanOrEqual(64)
      }
    }
  })
})

describe('courier result banner', () => {
  it('is green only for a real consignment', () => {
    expect(courierResultBanner({ success: true, consignmentId: '12345', trackingCode: 'ABC1' })).toContain('✅')
  })

  it('is amber for a dev-stub booking, even one reported as success', () => {
    const stub = courierResultBanner({ success: false, simulated: true, consignmentId: 'DEV-1' })
    const devId = courierResultBanner({ success: true, consignmentId: 'DEV-99' })
    for (const html of [stub, devId]) {
      expect(html).toContain('⚠️')
      expect(html).not.toContain('✅')
      expect(html).toContain('no parcel exists')
    }
  })

  it('says what happens next after a failure', () => {
    expect(courierResultBanner({ success: false, error: 'Timeout', retryScheduled: true })).toContain('retry is queued')
    expect(courierResultBanner({ success: false, error: '401', retryable: false })).toContain('Retrying will not help')
  })
})

describe('queues and stock screens', () => {
  const order = {
    invoiceNumber: 'SPL-7',
    shippingName: 'Karim & Sons',
    shippingPhone: '01811111111',
    total: 1500,
    createdAt: new Date('2026-12-10T04:00:00Z'),
    paymentMethod: 'CASH_ON_DELIVERY',
    district: 'Dhaka',
  }

  it('says a clear queue is clear', () => {
    expect(pendingQueueMessage({ total: 0, page: 0, pageSize: 5, orders: [] })).toContain('Queue is clear')
    expect(courierQueueMessage({ total: 0, page: 0, pageSize: 5, orders: [] })).toContain('Nothing to book')
  })

  it('counts and pages the queue and escapes buyer names', () => {
    const html = courierQueueMessage({ total: 12, page: 1, pageSize: 5, orders: [order], banner: '✅ booked' })
    expect(html).toContain('12 orders')
    expect(html).toContain('page 2 of 3')
    expect(html).toContain('Karim &amp; Sons')
    expect(html).toContain('✅ booked')
  })

  it('marks out-of-stock rows and the all-clear', () => {
    const html = lowStockMessage({
      total: 1,
      page: 0,
      pageSize: 8,
      rows: [{ productId: 'p', name: 'Saree', variant: 'M / Red', sku: 'S-1', stock: 0 }],
    })
    expect(html).toContain('🔴')
    expect(html).toContain('<b>out</b>')
    expect(lowStockMessage({ total: 0, page: 0, pageSize: 8, rows: [] })).toContain('more than 5 in stock')
  })

  it('aligns variant stock and caps a very long product', () => {
    const variants = Array.from({ length: 35 }, (_, i) => ({ label: `V${i}`, stock: i % 7 }))
    const html = stockCardMessage({ name: 'Saree', basePrice: 2050, variants })
    expect(html).toContain('<table>')
    expect(html).toContain('🔴 0 · out')
    expect(html).toContain('low')
    expect(html).toContain('+5 more variants')
  })
})

describe('today summary', () => {
  const base = {
    now: new Date('2026-12-10T10:00:00Z'),
    orders: 4,
    revenue: 8000,
    byStatus: [{ status: 'PENDING', count: 2 }],
    delivered: { count: 1, value: 2000 },
    cod: { count: 3, value: 6000 },
    prepaid: { count: 1, value: 2000 },
    topProducts: [{ name: 'Saree', qty: 3 }],
  }

  it('compares with the same hour yesterday', () => {
    expect(salesSummaryMessage({ ...base, yesterday: { orders: 2, revenue: 4000 } })).toContain('+100%')
    expect(salesSummaryMessage({ ...base, yesterday: { orders: 0, revenue: 0 } })).toContain('No sales by this time yesterday')
  })
})

describe('confirm dialog copy', () => {
  it('names the order and escapes the buyer', () => {
    const html = confirmOrderActionMessage('cancel', { invoiceNumber: 'SPL-5', shippingName: 'A <b>', total: 990 })
    expect(html).toContain('Cancel SPL-5?')
    expect(html).toContain('A &lt;b&gt;')
    expect(html).toContain('cannot be undone')
  })
})

describe('daily closing summary', () => {
  const closing = {
    closingDate: new Date('2026-12-10T00:00:00.000Z'),
    totalOrders: 12,
    totalRevenue: { toString: () => '24500.00' },
  }

  it('names the closed day as stored, without shifting it a day', () => {
    // A @db.Date column comes back as midnight UTC; read in Dhaka (UTC+6) that is
    // still 10 Dec, but read on a UTC-5 host it would become 9 Dec.
    expect(dailyClosingMessage(closing)).toContain('10 Dec 2026')
  })

  it('reports the closing’s own orders and revenue, and keeps profit in admin', () => {
    const html = dailyClosingMessage(closing)
    expect(html).toContain('Day closed')
    expect(html).toContain('<tr><td>🛒 Orders</td><td align="right"><b>12</b></td></tr>')
    expect(html).toContain('24,500')
    expect(html).not.toMatch(/Net profit|Expenses\s+\S*\d/)
  })

  it('never prints NaN for an unreadable amount', () => {
    expect(dailyClosingMessage({ ...closing, totalRevenue: 'n/a' })).not.toContain('NaN')
  })
})
