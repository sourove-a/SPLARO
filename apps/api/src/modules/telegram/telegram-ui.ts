import type {
  BotCommand,
  InlineKeyboardButton,
  InlineKeyboardMarkup,
  KeyboardButton,
  ReplyKeyboardMarkup,
} from 'node-telegram-bot-api'
import { escapeTelegramHtml } from './telegram.util'
import { TG_UI, tgEmoji, tgSectionTitle } from './telegram-ui-config'
import { tgCopyButton, tgCopyValue, tgHeader, tgJoin } from './telegram-format'
import {
  TG_NAV,
  confirmKeyboard,
  homeMessage,
  navRow,
  pagerRow,
  promptCallback,
  tgButton,
  type TgHomeStats,
} from './telegram-screens'

/** Reply keyboard route keys. Emoji are stripped before lookup, so these stay plain. */
export const TG_BTN = {
  MENU: 'Control Center',
  DASHBOARD: 'Live Status',
  ORDERS_TODAY: 'Orders Today',
  SALES_TODAY: 'Sales Today',
  PENDING: 'Pending Orders',
  LOW_STOCK: 'Low Stock',
  FINANCE: 'Finance Hub',
  CUSTOMERS: 'Customers',
  ADMIN_LOGIN: 'Admin Login',
  API_HEALTH: 'API Health',
  AI_CHAT: 'AI Chat',
  GROUP_LINK: 'Link Chat',
  GROUP_INFO: 'Chat Info',
  BACK: 'Back',
} as const

/** What the persistent reply keyboard shows. A plain label is now a stale keyboard. */
export const TG_BTN_LABEL = {
  MENU: '🏠 Control Center',
  DASHBOARD: '⚡ Live Status',
  ORDERS_TODAY: '📊 Orders Today',
  PENDING: '⏳ Pending Orders',
  FINANCE: '💰 Finance Hub',
  LOW_STOCK: '📉 Low Stock',
  CUSTOMERS: '👥 Customers',
  AI_CHAT: '🤖 AI Chat',
} as const

export const TG_CALLBACK = {
  MENU_MAIN: TG_NAV.HOME,
  /** Home as a new message, for screens that must not be overwritten (login token). */
  MENU_MAIN_NEW: TG_NAV.HOME_NEW,
  MENU_ORDERS: 'menu:orders',
  MENU_COURIER: 'menu:courier',
  MENU_FINANCE: 'menu:finance',
  MENU_INVENTORY: 'menu:inventory',
  MENU_ADMIN: 'menu:admin',
  MENU_CUSTOMERS: 'menu:customers',
  MENU_AI: 'menu:ai',
  NOOP: TG_NAV.NOOP,
  STATUS_SUMMARY: 'act:status_summary',
  ORDERS_LIST: 'act:orders_list',
  COURIER_SNAPSHOT: 'act:courier_snapshot',
  COURIER_QUEUE: 'act:courier_queue',
  INVENTORY_SNAPSHOT: 'act:inventory_snapshot',
  /** Legacy "help" screens — now open the matching input prompt. */
  INVENTORY_LOOKUP_HELP: 'act:inventory_lookup_help',
  CUSTOMER_LOOKUP_HELP: 'act:customer_lookup_help',
  TOP_CUSTOMERS: 'act:top_customers',
  CUSTOMERS_LIST: 'act:customers_list',
  ORDER_SEARCH_HELP: 'act:order_search_help',
  DELIVERY_DIAGNOSTICS: 'act:delivery_diagnostics',
  LINKED_ADMINS: 'act:linked_admins',
  AI_PROMPT_SALES: 'act:ai_prompt_sales',
  AI_PROMPT_RISK: 'act:ai_prompt_risk',
  AI_PROMPT_STOCK: 'act:ai_prompt_stock',
  ORDERS_TODAY: 'act:orders_today',
  SALES_TODAY: 'act:sales_today',
  PENDING: 'act:pending',
  LOW_STOCK: 'act:low_stock',
  DELIVERED_TODAY: 'act:delivered_today',
  REPORT_TODAY: 'act:report_today',
  PROFIT_TODAY: 'act:profit_today',
  PROFIT_MONTH: 'act:profit_month',
  EXPENSES_TODAY: 'act:expenses_today',
  API_HEALTH: 'act:api_health',
  /** Legacy — reachable only from a stale pinned keyboard, no longer shown in any menu. */
  ADMIN_LOGIN: 'act:admin_login',
  SYNC_SHEETS: 'act:sync_sheets',
  LINK_GROUP: 'act:link_group',
  GROUP_INFO: 'act:group_info',
  /** Opens the confirm screen — the dump itself runs only on DATABASE_BACKUP_GO. */
  DATABASE_BACKUP: 'act:database_backup',
  DATABASE_BACKUP_GO: 'act:database_backup_go',
} as const

export type TelegramListKind = 'orders' | 'pending' | 'customers' | 'courier' | 'lowstock'

export function listCallback(kind: TelegramListKind, page: number): string {
  return `list:${kind}:${page}`
}

export function parseListCallback(data: string): { kind: TelegramListKind; page: number } | null {
  const m = /^list:(orders|pending|customers|courier|lowstock):(\d+)$/.exec(data)
  if (!m) return null
  return { kind: m[1] as TelegramListKind, page: Number(m[2] ?? '0') || 0 }
}

/** Stock card by product id — a cuid fits Telegram's 64-byte callback limit, a long SKU may not. */
export function stockCallback(productId: string): string {
  return `stock:${productId}`
}

export function parseStockCallback(data: string): string | null {
  const m = /^stock:([A-Za-z0-9_-]{1,48})$/.exec(data)
  return m ? m[1]! : null
}

export const CUSTOMER_ACTIONS = ['open', 'orders'] as const
export type TelegramCustomerAction = (typeof CUSTOMER_ACTIONS)[number]

/**
 * Keyed by phone rather than customer id, because the two things a card is
 * built from are keyed differently — an `Order` carries a phone, a `Customer`
 * row may exist without a single order — and a phone identifies the person in
 * both. It also keeps the payload far inside Telegram's 64-byte callback limit.
 */
export function customerCallback(
  action: TelegramCustomerAction,
  phone: string,
  page = 0,
): string {
  return `cust:${action}:${phone.replace(/\D/g, '').slice(-14)}:${page}`
}

export function parseCustomerCallback(
  data: string,
): { action: TelegramCustomerAction; phone: string; page: number } | null {
  const m = new RegExp(`^cust:(${CUSTOMER_ACTIONS.join('|')}):(\\d{1,14}):(\\d+)$`).exec(data)
  if (!m) return null
  return {
    action: m[1] as TelegramCustomerAction,
    phone: m[2]!,
    page: Number(m[3] ?? '0') || 0,
  }
}

export const ORDER_ACTIONS = [
  'confirm',
  'courier',
  'track',
  'cancel',
  'cancel_yes',
  'invoice',
  'processing',
  'delivered',
  'returned',
  'returned_yes',
  'open',
  'photo',
  /** Book from the courier queue and stay on the queue. */
  'qbook',
  /** Confirm from the pending queue and stay on the queue. */
  'qconfirm',
] as const

export type TelegramOrderAction = (typeof ORDER_ACTIONS)[number]

export function orderCallback(action: TelegramOrderAction, invoice: string): string {
  return `order:${action}:${invoice}`
}

export function parseOrderCallback(
  data: string,
): { action: TelegramOrderAction; invoice: string } | null {
  const m = new RegExp(`^order:(${ORDER_ACTIONS.join('|')}):(.+)$`).exec(data)
  if (!m) return null
  return { action: m[1] as TelegramOrderAction, invoice: m[2]! }
}

/** Status transition each inline action asks OrderStatusService for. */
export const ORDER_ACTION_STATUS: Partial<Record<TelegramOrderAction, string>> = {
  processing: 'PROCESSING',
  delivered: 'DELIVERED',
  returned: 'RETURNED',
  returned_yes: 'RETURNED',
  cancel: 'CANCELLED',
  cancel_yes: 'CANCELLED',
}

/**
 * Actions that only open a confirm screen. The transition runs on the "_yes"
 * twin, so a stray tap on Cancel can never cancel an order by itself.
 */
export const ORDER_ACTION_NEEDS_CONFIRM: Partial<Record<TelegramOrderAction, TelegramOrderAction>> = {
  cancel: 'cancel_yes',
  returned: 'returned_yes',
}

export function mainReplyKeyboard(): ReplyKeyboardMarkup {
  const row = (labels: string[]): KeyboardButton[] => labels.map((text) => ({ text }))
  return {
    keyboard: [
      row([TG_BTN_LABEL.MENU, TG_BTN_LABEL.DASHBOARD]),
      row([TG_BTN_LABEL.ORDERS_TODAY, TG_BTN_LABEL.PENDING]),
      row([TG_BTN_LABEL.FINANCE, TG_BTN_LABEL.LOW_STOCK]),
      row([TG_BTN_LABEL.CUSTOMERS, TG_BTN_LABEL.AI_CHAT]),
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: 'Tap a button — or send SPL-1234 / a phone',
  }
}

function deskButton(key: keyof typeof TG_UI.sections, data: string): InlineKeyboardButton {
  const s = TG_UI.sections[key]
  return tgButton(`${s.icon} ${s.label}`, data)
}

/** Home keyboard. With live stats the quick row carries the counts that need action. */
export function inlineMainMenu(stats?: TgHomeStats | null): InlineKeyboardMarkup {
  const pending = stats ? `⏳ Pending · ${stats.pending}` : '⏳ Pending'
  const toBook = stats ? `🚚 To book · ${stats.toBook}` : '🚚 To book'
  return {
    inline_keyboard: [
      [
        tgButton('📊 Today', TG_CALLBACK.ORDERS_TODAY),
        tgButton(pending, TG_CALLBACK.PENDING, stats?.pending ? 'primary' : undefined),
        tgButton(toBook, TG_CALLBACK.COURIER_QUEUE, stats?.toBook ? 'primary' : undefined),
      ],
      [deskButton('orders', TG_CALLBACK.MENU_ORDERS), deskButton('courier', TG_CALLBACK.MENU_COURIER)],
      [deskButton('finance', TG_CALLBACK.MENU_FINANCE), deskButton('inventory', TG_CALLBACK.MENU_INVENTORY)],
      [deskButton('customers', TG_CALLBACK.MENU_CUSTOMERS), deskButton('ai', TG_CALLBACK.MENU_AI)],
      [tgButton('🔎 Search order or customer', promptCallback('order'))],
      [deskButton('admin', TG_CALLBACK.MENU_ADMIN), tgButton('🔄 Refresh', TG_CALLBACK.MENU_MAIN)],
    ],
  }
}

export function inlineOrdersMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('⏳ Pending queue', TG_CALLBACK.PENDING), tgButton('📊 Today', TG_CALLBACK.ORDERS_TODAY)],
      [tgButton('🆕 Latest orders', TG_CALLBACK.ORDERS_LIST), tgButton('🎉 Delivered today', TG_CALLBACK.DELIVERED_TODAY)],
      [tgButton('🚚 Courier queue', TG_CALLBACK.COURIER_QUEUE), tgButton('🔎 Find order', promptCallback('order'))],
      navRow(),
    ],
  }
}

export function inlineCourierMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('🚚 Ready to book', TG_CALLBACK.COURIER_QUEUE, 'primary'), tgButton('⏳ Pending queue', TG_CALLBACK.PENDING)],
      [tgButton('🔎 Find order', promptCallback('order')), tgButton('🛡 COD risk check', promptCallback('check'))],
      navRow({ refresh: TG_CALLBACK.MENU_COURIER }),
    ],
  }
}

export function inlineFinanceMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('💹 Profit today', TG_CALLBACK.PROFIT_TODAY), tgButton('📅 Profit month', TG_CALLBACK.PROFIT_MONTH)],
      [tgButton('📊 Today’s sales', TG_CALLBACK.SALES_TODAY), tgButton('💸 Expenses today', TG_CALLBACK.EXPENSES_TODAY)],
      [tgButton('📑 Sync Google Sheets', TG_CALLBACK.SYNC_SHEETS)],
      navRow(),
    ],
  }
}

export function inlineInventoryMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('📉 Low stock', TG_CALLBACK.LOW_STOCK, 'primary'), tgButton('🔎 Check stock', promptCallback('stock'))],
      [tgButton('🤖 AI stock brief', TG_CALLBACK.AI_PROMPT_STOCK)],
      navRow({ refresh: TG_CALLBACK.MENU_INVENTORY }),
    ],
  }
}

export function inlineCustomersMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('🔎 Search Customer', promptCallback('customer'), 'primary'), tgButton('⭐ Top Customers', TG_CALLBACK.TOP_CUSTOMERS)],
      [tgButton('👥 All Customers', TG_CALLBACK.CUSTOMERS_LIST), tgButton('🛡 COD risk check', promptCallback('check'))],
      [tgButton('🤖 AI COD risk brief', TG_CALLBACK.AI_PROMPT_RISK)],
      navRow(),
    ],
  }
}

/** No login-token button here — login tokens arrive automatically from the admin panel. */
export function inlineAdminMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('🩺 API health', TG_CALLBACK.API_HEALTH), tgButton('📡 Login delivery', TG_CALLBACK.DELIVERY_DIAGNOSTICS)],
      [tgButton('👤 Linked admins', TG_CALLBACK.LINKED_ADMINS), tgButton('💬 Chat info', TG_CALLBACK.GROUP_INFO)],
      [tgButton('🔗 Link this chat', TG_CALLBACK.LINK_GROUP), tgButton('⚡ Live status', TG_CALLBACK.STATUS_SUMMARY)],
      [tgButton('🔐 Link my Telegram', promptCallback('link'))],
      [tgButton('💾 Backup database', TG_CALLBACK.DATABASE_BACKUP, 'danger')],
      navRow(),
    ],
  }
}

export function inlineAiMenu(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('✍️ Ask anything', promptCallback('ai'), 'primary')],
      [tgButton('📊 Sales brief', TG_CALLBACK.AI_PROMPT_SALES), tgButton('🛡 COD risk', TG_CALLBACK.AI_PROMPT_RISK)],
      [tgButton('📦 Stock risk', TG_CALLBACK.AI_PROMPT_STOCK), tgButton('⚡ Live status', TG_CALLBACK.STATUS_SUMMARY)],
      navRow(),
    ],
  }
}

/** Pager + Refresh/Back/Home under any paged list. */
export function orderListKeyboard(
  page: number,
  hasMore: boolean,
  kind: TelegramListKind = 'orders',
): InlineKeyboardMarkup {
  const pager = pagerRow((p) => listCallback(kind, p), page, { hasMore })
  return {
    inline_keyboard: [
      ...(pager.length > 0 ? [pager] : []),
      navRow({ refresh: listCallback(kind, page), back: { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS } }),
    ],
  }
}

/** Today board: the two queues one tap away, then the order lists. */
export function todayKeyboard(counts?: { pending: number; toBook: number } | null): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        tgButton(counts ? `⏳ Pending · ${counts.pending}` : '⏳ Pending', TG_CALLBACK.PENDING, counts?.pending ? 'primary' : undefined),
        tgButton(counts ? `🚚 To book · ${counts.toBook}` : '🚚 To book', TG_CALLBACK.COURIER_QUEUE, counts?.toBook ? 'primary' : undefined),
      ],
      [tgButton('🆕 Latest orders', TG_CALLBACK.ORDERS_LIST), tgButton('🎉 Delivered today', TG_CALLBACK.DELIVERED_TODAY)],
      navRow({ refresh: TG_CALLBACK.ORDERS_TODAY, back: { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS } }),
    ],
  }
}

/** One row per queued order (act + open), then pager and Refresh/Back/Home. */
function queueKeyboard(
  kind: 'pending' | 'courier',
  invoices: string[],
  page: number,
  pages: number,
): InlineKeyboardMarkup {
  const act = (invoice: string): InlineKeyboardButton =>
    kind === 'pending'
      ? tgButton(`✅ Confirm ${invoice}`, orderCallback('qconfirm', invoice), 'success')
      : tgButton(`🚚 Book ${invoice}`, orderCallback('qbook', invoice), 'primary')
  const pager = pagerRow((p) => listCallback(kind, p), page, { pages })
  return {
    inline_keyboard: [
      ...invoices.map((invoice) => [act(invoice), tgButton('📂 Open', orderCallback('open', invoice))]),
      ...(pager.length > 0 ? [pager] : []),
      navRow({
        refresh: listCallback(kind, page),
        back:
          kind === 'pending'
            ? { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS }
            : { label: 'Courier', data: TG_CALLBACK.MENU_COURIER },
      }),
    ],
  }
}

export function pendingQueueKeyboard(invoices: string[], page: number, pages: number): InlineKeyboardMarkup {
  return queueKeyboard('pending', invoices, page, pages)
}

export function courierQueueKeyboard(invoices: string[], page: number, pages: number): InlineKeyboardMarkup {
  return queueKeyboard('courier', invoices, page, pages)
}

/** One button per product on the page (a product can have several low variants). */
export function lowStockKeyboard(
  products: Array<{ id: string; name: string }>,
  page: number,
  pages: number,
): InlineKeyboardMarkup {
  const seen = new Set<string>()
  const unique = products.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
  const pager = pagerRow((p) => listCallback('lowstock', p), page, { pages })
  return {
    inline_keyboard: [
      ...unique.map((p) => [tgButton(`📦 ${p.name}`.slice(0, 60), stockCallback(p.id))]),
      ...(pager.length > 0 ? [pager] : []),
      navRow({ refresh: listCallback('lowstock', page), back: { label: 'Inventory', data: TG_CALLBACK.MENU_INVENTORY } }),
    ],
  }
}

/**
 * Push alerts (payment, courier, money stuck) open the live order card with a
 * tap instead of asking the admin to type the order code.
 */
export function alertOpenOrderKeyboard(invoiceNumber: string): InlineKeyboardMarkup {
  return { inline_keyboard: [[tgButton(`📂 Open ${invoiceNumber}`, orderCallback('open', invoiceNumber))]] }
}

/** Low-stock push alert → the paged low-stock screen. */
export function alertLowStockKeyboard(): InlineKeyboardMarkup {
  return { inline_keyboard: [[tgButton('📉 Open low stock list', listCallback('lowstock', 0))]] }
}

export function stockCardKeyboard(productId?: string | null): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('🔎 Check another', promptCallback('stock')), tgButton('📉 Low stock', TG_CALLBACK.LOW_STOCK)],
      navRow({
        ...(productId ? { refresh: stockCallback(productId) } : {}),
        back: { label: 'Inventory', data: TG_CALLBACK.MENU_INVENTORY },
      }),
    ],
  }
}

/** Yes/No in front of Cancel and Returned — No goes back to the live card. */
export function orderConfirmKeyboard(kind: 'cancel' | 'returned', invoice: string): InlineKeyboardMarkup {
  return confirmKeyboard({
    yes:
      kind === 'cancel'
        ? { text: '❌ Yes, cancel order', data: orderCallback('cancel_yes', invoice) }
        : { text: '↩️ Yes, mark returned', data: orderCallback('returned_yes', invoice) },
    no: { text: '◀️ No, keep it', data: orderCallback('open', invoice) },
  })
}

export function databaseBackupConfirmKeyboard(): InlineKeyboardMarkup {
  return confirmKeyboard({
    yes: { text: '💾 Yes, back up now', data: TG_CALLBACK.DATABASE_BACKUP_GO },
    no: { text: '◀️ Not now', data: TG_CALLBACK.MENU_ADMIN },
  })
}

/** Invoice screen: open the printable page, or go back to the live card. */
export function invoiceKeyboard(invoice: string, invoiceUrl: string, adminOrderUrl?: string): InlineKeyboardMarkup {
  const links: InlineKeyboardButton[] = [{ text: '🧾 Open invoice', url: invoiceUrl }]
  if (adminOrderUrl) links.push({ text: '🖥 Admin', url: adminOrderUrl })
  return {
    inline_keyboard: [
      links,
      [tgCopyButton('🔗 Copy invoice link', tgCopyValue(invoiceUrl))],
      navRow({ back: { label: 'Order', data: orderCallback('open', invoice) } }),
    ],
  }
}

/** Under an AI answer: ask again, back to the AI desk, Home. */
export function aiAnswerKeyboard(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('✍️ Ask another', promptCallback('ai'), 'primary')],
      navRow({ back: { label: 'AI', data: TG_CALLBACK.MENU_AI } }),
    ],
  }
}

/** Generic result keyboard: Refresh this screen, Back to its desk, Home. */
export function deskResultKeyboard(
  back: { label: string; data: string },
  refresh?: string,
): InlineKeyboardMarkup {
  return { inline_keyboard: [navRow({ ...(refresh ? { refresh } : {}), back })] }
}

/** Screen title. Kept as premiumHeader for callers; no ASCII box any more. */
export function premiumHeader(title: string, subtitle?: string): string {
  return tgHeader('✨', title, subtitle)
}

export function controlCenterSections(): string {
  const s = TG_UI.sections
  return [
    tgSectionTitle(tgEmoji('orders', s.orders.icon), s.orders.label),
    tgSectionTitle(tgEmoji('courier', s.courier.icon), s.courier.label),
    tgSectionTitle(tgEmoji('finance', s.finance.icon), s.finance.label),
    tgSectionTitle(tgEmoji('inventory', s.inventory.icon), s.inventory.label),
    tgSectionTitle(s.customers.icon, s.customers.label),
    tgSectionTitle(tgEmoji('admin', s.admin.icon), s.admin.label),
    tgSectionTitle(tgEmoji('ai', s.ai.icon), s.ai.label),
  ].join('\n')
}

export function aiPromptForAction(action: string): string | null {
  if (action === TG_CALLBACK.AI_PROMPT_SALES) return TG_UI.aiPrompts.salesToday
  if (action === TG_CALLBACK.AI_PROMPT_RISK) return TG_UI.aiPrompts.codRisk
  if (action === TG_CALLBACK.AI_PROMPT_STOCK) return TG_UI.aiPrompts.stockRisk
  return null
}

export function aiPromptLabel(action: string): string {
  if (action === TG_CALLBACK.AI_PROMPT_SALES) return 'AI Sales Brief'
  if (action === TG_CALLBACK.AI_PROMPT_RISK) return 'AI COD Risk Brief'
  if (action === TG_CALLBACK.AI_PROMPT_STOCK) return 'AI Stock Risk Brief'
  return 'AI Prompt'
}

export function deliveryDiagnosticsKeyboard(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('🩺 API health', TG_CALLBACK.API_HEALTH), tgButton('👤 Linked admins', TG_CALLBACK.LINKED_ADMINS)],
      navRow({ refresh: TG_CALLBACK.DELIVERY_DIAGNOSTICS, back: { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN } }),
    ],
  }
}

export function linkedAdminsKeyboard(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton('🔗 Link this chat', TG_CALLBACK.LINK_GROUP), tgButton('💬 Chat info', TG_CALLBACK.GROUP_INFO)],
      navRow({ refresh: TG_CALLBACK.LINKED_ADMINS, back: { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN } }),
    ],
  }
}

export function formatWhatsAppUrl(phone?: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  if (!digits) return null
  let normalized = digits
  if (normalized.startsWith('01') && normalized.length === 11) {
    normalized = `88${normalized}`
  } else if (normalized.startsWith('8801') && normalized.length === 13) {
    // already 8801...
  }
  return `https://wa.me/${normalized}`
}

export interface OrderActionKeyboardLinks {
  adminOrderUrl?: string
  storefrontUrl?: string
  phone?: string | null
  address?: string | null
  status?: string | null
  /** Card opened inside the bot: adds Customer / Invoice / Photo and Refresh·Back·Home. */
  nav?: boolean
  /** The order has a product photo the Photo button can send. */
  photo?: boolean
}

const CLOSED_STATUSES = new Set(['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED'])
const SHIPPED_STATUSES = new Set(['COURIER_BOOKED', 'SHIPPED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'])

/**
 * Order action row set. The first row follows the order's current status so the
 * operator sees the next real step instead of a fixed pair of buttons, and the
 * copy row puts phone + address one tap from the clipboard.
 */
export function orderActionKeyboard(
  invoiceNumber: string,
  links?: OrderActionKeyboardLinks,
): InlineKeyboardMarkup {
  const status = (links?.status ?? 'PENDING').toUpperCase()
  const rows: InlineKeyboardButton[][] = []

  if (status === 'PENDING') {
    rows.push([
      tgButton('✅ Confirm', orderCallback('confirm', invoiceNumber), 'success'),
      tgButton('🚚 Book Courier', orderCallback('courier', invoiceNumber), 'primary'),
    ])
  } else if (status === 'CONFIRMED' || status === 'PROCESSING' || status === 'PACKED' || status === 'READY_TO_SHIP') {
    rows.push([
      tgButton('🚚 Book Courier', orderCallback('courier', invoiceNumber), 'primary'),
      tgButton('🎉 Delivered', orderCallback('delivered', invoiceNumber), 'success'),
    ])
  } else if (!CLOSED_STATUSES.has(status)) {
    rows.push([
      tgButton('📍 Track', orderCallback('track', invoiceNumber)),
      tgButton('🎉 Delivered', orderCallback('delivered', invoiceNumber), 'success'),
    ])
  } else {
    rows.push([
      tgButton('📍 Track', orderCallback('track', invoiceNumber)),
      tgButton('🧾 Invoice', orderCallback('invoice', invoiceNumber)),
    ])
  }

  const copyRow: InlineKeyboardButton[] = []
  if (links?.phone?.trim()) {
    copyRow.push(tgCopyButton('📞 Copy phone', tgCopyValue(links.phone)))
  }
  if (links?.address?.trim()) {
    copyRow.push(tgCopyButton('📍 Copy address', tgCopyValue(links.address)))
  }
  if (copyRow.length > 0) rows.push(copyRow)

  const contactRow: InlineKeyboardButton[] = []
  const wa = formatWhatsAppUrl(links?.phone ?? null)
  if (wa) contactRow.push({ text: '💬 WhatsApp', url: wa })
  if (links?.adminOrderUrl) {
    contactRow.push({ text: '🖥 Admin', url: links.adminOrderUrl })
  } else if (links?.storefrontUrl) {
    contactRow.push({ text: '🌐 Store', url: links.storefrontUrl })
  }
  if (contactRow.length > 0) rows.push(contactRow)

  const tailRow: InlineKeyboardButton[] = [
    tgCopyButton('🧾 Copy invoice', tgCopyValue(invoiceNumber)),
  ]
  if (!CLOSED_STATUSES.has(status)) {
    tailRow.push(tgButton('❌ Cancel', orderCallback('cancel', invoiceNumber), 'danger'))
  }
  rows.push(tailRow)

  if (links?.nav) {
    const more: InlineKeyboardButton[] = []
    if (links.phone?.trim()) more.push(tgButton('👤 Customer', customerCallback('open', links.phone)))
    if (!CLOSED_STATUSES.has(status)) more.push(tgButton('🧾 Invoice', orderCallback('invoice', invoiceNumber)))
    if (links.photo) more.push(tgButton('🖼 Photo', orderCallback('photo', invoiceNumber)))
    if (more.length > 0) rows.push(more)
    // A parcel on the road can come back; the confirm screen guards the tap.
    if (SHIPPED_STATUSES.has(status)) {
      rows.push([tgButton('↩️ Mark returned', orderCallback('returned', invoiceNumber))])
    }
    rows.push(
      navRow({
        refresh: orderCallback('open', invoiceNumber),
        back: { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS },
      }),
    )
  } else {
    // Alerts get one live button: Refresh turns the alert into the live order card.
    rows.push([tgButton('🔄 Live card', orderCallback('open', invoiceNumber))])
  }

  return { inline_keyboard: rows }
}

/** Copy row for a customer record — phone first, address second. */
export function customerCopyKeyboard(opts: {
  phone?: string | null
  address?: string | null
  invoice?: string | null
  /** Digits the Refresh button reloads this card for. */
  refreshPhone?: string | null
}): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = []
  const copyRow: InlineKeyboardButton[] = []
  if (opts.phone?.trim()) copyRow.push(tgCopyButton('📞 Copy phone', tgCopyValue(opts.phone)))
  if (opts.address?.trim()) copyRow.push(tgCopyButton('📍 Copy address', tgCopyValue(opts.address)))
  if (copyRow.length > 0) rows.push(copyRow)

  const actionRow: InlineKeyboardButton[] = []
  const wa = formatWhatsAppUrl(opts.phone ?? null)
  if (wa) actionRow.push({ text: '💬 WhatsApp', url: wa })
  if (opts.invoice?.trim()) {
    actionRow.push(tgButton('📦 Open order', orderCallback('open', opts.invoice.trim())))
  }
  if (actionRow.length > 0) rows.push(actionRow)

  rows.push(
    navRow({
      ...(opts.refreshPhone?.trim() ? { refresh: customerCallback('open', opts.refreshPhone) } : {}),
      back: { label: 'Customers', data: TG_CALLBACK.MENU_CUSTOMERS },
    }),
  )
  return { inline_keyboard: rows }
}

/** Always copy XXXX-XXXX so admin paste matches the on-screen field. */
export function formatLoginTokenDisplay(code: string): string {
  const raw = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  if (raw.length <= 4) return raw
  return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

/**
 * The Control Center button opens Home as a *new* message: editing in place
 * would wipe the token off the screen before the operator copied it.
 */
export function loginCopyKeyboard(code: string): InlineKeyboardMarkup {
  const display = formatLoginTokenDisplay(code)
  return {
    inline_keyboard: [
      [tgCopyButton('📋 Copy Login Token', display)],
      [tgButton('🏠 Control Center', TG_CALLBACK.MENU_MAIN_NEW)],
    ],
  }
}

/**
 * First message on /start. Its job is to greet, say whether this chat gets
 * alerts, and carry the persistent reply keyboard — the live Home board with
 * every desk follows right under it.
 */
export function welcomeMessage(opts: {
  name?: string
  isGroup: boolean
  storeLinked: boolean
}): string {
  // A Telegram display name is arbitrary user text. Interpolating it raw into
  // parse_mode: 'HTML' made Telegram reject the whole message — a real account
  // named "…<Udman>!" got no /start reply at all, so the bot looked dead.
  const greet = opts.name ? `Hi <b>${escapeTelegramHtml(opts.name)}</b>` : 'Welcome'
  const mode = opts.isGroup ? 'Store Command Center' : 'Personal Command Center'
  const linkHint = opts.storeLinked
    ? '✅ This chat gets SPLARO order alerts.'
    : '⚠️ This chat is not linked for alerts yet — open 🛡 Admin Desk → 🔗 Link this chat.'

  return tgJoin(
    `✨ <b>${escapeTelegramHtml(TG_UI.brandTitle)}</b>\n${greet} · ${escapeTelegramHtml(mode)}`,
    linkHint,
    '<i>Everything runs on buttons. Tap one below — or just send an order code or a phone number.</i>',
  )
}

/** Home screen text. Without stats it still renders every desk, just without live numbers. */
export function menuMessage(stats?: TgHomeStats | null, now?: Date, opts?: { locked?: boolean }): string {
  return homeMessage(stats ?? null, now ?? new Date(), opts)
}

/**
 * Only /start is advertised. Every other slash command still works as a hidden
 * shortcut, but the "/" menu no longer shows a list of commands to type —
 * everything is reachable from the buttons.
 */
export const BOT_COMMANDS: BotCommand[] = [
  { command: 'start', description: '🏠 Open SPLARO Control Center' },
]

export const BUTTON_ROUTES: Record<string, string> = {
  [TG_BTN.MENU]: TG_CALLBACK.MENU_MAIN,
  Menu: TG_CALLBACK.MENU_MAIN,
  [TG_BTN.BACK]: TG_CALLBACK.MENU_MAIN,
  [TG_BTN.DASHBOARD]: TG_CALLBACK.STATUS_SUMMARY,
  Dashboard: TG_CALLBACK.STATUS_SUMMARY,
  [TG_BTN.ORDERS_TODAY]: TG_CALLBACK.ORDERS_TODAY,
  [TG_BTN.SALES_TODAY]: TG_CALLBACK.SALES_TODAY,
  [TG_BTN.PENDING]: TG_CALLBACK.PENDING,
  Pending: TG_CALLBACK.PENDING,
  [TG_BTN.LOW_STOCK]: TG_CALLBACK.LOW_STOCK,
  [TG_BTN.FINANCE]: TG_CALLBACK.MENU_FINANCE,
  Finance: TG_CALLBACK.MENU_FINANCE,
  [TG_BTN.CUSTOMERS]: TG_CALLBACK.MENU_CUSTOMERS,
  [TG_BTN.AI_CHAT]: TG_CALLBACK.MENU_AI,
  // Legacy label from keyboards pinned before login moved to the admin panel.
  [TG_BTN.ADMIN_LOGIN]: TG_CALLBACK.ADMIN_LOGIN,
  [TG_BTN.API_HEALTH]: TG_CALLBACK.API_HEALTH,
  [TG_BTN.GROUP_LINK]: TG_CALLBACK.LINK_GROUP,
  [TG_BTN.GROUP_INFO]: TG_CALLBACK.GROUP_INFO,
}

/**
 * Labels the current reply keyboard shows. Anything else that still routes is
 * a keyboard pinned by an older release, and gets swapped for this one.
 */
const CURRENT_KEYBOARD_LABELS = new Set<string>(Object.values(TG_BTN_LABEL))

/** Strip emoji / VS16 so a stale persistent keyboard still routes. */
export function normalizeTelegramButtonLabel(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\uFE0F\u200D]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function resolveTelegramButtonRoute(text: string): string | undefined {
  const exact = BUTTON_ROUTES[text]
  if (exact) return exact
  const normalized = normalizeTelegramButtonLabel(text)
  if (!normalized) return undefined
  if (BUTTON_ROUTES[normalized]) return BUTTON_ROUTES[normalized]
  const lower = normalized.toLowerCase()
  for (const [label, route] of Object.entries(BUTTON_ROUTES)) {
    if (label.toLowerCase() === lower) return route
  }
  return undefined
}

const CURRENT_ICON_KEYBOARD_LABELS = new Set<string>([...CURRENT_KEYBOARD_LABELS].map(normalizeTelegramButtonLabel))

/**
 * A tap from a keyboard other than the one the bot draws now, so the chat
 * should get the current keyboard once.
 *
 * With premium icons on, each emoji sits in the button's icon slot and a tap
 * sends the bare label ("Live Status"); without them a tap sends the emoji
 * label ("⚡ Live Status"). Either way every label still routes — this only
 * decides whether to send the keyboard again.
 */
export function isStaleTelegramKeyboardLabel(text: string, opts: { iconKeyboard?: boolean } = {}): boolean {
  return opts.iconKeyboard ? !CURRENT_ICON_KEYBOARD_LABELS.has(text) : !CURRENT_KEYBOARD_LABELS.has(text)
}

export const TELEGRAM_OPS_HINT =
  'Invoice (SPL-####) বা ফোন (01XXXXXXXXX) লিখো, অথবা Control Center চাপো। AI চাইলে AI Chat।'

export function telegramOpsHint(latestInvoice?: string | null): string {
  const inv = latestInvoice?.trim()
  if (inv && /^SPL-\d+/i.test(inv)) {
    return `${inv} লিখো, অথবা ফোন নম্বর দাও (01XXXXXXXXX)। Control Center চাপলে সব ডেস্ক। AI চাইলে AI Chat।`
  }
  return TELEGRAM_OPS_HINT
}

export const TELEGRAM_AI_UNAVAILABLE =
  'AI is not configured. Save a working OpenAI (or Claude/Gemini) key in Admin → AI Command Brain, then tap 🤖 AI Assistant here.'

export const TELEGRAM_AI_HINT =
  '🤖 AI mode on — type your question about orders, stock, courier or sales. Tap 🏠 Home to leave.'

export function parseTelegramAiCommand(text: string): { prompt: string } | null {
  const m = text.trim().match(/^\/ai(?:@\w+)?(?:\s+([\s\S]+))?$/i)
  if (!m) return null
  return { prompt: (m[1] ?? '').trim() }
}

export function isTelegramAiAction(action: string): boolean {
  return action === TG_CALLBACK.MENU_AI || action.startsWith('act:ai_prompt')
}

export function shouldRouteUnmatchedTextToAi(opts: { aiMode: boolean; isGroup: boolean }): boolean {
  return opts.aiMode && !opts.isGroup
}

export function sanitizeTelegramAiError(raw: string): string {
  const t = (raw ?? '').trim()
  if (!t) return TELEGRAM_AI_UNAVAILABLE
  if (/OpenAI API key invalid \(401\)|OpenAI rejected this key \(401\)/i.test(t)) {
    return t
  }
  if (
    /invalid bearer token|authentication_error|your request was blocked/i.test(t) ||
    /^\s*[{[]/.test(t) ||
    /"type"\s*:\s*"error"/i.test(t)
  ) {
    return TELEGRAM_AI_UNAVAILABLE
  }
  return t
}

export function collectNewOrderChatIds(input: {
  configChatId?: string | null
  linkedTelegramIds?: Array<string | null | undefined>
  envAdminUserId?: string | null
}): string[] {
  const ids = new Set<string>()
  const add = (v?: string | null) => {
    const t = v?.trim()
    if (t) ids.add(t)
  }
  add(input.configChatId)
  for (const id of input.linkedTelegramIds ?? []) add(id)
  add(input.envAdminUserId)
  return [...ids]
}

/** Dual Confirm buttons (channel + DM) must not re-send invoice after the first tap. */
export function telegramConfirmInvoiceAction(
  status: string,
): 'confirm' | 'already' | 'blocked' {
  if (status === 'CANCELLED' || status === 'REFUNDED') return 'blocked'
  if (status !== 'PENDING') return 'already'
  return 'confirm'
}

export function formatTelegramAiReply(raw: string): string {
  if (!raw) return ''
  const lines = raw.split('\n')
  const formatted: string[] = []
  let tableHeaders: string[] = []
  let inTable = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed.split('|').map((s) => s.trim()).filter(Boolean)
      if (!inTable) {
        tableHeaders = cells.map((c) => c.replace(/\*\*/g, ''))
        inTable = true
      } else if (trimmed.includes('---')) {
        // Skip markdown separator
      } else {
        const rowStr = cells
          .map((cell, idx) => {
            const h = tableHeaders[idx] || `Item ${idx + 1}`
            return `• <b>${h}</b>: ${cell}`
          })
          .join('\n')
        formatted.push(rowStr)
      }
    } else {
      inTable = false
      tableHeaders = []
      formatted.push(line)
    }
  }

  return formatted.join('\n')
}
