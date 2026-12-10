import type { ForceReply, InlineKeyboardButton, InlineKeyboardMarkup } from 'node-telegram-bot-api'
import { formatBDT } from '../../common/utils/currency'
import { escapeTelegramHtml } from './telegram.util'
import {
  tgCard,
  tgPrettyPayment,
  tgPrettyStatus,
  tgStatusEmoji,
} from './telegram-format'

/**
 * Pure screen builders for the button-only bot.
 *
 * Nothing here talks to Telegram or the database: every function takes plain
 * data and returns HTML or a keyboard, so each screen can be unit-tested and
 * rendered as a sample without a bot token.
 */

// ── Callback vocabulary shared by every screen ─────────────────────────────

export const TG_NAV = {
  HOME: 'menu:main',
  /** Home as a fresh message — used under messages that must not be overwritten (login token). */
  HOME_NEW: 'menu:open',
  NOOP: 'noop',
} as const

/** Telegram ≥ Bot API 9.4 colours a button; older apps ignore the field. */
export type TgButtonStyle = 'primary' | 'success' | 'danger'

export function tgButton(text: string, callbackData: string, style?: TgButtonStyle): InlineKeyboardButton {
  return style ? { text, callback_data: callbackData, style } : { text, callback_data: callbackData }
}

/**
 * Bottom row on every screen: optional Refresh, optional Back, always Home.
 * Back is dropped when it would only lead Home again.
 */
export function navRow(opts: { refresh?: string; back?: { label: string; data: string } } = {}): InlineKeyboardButton[] {
  const row: InlineKeyboardButton[] = []
  if (opts.refresh) row.push(tgButton('🔄 Refresh', opts.refresh))
  if (opts.back && opts.back.data !== TG_NAV.HOME) row.push(tgButton(`◀️ ${opts.back.label}`, opts.back.data))
  row.push(tgButton('🏠 Home', TG_NAV.HOME))
  return row
}

/** ◀️ · 2 / 5 · ▶️ — the middle button is an inert page indicator. */
export function pagerRow(
  dataFor: (page: number) => string,
  page: number,
  opts: { pages?: number; hasMore?: boolean },
): InlineKeyboardButton[] {
  const current = Math.max(0, page)
  const hasNext = opts.pages != null ? current + 1 < opts.pages : Boolean(opts.hasMore)
  if (current === 0 && !hasNext) return []
  const row: InlineKeyboardButton[] = []
  row.push(current > 0 ? tgButton('◀️', dataFor(current - 1)) : tgButton('·', TG_NAV.NOOP))
  row.push(tgButton(opts.pages != null ? `${current + 1} / ${opts.pages}` : `Page ${current + 1}`, TG_NAV.NOOP))
  row.push(hasNext ? tgButton('▶️', dataFor(current + 1)) : tgButton('·', TG_NAV.NOOP))
  return row
}

/** Two-button dialog for anything that cannot be undone from Telegram. */
export function confirmKeyboard(opts: {
  yes: { text: string; data: string }
  no: { text: string; data: string }
}): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [tgButton(opts.yes.text, opts.yes.data, 'danger')],
      [tgButton(opts.no.text, opts.no.data)],
    ],
  }
}

// ── Typed input: tap a button, reply to the prompt ─────────────────────────

export const TG_PROMPTS = {
  order: {
    icon: '🔎',
    title: 'Find an order',
    hint: 'Reply with the order code (SPL-1234) or the buyer’s phone number.',
    placeholder: 'SPL-1234 or 017XXXXXXXX',
  },
  customer: {
    icon: '👥',
    title: 'Find a customer',
    hint: 'Reply with a phone number (or its last digits), a name, an email or a customer code.',
    placeholder: 'Phone, name, email or CUS-code',
  },
  stock: {
    icon: '📦',
    title: 'Check stock',
    hint: 'Reply with the 6-digit Product Code, a SKU or a barcode.',
    placeholder: '895765 or a SKU',
  },
  check: {
    icon: '🛡',
    title: 'COD risk check',
    hint: 'Reply with the buyer’s phone number to see their courier record.',
    placeholder: '017XXXXXXXX',
  },
  ai: {
    icon: '🤖',
    title: 'Ask SPLARO AI',
    hint: 'Reply with your question — orders, stock, courier or sales.',
    placeholder: 'Which orders need attention today?',
  },
  link: {
    icon: '🔗',
    title: 'Link my Telegram',
    hint: 'Paste the link token from Admin → Telegram Bot.',
    placeholder: 'XXXX-XXXX',
  },
} as const

export type TgPromptKind = keyof typeof TG_PROMPTS

const PROMPT_KINDS = Object.keys(TG_PROMPTS) as TgPromptKind[]

export function promptCallback(kind: TgPromptKind): string {
  return `ask:${kind}`
}

export function parsePromptCallback(data: string): TgPromptKind | null {
  const m = /^ask:([a-z]+)$/.exec(data)
  if (!m) return null
  return PROMPT_KINDS.includes(m[1] as TgPromptKind) ? (m[1] as TgPromptKind) : null
}

export function promptMessage(kind: TgPromptKind): string {
  const p = TG_PROMPTS[kind]
  return `${p.icon} <b>${escapeTelegramHtml(p.title)}</b>\n${escapeTelegramHtml(p.hint)}`
}

export function promptMarkup(kind: TgPromptKind): ForceReply {
  return { force_reply: true, input_field_placeholder: TG_PROMPTS[kind].placeholder.slice(0, 64) }
}

/**
 * Which prompt a reply answers, read from the prompt's own text.
 *
 * In-memory state does not survive a restart or a second API instance, but
 * the prompt the operator replied to is in the update itself — so a reply to
 * "🔎 Find an order" is still understood after a deploy.
 */
export function promptKindFromText(text?: string | null): TgPromptKind | null {
  const t = text?.trim()
  if (!t) return null
  for (const kind of PROMPT_KINDS) {
    const p = TG_PROMPTS[kind]
    if (t.startsWith(`${p.icon} ${p.title}`)) return kind
  }
  return null
}

// ── Loading frames (the "animation") ───────────────────────────────────────

/** A block that sweeps left↔right — a spinner, never a fake percentage. */
const SWEEP = ['▰▱▱▱▱', '▱▰▱▱▱', '▱▱▰▱▱', '▱▱▱▰▱', '▱▱▱▱▰', '▱▱▱▰▱', '▱▱▰▱▱', '▱▰▱▱▱']

export function loadingFrame(title: string, detail?: string, tick = 0, elapsedSec = 0): string {
  const bar = SWEEP[((tick % SWEEP.length) + SWEEP.length) % SWEEP.length]
  const lines = [`⏳ <b>${escapeTelegramHtml(title)}</b>`]
  if (detail?.trim()) lines.push(`<i>${escapeTelegramHtml(detail.trim())}</i>`)
  lines.push(`${bar}${elapsedSec > 0 ? `  ·  ${elapsedSec}s` : ''}`)
  return lines.join('\n')
}

// ── Dhaka clock — the shop's day, not the server's ─────────────────────────

// One implementation for the bot and Finance, so "today" can never differ.
export { dhakaDayStart, dhakaMonthStart } from '../../common/dhaka-day.util'

/** "Wed, 10 Dec · 9:41:05 pm" — seconds so a Refresh always visibly ticks. */
export function tgLiveStamp(now: Date = new Date()): string {
  try {
    const day = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    }).format(now)
    const time = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
      .format(now)
      .toLowerCase()
    return `${day} · ${time}`
  } catch {
    return now.toISOString()
  }
}

function shortTime(value: Date): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(value)
      .toLowerCase()
      .replace(/\b([a-z])/, (c) => c.toUpperCase())
  } catch {
    return value.toISOString()
  }
}

// ── Aligned numbers ────────────────────────────────────────────────────────

/**
 * Two-column card: label | value, values bold and right-aligned. Drawn as a
 * bordered table in a rich message and as "label · value" lines in a quote
 * card in classic HTML (telegram-rich). A leading emoji on a label becomes a
 * live icon.
 */
export function tgStatTable(rows: Array<[string, string]>): string {
  if (rows.length === 0) return ''
  const body = rows
    .map(([l, v]) => `<tr><td>${escapeTelegramHtml(l)}</td><td align="right"><b>${escapeTelegramHtml(v)}</b></td></tr>`)
    .join('')
  return `<table>${body}</table>`
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

// ── Home (live board) ──────────────────────────────────────────────────────

export interface TgHomeStats {
  ordersToday: number
  /** null for roles that may see counts but not money. */
  revenueToday: number | null
  pending: number
  toBook: number
  lowStock: number
}

/**
 * Home board.
 *
 * `locked` is a chat the bot cannot tie to a linked staff account — anyone can
 * open the bot, so the store's numbers are only drawn for a linked role.
 */
export function homeMessage(
  stats: TgHomeStats | null | undefined,
  now: Date = new Date(),
  opts: { locked?: boolean } = {},
): string {
  const head = `✨ <b>SPLARO Control Center</b>\n<i>${escapeTelegramHtml(tgLiveStamp(now))} · live</i>`
  if (opts.locked) {
    return `${head}\n\n🔒 <i>Live numbers appear once your Telegram is linked — 🛡 Admin Desk → 🔐 Link my Telegram.</i>`
  }
  if (!stats) {
    return `${head}\n\n<i>Live numbers are unavailable right now — every desk below still works.</i>`
  }
  const rows: Array<[string, string]> = [['🛒 Orders today', String(stats.ordersToday)]]
  if (stats.revenueToday != null) rows.push(['💰 Revenue', formatBDT(stats.revenueToday)])
  rows.push(
    ['⏳ Pending', String(stats.pending)],
    ['🚚 To book', String(stats.toBook)],
    ['📉 Low stock', String(stats.lowStock)],
  )
  const board = tgStatTable(rows)
  const attention: string[] = []
  if (stats.pending > 0) attention.push(`⏳ <b>${plural(stats.pending, 'order')}</b> waiting to confirm`)
  if (stats.toBook > 0) attention.push(`🚚 <b>${plural(stats.toBook, 'parcel')}</b> ready to book`)
  if (stats.lowStock > 0) attention.push(`📉 <b>${plural(stats.lowStock, 'variant')}</b> low on stock`)
  const footer = attention.length ? tgCard(attention) : '✅ All clear — nothing is waiting on you.'
  return `${head}\n\n${board}\n\n${footer}`
}

// ── Order progress + timeline ──────────────────────────────────────────────

const FLOW_RANK: Record<string, number> = {
  PENDING: 0,
  CONFIRMED: 1,
  PROCESSING: 2,
  PACKED: 2,
  READY_TO_SHIP: 2,
  COURIER_BOOKED: 3,
  SHIPPED: 3,
  PICKED_UP: 4,
  IN_TRANSIT: 4,
  OUT_FOR_DELIVERY: 4,
  DELIVERED: 5,
}

const FLOW_STEPS: Array<{ rank: number; label: string; optional?: boolean }> = [
  { rank: 0, label: 'Placed' },
  { rank: 1, label: 'Confirmed' },
  { rank: 2, label: 'Packed', optional: true },
  { rank: 3, label: 'Courier booked' },
  { rank: 4, label: 'On the way' },
  { rank: 5, label: 'Delivered' },
]

const TERMINAL: Record<string, { icon: string; label: string }> = {
  CANCELLED: { icon: '🔴', label: 'Cancelled' },
  RETURNED: { icon: '↩️', label: 'Returned' },
  REFUNDED: { icon: '💸', label: 'Refunded' },
}

const PROGRESS_PCT: Record<number, number> = { 0: 20, 1: 40, 2: 50, 3: 60, 4: 80, 5: 100 }

/** Checklist ticks — a native checkbox in a rich message, ☑️ / ⬜️ in classic HTML. */
const TICK_DONE = '<input type="checkbox" checked/>'
const TICK_OPEN = '<input type="checkbox"/>'

/** Timeline lines as a checklist block. */
export function tgChecklist(lines: string[]): string {
  const items = lines.filter((l) => l.trim().length > 0)
  if (items.length === 0) return ''
  return `<ul>${items.map((l) => `<li>${l}</li>`).join('')}</ul>`
}

/** "▰▰▰▰▱▱▱▱▱▱  40%" for an open order; null once it is cancelled/returned. */
export function orderProgressBar(status: string): string | null {
  const key = status.toUpperCase()
  if (TERMINAL[key]) return null
  const pct = PROGRESS_PCT[FLOW_RANK[key] ?? 0] ?? 20
  const filled = Math.round(pct / 10)
  return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)}  ${pct}%`
}

/**
 * Status timeline built from OrderStatusHistory.
 *
 * "Packed" only appears when the order really was marked packed — most orders
 * go Confirmed → Courier booked, and a step that never happened must not be
 * drawn as done. A cancelled or returned order stops where it stopped.
 */
export function orderTimeline(input: {
  status: string
  createdAt: Date
  history: Array<{ status: string; createdAt: Date }>
}): string[] {
  const status = input.status.toUpperCase()
  const history = [...input.history].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  const firstAt = new Map<number, Date>([[0, input.createdAt]])
  for (const h of history) {
    const rank = FLOW_RANK[h.status.toUpperCase()]
    if (rank !== undefined && !firstAt.has(rank)) firstAt.set(rank, h.createdAt)
  }
  const terminal = TERMINAL[status]
  const currentRank = terminal ? Math.max(...firstAt.keys()) : (FLOW_RANK[status] ?? 0)

  const lines: string[] = []
  for (const step of FLOW_STEPS) {
    const at = firstAt.get(step.rank)
    const reached = step.rank <= currentRank
    if (step.optional && !at) continue
    if (terminal && !reached) continue
    const when = at ? ` · ${escapeTelegramHtml(shortTime(at))}` : ''
    if (reached) {
      const isCurrent = !terminal && step.rank === currentRank
      lines.push(`${TICK_DONE} ${isCurrent ? `<b>${step.label}</b>` : step.label}${when}`)
    } else {
      lines.push(`${TICK_OPEN} <i>${step.label}</i>`)
    }
  }
  if (terminal) {
    const end = [...history].reverse().find((h) => h.status.toUpperCase() === status)
    const when = end ? ` · ${escapeTelegramHtml(shortTime(end.createdAt))}` : ''
    lines.push(`${terminal.icon} <b>${terminal.label}</b>${when}`)
  }
  return lines
}

// ── Today's sales ──────────────────────────────────────────────────────────

export interface TgSalesSummary {
  now: Date
  /** Orders placed today that were not cancelled. */
  orders: number
  revenue: number
  byStatus: Array<{ status: string; count: number }>
  delivered: { count: number; value: number }
  /** Same window yesterday (midnight → this time), not the whole day. */
  yesterday: { orders: number; revenue: number }
  cod: { count: number; value: number }
  prepaid: { count: number; value: number }
  topProducts: Array<{ name: string; qty: number }>
}

function deltaLine(today: number, yesterday: number): string {
  if (today === 0 && yesterday === 0) return ''
  if (yesterday === 0) return '🆕 No sales by this time yesterday'
  const pct = Math.round(((today - yesterday) / yesterday) * 100)
  const icon = pct >= 0 ? '📈' : '📉'
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '±'
  return `${icon} <b>${sign}${Math.abs(pct)}%</b> vs this time yesterday (${escapeTelegramHtml(formatBDT(yesterday))})`
}

export function salesSummaryMessage(s: TgSalesSummary): string {
  const avg = s.orders > 0 ? Math.round(s.revenue / s.orders) : 0
  const head = `📊 <b>Today at SPLARO</b>\n<i>${escapeTelegramHtml(tgLiveStamp(s.now))} · live</i>`
  const table = tgStatTable([
    ['🛒 Orders', String(s.orders)],
    ['💰 Revenue', formatBDT(s.revenue)],
    ['📈 Avg order', formatBDT(avg)],
    ['🎉 Delivered', `${s.delivered.count} · ${formatBDT(s.delivered.value)}`],
    ['💵 COD', `${s.cod.count} · ${formatBDT(s.cod.value)}`],
    ['💸 Prepaid', `${s.prepaid.count} · ${formatBDT(s.prepaid.value)}`],
  ])
  const delta = deltaLine(s.revenue, s.yesterday.revenue)

  const flow = s.byStatus
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((r) => `${tgStatusEmoji(r.status)} ${escapeTelegramHtml(tgPrettyStatus(r.status))} — <b>${r.count}</b>`)
  const flowBlock = flow.length ? `<b>Order flow</b>\n<blockquote>${flow.join('\n')}</blockquote>` : ''

  const medals = ['🥇', '🥈', '🥉']
  const top = s.topProducts
    .slice(0, 3)
    .map((p, i) => `${medals[i] ?? '•'} ${escapeTelegramHtml(p.name)} · <b>×${p.qty}</b>`)
  const topBlock = top.length ? `<b>Best sellers</b>\n<blockquote>${top.join('\n')}</blockquote>` : ''

  const empty = s.orders === 0 && flow.length === 0 ? '<i>No orders yet today.</i>' : ''

  return [head, table + (delta ? `\n${delta}` : ''), flowBlock, topBlock, empty]
    .filter((b) => b.trim().length > 0)
    .join('\n\n')
}

// ── Order card (the live card every order action lands on) ─────────────────

export interface TgOrderCardInput {
  invoiceNumber: string
  status: string
  paymentStatus: string
  paymentMethod: string
  subtotal: number
  deliveryCharge: number
  discount: number
  total: number
  couponCode?: string | null
  shippingName: string
  shippingPhone: string
  /** Already cleaned for display (formatCleanAddress). */
  address: string
  isInsideDhaka?: boolean
  isCodRisk?: boolean
  notes?: string | null
  createdAt: Date
  items: Array<{
    productName: string
    variantName?: string | null
    quantity: number
    price: number
    subtotal: number
  }>
  courier?: {
    provider: string
    status: string
    trackingCode?: string | null
    consignmentId?: string | null
  } | null
  history: Array<{ status: string; createdAt: Date }>
}

const OPEN_STATUSES_AWAITING_COURIER = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED'])

/**
 * One layout for every order, whichever button opened it: status + progress
 * first, then who and what, then money and the timeline. `banner` is the
 * result of the action that was just tapped ("✅ Confirmed …") so the
 * operator reads the outcome on the same card instead of in a new message.
 */
export function orderCardMessage(
  order: TgOrderCardInput,
  opts: { banner?: string | null; now?: Date } = {},
): string {
  const status = order.status.toUpperCase()
  const meta = [
    shortTime(order.createdAt),
    `${tgPrettyPayment(order.paymentMethod)} · ${tgPrettyStatus(order.paymentStatus)}`,
    order.isInsideDhaka ? 'Inside Dhaka' : 'Outside Dhaka',
  ].join(' · ')
  const bar = orderProgressBar(status)
  const head = [
    `${tgStatusEmoji(status)} <b>${escapeTelegramHtml(order.invoiceNumber)}</b> · ${escapeTelegramHtml(tgPrettyStatus(status))}`,
    `<i>${escapeTelegramHtml(meta)}</i>`,
    ...(bar ? [bar] : []),
  ].join('\n')

  const courierRows: string[] = []
  if (order.courier) {
    courierRows.push(
      `🚚 <b>${escapeTelegramHtml(tgPrettyStatus(order.courier.provider))}</b> · ${escapeTelegramHtml(tgPrettyStatus(order.courier.status))}`,
    )
    const tracking = order.courier.trackingCode ?? order.courier.consignmentId
    if (tracking) courierRows.push(`📦 Tracking · <code>${escapeTelegramHtml(tracking)}</code>`)
  } else if (OPEN_STATUSES_AWAITING_COURIER.has(status)) {
    courierRows.push('🚚 <i>Courier not booked yet</i>')
  }

  const customer = tgCard([
    `👤 <b>${escapeTelegramHtml(order.shippingName)}</b>${order.isCodRisk ? ' · ⚠️ <b>COD risk</b>' : ''}`,
    `📞 <code>${escapeTelegramHtml(order.shippingPhone)}</code>`,
    order.address.trim() ? `📍 <code>${escapeTelegramHtml(order.address.trim())}</code>` : '',
  ])

  const itemRows = order.items.map((item, i) => {
    const variant = item.variantName?.trim()
    const amount = formatBDT(item.quantity > 1 ? item.subtotal : item.price)
    const label = [`${i + 1}. <b>${escapeTelegramHtml(item.productName)}</b>`, ...(variant ? [escapeTelegramHtml(variant)] : []), `×${item.quantity}`].join(' · ')
    return `<tr><td>${label}</td><td align="right"><b>${escapeTelegramHtml(amount)}</b></td></tr>`
  })
  const items = itemRows.length
    ? `🧾 <b>Items</b> · ${plural(itemRows.length, 'line')}\n<table>${itemRows.join('')}</table>`
    : ''

  const money: Array<[string, string]> = [
    ['Subtotal', formatBDT(order.subtotal)],
    ['Delivery', formatBDT(order.deliveryCharge)],
  ]
  if (order.discount > 0) {
    const coupon = order.couponCode?.trim()
    money.push([coupon ? `Discount · ${coupon}` : 'Discount', `−${formatBDT(order.discount)}`])
  }
  money.push(['Total', formatBDT(order.total)])

  const timeline = orderTimeline({ status, createdAt: order.createdAt, history: order.history })

  return [
    head,
    opts.banner?.trim() ?? '',
    tgCard(courierRows),
    customer,
    items,
    tgStatTable(money),
    timeline.length ? `<b>Timeline</b>\n${tgChecklist(timeline)}` : '',
    order.notes?.trim() ? `📝 <i>${escapeTelegramHtml(order.notes.trim())}</i>` : '',
    `<i>Updated ${escapeTelegramHtml(tgLiveStamp(opts.now ?? new Date()))}</i>`,
  ]
    .filter((b) => b.trim().length > 0)
    .join('\n\n')
}

/** Banner for a status change that went through OrderStatusService. */
export function statusChangedBanner(status: string): string {
  const key = status.toUpperCase()
  return `${tgStatusEmoji(key)} <b>Marked ${escapeTelegramHtml(tgPrettyStatus(key))}</b> just now`
}

/** Red banner for anything Telegram tried and the server refused. */
export function failureBanner(title: string, detail?: string | null): string {
  const d = detail?.trim()
  return `❌ <b>${escapeTelegramHtml(title)}</b>${d ? `\n<i>${escapeTelegramHtml(d.slice(0, 300))}</i>` : ''}`
}

// ── Confirm dialogs ────────────────────────────────────────────────────────

export type TgConfirmKind = 'cancel' | 'returned'

/** Text for the "are you sure" screen in front of a stock-moving status change. */
export function confirmOrderActionMessage(
  kind: TgConfirmKind,
  order: { invoiceNumber: string; shippingName: string; total: number },
): string {
  const who = `${escapeTelegramHtml(order.shippingName)} · <b>${escapeTelegramHtml(formatBDT(order.total))}</b>`
  if (kind === 'cancel') {
    return [
      `❌ <b>Cancel ${escapeTelegramHtml(order.invoiceNumber)}?</b>`,
      who,
      tgCard([
        'The order is marked <b>Cancelled</b> and its stock goes back on the shelf.',
        'This cannot be undone from Telegram.',
      ]),
    ].join('\n\n')
  }
  return [
    `↩️ <b>Mark ${escapeTelegramHtml(order.invoiceNumber)} returned?</b>`,
    who,
    tgCard([
      'Use this once the parcel is back with you.',
      'The order is marked <b>Returned</b> and its stock goes back on the shelf.',
    ]),
  ].join('\n\n')
}

export function databaseBackupConfirmMessage(): string {
  return [
    '💾 <b>Back up the database now?</b>',
    tgCard([
      'A read-only <code>pg_dump</code> of the store database is sent to <b>this chat</b> as a file.',
      'Anyone in this chat can open it — run it in your private chat with the bot.',
    ]),
  ].join('\n\n')
}

// ── Courier booking result ─────────────────────────────────────────────────

export interface TgCourierResult {
  success: boolean
  alreadyBooked?: boolean
  simulated?: boolean
  consignmentId?: string
  trackingCode?: string
  error?: string
  retryScheduled?: boolean
  retryable?: boolean
}

/**
 * Green only for a real consignment. A dev-stub booking (`simulated`, or a
 * `DEV-*` id) is amber and says plainly that nothing reached the courier.
 */
export function courierResultBanner(result: TgCourierResult): string {
  const tracking = result.trackingCode ?? result.consignmentId
  const fake = result.simulated || /^DEV-/i.test(result.consignmentId ?? '')
  if (fake) {
    return '⚠️ <b>Test booking only</b>\n<i>The courier dev stub is on — nothing was sent to Steadfast and no parcel exists.</i>'
  }
  if (result.success && result.alreadyBooked) {
    return `ℹ️ <b>Already booked</b>${tracking ? ` · <code>${escapeTelegramHtml(tracking)}</code>` : ''}`
  }
  if (result.success) {
    return `✅ <b>Courier booked</b>${tracking ? ` · <code>${escapeTelegramHtml(tracking)}</code>` : ''}`
  }
  const next =
    result.retryScheduled === true
      ? '🔁 A retry is queued automatically.'
      : result.retryable === false
        ? 'Retrying will not help — fix the courier settings first.'
        : 'Book again from this card once it is fixed.'
  return `${failureBanner('Courier booking failed', result.error ?? 'Unknown error')}\n${next}`
}

// ── Queues: pending confirmation and ready-to-book ────────────────────────

export interface TgQueueOrder {
  invoiceNumber: string
  shippingName: string
  shippingPhone: string
  total: number
  createdAt: Date
  isCodRisk?: boolean
  paymentMethod?: string
  district?: string | null
}

function queueRows(orders: TgQueueOrder[]): string {
  return orders
    .map((o) => {
      const where = [o.paymentMethod ? tgPrettyPayment(o.paymentMethod) : '', o.district?.trim() ?? '']
        .filter(Boolean)
        .join(' · ')
      return [
        `<code>${escapeTelegramHtml(o.invoiceNumber)}</code> · <b>${escapeTelegramHtml(formatBDT(o.total))}</b>${o.isCodRisk ? ' · ⚠️' : ''}`,
        `${escapeTelegramHtml(o.shippingName)} · <code>${escapeTelegramHtml(o.shippingPhone)}</code>`,
        `<i>${escapeTelegramHtml([shortTime(o.createdAt), where].filter(Boolean).join(' · '))}</i>`,
      ].join('\n')
    })
    .join('\n\n')
}

export interface TgQueueScreen {
  total: number
  page: number
  pageSize: number
  orders: TgQueueOrder[]
  banner?: string | null
  now?: Date
}

function queueMessage(
  icon: string,
  title: string,
  noun: string,
  emptyLine: string,
  s: TgQueueScreen,
): string {
  const head = `${icon} <b>${escapeTelegramHtml(title)}</b>\n<i>${escapeTelegramHtml(tgLiveStamp(s.now ?? new Date()))} · live</i>`
  const banner = s.banner?.trim() ?? ''
  if (s.total === 0 || s.orders.length === 0) {
    return [head, banner, emptyLine].filter(Boolean).join('\n\n')
  }
  const pages = Math.max(1, Math.ceil(s.total / s.pageSize))
  const count = `<b>${plural(s.total, 'order')}</b> ${noun}${pages > 1 ? ` · page ${s.page + 1} of ${pages}` : ''}`
  return [head, banner, count, tgCard([queueRows(s.orders)])].filter(Boolean).join('\n\n')
}

export function pendingQueueMessage(s: TgQueueScreen): string {
  return queueMessage('⏳', 'Pending queue', 'waiting to confirm · oldest first', '✅ Queue is clear — nothing waiting to confirm.', s)
}

export function courierQueueMessage(s: TgQueueScreen): string {
  return queueMessage('🚚', 'Ready to book', 'confirmed, no courier yet · oldest first', '✅ Nothing to book — every confirmed order has a courier.', s)
}

// ── Stock ──────────────────────────────────────────────────────────────────

export const TG_LOW_STOCK_THRESHOLD = 5

export interface TgLowStockRow {
  productId: string
  name: string
  variant: string
  sku?: string | null
  stock: number
}

export function lowStockMessage(s: {
  total: number
  page: number
  pageSize: number
  rows: TgLowStockRow[]
  now?: Date
}): string {
  const head = `📉 <b>Low stock</b>\n<i>${escapeTelegramHtml(tgLiveStamp(s.now ?? new Date()))} · at or below ${TG_LOW_STOCK_THRESHOLD}</i>`
  if (s.total === 0 || s.rows.length === 0) {
    return `${head}\n\n✅ Every live variant has more than ${TG_LOW_STOCK_THRESHOLD} in stock.`
  }
  const pages = Math.max(1, Math.ceil(s.total / s.pageSize))
  const lines = s.rows.map((r) => {
    const icon = r.stock <= 0 ? '🔴' : '🟠'
    const bits = [
      `${icon} <b>${escapeTelegramHtml(r.name)}</b>`,
      r.variant ? escapeTelegramHtml(r.variant) : '',
      r.sku ? `<code>${escapeTelegramHtml(r.sku)}</code>` : '',
      r.stock <= 0 ? '<b>out</b>' : `<b>${r.stock}</b> left`,
    ]
    return bits.filter(Boolean).join(' · ')
  })
  const count = `<b>${plural(s.total, 'variant')}</b> need restock${pages > 1 ? ` · page ${s.page + 1} of ${pages}` : ''}`
  return [head, count, tgCard(lines), '<i>Tap a product for its full stock card.</i>'].join('\n\n')
}

export interface TgStockCardInput {
  name: string
  productCode?: string | null
  sku?: string | null
  category?: string | null
  basePrice: number
  isPublished?: boolean
  variants: Array<{ label: string; sku?: string | null; stock: number }>
}

const STOCK_TABLE_MAX = 30

/** Product stock card — every variant in an aligned table, total on top. */
export function stockCardMessage(p: TgStockCardInput, now: Date = new Date()): string {
  const meta = [
    p.category?.trim() ?? '',
    p.productCode ? `Code ${p.productCode}` : '',
    p.sku ? `SKU ${p.sku}` : '',
    p.isPublished === false ? 'Draft' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const head = `📦 <b>${escapeTelegramHtml(p.name)}</b>${meta ? `\n<i>${escapeTelegramHtml(meta)}</i>` : ''}`

  const total = p.variants.reduce((sum, v) => sum + Math.max(0, v.stock), 0)
  const low = p.variants.filter((v) => v.stock > 0 && v.stock <= TG_LOW_STOCK_THRESHOLD).length
  const out = p.variants.filter((v) => v.stock <= 0).length
  const summary =
    p.variants.length === 0
      ? '⚪️ No variants on this product.'
      : total <= 0
        ? '🔴 <b>Out of stock</b> on every variant'
        : `${out > 0 || low > 0 ? '🟠' : '🟢'} <b>${total} in stock</b> across ${plural(p.variants.length, 'variant')}` +
          (out > 0 || low > 0 ? `\n<i>${[out ? `${out} out` : '', low ? `${low} low` : ''].filter(Boolean).join(' · ')}</i>` : '')

  const shown = p.variants.slice(0, STOCK_TABLE_MAX)
  const table = tgStatTable(
    shown.map((v) => [
      v.label || 'Default',
      v.stock <= 0 ? '🔴 0 · out' : v.stock <= TG_LOW_STOCK_THRESHOLD ? `🟠 ${v.stock} · low` : `🟢 ${v.stock}`,
    ]),
  )
  const more = p.variants.length > shown.length ? `<i>+${p.variants.length - shown.length} more variants in the admin panel.</i>` : ''

  return [
    head,
    `💵 <b>${escapeTelegramHtml(formatBDT(p.basePrice))}</b>`,
    summary,
    table,
    more,
    `<i>Updated ${escapeTelegramHtml(tgLiveStamp(now))}</i>`,
  ]
    .filter((b) => b.trim().length > 0)
    .join('\n\n')
}

// ── Daily closing summary ──────────────────────────────────────────────────

export interface TgDailyClosing {
  /** A `@db.Date` column: midnight UTC of the closed calendar day. */
  closingDate: Date | string
  totalOrders: number
  totalRevenue: number | string | { toString(): string }
}

/**
 * Posted to the store chat once, when the day is locked in admin. It carries
 * the closing record's own numbers — never a recount — so Telegram and
 * Finance → Daily Closing always agree about a closed day. Expenses and
 * profit stay in admin: the store chat includes staff who cannot open Finance.
 */
export function dailyClosingMessage(closing: TgDailyClosing): string {
  const date = new Date(closing.closingDate)
  let day = ''
  try {
    day = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date)
  } catch {
    day = date.toISOString().slice(0, 10)
  }
  const revenue = Number(String(closing.totalRevenue))
  return [
    `🔒 <b>Day closed · ${escapeTelegramHtml(day)}</b>\n<i>Locked in admin · Finance → Daily Closing</i>`,
    tgStatTable([
      ['🛒 Orders', String(closing.totalOrders)],
      ['💰 Revenue', formatBDT(Number.isFinite(revenue) ? revenue : 0)],
    ]),
    '<i>Expenses and profit are in the admin panel.</i>',
  ].join('\n\n')
}
