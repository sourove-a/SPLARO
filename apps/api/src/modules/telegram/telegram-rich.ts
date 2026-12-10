import type { InlineKeyboardButton, KeyboardButton } from 'node-telegram-bot-api'

/**
 * Screen look: one markup in, Telegram rich message or classic HTML out.
 *
 * Screens are written once in classic Telegram HTML (newlines, <b>, <i>,
 * <blockquote>) plus three blocks Telegram only draws in a rich message
 * (Bot API 10.1): <table>, <hr/> and checklist <ul>. The engine sends
 * `toRichHtml` — real bordered tables, a heading, no monospace — and falls
 * back to `toClassicHtml` when a chat cannot take a rich message, so one
 * builder serves both.
 *
 * Button and heading icons are animated premium custom emoji
 * (TG_PREMIUM_ICONS in telegram-icons.ts).
 * Showing one needs a Premium owner or a Fragment username; the engine checks
 * the first reply and turns icons off if Telegram dropped or refused them.
 *
 * Everything here is pure: no bot, no network, so it is unit-tested directly.
 */

export interface TgIcon {
  /** custom_emoji_id of the icon. */
  id: string
  /** The icon's own emoji — sent as the fallback text Telegram requires. */
  emoji: string
}

export type TgIconMap = ReadonlyMap<string, TgIcon>

const NO_ICONS: TgIconMap = new Map()

/** Lookup key: the same emoji with or without the VS16 presentation selector. */
export function emojiKey(emoji: string): string {
  return emoji.replace(/\uFE0F/g, '')
}

const EMOJI_UNIT = '\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?'
const EMOJI_SEQ = `(?:\\p{Regional_Indicator}{2})|(?:${EMOJI_UNIT}(?:\\u200D${EMOJI_UNIT})*)|(?:[0-9#*]\\uFE0F?\\u20E3)`
const LEAD_EMOJI = new RegExp(`^(${EMOJI_SEQ})[ \\u00A0]*`, 'u')

/** "🛒 Orders" → { emoji: '🛒', rest: 'Orders' }; null when it does not start with an emoji. */
export function splitLeadingEmoji(text: string): { emoji: string; rest: string } | null {
  const m = LEAD_EMOJI.exec(text)
  if (!m?.[1]) return null
  return { emoji: m[1], rest: text.slice(m[0].length) }
}

/**
 * emoji → icon from a table such as TG_PREMIUM_ICONS. `keep` drops ids
 * Telegram no longer knows, so one deleted icon cannot fail a whole screen.
 */
export function iconMapFrom(
  table: Readonly<Record<string, { id: string; alt: string }>>,
  keep: (id: string) => boolean = () => true,
): Map<string, TgIcon> {
  const map = new Map<string, TgIcon>()
  for (const [emoji, icon] of Object.entries(table)) {
    if (!/^\d{5,25}$/.test(icon.id) || !keep(icon.id)) continue
    map.set(emojiKey(emoji), { id: icon.id, emoji: icon.alt })
  }
  return map
}

export function iconFor(emoji: string, icons: TgIconMap): TgIcon | undefined {
  return icons.get(emojiKey(emoji))
}

/** The emoji as a live colour icon when one exists, else the emoji itself. */
export function tgIconHtml(emoji: string, icons: TgIconMap): string {
  const icon = iconFor(emoji, icons)
  return icon ? `<tg-emoji emoji-id="${icon.id}">${icon.emoji}</tg-emoji>` : emoji
}

// ── Buttons ────────────────────────────────────────────────────────────────

type IconButton = InlineKeyboardButton | KeyboardButton

function decorateButton<B extends IconButton>(button: B, icons: TgIconMap): B {
  if (button.icon_custom_emoji_id) return button
  const split = splitLeadingEmoji(button.text)
  if (!split || !split.rest.trim()) return button
  const icon = iconFor(split.emoji, icons)
  if (!icon) return button
  return { ...button, text: split.rest, icon_custom_emoji_id: icon.id }
}

/**
 * Move each button's leading emoji into Telegram's button icon slot.
 *
 * Inline keyboards always. A reply keyboard only with `reply: true`: its
 * button text is what a tap sends back, so the bot must expect the bare
 * label ("Live Status") from then on — see isStaleTelegramKeyboardLabel.
 */
export function decorateMarkup<T>(
  markup: T,
  icons: TgIconMap,
  opts: { reply?: boolean } = {},
): { markup: T; changed: boolean } {
  if (!markup || typeof markup !== 'object' || icons.size === 0) return { markup, changed: false }
  const m = markup as Record<string, unknown>
  const field = Array.isArray(m.inline_keyboard) ? 'inline_keyboard' : opts.reply && Array.isArray(m.keyboard) ? 'keyboard' : null
  if (!field) return { markup, changed: false }
  let changed = false
  const rows = (m[field] as IconButton[][]).map((row) =>
    row.map((button) => {
      const next = decorateButton(button, icons)
      if (next !== button) changed = true
      return next
    }),
  )
  return changed ? { markup: { ...m, [field]: rows } as T, changed } : { markup, changed }
}

/** True when Telegram kept at least one icon on the keyboard it sent back. */
export function keyboardHasIcons(markup: unknown): boolean {
  const rows = (markup as { inline_keyboard?: unknown } | null | undefined)?.inline_keyboard
  if (!Array.isArray(rows)) return false
  return rows.some(
    (row) => Array.isArray(row) && row.some((b) => typeof b === 'object' && b !== null && 'icon_custom_emoji_id' in b),
  )
}

// ── Rich message ───────────────────────────────────────────────────────────

const BLOCK_RE = /<(blockquote|table|ul|ol|pre|h[1-6])\b[^>]*>[\s\S]*?<\/\1>|<hr\s*\/?>/gi

/** Inline markup a rich message reads differently from classic HTML. */
function richInline(html: string): string {
  return (
    html
      // No monospace anywhere — values read as bold text, not as code.
      .replace(/<code\b[^>]*>/gi, '<b>')
      .replace(/<\/code>/gi, '</b>')
      .replace(/<span class="tg-spoiler">([\s\S]*?)<\/span>/gi, '<tg-spoiler>$1</tg-spoiler>')
  )
}

const HEADING_LINE = new RegExp(`^(?:(${EMOJI_SEQ})[ \\u00A0]*)?<b>([^<]{1,80})</b>(.{0,120})$`, 'u')

function headingHtml(level: 3 | 4, line: string, icons: TgIconMap): string | null {
  const m = HEADING_LINE.exec(line)
  if (!m) return null
  const [, emoji, title, rest = ''] = m
  // Without an icon, only "<b>Title</b>" or "<b>Title</b> · detail" reads as a
  // title; "<b>Rahim</b> placed an order…" is a sentence.
  if (!emoji && rest && !/^ · /.test(rest)) return null
  // A rest that opens a new tag but never closes it is not a heading line.
  if (/<(?!\/)/.test(rest) && !/<\/[a-z]+>/i.test(rest)) return null
  const icon = emoji ? `${tgIconHtml(emoji, icons)} ` : ''
  return `<h${level}>${icon}${title}${richInline(rest)}</h${level}>`
}

/** One body line; an emoji that opens it becomes its premium icon. */
function richLine(line: string, icons: TgIconMap): string {
  const split = icons.size > 0 ? splitLeadingEmoji(line) : null
  if (!split || !split.rest.trim() || !iconFor(split.emoji, icons)) return richInline(line)
  return `${tgIconHtml(split.emoji, icons)} ${richInline(split.rest)}`
}

/**
 * Most icons one message carries. Telegram renders every <tg-emoji> as a
 * separate animation; past this many the rest keep their plain emoji, so a
 * long order card stays light on an old phone.
 */
export const TG_MAX_ICONS_PER_MESSAGE = 40

function capIcons(html: string): string {
  let seen = 0
  return html.replace(/<tg-emoji emoji-id="\d+">([\s\S]*?)<\/tg-emoji>/g, (whole, alt: string) =>
    ++seen > TG_MAX_ICONS_PER_MESSAGE ? alt : whole,
  )
}

/** A section title: one short bold line on its own ("Timeline", "Best sellers"). */
function isSectionTitle(line: string): boolean {
  const split = splitLeadingEmoji(line)
  const body = split ? split.rest : line
  return /^<b>[^<]{1,40}<\/b>$/.test(body)
}

function paragraphs(text: string): string[][] {
  return text
    .split(/\n[ \t]*\n/)
    .map((para) =>
      para
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length > 0)
}

function richTable(html: string, icons: TgIconMap): string {
  const open = /^<table\s*>/i.test(html) ? '<table bordered striped>' : (/^<table\b[^>]*>/i.exec(html)?.[0] ?? '<table>')
  const body = html
    .replace(/^<table\b[^>]*>/i, '')
    .replace(/<\/table>$/i, '')
    // The first cell of a row is its label: its leading emoji becomes the live icon.
    .replace(/(<tr\b[^>]*>\s*<t[hd]\b[^>]*>)([\s\S]*?)(<\/t[hd]>)/gi, (_, a: string, cell: string, b: string) => {
      const split = splitLeadingEmoji(cell)
      return split ? `${a}${tgIconHtml(split.emoji, icons)} ${split.rest}${b}` : `${a}${cell}${b}`
    })
  return `${open}${richInline(body)}</table>`
}

function richBlock(html: string, tag: string | undefined, icons: TgIconMap): string {
  switch (tag) {
    case undefined:
      return '<hr/>'
    case 'blockquote': {
      const open = /^<blockquote\b[^>]*>/i.exec(html)?.[0] ?? '<blockquote>'
      const inner = html.slice(open.length, -'</blockquote>'.length)
      const paras = paragraphs(inner).map((lines) => `<p>${lines.map((l) => richLine(l, icons)).join('<br/>')}</p>`)
      return paras.length ? `${open}${paras.join('')}</blockquote>` : ''
    }
    case 'table':
      return richTable(html, icons)
    case 'pre': {
      const text = html.replace(/^<pre\b[^>]*>/i, '').replace(/<\/pre>$/i, '').replace(/<\/?code\b[^>]*>/gi, '')
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
      return lines.length ? `<p>${lines.join('<br/>')}</p>` : ''
    }
    default:
      return richInline(html)
  }
}

/**
 * Classic screen HTML → rich message HTML.
 *
 * The first line, when it is "<emoji> <b>Title</b>…", becomes the heading;
 * a lone short bold line becomes a section heading; each block of lines
 * becomes one paragraph (lines kept with <br/>); <code> turns bold; tables
 * get borders and stripes; the emoji that opens a heading, a line or a table
 * label turns into its premium icon when `icons` has one.
 */
export function toRichHtml(src: string, icons: TgIconMap = NO_ICONS): string {
  const out: string[] = []
  let first = true

  const pushText = (chunk: string, followedByBlock: boolean) => {
    const paras = paragraphs(chunk)
    paras.forEach((lines, index) => {
      if (first) {
        first = false
        const heading = headingHtml(3, lines[0]!, icons)
        if (heading) {
          out.push(heading)
          lines = lines.slice(1)
          if (lines.length === 0) return
        }
      } else if (lines.length === 1 && isSectionTitle(lines[0]!) && (index < paras.length - 1 || followedByBlock)) {
        const heading = headingHtml(4, lines[0]!, icons)
        if (heading) {
          out.push(heading)
          return
        }
      }
      out.push(`<p>${lines.map((l) => richLine(l, icons)).join('<br/>')}</p>`)
    })
  }

  let last = 0
  for (const m of src.matchAll(BLOCK_RE)) {
    const start = m.index ?? 0
    // A section title written on the line just above its card ("<b>Timeline</b>\n<blockquote>").
    pushText(src.slice(last, start), true)
    last = start + m[0].length
    first = false
    const block = richBlock(m[0], m[1]?.toLowerCase(), icons)
    if (block) out.push(block)
  }
  pushText(src.slice(last), false)
  return capIcons(out.join(''))
}

// ── Classic fallback ───────────────────────────────────────────────────────

function cells(row: string): string[] {
  return [...row.matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(([, tag, inner]) => {
    const text = (inner ?? '').trim()
    return tag?.toLowerCase() === 'th' && text && !/^<b>/.test(text) ? `<b>${text}</b>` : text
  })
}

function tableToCard(body: string): string {
  const lines = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map(([, row]) => cells(row ?? '').filter(Boolean).join(' · '))
    .filter(Boolean)
  return lines.length ? `<blockquote>${lines.join('\n')}</blockquote>` : ''
}

function listToLines(body: string): string {
  return [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
    .map(([, item]) =>
      (item ?? '')
        .replace(/<input\b[^>]*\bchecked\b[^>]*>\s*/i, '☑️ ')
        .replace(/<input\b[^>]*>\s*/i, '⬜️ ')
        .trim(),
    )
    .filter(Boolean)
    .join('\n')
}

/** The same screen for a chat or path that takes classic HTML only. */
export function toClassicHtml(src: string): string {
  return src
    .replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, body: string) => tableToCard(body))
    .replace(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag: string, body: string) => listToLines(body))
    .replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi, '<b>$1</b>')
    .replace(/[ \t]*<hr\s*\/?>[ \t]*/gi, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** True when a screen uses a block only a rich message can draw. */
export function needsRich(src: string): boolean {
  return /<table\b|<hr\s*\/?>|<(ul|ol)\b|<h[1-6]\b/i.test(src)
}
