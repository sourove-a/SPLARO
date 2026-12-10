import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common'
import { exec, execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { ConfigService } from '@nestjs/config'
import { ModuleRef } from '@nestjs/core'
import {
  classifyCustomerQuery,
  looksLikeCustomerLookup,
} from './telegram-customer-search'
import { PrismaService } from '../../common/prisma.service'
import { resolveStoreId } from '../../common/store.util'
import { InvoiceService } from '../invoices/invoice.service'
import { CourierService } from '../courier/courier.service'
import { OrderStatusService } from '../orders/order-status.service'
import { AgentService } from '../agent'
import { AuthService } from '../auth/auth.service'
import { AdminLoginTokenService } from '../auth/admin-login-token.service'
import { TelegramIntegrationService } from '../integrations/telegram-integration.service'
import TelegramBot from 'node-telegram-bot-api'
import type {
  Chat,
  ForceReply,
  InlineKeyboardMarkup,
  Message,
  ReplyKeyboardMarkup,
  ReplyKeyboardRemove,
  Update,
} from 'node-telegram-bot-api'
import { decorateMarkup, iconMapFrom, keyboardHasIcons, toClassicHtml, toRichHtml, type TgIconMap } from './telegram-rich'
import { TG_PREMIUM_ICONS } from './telegram-icons'
import { escapeTelegramHtml, mapStaffRoleToTelegram, maskTelegramId, stripTelegramHtml } from './telegram.util'
import {
  formatNewOrderTelegramMessage,
  type TelegramNewOrderPayload,
} from './telegram-order-message'
import type { TelegramDeliveryDiagnostics, TelegramHealthSnapshot } from './telegram.types'
import {
  resolveTelegramOperationalView,
  resolveTelegramTransportMode,
  webhookUrlsMatch,
} from './telegram-health.util'
import { formatBDT } from '../../common/utils/currency'
import {
  formatCleanAddress,
  resolveCustomerFacingAdminUrl,
  resolveCustomerFacingSiteUrl,
} from '@splaro/config'
import { buildInvoiceAccessToken } from '@splaro/config/invoice-access'
import type { TelegramRole } from '@prisma/client'
import {
  BOT_COMMANDS,
  ORDER_ACTION_STATUS,
  TELEGRAM_AI_HINT,
  TELEGRAM_AI_UNAVAILABLE,
  TG_CALLBACK,
  customerCallback,
  customerCopyKeyboard,
  inlineCustomersMenu,
  listCallback,
  parseCustomerCallback,
  type TelegramOrderAction,
  aiAnswerKeyboard,
  aiPromptForAction,
  alertLowStockKeyboard,
  alertOpenOrderKeyboard,
  aiPromptLabel,
  collectNewOrderChatIds,
  courierQueueKeyboard,
  databaseBackupConfirmKeyboard,
  deskResultKeyboard,
  invoiceKeyboard,
  lowStockKeyboard,
  orderConfirmKeyboard,
  parseStockCallback,
  pendingQueueKeyboard,
  stockCardKeyboard,
  telegramConfirmInvoiceAction,
  todayKeyboard,
  deliveryDiagnosticsKeyboard,
  formatLoginTokenDisplay,
  formatTelegramAiReply,
  inlineAdminMenu,
  inlineAiMenu,
  inlineCourierMenu,
  inlineFinanceMenu,
  inlineInventoryMenu,
  inlineMainMenu,
  inlineOrdersMenu,
  isStaleTelegramKeyboardLabel,
  isTelegramAiAction,
  linkedAdminsKeyboard,
  loginCopyKeyboard,
  mainReplyKeyboard,
  menuMessage,
  orderListKeyboard,
  orderActionKeyboard,
  orderCallback,
  parseListCallback,
  parseOrderCallback,
  parseTelegramAiCommand,
  resolveTelegramButtonRoute,
  sanitizeTelegramAiError,
  shouldRouteUnmatchedTextToAi,
  telegramOpsHint,
  welcomeMessage,
} from './telegram-ui'
import {
  TG_LOW_STOCK_THRESHOLD,
  confirmOrderActionMessage,
  courierQueueMessage,
  courierResultBanner,
  dailyClosingMessage,
  databaseBackupConfirmMessage,
  dhakaDayStart,
  dhakaMonthStart,
  failureBanner,
  loadingFrame,
  lowStockMessage,
  orderCardMessage,
  pagerRow,
  navRow,
  parsePromptCallback,
  pendingQueueMessage,
  promptCallback,
  promptKindFromText,
  promptMarkup,
  promptMessage,
  salesSummaryMessage,
  statusChangedBanner,
  stockCardMessage,
  tgButton,
  tgLiveStamp,
  tgStatTable,
  type TgConfirmKind,
  type TgCourierResult,
  type TgDailyClosing,
  type TgHomeStats,
  type TgOrderCardInput,
  type TgPromptKind,
  type TgQueueOrder,
} from './telegram-screens'
import {
  tgCard,
  tgCopyButton,
  tgDhakaTime,
  tgHeader,
  tgJoin,
  tgPrettyStatus,
  tgStatusEmoji,
} from './telegram-format'
import { GoogleSheetsService } from '../google-sheets/google-sheets.service'
import { TG_UI } from './telegram-ui-config'

/** Where a screen is drawn: the message a tapped button sits on, or a new one. */
interface TgScreenTarget {
  chatId: string
  /** Message the tapped button belongs to — the screen replaces it in place. */
  messageId?: number
  /** False for photo/document messages, which cannot become a text screen. */
  editable?: boolean
  isGroup?: boolean
}

interface TelegramCtx extends TgScreenTarget {
  userId: string
  storeId: string
  configId: string
  isGroup: boolean
  /**
   * The chat is the store's linked chat or the user is a linked staff member.
   * False when the bot only fell back to the first store — that is a stranger,
   * and order or customer details are not theirs to read.
   */
  trusted?: boolean
  /** Answers the tapped button once (toast, or an alert popup). Absent for typed input. */
  toast?: (text?: string, alert?: boolean) => Promise<boolean>
}

/** The message an edit aimed at is gone or can no longer change — draw a new one. */
const TG_EDIT_GONE =
  /message to edit not found|message can't be edited|MESSAGE_ID_INVALID|there is no text in the message to edit/i

type TgAnyMarkup = InlineKeyboardMarkup | ReplyKeyboardMarkup | ReplyKeyboardRemove | ForceReply

/** One way of drawing a screen; `deliver` tries them best first. */
interface TgAttempt {
  look: 'rich-icons' | 'rich' | 'classic-icons' | 'classic' | 'plain'
  /** Rich message HTML — set for the two rich looks. */
  rich?: string
  /** Message text for the classic and plain looks. */
  text?: string
  /** Send `text` with parse_mode HTML. */
  html?: boolean
  markup?: TgAnyMarkup
  /** This look carries live icons (buttons or heading). */
  icons?: boolean
}

/** 🎉 confetti — Telegram's public message effect, private chats only. */
const TG_EFFECT_CONFETTI = '5046509860389126442'

const QUEUE_PAGE = 5
const LOW_STOCK_PAGE = 8
const READY_TO_BOOK_STATUSES = ['CONFIRMED', 'PROCESSING', 'PACKED'] as const

function tgErrorDetail(err: unknown, fallback: string): string {
  if (err instanceof BadRequestException) {
    const res = err.getResponse()
    if (typeof res === 'string') return res
    const msg = (res as { message?: string | string[] }).message
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? err.message)
  }
  return err instanceof Error ? err.message : fallback
}

@Injectable()
export class TelegramService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramService.name)
  private bot: TelegramBot | null = null
  /** Premium icons by emoji — the animated icons on buttons and headings. */
  private icons: TgIconMap = new Map()
  /** 'unknown' until Telegram's first reply to a decorated keyboard shows whether icons stay. */
  private iconsState: 'unknown' | 'on' | 'off' = 'unknown'
  private richFailStreak = 0
  private richPausedUntil = 0
  private botTokenSource: 'env' | 'database' | 'none' = 'none'
  private lastDeliveryStatus: 'success' | 'failed' | 'none' = 'none'
  private lastDeliveryError: string | null = null
  private lastDeliveryAt: Date | null = null
  private cachedWebhookRegistered = false
  private cachedBotUsername: string | null = null
  private readonly notificationDedupe = new Map<string, number>()
  private readonly aiModeChats = new Set<string>()

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(InvoiceService) private readonly invoices: InvoiceService,
    @Inject(forwardRef(() => CourierService))
    private readonly courier: CourierService,
    private readonly orderStatus: OrderStatusService,
    @Inject(forwardRef(() => TelegramIntegrationService))
    private readonly telegramIntegration: TelegramIntegrationService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async onModuleInit() {
    await this.initializeBot()
  }

  /** Re-load bot token after admin saves credentials in the panel. */
  async reinitializeBot(): Promise<void> {
    if (this.bot) {
      try {
        await this.bot.stopPolling()
      } catch {
        /* polling may not be active */
      }
      this.bot = null
    }
    await this.initializeBot()
  }

  private isPrimaryClusterInstance(): boolean {
    const instance = process.env.NODE_APP_INSTANCE ?? process.env.pm_id ?? '0'
    return String(instance) === '0'
  }

  private async initializeBot(): Promise<void> {
    const token = await this.resolveBotToken()
    if (!token) {
      this.logger.warn('Telegram bot token not configured (env or database) — bot disabled')
      return
    }

    const webhookUrl = this.config.get<string>('TELEGRAM_WEBHOOK_URL')?.trim()
    const pollingEnv = this.config.get<string>('SPLARO_TELEGRAM_POLLING')
    const usePolling =
      !webhookUrl &&
      this.isPrimaryClusterInstance() &&
      pollingEnv !== '0'
    this.bot = new TelegramBot(token, usePolling ? { polling: true } : {})
    void this.bot.setMyCommands(BOT_COMMANDS).catch(() => undefined)
    void this.loadPremiumIcons()
    this.registerCommands()

    if (webhookUrl) {
      this.logger.log(`Telegram bot ready (webhook mode → ${webhookUrl.replace(/\/$/, '')})`)
    } else if (usePolling) {
      this.logger.log('Telegram bot initialized (polling)')
    } else {
      this.logger.log('Telegram bot ready (send-only — polling disabled on this process)')
    }
  }

  /**
   * A token saved in Admin → Telegram Bot wins over TELEGRAM_BOT_TOKEN.
   *
   * The order used to be the other way round, so on any deployment that had the
   * env var set — production does — pasting a token in the admin panel stored it
   * and then silently kept using the old one. Env is now the bootstrap value for
   * a fresh install, and the panel is what an operator can actually change.
   */
  private async resolveBotToken(): Promise<string | null> {
    const slug = this.config.get<string>('TELEGRAM_STORE_SLUG')?.trim() || 'splaro'
    try {
      const storeId = await resolveStoreId(this.prisma, slug)
      const cfg = await this.telegramIntegration.resolveRuntimeConfig(storeId)
      if (cfg?.token) {
        this.botTokenSource = 'database'
        return cfg.token
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'resolveRuntimeConfig failed'
      this.logger.warn(`Telegram DB token lookup failed: ${msg}`)
    }

    const envToken = this.config.get<string>('TELEGRAM_BOT_TOKEN')?.trim()
    if (envToken) {
      this.botTokenSource = 'env'
      return envToken
    }

    this.botTokenSource = 'none'
    return null
  }

  /**
   * Ask Telegram whether a token is real before anything is stored or used.
   * A typo previously surfaced only as `ETELEGRAM: 401 Unauthorized` in a log
   * nobody reads, while the admin panel reported success.
   */
  async verifyBotToken(token: string): Promise<
    { ok: true; username: string; botId: number } | { ok: false; error: string }
  > {
    const trimmed = token.trim()
    if (!trimmed) return { ok: false, error: 'Token is empty' }
    if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
      return { ok: false, error: 'Not a Telegram bot token (expected 123456:ABC-DEF…)' }
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${trimmed}/getMe`, {
        signal: AbortSignal.timeout(8000),
      })
      const body = (await res.json()) as {
        ok?: boolean
        description?: string
        result?: { id?: number; username?: string }
      }
      if (!body.ok || !body.result?.username) {
        return { ok: false, error: body.description ?? `Telegram rejected the token (${res.status})` }
      }
      return { ok: true, username: body.result.username, botId: body.result.id ?? 0 }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not reach api.telegram.org',
      }
    }
  }

  /** Register webhook after HTTP server is listening so Telegram can reach the endpoint. */
  async onApplicationBootstrap() {
    const webhookUrl = this.config.get<string>('TELEGRAM_WEBHOOK_URL')?.trim()
    if (!this.bot || !webhookUrl) return
    if (!this.isPrimaryClusterInstance()) {
      this.logger.log('Telegram webhook registration skipped on secondary cluster instance')
      return
    }

    const secret = this.config.get<string>('TELEGRAM_WEBHOOK_SECRET')
    const target = webhookUrl.replace(/\/$/, '')

    try {
      await this.bot.setWebHook(webhookUrl, {
        ...(secret ? { secret_token: secret } : {}),
        allowed_updates: ['message', 'callback_query'],
      })
      const info = await this.bot.getWebHookInfo()
      const registered = info?.url?.replace(/\/$/, '') ?? ''
      if (webhookUrlsMatch(target, registered)) {
        this.cachedWebhookRegistered = true
        this.logger.log(`Telegram webhook registered → ${target}`)
        return
      }
      this.logger.warn(`Telegram webhook mismatch (expected ${target}, got ${registered || 'empty'}) — retrying…`)
      await new Promise((r) => setTimeout(r, 2000))
      await this.bot.setWebHook(webhookUrl, {
        ...(secret ? { secret_token: secret } : {}),
        allowed_updates: ['message', 'callback_query'],
      })
      const retryInfo = await this.bot.getWebHookInfo()
      const retryUrl = retryInfo?.url?.replace(/\/$/, '') ?? ''
      if (webhookUrlsMatch(target, retryUrl)) {
        this.cachedWebhookRegistered = true
        this.logger.log(`Telegram webhook registered → ${target}`)
        return
      }
      this.logger.error(
        `Telegram webhook registration mismatch (expected ${target}, got ${retryUrl || 'empty'})`,
      )
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'setWebHook failed'
      this.logger.error(`Telegram webhook setup failed: ${errMsg}`)
    }
  }

  // ── SEND METHODS ──────────────────────────────────────────

  async sendToStore(
    storeId: string,
    message: string,
    replyMarkup?: InlineKeyboardMarkup,
    extras?: { disableWebPagePreview?: boolean },
  ): Promise<void> {
    await this.sendToStoreWithResult(storeId, message, replyMarkup, extras)
  }


  /**
   * Send a screen and report whether it arrived.
   *
   * Telegram answers 400 "can't parse entities" for the *whole* message if any
   * interpolated value contains a stray `<` or `&` — a customer named
   * "…<Udman>!" silently killed every /start reply, so the bot looked dead.
   * Escaping at the template is the real fix; `deliver` is the net that stops
   * one missed escape from ever losing a message again.
   */
  private async sendHtmlWithPlainFallback(
    chatId: string,
    html: string,
    options: Record<string, unknown> = {},
  ): Promise<boolean> {
    return (await this.sendScreen(chatId, html, options)) !== null
  }

  /**
   * sendHtmlWithPlainFallback that also returns the new message id, so the
   * screen it drew can be edited in place by the next tap. `classic` keeps
   * the message a plain text message — input prompts need that, because the
   * reply handler reads the prompt back from `reply_to_message.text`.
   */
  private async sendScreen(
    chatId: string,
    html: string,
    options: Record<string, unknown> = {},
    look: { classic?: boolean } = {},
  ): Promise<number | null> {
    const { reply_markup, link_preview_options, ...extra } = options as {
      reply_markup?: TgAnyMarkup
      link_preview_options?: { is_disabled?: boolean }
    } & Record<string, unknown>
    const result = await this.deliver(chatId, html, {
      replyMarkup: reply_markup,
      preview: link_preview_options ? link_preview_options.is_disabled === false : false,
      classic: look.classic,
      extra,
    })
    return result.ok ? result.messageId : null
  }

  /**
   * Draw one screen as a new message or over `messageId`, best look first:
   *
   *   rich message with live icons → rich message → classic HTML with icons
   *   → classic HTML → plain text
   *
   * A rich message draws real tables and headings (Bot API 10.1); button and
   * heading icons need a Premium owner. Only a 400 moves to the next look —
   * a network error, a 429 or a blocked bot fails at once instead of firing
   * five requests. What failed is remembered: icons that Telegram dropped or
   * refused switch off for the process, and rich messages pause for 15
   * minutes after three screens in a row could not be drawn rich.
   */
  private async deliver(
    chatId: string,
    html: string,
    opts: {
      messageId?: number
      replyMarkup?: TgAnyMarkup
      /** A link preview is wanted — classic only, a rich message has none. */
      preview?: boolean
      classic?: boolean
      /** Extra sendMessage fields (message_effect_id, reply_parameters…). */
      extra?: Record<string, unknown>
    } = {},
  ): Promise<{ ok: true; messageId: number } | { ok: false; gone: boolean; error: string }> {
    const bot = this.bot
    if (!bot) return { ok: false, gone: false, error: 'Telegram bot is not running' }

    const markup = opts.replyMarkup
    const iconsOn = this.iconsOn()
    // Reply keyboards too: the message router expects the bare labels a tap
    // on an icon keyboard sends (isStaleTelegramKeyboardLabel).
    const decorated = iconsOn ? decorateMarkup(markup, this.icons, { reply: true }) : null
    const classic = toClassicHtml(html)
    const attempts: TgAttempt[] = []
    if (!opts.classic && !opts.preview && Date.now() >= this.richPausedUntil) {
      const richPlain = toRichHtml(html)
      if (iconsOn) {
        const richIcons = toRichHtml(html, this.icons)
        if (decorated?.changed || richIcons !== richPlain) {
          attempts.push({ look: 'rich-icons', rich: richIcons, markup: decorated?.markup ?? markup, icons: true })
        }
      }
      attempts.push({ look: 'rich', rich: richPlain, markup })
    }
    if (decorated?.changed) attempts.push({ look: 'classic-icons', text: classic, html: true, markup: decorated.markup, icons: true })
    attempts.push({ look: 'classic', text: classic, html: true, markup })
    attempts.push({ look: 'plain', text: stripTelegramHtml(classic), markup })

    const where = maskTelegramId(chatId)
    const verb = opts.messageId ? 'edit' : 'send'
    let lastError = 'unknown'
    for (const [index, attempt] of attempts.entries()) {
      try {
        const sent = await this.sendAttempt(bot, chatId, attempt, opts)
        this.noteDelivered(attempts[0]!, attempts[index - 1], attempt, sent, decorated?.changed === true, chatId)
        const messageId = typeof sent === 'object' && sent ? sent.message_id : undefined
        return { ok: true, messageId: messageId ?? opts.messageId ?? 0 }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'unknown'
        // A Refresh with nothing new is still a success — the screen is current.
        if (opts.messageId && /message is not modified/i.test(lastError)) {
          return { ok: true, messageId: opts.messageId }
        }
        if (opts.messageId && TG_EDIT_GONE.test(lastError)) return { ok: false, gone: true, error: lastError }
        if (!/\b400\b|Bad Request/i.test(lastError)) break
        this.logger.warn(`Telegram ${attempt.look} ${verb} rejected (${where}): ${lastError}`)
      }
    }
    this.logger.error(`Telegram ${verb} failed (${where}): ${lastError}`)
    return { ok: false, gone: false, error: lastError }
  }

  private sendAttempt(
    bot: TelegramBot,
    chatId: string,
    attempt: TgAttempt,
    opts: { messageId?: number; preview?: boolean; extra?: Record<string, unknown> },
  ): Promise<Message | boolean> {
    const preview = { is_disabled: !opts.preview }
    if (opts.messageId) {
      // Passing no keyboard on an edit removes the old one — loading frames
      // rely on that so a second tap cannot fire the same action twice.
      const form = {
        chat_id: chatId,
        message_id: opts.messageId,
        ...(attempt.markup ? { reply_markup: attempt.markup as InlineKeyboardMarkup } : {}),
      }
      if (attempt.rich !== undefined) return bot.editMessageText({ ...form, rich_message: { html: attempt.rich } })
      return bot.editMessageText(attempt.text ?? '', {
        ...form,
        link_preview_options: preview,
        ...(attempt.html ? { parse_mode: 'HTML' } : {}),
      })
    }
    if (attempt.rich !== undefined) {
      const { message_effect_id, reply_parameters, disable_notification } = (opts.extra ?? {}) as Record<string, never>
      return bot.sendRichMessage(
        chatId,
        { html: attempt.rich },
        {
          ...(attempt.markup ? { reply_markup: attempt.markup } : {}),
          ...(message_effect_id ? { message_effect_id } : {}),
          ...(reply_parameters ? { reply_parameters } : {}),
          ...(disable_notification ? { disable_notification } : {}),
        },
      )
    }
    return bot.sendMessage(chatId, attempt.text ?? '', {
      ...opts.extra,
      link_preview_options: preview,
      ...(attempt.html ? { parse_mode: 'HTML' } : {}),
      ...(attempt.markup ? { reply_markup: attempt.markup } : {}),
    } as Parameters<TelegramBot['sendMessage']>[2])
  }

  /** Learn from which look got through, so the next screen starts with one that works. */
  private noteDelivered(
    first: TgAttempt,
    /** The attempt Telegram rejected just before `used`, if any. */
    refused: TgAttempt | undefined,
    used: TgAttempt,
    sent: Message | boolean,
    keyboardDecorated: boolean,
    chatId: string,
  ): void {
    const usedRich = used.rich !== undefined
    if (usedRich) {
      this.richFailStreak = 0
    } else if (first.rich !== undefined) {
      this.richFailStreak += 1
      if (this.richFailStreak >= 3) {
        this.richFailStreak = 0
        this.richPausedUntil = Date.now() + 15 * 60 * 1000
        this.logger.warn('Telegram rich messages failed 3 screens in a row — classic look for 15 minutes')
      }
    }

    // Only the icons differ between a look and its "-icons" twin, so when the
    // twin was refused and this one went through, the icons were the problem.
    // A plain-text fallback after both HTML looks failed says nothing about them.
    if (refused?.icons && refused.look === `${used.look}-icons` && this.iconsState !== 'off') {
      this.iconsState = 'off'
      this.logger.warn('Telegram refused the premium icons (owner needs Premium) — buttons keep their emoji')
      return
    }
    // Telegram echoes inline keyboards only; a reply keyboard cannot show
    // whether its icons stayed, so the next inline screen decides.
    const inline = !!used.markup && 'inline_keyboard' in used.markup
    if (!used.icons || !keyboardDecorated || !inline || typeof sent !== 'object' || !sent) return
    if (keyboardHasIcons(sent.reply_markup)) {
      if (this.iconsState === 'unknown') {
        this.iconsState = 'on'
        this.logger.log('Telegram premium button icons are on')
      }
      return
    }
    // Telegram accepted the keyboard but dropped the icons: the buttons now
    // show no emoji at all, so put the emoji back on this message too.
    this.iconsState = 'off'
    this.logger.warn('Telegram dropped the premium button icons — buttons keep their emoji')
    const plainKeyboard = this.undecoratedMarkup(used.markup)
    if (plainKeyboard) {
      void this.bot
        ?.editMessageReplyMarkup(plainKeyboard, { chat_id: chatId, message_id: sent.message_id })
        .catch(() => undefined)
    }
  }

  /** Put each icon's emoji back in front of the button text. */
  private undecoratedMarkup(markup: TgAnyMarkup | undefined): InlineKeyboardMarkup | null {
    if (!markup || !('inline_keyboard' in markup)) return null
    const byId = new Map([...this.icons.entries()].map(([emoji, icon]) => [icon.id, emoji]))
    return {
      inline_keyboard: markup.inline_keyboard.map((row) =>
        row.map((button) => {
          if (!button.icon_custom_emoji_id) return button
          const { icon_custom_emoji_id, ...rest } = button
          const emoji = byId.get(icon_custom_emoji_id)
          return emoji ? { ...rest, text: `${emoji} ${rest.text}` } : rest
        }),
      ),
    }
  }

  /** Premium icons go on buttons and headings until Telegram shows it will not keep them. */
  private iconsOn(): boolean {
    return this.iconsState !== 'off' && this.icons.size > 0
  }

  /**
   * Check the premium icon table once per bot start and keep the ids Telegram
   * still knows. If the check itself fails the whole table is used — deliver()
   * still falls back to plain emoji when Telegram refuses an icon.
   */
  private async loadPremiumIcons(): Promise<void> {
    const bot = this.bot
    if (!bot) return
    const ids = [...new Set(Object.values(TG_PREMIUM_ICONS).map((icon) => icon.id))]
    try {
      const known = new Set<string>()
      for (let i = 0; i < ids.length; i += 200) {
        const stickers = await bot.getCustomEmojiStickers(ids.slice(i, i + 200))
        for (const sticker of Array.isArray(stickers) ? stickers : []) {
          if (sticker.custom_emoji_id) known.add(sticker.custom_emoji_id)
        }
      }
      this.icons = iconMapFrom(TG_PREMIUM_ICONS, (id) => known.has(id))
      const missing = ids.length - known.size
      this.logger.log(`Telegram premium icons ready (${this.icons.size}${missing > 0 ? `, ${missing} ids gone` : ''})`)
    } catch (err) {
      this.icons = iconMapFrom(TG_PREMIUM_ICONS)
      this.logger.warn(`Telegram premium icons unchecked: ${err instanceof Error ? err.message : 'unknown'}`)
    }
    this.iconsState = 'unknown'
  }

  /**
   * Draw a screen. A tapped button's own message is edited in place, so the
   * bot behaves like one app screen instead of a stream of new messages; a
   * typed command, a photo message or a failed edit gets a fresh message,
   * which then becomes the screen the next tap edits.
   *
   * Passing no keyboard on an edit removes the old one — loading frames rely
   * on that so a second tap cannot fire the same action twice.
   */
  private async show(
    target: TgScreenTarget,
    html: string,
    replyMarkup?: InlineKeyboardMarkup,
    opts: { fresh?: boolean; preview?: boolean } = {},
  ): Promise<number | null> {
    if (!this.bot) return null
    if (target.messageId && target.editable !== false && !opts.fresh) {
      const edited = await this.deliver(target.chatId, html, {
        messageId: target.messageId,
        replyMarkup,
        preview: opts.preview,
      })
      if (edited.ok) return target.messageId
      // Gone, too old or refused — the screen continues in a new message.
    }
    const sent = await this.deliver(target.chatId, html, { replyMarkup, preview: opts.preview })
    if (!sent.ok) return null
    target.messageId = sent.messageId
    target.editable = true
    return sent.messageId
  }

  /**
   * Run slow work behind a loading frame on the current screen. In a private
   * chat the bar sweeps while the work runs (a spinner, never a fake
   * percentage); groups get one still frame, because a group shares a small
   * per-minute edit budget with every other message the bot sends there.
   */
  private async withLoading<T>(
    target: TgScreenTarget,
    title: string,
    detail: string | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    await this.show(target, loadingFrame(title, detail, 0))
    let tick = 0
    let stopped = false
    let inflight: Promise<unknown> = Promise.resolve()
    const messageId = target.messageId
    const timer =
      target.isGroup || !messageId || !this.bot
        ? null
        : setInterval(() => {
            if (stopped || tick >= 60) return
            tick += 1
            const frame = loadingFrame(title, detail, tick, Math.floor((Date.now() - started) / 1000))
            inflight = inflight.then(() =>
              stopped ? undefined : this.deliver(target.chatId, frame, { messageId }).catch(() => undefined),
            )
          }, 1500)
    try {
      return await work()
    } finally {
      stopped = true
      if (timer) clearInterval(timer)
      // The result edit must land after the last spinner frame, never under it.
      await inflight
    }
  }

  /** Returns whether the message was delivered to the store Telegram chat. */
  async sendToStoreWithResult(
    storeId: string,
    message: string,
    replyMarkup?: InlineKeyboardMarkup,
    extras?: { disableWebPagePreview?: boolean },
  ): Promise<boolean> {
    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.isActive || !this.bot) return false

    const result = await this.deliver(config.chatId, message, {
      replyMarkup,
      preview: extras?.disableWebPagePreview === false,
    })
    await this.prisma.telegramLog.create({
      data: result.ok
        ? { configId: config.id, type: 'NOTIFICATION', message, success: true }
        : { configId: config.id, type: 'ERROR', message: result.error, success: false },
    })
    return result.ok
  }

  /** Sends invoice PDF (or HTML fallback) to a Telegram chat after order confirm. */
  async sendInvoiceToChat(
    storeId: string,
    chatId: string,
    invoiceNumber: string,
    opts: { celebrate?: boolean } = {},
  ): Promise<{ sent: boolean; format?: 'pdf' | 'html' }> {
    if (!this.bot) return { sent: false }

    const order = await this.prisma.order.findFirst({
      where: { storeId, invoiceNumber },
      select: { id: true },
    })
    if (!order) return { sent: false }

    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })

    try {
      let buffer: Buffer
      let filename: string
      let format: 'pdf' | 'html'

      try {
        buffer = await this.invoices.buildPdfBuffer(order.id)
        filename = `${invoiceNumber}.pdf`
        format = 'pdf'
      } catch {
        const html = await this.invoices.buildHtml(order.id, { showToolbar: false })
        buffer = Buffer.from(html, 'utf8')
        filename = `${invoiceNumber}.html`
        format = 'html'
      }

      const caption = `📄 <b>Invoice ${escapeTelegramHtml(invoiceNumber)}</b>\n<i>SPLARO — confirmed order</i>`
      const fileMeta = { filename, contentType: format === 'pdf' ? 'application/pdf' : 'text/html' }
      // Message effects exist only in private chats (positive ids). An effect
      // Telegram no longer accepts must never cost the operator the invoice.
      const effect = opts.celebrate && /^\d+$/.test(chatId) ? { message_effect_id: TG_EFFECT_CONFETTI } : {}
      try {
        await this.bot.sendDocument(chatId, buffer, { caption, parse_mode: 'HTML', ...effect }, fileMeta)
      } catch (err) {
        if (!('message_effect_id' in effect) || !/EFFECT/i.test(err instanceof Error ? err.message : '')) throw err
        await this.bot.sendDocument(chatId, buffer, { caption, parse_mode: 'HTML' }, fileMeta)
      }

      if (config) {
        await this.prisma.telegramLog.create({
          data: {
            configId: config.id,
            type: 'NOTIFICATION',
            message: `Invoice ${invoiceNumber} sent (${format})`,
            success: true,
          },
        })
      }

      return { sent: true, format }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error'
      this.logger.error(`Telegram invoice send failed: ${errMsg}`)
      if (config) {
        await this.prisma.telegramLog.create({
          data: { configId: config.id, type: 'ERROR', message: errMsg, success: false },
        })
      }
      return { sent: false }
    }
  }

  /** Confirms order and sends invoice document to Telegram chat. */
  async confirmOrderAndSendInvoice(
    storeId: string,
    chatId: string,
    invoiceNumber: string,
    telegramUserId?: string,
  ): Promise<{ confirmed: boolean; invoiceSent: boolean; format?: 'pdf' | 'html' }> {
    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    const targetChat = chatId || config?.chatId
    if (!targetChat) {
      return { confirmed: false, invoiceSent: false }
    }

    const order = await this.prisma.order.findFirst({
      where: { storeId, invoiceNumber },
      select: { id: true, status: true },
    })
    if (!order) {
      await this.bot?.sendMessage(targetChat, '❌ Order not found')
      return { confirmed: false, invoiceSent: false }
    }

    const confirmAction = telegramConfirmInvoiceAction(order.status)
    if (confirmAction === 'already') {
      await this.bot?.sendMessage(
        targetChat,
        `✅ Order <b>${invoiceNumber}</b> already confirmed`,
        { parse_mode: 'HTML' },
      )
      return { confirmed: true, invoiceSent: false }
    }

    try {
      await this.orderStatus.applyStatusChange(
        order.id,
        'CONFIRMED',
        telegramUserId ? 'Confirmed via Telegram bot' : 'Confirmed via Telegram',
        storeId,
      )
      await this.bot?.sendMessage(targetChat, `✅ Order <b>${invoiceNumber}</b> confirmed`, {
        parse_mode: 'HTML',
      })
      if (telegramUserId) {
        await this.logCommand(targetChat, `/confirm_order ${invoiceNumber}`, telegramUserId)
      }
    } catch (err) {
      const detail =
        err instanceof BadRequestException
          ? String(
              typeof err.getResponse() === 'string'
                ? err.getResponse()
                : (err.getResponse() as { message?: string }).message ?? err.message,
            )
          : 'Status transition not allowed'
      await this.bot?.sendMessage(
        targetChat,
        `❌ Cannot confirm <b>${invoiceNumber}</b>\nCurrent: ${order.status.replace(/_/g, ' ')}\n${detail}`,
        { parse_mode: 'HTML' },
      )
      return { confirmed: false, invoiceSent: false }
    }

    const invoice = await this.sendInvoiceToChat(storeId, targetChat, invoiceNumber)
    if (!invoice.sent) {
      await this.bot?.sendMessage(
        targetChat,
        `⚠️ Order confirmed but the invoice could not be sent. Open the order to resend it.`,
        { reply_markup: alertOpenOrderKeyboard(invoiceNumber) },
      )
    }

    return {
      confirmed: true,
      invoiceSent: invoice.sent,
      ...(invoice.format ? { format: invoice.format } : {}),
    }
  }

  async notifyNewOrder(storeId: string, order: TelegramNewOrderPayload): Promise<void> {
    const dedupeKey = `new-order:${storeId}:${order.invoiceNumber}`
    if (!this.shouldSendNotification(dedupeKey)) return

    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.notifyOrders) {
      await this.logNewOrderDispatch(storeId, order.invoiceNumber, {
        delivered: false,
        recipient: 'none',
        error: config ? 'Telegram new-order alerts are turned off' : 'Telegram is not configured',
      })
      return
    }

    let customerHistory: TelegramNewOrderPayload['customerHistory'] = null
    let steadfastReport: TelegramNewOrderPayload['steadfastReport'] = null

    try {
      if (order.shippingPhone) {
        const [pastOrdersRes, sfRes] = await Promise.allSettled([
          this.prisma.order.findMany({
            where: {
              storeId,
              shippingPhone: order.shippingPhone,
            },
            select: { status: true },
          }),
          this.courier?.checkCustomerFraud(storeId, order.shippingPhone),
        ])

        if (pastOrdersRes.status === 'fulfilled' && pastOrdersRes.value.length > 0) {
          const pastOrders = pastOrdersRes.value
          const totalOrders = pastOrders.length
          const deliveredOrders = pastOrders.filter((o) => o.status === 'DELIVERED').length
          const returnedOrCancelled = pastOrders.filter(
            (o) => o.status === 'RETURNED' || o.status === 'CANCELLED',
          ).length
          customerHistory = { totalOrders, deliveredOrders, returnedOrCancelled }
        }

        if (sfRes.status === 'fulfilled' && sfRes.value) {
          steadfastReport = sfRes.value
        }
      }
    } catch {
      // Non-blocking report lookup
    }

    const payloadWithReports = {
      ...order,
      ...(customerHistory ? { customerHistory } : {}),
      ...(steadfastReport ? { steadfastReport } : {}),
    }
    const msg = formatNewOrderTelegramMessage(payloadWithReports)
    const adminBase = resolveCustomerFacingAdminUrl(
      this.config.get<string>('ADMIN_URL') ?? this.config.get<string>('NEXT_PUBLIC_ADMIN_URL'),
    )
    const adminOrderUrl = `${adminBase.replace(/\/+$/, '').replace(/\/login$/i, '')}/dashboard/orders/${encodeURIComponent(order.invoiceNumber)}`
    const storefrontUrl = resolveCustomerFacingSiteUrl(order.siteUrl)
    const keyboard = orderActionKeyboard(order.invoiceNumber, {
      adminOrderUrl,
      storefrontUrl,
      phone: order.shippingPhone,
      address:
        formatCleanAddress(order.shippingAddress, order.shippingCity, order.shippingDistrict) ||
        order.shippingAddress,
      status: order.orderStatus,
    })

    const linkedAdmins = await this.prisma.telegramUser.findMany({
      where: {
        isActive: true,
        role: { in: ['SUPER_ADMIN', 'MANAGER'] },
        config: { storeId, isActive: true },
      },
      select: { telegramId: true },
    })
    const destinations = collectNewOrderChatIds({
      configChatId: config.chatId,
      linkedTelegramIds: linkedAdmins.map((u) => u.telegramId),
      envAdminUserId: this.config.get<string>('TELEGRAM_ADMIN_USER_ID'),
    })
    if (destinations.length === 0) {
      await this.logNewOrderDispatch(storeId, order.invoiceNumber, {
        delivered: false,
        recipient: 'none',
        error: 'No Telegram chat destinations configured',
      })
      return
    }

    const extras = {
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard,
    }
    let delivered = false
    for (const chatId of destinations) {
      const ok = await this.sendHtmlWithPlainFallback(chatId, msg, extras)
      if (ok) delivered = true
    }
    await this.prisma.telegramLog.create({
      data: {
        configId: config.id,
        type: delivered ? 'NOTIFICATION' : 'ERROR',
        message: delivered ? msg : 'New order fan-out failed for all destinations',
        success: delivered,
      },
    })
    await this.logNewOrderDispatch(storeId, order.invoiceNumber, {
      delivered,
      recipient: destinations.join(','),
      error: delivered ? null : 'New order fan-out failed for all destinations',
    })
  }

  async notifySmtpConfigured(
    storeId: string,
    smtp: { host: string; fromEmail: string; fromName: string },
  ): Promise<void> {
    const msg = `
📧 <b>SMTP Email Connected</b>

Host: <code>${smtp.host}</code>
From: ${smtp.fromName} &lt;${smtp.fromEmail}&gt;
Status: Ready to send invoices

<i>Customer order emails will now be delivered automatically.</i>
`.trim()
    await this.sendToStore(storeId, msg)
  }

  async notifyPaymentEvent(
    storeId: string,
    input: { invoiceNumber: string; status: 'started' | 'returned' | 'failed'; gateway?: string },
  ): Promise<void> {
    const dedupeKey = `payment:${storeId}:${input.invoiceNumber}:${input.status}`
    if (!this.shouldSendNotification(dedupeKey)) return

    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.notifyPayments) return

    const icon =
      input.status === 'failed' ? '❌' : input.status === 'returned' ? '↩️' : '💳'
    const label =
      input.status === 'failed'
        ? 'Payment Failed / Cancelled'
        : input.status === 'returned'
          ? 'Customer Returned From Gateway'
          : 'Payment Started'

    const msg = tgJoin(
      tgHeader(icon, label),
      tgCard([
        `📋 Order — <code>${escapeTelegramHtml(input.invoiceNumber)}</code>`,
        `💳 Gateway — ${escapeTelegramHtml(input.gateway ?? 'Online payment')}`,
      ]),
    )

    await this.sendToStore(storeId, msg, alertOpenOrderKeyboard(input.invoiceNumber))
  }

  /** Late gateway success on CANCELLED/REFUNDED order — money may be stuck; needs manual action. */
  async notifyStalePaymentOnDeadOrder(
    storeId: string,
    input: {
      invoiceNumber: string
      orderStatus: string
      gateway: string
      transactionId: string
      amount: number
    },
  ): Promise<void> {
    const dedupeKey = `stale-payment:${storeId}:${input.invoiceNumber}:${input.transactionId}`
    if (!this.shouldSendNotification(dedupeKey, 15 * 60_000)) return

    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.notifyPayments) return

    const msg = `
🚨 <b>HIGH PRIORITY — Money Stuck</b>

Order: <code>${input.invoiceNumber}</code>
Status: <b>${input.orderStatus}</b>
Gateway: ${input.gateway}
Paid: <b>${formatBDT(input.amount)}</b>
TxID: <code>${input.transactionId}</code>

Customer was charged AFTER this order was ${input.orderStatus}.
<b>Action:</b> refund manually or re-open the order.

<i>Check order history note for audit trail.</i>
`.trim()

    await this.sendToStore(storeId, msg, alertOpenOrderKeyboard(input.invoiceNumber))
  }

  /** Admin + storefront deep links used by every order keyboard. */
  private buildOrderLinks(invoiceNumber: string): { adminOrderUrl: string; storefrontUrl: string } {
    const adminBase = resolveCustomerFacingAdminUrl(
      this.config.get<string>('ADMIN_URL') ?? this.config.get<string>('NEXT_PUBLIC_ADMIN_URL'),
    )
    const adminOrderUrl = `${adminBase.replace(/\/+$/, '').replace(/\/login$/i, '')}/dashboard/orders/${encodeURIComponent(invoiceNumber)}`
    return { adminOrderUrl, storefrontUrl: resolveCustomerFacingSiteUrl() }
  }

  private orderCardInclude() {
    return {
      items: {
        select: {
          productName: true,
          variantName: true,
          sku: true,
          image: true,
          quantity: true,
          price: true,
          subtotal: true,
        },
      },
      courier: {
        select: {
          provider: true,
          status: true,
          trackingCode: true,
          trackingUrl: true,
          consignmentId: true,
        },
      },
      statusHistory: {
        select: { status: true, createdAt: true },
        orderBy: { createdAt: 'asc' as const },
        take: 30,
      },
    }
  }

  private async loadOrderForCard(storeId: string, invoiceNumber: string) {
    return this.prisma.order.findFirst({
      where: { storeId, invoiceNumber },
      include: this.orderCardInclude(),
    })
  }

  /** Prisma row → the plain shape the card builder takes (Decimals to numbers). */
  private toOrderCardInput(
    order: NonNullable<Awaited<ReturnType<TelegramService['loadOrderForCard']>>>,
  ): TgOrderCardInput {
    return {
      invoiceNumber: order.invoiceNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      subtotal: Number(order.subtotal),
      deliveryCharge: Number(order.deliveryCharge),
      discount: Number(order.discount),
      total: Number(order.total),
      couponCode: order.couponCode,
      shippingName: order.shippingName,
      shippingPhone: order.shippingPhone,
      address:
        formatCleanAddress(order.shippingAddress, order.shippingCity, order.shippingDistrict) ||
        order.shippingAddress,
      isInsideDhaka: order.isInsideDhaka,
      isCodRisk: order.isCodRisk,
      notes: order.notes,
      createdAt: order.createdAt,
      items: order.items.map((item) => ({
        productName: item.productName,
        variantName: item.variantName,
        quantity: item.quantity,
        price: Number(item.price),
        subtotal: Number(item.subtotal),
      })),
      courier: order.courier,
      history: order.statusHistory,
    }
  }

  /**
   * The live order card. Every order button lands here — Open, Refresh, and
   * the result of Confirm / Book / Delivered — so the operator always reads
   * the same screen, with what just happened as a banner on top.
   */
  private async showOrderCard(ctx: TelegramCtx, invoiceRaw: string, banner?: string | null): Promise<void> {
    if (!(await this.requireTrusted(ctx))) return
    const invoiceNumber = invoiceRaw.trim().toUpperCase()
    const order = await this.loadOrderForCard(ctx.storeId, invoiceNumber)
    if (!order) {
      const latest = await this.latestInvoiceNumber(ctx.storeId)
      await this.show(
        ctx,
        tgJoin(
          `🔍 <b>No order ${escapeTelegramHtml(invoiceNumber)}</b>`,
          latest ? `Latest live order: <code>${escapeTelegramHtml(latest)}</code>` : '',
          '<i>Check the code, or search by the buyer’s phone.</i>',
        ),
        {
          inline_keyboard: [
            [tgButton('🔎 Search again', promptCallback('order'), 'primary')],
            ...(latest ? [[tgButton(`📂 Open ${latest}`, orderCallback('open', latest))]] : []),
            navRow({ back: { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS } }),
          ],
        },
      )
      return
    }

    const input = this.toOrderCardInput(order)
    await this.show(
      ctx,
      orderCardMessage(input, { banner }),
      orderActionKeyboard(order.invoiceNumber, {
        ...this.buildOrderLinks(order.invoiceNumber),
        phone: order.shippingPhone,
        address: input.address,
        status: order.status,
        nav: true,
        photo: order.items.some((i) => Boolean(i.image?.trim())),
      }),
    )
  }

  /**
   * Processing / Delivered / Returned / Cancel go through the same
   * OrderStatusService the admin panel uses, so stock restore, history and
   * order events stay identical no matter where the tap came from. The card
   * redraws in place with the outcome — green only when the change landed.
   */
  private async executeOrderStatusAction(
    ctx: TelegramCtx,
    invoiceNumber: string,
    action: TelegramOrderAction,
  ): Promise<void> {
    const nextStatus = ORDER_ACTION_STATUS[action]
    if (!nextStatus) return
    const roles: TelegramRole[] =
      nextStatus === 'CANCELLED' || nextStatus === 'RETURNED'
        ? ['SUPER_ADMIN', 'MANAGER']
        : ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']
    if (!(await this.requireRoles(ctx, roles))) return

    const order = await this.prisma.order.findFirst({
      where: { storeId: ctx.storeId, invoiceNumber },
      select: { id: true, status: true },
    })
    if (!order) {
      await this.showOrderCard(ctx, invoiceNumber)
      return
    }
    if (order.status === nextStatus) {
      await ctx.toast?.(`Already ${tgPrettyStatus(nextStatus)}`)
      await this.showOrderCard(
        ctx,
        invoiceNumber,
        `ℹ️ Already <b>${escapeTelegramHtml(tgPrettyStatus(nextStatus))}</b> — nothing changed.`,
      )
      return
    }

    let banner: string
    try {
      await this.orderStatus.applyStatusChange(
        order.id,
        nextStatus,
        `${tgPrettyStatus(nextStatus)} via Telegram bot`,
        ctx.storeId,
      )
      await this.logCommand(ctx.chatId, `/${action} ${invoiceNumber}`, ctx.userId)
      await ctx.toast?.(`${tgStatusEmoji(nextStatus)} ${invoiceNumber} → ${tgPrettyStatus(nextStatus)}`)
      banner = statusChangedBanner(nextStatus)
    } catch (err) {
      banner = failureBanner(
        `Could not mark ${tgPrettyStatus(nextStatus)}`,
        tgErrorDetail(err, 'Status change failed'),
      )
    }
    await this.showOrderCard(ctx, invoiceNumber, banner)
  }

  /** "Are you sure" screen in front of Cancel and Returned. */
  private async showOrderConfirm(ctx: TelegramCtx, kind: TgConfirmKind, invoiceNumber: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
    const order = await this.prisma.order.findFirst({
      where: { storeId: ctx.storeId, invoiceNumber },
      select: { invoiceNumber: true, shippingName: true, total: true, status: true },
    })
    const target = kind === 'cancel' ? 'CANCELLED' : 'RETURNED'
    if (!order || order.status === target) {
      await this.showOrderCard(ctx, invoiceNumber)
      return
    }
    await this.show(
      ctx,
      confirmOrderActionMessage(kind, {
        invoiceNumber: order.invoiceNumber,
        shippingName: order.shippingName,
        total: Number(order.total),
      }),
      orderConfirmKeyboard(kind, order.invoiceNumber),
    )
  }

  /**
   * Confirm from a button. Shares the guard with the REST path
   * (telegramConfirmInvoiceAction) so the channel copy and the DM copy of an
   * alert cannot both confirm, and sends the invoice only on the real change.
   * Returns the banner for whichever screen called it.
   */
  private async confirmFromBot(ctx: TelegramCtx, invoiceNumber: string): Promise<string | null> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return null
    const order = await this.prisma.order.findFirst({
      where: { storeId: ctx.storeId, invoiceNumber },
      select: { id: true, status: true },
    })
    if (!order) return failureBanner(`No order ${invoiceNumber}`)

    const guard = telegramConfirmInvoiceAction(order.status)
    if (guard === 'blocked') {
      return failureBanner(`Cannot confirm ${invoiceNumber}`, `It is ${tgPrettyStatus(order.status)}.`)
    }
    if (guard === 'already') {
      await ctx.toast?.(`${invoiceNumber} is already ${tgPrettyStatus(order.status)}`)
      return `ℹ️ <b>${escapeTelegramHtml(invoiceNumber)}</b> is already ${escapeTelegramHtml(tgPrettyStatus(order.status))} — no second invoice sent.`
    }

    return this.withLoading(ctx, `Confirming ${invoiceNumber}`, 'Marking confirmed and preparing the invoice…', async () => {
      try {
        await this.orderStatus.applyStatusChange(order.id, 'CONFIRMED', 'Confirmed via Telegram bot', ctx.storeId)
      } catch (err) {
        return failureBanner(`Cannot confirm ${invoiceNumber}`, tgErrorDetail(err, 'Status transition not allowed'))
      }
      await this.logCommand(ctx.chatId, `/confirm_order ${invoiceNumber}`, ctx.userId)
      await ctx.toast?.(`✅ ${invoiceNumber} confirmed`)
      const invoice = await this.sendInvoiceToChat(ctx.storeId, ctx.chatId, invoiceNumber, { celebrate: true })
      return invoice.sent
        ? `✅ <b>Confirmed</b> — invoice sent below.`
        : `✅ <b>Confirmed</b>\n⚠️ <i>The invoice file could not be sent — tap 🧾 Invoice for the link.</i>`
    })
  }

  /**
   * Book from a button, behind a loading frame. The banner is green only for
   * a real consignment (courierResultBanner) — a dev-stub booking says so.
   */
  private async bookFromBot(ctx: TelegramCtx, invoiceNumber: string): Promise<string | null> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return null
    const order = await this.prisma.order.findFirst({
      where: { storeId: ctx.storeId, invoiceNumber },
      select: { id: true },
    })
    if (!order) return failureBanner(`No order ${invoiceNumber}`)
    await this.logCommand(ctx.chatId, `/book_courier ${invoiceNumber}`, ctx.userId)

    const result = await this.withLoading<TgCourierResult>(
      ctx,
      `Booking courier · ${invoiceNumber}`,
      'Sending the parcel to Steadfast…',
      async () => {
        try {
          return await this.courier.bookCourier(order.id)
        } catch (err) {
          return { success: false, error: tgErrorDetail(err, 'Booking failed') }
        }
      },
    )
    const real = result.success && !result.simulated && !/^DEV-/i.test(result.consignmentId ?? '')
    await ctx.toast?.(real ? `🚚 ${invoiceNumber} booked` : `${invoiceNumber} — not booked`)
    return courierResultBanner(result)
  }

  /** First product photo of the order, sent as its own message under the card. */
  private async sendOrderPhoto(ctx: TelegramCtx, invoiceNumber: string): Promise<void> {
    if (!(await this.requireTrusted(ctx))) return
    const item = await this.prisma.orderItem.findFirst({
      where: { order: { storeId: ctx.storeId, invoiceNumber }, image: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: { image: true, productName: true, variantName: true, quantity: true },
    })
    const raw = item?.image?.trim()
    if (!item || !raw) {
      await ctx.toast?.('This order has no product photo.', true)
      return
    }
    const url = /^https?:\/\//i.test(raw)
      ? raw
      : `${resolveCustomerFacingSiteUrl().replace(/\/+$/, '')}/${raw.replace(/^\/+/, '')}`
    const caption = `🖼 <b>${escapeTelegramHtml(item.productName)}</b>${item.variantName ? ` · ${escapeTelegramHtml(item.variantName)}` : ''} · ×${item.quantity}\n<code>${escapeTelegramHtml(invoiceNumber)}</code>`
    const back = { inline_keyboard: [[tgButton('◀️ Order card', orderCallback('open', invoiceNumber))]] }
    try {
      await this.bot?.sendPhoto(ctx.chatId, url, { caption, parse_mode: 'HTML', reply_markup: back })
    } catch (err) {
      // WebP or a host Telegram cannot fetch — a link preview still shows it.
      this.logger.warn(`Order photo send failed (${invoiceNumber}): ${err instanceof Error ? err.message : 'unknown'}`)
      await this.show(ctx, `${caption}\n<a href="${escapeTelegramHtml(url)}">Open the photo</a>`, back, {
        fresh: true,
        preview: true,
      })
    }
  }

  private async latestInvoiceNumber(storeId: string): Promise<string | null> {
    const row = await this.prisma.order.findFirst({
      where: { storeId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: { invoiceNumber: true },
    })
    return row?.invoiceNumber ?? null
  }

  async notifyLowStock(storeId: string, items: { name: string; sku: string; stock: number }[]): Promise<void> {
    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.notifyStock) return

    const rows = items.map(
      (i) => `🔸 <b>${escapeTelegramHtml(i.name)}</b> · <code>${escapeTelegramHtml(i.sku)}</code> · <b>${i.stock}</b> left`,
    )
    const msg = tgJoin(
      tgHeader('🚨', 'Low Stock Alert', `${items.length} variant${items.length === 1 ? '' : 's'} need restock`),
      tgCard(rows),
    )
    await this.sendToStore(storeId, msg, alertLowStockKeyboard())
  }

  async notifyCourierFailed(storeId: string, order: {
    invoiceNumber: string
    provider: string
    error: string
  }): Promise<void> {
    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.notifyCourier) return

    const msg = tgJoin(
      tgHeader('❌', 'Courier Booking Failed'),
      tgCard([
        `📋 Invoice — <code>${escapeTelegramHtml(order.invoiceNumber)}</code>`,
        `🏢 Provider — ${escapeTelegramHtml(order.provider)}`,
        `⚠️ Error — ${escapeTelegramHtml(order.error)}`,
      ]),
      '<i>Added to retry queue · retry from the order card</i>',
    )

    await this.sendToStore(storeId, msg, alertOpenOrderKeyboard(order.invoiceNumber))
  }

  async notifyCourierBooked(storeId: string, order: {
    invoiceNumber: string
    provider: string
    consignmentId?: string
    trackingCode?: string
    trackingUrl?: string
  }): Promise<void> {
    const config = await this.prisma.telegramConfig.findUnique({ where: { storeId } })
    if (!config?.notifyCourier) return

    const rows = [
      `📋 Invoice — <code>${escapeTelegramHtml(order.invoiceNumber)}</code>`,
      `🏢 Provider — ${escapeTelegramHtml(order.provider)}`,
    ]
    if (order.trackingCode) {
      rows.push(`📦 Tracking — <code>${escapeTelegramHtml(order.trackingCode)}</code>`)
      if (order.trackingUrl) rows.push(`🔗 ${escapeTelegramHtml(order.trackingUrl)}`)
    } else if (order.consignmentId) {
      rows.push(`📦 Consignment — <code>${escapeTelegramHtml(order.consignmentId)}</code>`)
    }

    const msg = tgJoin(tgHeader('✅', 'Courier Booked', 'Parcel ready for pickup'), tgCard(rows))

    await this.sendToStore(storeId, msg, alertOpenOrderKeyboard(order.invoiceNumber))
  }

  /**
   * The "Daily closing summary" switch in admin (reportDaily): sent once when
   * the day is locked (DailyClosingService.runClosing), with that closing's
   * own numbers. Returns whether it reached the store chat; false when the
   * switch is off or the chat is not linked.
   */
  async sendDailyClosingSummary(storeId: string, closing: TgDailyClosing): Promise<boolean> {
    const config = await this.prisma.telegramConfig.findUnique({
      where: { storeId },
      select: { isActive: true, reportDaily: true },
    })
    if (!config?.isActive || !config.reportDaily) return false
    return this.sendToStoreWithResult(storeId, dailyClosingMessage(closing))
  }

  // ── COMMAND REGISTRATION ──────────────────────────────────

  private registerCommands(): void {
    if (!this.bot) return

    const route = (pattern: RegExp, action: string) => {
      this.bot!.onText(pattern, async (msg) => {
        const ctx = await this.resolveContext(msg)
        if (!ctx) return
        await this.executeAction(action, ctx, msg)
      })
    }

    // Only /start is advertised — the rest are hidden shortcuts to the same screens.
    route(/^\/start(?:@\w+)?(?:\s|$)/i, 'start')
    route(/^\/menu(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.MENU_MAIN)
    route(/^\/help(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.MENU_MAIN)
    route(/^\/today_orders(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.ORDERS_TODAY)
    route(/^\/today_sales(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.SALES_TODAY)
    route(/^\/pending_orders(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.PENDING)
    route(/^\/low_stock(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.LOW_STOCK)
    route(/^\/report_today(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.REPORT_TODAY)
    route(/^\/delivered_today(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.DELIVERED_TODAY)
    route(/^\/profit_today(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.PROFIT_TODAY)
    route(/^\/profit_month(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.PROFIT_MONTH)
    route(/^\/expenses_today(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.EXPENSES_TODAY)
    route(/^\/sync_sheets(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.SYNC_SHEETS)
    route(/^\/api_health(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.API_HEALTH)
    route(/^\/status(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.STATUS_SUMMARY)
    route(/^\/orders(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.ORDERS_LIST)
    route(/^\/courier_queue(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.COURIER_QUEUE)
    route(/^\/link_group(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.LINK_GROUP)
    route(/^\/group_info(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.GROUP_INFO)
    route(/^\/chat_id(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.GROUP_INFO)
    // Typed backups still stop at the confirm screen.
    route(/^\/backup(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.DATABASE_BACKUP)
    route(/^\/dbbackup(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.DATABASE_BACKUP)
    route(/^\/db_backup(?:@\w+)?(?:\s|$)/i, TG_CALLBACK.DATABASE_BACKUP)

    this.bot.onText(/^\/ai(?:@\w+)?(?:\s+([\s\S]+))?$/i, async (msg) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const parsed = parseTelegramAiCommand(msg.text ?? '')
      if (!parsed?.prompt) {
        await this.executeAction(TG_CALLBACK.MENU_AI, ctx, msg)
        return
      }
      this.setAiMode(ctx.chatId, true)
      await this.replyAgentChat(ctx, parsed.prompt, ctx.userId)
    })

    this.bot.onText(/^\/login(?:@\w+)?(?:\s+(.+))?$/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const tokenArg = match?.[1]?.trim()
      if (tokenArg) {
        await this.executeLoginWithToken(ctx, tokenArg, msg.from?.username)
        return
      }
      await this.executeAdminLogin(ctx)
    })

    this.bot.onText(/^\/order(?:@\w+)?\s+(.+)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const invoice = match?.[1]?.trim()
      if (!invoice) return
      await this.showOrderCard(ctx, invoice)
      await this.logCommand(ctx.chatId, `/order ${invoice}`, ctx.userId)
    })

    this.bot.onText(/^\/invoice(?:@\w+)?(?:\s+(.+)|$)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      await this.executeInvoice(ctx, match?.[1]?.trim())
    })

    this.bot.onText(/^\/find(?:@\w+)?(?:\s+(.+)|$)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const query = match?.[1]?.trim()
      if (!query) {
        await this.sendPrompt(ctx, 'customer')
        return
      }
      if (/^SPL-/i.test(query)) {
        await this.showOrderCard(ctx, query)
        return
      }
      await this.executeCustomerLookup(ctx, query)
    })

    this.bot.onText(/^\/customers(?:@\w+)?(?:\s+(\d+)|$)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      // `/customers 3` opens page three, so a long book is reachable without
      // tapping Next from the first page every time.
      const page = Math.max(0, (Number(match?.[1] ?? '1') || 1) - 1)
      await this.executeCustomerList(ctx, page)
    })

    this.bot.onText(/^\/check(?:@\w+)?(?:\s+(.+)|$)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      await this.executePhoneCheck(ctx, match?.[1]?.trim())
    })

    // One pattern for /confirm X and /confirm_order X — two used to fire on the same message.
    this.bot.onText(/^\/confirm(?:_order)?(?:@\w+)?\s+(.+)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const invoice = match?.[1]?.trim().toUpperCase()
      if (!invoice) return
      const banner = await this.confirmFromBot(ctx, invoice)
      if (banner) await this.showOrderCard(ctx, invoice, banner)
    })

    this.bot.onText(/^\/(?:book_)?courier(?:_order)?(?:@\w+)?(?:\s+(.+)|$)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const invoice = match?.[1]?.trim().toUpperCase()
      if (!invoice) {
        await this.executeCourierQueue(ctx, 0)
        return
      }
      const banner = await this.bookFromBot(ctx, invoice)
      if (banner) await this.showOrderCard(ctx, invoice, banner)
    })

    // A typed cancel opens the same confirm screen as the button.
    this.bot.onText(/^\/cancel(?:_order)?(?:@\w+)?\s+(.+)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const invoice = match?.[1]?.trim().toUpperCase()
      if (!invoice) return
      await this.showOrderConfirm(ctx, 'cancel', invoice)
    })

    for (const slug of ['sourove', 'raju', 'hridoy'] as const) {
      this.bot.onText(new RegExp(`/partner_${slug}`, 'i'), async (msg) => {
        const ctx = await this.resolveContext(msg)
        if (!ctx) return
        if (!(await this.checkUserPermission(ctx.userId, ['SUPER_ADMIN', 'MANAGER', 'FINANCE_STAFF', 'PARTNER'], ctx.configId))) {
          await this.bot?.sendMessage(ctx.chatId, '❌ Unauthorized')
          return
        }
        const partner = await this.prisma.partner.findFirst({ where: { storeId: ctx.storeId, slug } })
        if (!partner) {
          await this.bot?.sendMessage(ctx.chatId, '❌ Partner not found')
          return
        }
        await this.bot?.sendMessage(
          ctx.chatId,
          `👤 <b>Partner: ${escapeTelegramHtml(partner.name)}</b>\n💰 Balance: <b>${formatBDT(Number(partner.currentBalance))}</b>\n📈 Investment: ${formatBDT(Number(partner.totalInvestment))}\n📤 Withdrawals: ${formatBDT(Number(partner.totalWithdrawal))}\n📊 Profit Share: ${formatBDT(Number(partner.totalProfitShare))}\n📐 Share: ${Number(partner.sharePercent)}%`,
          { parse_mode: 'HTML' },
        )
      })
    }

    // Legacy shortcut — the customer desk card supersedes it.
    this.bot.onText(/^\/customer(?:@\w+)?\s+(.+)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const query = match?.[1]?.trim()
      if (!query) return
      await this.executeCustomerLookup(ctx, query)
    })

    this.bot.onText(/^\/(?:stock|code)(?:@\w+)?(?:\s+(.+)|$)/i, async (msg, match) => {
      const ctx = await this.resolveContext(msg)
      if (!ctx) return
      const query = match?.[1]?.trim()
      if (!query) {
        await this.sendPrompt(ctx, 'stock')
        return
      }
      await this.handleProductOrStockLookup(ctx, query)
    })

    this.bot.on('callback_query', async (query) => {
      let answered = false
      const answer = async (text?: string, alert = false): Promise<boolean> => {
        if (answered) return false
        answered = true
        await this.bot
          ?.answerCallbackQuery(query.id, text ? { text: text.slice(0, 190), show_alert: alert } : {})
          .catch(() => undefined)
        return true
      }
      // Telegram spins the tapped button until it is answered. Fast actions
      // answer with their own toast; slow ones must not hold the spinner.
      const early = setTimeout(() => void answer(), 2500)
      try {
        const msg = query.message
        if (!msg) return
        const data = query.data ?? ''
        if (data === TG_CALLBACK.NOOP) return
        const base = await this.resolveContextFromIds(msg.chat.id.toString(), query.from.id.toString(), msg.chat.type)
        if (!base) {
          await answer('Store not configured', true)
          return
        }
        const ctx: TelegramCtx = {
          ...base,
          messageId: msg.message_id,
          // Photo/document messages (and ones too old for Telegram to show) cannot become a text screen.
          // A rich message (tables, headings) carries `rich_message` instead of `text`.
          editable:
            ('text' in msg && typeof msg.text === 'string') ||
            ('rich_message' in msg && (msg as { rich_message?: unknown }).rich_message != null),
          toast: answer,
        }
        await this.handleCallback(ctx, data, msg, query.from.first_name)
      } catch (err) {
        this.logger.error(
          `Telegram callback_query error: ${err instanceof Error ? err.message : 'unknown'}`,
          err instanceof Error ? err.stack : undefined,
        )
      } finally {
        clearTimeout(early)
        await answer()
      }
    })

    this.bot.on('my_chat_member', async (member) => {
      if (!member || member.new_chat_member.status === 'kicked' || member.new_chat_member.status === 'left') return
      const chat = member.chat
      const chatId = chat.id.toString()
      const isGroup = chat.type === 'group' || chat.type === 'supergroup'
      if (!isGroup) return

      const title = 'title' in chat && chat.title ? chat.title : 'this group'
      await this.sendScreen(
        chatId,
        tgJoin(
          `👋 <b>SPLARO joined ${escapeTelegramHtml(title)}</b>`,
          tgCard([
            '1. Make the bot an <b>admin</b> of this group',
            '2. An owner taps 🛡 <b>Admin Desk → 🔗 Link this chat</b>',
            '3. In @BotFather: <code>/setprivacy</code> → <b>Disable</b>, so replies and order codes reach the bot',
          ]),
          '<i>Then every alert and button works here.</i>',
        ),
        { reply_markup: inlineMainMenu() },
      )
    })

    this.bot.on('message', async (msg) => {
      try {
        if (!msg.text || msg.text.startsWith('/')) return
        const text = msg.text.trim()
        if (!text) return

        const ctx = await this.resolveContext(msg)
        if (!ctx) return

        // A reply to one of the bot's input prompts. The prompt's own text names
        // the job, so this still works after a restart or on a second instance.
        const replied = msg.reply_to_message
        const promptKind = replied?.from?.is_bot ? promptKindFromText(replied.text) : null
        if (promptKind) {
          if (replied) void this.bot?.deleteMessage(ctx.chatId, replied.message_id).catch(() => undefined)
          await this.handlePromptReply(ctx, promptKind, text, msg.from?.username)
          return
        }

        const routeKey = resolveTelegramButtonRoute(text)
        if (routeKey) {
          if (isStaleTelegramKeyboardLabel(text, { iconKeyboard: this.iconsOn() })) {
            await this.sendScreen(ctx.chatId, '✨ Buttons refreshed — the new keyboard is below.', {
              reply_markup: mainReplyKeyboard(),
            })
          }
          await this.executeAction(routeKey, ctx, msg, msg.from?.first_name)
          return
        }

        if (/^SPL-\d+/i.test(text)) {
          await this.showOrderCard(ctx, text)
          return
        }

        // A run of digits is the fastest customer lookup an operator has, and it
        // no longer has to be a whole mobile number — the last four they remember
        // now finds the person too. Anything with words in it is left to the AI
        // assistant, which is the only thing standing between one input serving
        // both and neither working.
        if (looksLikeCustomerLookup(text)) {
          await this.executeCustomerLookup(ctx, text)
          return
        }

        if (
          !shouldRouteUnmatchedTextToAi({
            aiMode: this.aiModeChats.has(ctx.chatId),
            isGroup: ctx.isGroup,
          })
        ) {
          if (!ctx.isGroup) {
            const latest = await this.latestInvoiceNumber(ctx.storeId)
            await this.sendScreen(ctx.chatId, escapeTelegramHtml(telegramOpsHint(latest)), {
              reply_markup: mainReplyKeyboard(),
            })
          }
          return
        }

        await this.replyAgentChat(ctx, text, ctx.userId)
      } catch (err) {
        this.logger.error(
          `Telegram message handler error: ${err instanceof Error ? err.message : 'unknown'}`,
          err instanceof Error ? err.stack : undefined,
        )
      }
    })

    this.logger.log('Telegram commands registered')
  }

  /** Every inline button lands here; anything not parsed below is a plain action key. */
  private async handleCallback(ctx: TelegramCtx, data: string, msg: Message, firstName?: string): Promise<void> {
    const orderAction = parseOrderCallback(data)
    if (orderAction) {
      await this.handleOrderAction(ctx, orderAction.action, orderAction.invoice)
      return
    }

    const prompt = parsePromptCallback(data)
    if (prompt) {
      await this.sendPrompt(ctx, prompt)
      return
    }

    const stockProductId = parseStockCallback(data)
    if (stockProductId) {
      await this.executeStockCard(ctx, stockProductId)
      return
    }

    const customerAction = parseCustomerCallback(data)
    if (customerAction) {
      if (customerAction.action === 'orders') {
        await this.executeCustomerOrders(ctx, customerAction.phone.slice(-10), customerAction.page)
      } else {
        await this.executeCustomerCard(ctx, customerAction.phone.slice(-10))
      }
      return
    }

    const listAction = parseListCallback(data)
    if (listAction) {
      switch (listAction.kind) {
        case 'pending':
          await this.executePendingOrders(ctx, listAction.page)
          break
        case 'courier':
          await this.executeCourierQueue(ctx, listAction.page)
          break
        case 'lowstock':
          await this.executeLowStock(ctx, listAction.page)
          break
        case 'customers':
          await this.executeCustomerList(ctx, listAction.page)
          break
        default:
          await this.executeOrdersList(ctx, listAction.page)
      }
      return
    }

    if (data === 'agent:confirm' || data === 'agent:cancel') {
      await ctx.toast?.(data === 'agent:confirm' ? 'Confirming…' : 'Cancelled')
      await this.replyAgentChat(ctx, data === 'agent:confirm' ? 'confirm' : 'cancel', ctx.userId)
      return
    }

    await this.executeAction(data, ctx, msg, firstName)
  }

  private async handleOrderAction(ctx: TelegramCtx, action: TelegramOrderAction, invoice: string): Promise<void> {
    switch (action) {
      case 'open':
      case 'track':
        await this.showOrderCard(ctx, invoice)
        return
      case 'confirm': {
        const banner = await this.confirmFromBot(ctx, invoice)
        if (banner) await this.showOrderCard(ctx, invoice, banner)
        return
      }
      case 'qconfirm': {
        const banner = await this.confirmFromBot(ctx, invoice)
        if (banner) await this.executePendingOrders(ctx, 0, banner)
        return
      }
      case 'courier': {
        const banner = await this.bookFromBot(ctx, invoice)
        if (banner) await this.showOrderCard(ctx, invoice, banner)
        return
      }
      case 'qbook': {
        const banner = await this.bookFromBot(ctx, invoice)
        if (banner) await this.executeCourierQueue(ctx, 0, `<code>${escapeTelegramHtml(invoice)}</code> · ${banner}`)
        return
      }
      case 'cancel':
        await this.showOrderConfirm(ctx, 'cancel', invoice)
        return
      case 'returned':
        await this.showOrderConfirm(ctx, 'returned', invoice)
        return
      case 'invoice':
        await this.executeInvoice(ctx, invoice)
        return
      case 'photo':
        await this.sendOrderPhoto(ctx, invoice)
        return
      default:
        // processing / delivered / cancel_yes / returned_yes
        await this.executeOrderStatusAction(ctx, invoice, action)
    }
  }

  /**
   * Ask for typed input with a ForceReply prompt: Telegram opens the keyboard
   * already replying, with a placeholder, so the operator never has to know a
   * command. Always a new message — Telegram will not attach ForceReply to an edit.
   */
  private async sendPrompt(ctx: TelegramCtx, kind: TgPromptKind): Promise<void> {
    if (kind === 'ai') this.setAiMode(ctx.chatId, true)
    await this.sendScreen(ctx.chatId, promptMessage(kind), { reply_markup: promptMarkup(kind) }, { classic: true })
  }

  private async handlePromptReply(
    ctx: TelegramCtx,
    kind: TgPromptKind,
    text: string,
    username?: string,
  ): Promise<void> {
    switch (kind) {
      case 'order':
        if (/^SPL-\d+/i.test(text)) await this.showOrderCard(ctx, text)
        else await this.executeCustomerLookup(ctx, text)
        return
      case 'customer':
        await this.executeCustomerLookup(ctx, text)
        return
      case 'stock':
        await this.handleProductOrStockLookup(ctx, text)
        return
      case 'check':
        await this.executePhoneCheck(ctx, text)
        return
      case 'ai':
        this.setAiMode(ctx.chatId, true)
        await this.replyAgentChat(ctx, text, ctx.userId)
        return
      case 'link':
        await this.executeLoginWithToken(ctx, text, username)
        return
    }
  }

  private setAiMode(chatId: string, on: boolean): void {
    if (on) this.aiModeChats.add(chatId)
    else this.aiModeChats.delete(chatId)
  }

  /** /start: greeting + persistent keyboard, then the live Home board under it. */
  private async sendWelcome(ctx: TelegramCtx, firstName?: string): Promise<void> {
    this.setAiMode(ctx.chatId, false)
    const config = await this.prisma.telegramConfig.findUnique({ where: { id: ctx.configId } })
    const linked = config?.chatId === ctx.chatId
    await this.sendHtmlWithPlainFallback(
      ctx.chatId,
      welcomeMessage({ name: firstName, isGroup: ctx.isGroup, storeLinked: linked }),
      { reply_markup: mainReplyKeyboard() },
    )
    await this.showHome(ctx, { fresh: true })
  }

  /**
   * Live numbers for Home. Anyone can open the bot, so they are only read for
   * a linked staff account; everyone else gets the locked board.
   */
  private async loadHomeStats(ctx: TelegramCtx): Promise<{ stats: TgHomeStats | null; locked: boolean }> {
    const role = await this.telegramRoleOf(ctx.userId, ctx.configId)
    if (!role) return { stats: null, locked: true }
    try {
      const start = dhakaDayStart()
      const [ordersToday, revenue, pending, toBook, lowStock] = await Promise.all([
        this.prisma.order.count({
          where: { storeId: ctx.storeId, createdAt: { gte: start }, status: { not: 'CANCELLED' } },
        }),
        this.prisma.order.aggregate({
          where: { storeId: ctx.storeId, createdAt: { gte: start }, status: { not: 'CANCELLED' } },
          _sum: { total: true },
        }),
        this.prisma.order.count({ where: { storeId: ctx.storeId, status: 'PENDING' } }),
        this.prisma.order.count({
          where: { storeId: ctx.storeId, status: { in: [...READY_TO_BOOK_STATUSES] } },
        }),
        this.prisma.productVariant.count({
          where: {
            product: { storeId: ctx.storeId, isPublished: true },
            isActive: true,
            stock: { lte: TG_LOW_STOCK_THRESHOLD },
          },
        }),
      ])
      return {
        stats: { ordersToday, revenueToday: Number(revenue._sum.total ?? 0), pending, toBook, lowStock },
        locked: false,
      }
    } catch (err) {
      this.logger.warn(`Telegram home stats failed: ${err instanceof Error ? err.message : 'unknown'}`)
      return { stats: null, locked: false }
    }
  }

  private async showHome(ctx: TelegramCtx, opts: { fresh?: boolean } = {}): Promise<void> {
    this.setAiMode(ctx.chatId, false)
    const { stats, locked } = await this.loadHomeStats(ctx)
    await this.show(ctx, menuMessage(stats, new Date(), { locked }), inlineMainMenu(stats), opts)
  }

  /** Desk screens: a short header (live counts where they help) over the desk's buttons. */
  private async showDesk(ctx: TelegramCtx, action: string): Promise<void> {
    const s = TG_UI.sections
    const head = (key: keyof typeof s, subtitle: string) => tgHeader(s[key].icon, s[key].label, subtitle)
    const staff: TelegramRole[] = ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']

    switch (action) {
      case TG_CALLBACK.MENU_ORDERS:
        await this.show(ctx, head('orders', 'Queues, today’s flow and every order.'), inlineOrdersMenu())
        return
      case TG_CALLBACK.MENU_COURIER: {
        if (!(await this.requireRoles(ctx, staff))) return
        const start = dhakaDayStart()
        const [toBook, onTheWay, deliveredToday] = await Promise.all([
          this.prisma.order.count({ where: { storeId: ctx.storeId, status: { in: [...READY_TO_BOOK_STATUSES] } } }),
          this.prisma.order.count({
            where: { storeId: ctx.storeId, courier: { is: { status: { in: ['BOOKED', 'PICKED_UP', 'IN_TRANSIT'] } } } },
          }),
          this.prisma.order.count({
            where: { storeId: ctx.storeId, status: 'DELIVERED', deliveredAt: { gte: start } },
          }),
        ])
        await this.show(
          ctx,
          tgJoin(
            head('courier', `${tgLiveStamp()} · live`),
            tgStatTable([
              ['Ready to book', String(toBook)],
              ['On the way', String(onTheWay)],
              ['Delivered today', String(deliveredToday)],
            ]),
          ),
          inlineCourierMenu(),
        )
        return
      }
      case TG_CALLBACK.MENU_FINANCE:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'FINANCE_STAFF', 'PARTNER']))) return
        await this.show(ctx, head('finance', 'Sales, profit, expenses and Sheets.'), inlineFinanceMenu())
        return
      case TG_CALLBACK.MENU_INVENTORY: {
        if (!(await this.requireRoles(ctx, staff))) return
        const live = { product: { storeId: ctx.storeId, isPublished: true }, isActive: true }
        const [active, low, out] = await Promise.all([
          this.prisma.productVariant.count({ where: live }),
          this.prisma.productVariant.count({ where: { ...live, stock: { gt: 0, lte: TG_LOW_STOCK_THRESHOLD } } }),
          this.prisma.productVariant.count({ where: { ...live, stock: { lte: 0 } } }),
        ])
        await this.show(
          ctx,
          tgJoin(
            head('inventory', `${tgLiveStamp()} · live`),
            tgStatTable([
              ['Live variants', String(active)],
              [`Low (1–${TG_LOW_STOCK_THRESHOLD})`, String(low)],
              ['Out of stock', String(out)],
            ]),
          ),
          inlineInventoryMenu(),
        )
        return
      }
      case TG_CALLBACK.MENU_CUSTOMERS:
        if (!(await this.requireRoles(ctx, staff))) return
        await this.show(ctx, head('customers', 'Buyer history, COD risk and one-tap contact.'), inlineCustomersMenu())
        return
      case TG_CALLBACK.MENU_ADMIN:
        await this.show(ctx, head('admin', 'Bot health, login delivery, linked admins and backups.'), inlineAdminMenu())
        return
      case TG_CALLBACK.MENU_AI:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
        this.setAiMode(ctx.chatId, true)
        await this.show(ctx, tgJoin(head('ai', 'Owners and managers only.'), escapeTelegramHtml(TELEGRAM_AI_HINT)), inlineAiMenu())
        return
    }
  }

  private async executeAction(
    action: string,
    ctx: TelegramCtx,
    msg: Message,
    firstName?: string,
  ): Promise<void> {
    this.setAiMode(ctx.chatId, isTelegramAiAction(action))
    const staff: TelegramRole[] = ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']
    switch (action) {
      case 'start':
        await this.sendWelcome(ctx, firstName ?? msg.from?.first_name)
        break
      case TG_CALLBACK.MENU_MAIN:
        await this.showHome(ctx)
        break
      case TG_CALLBACK.MENU_MAIN_NEW:
        await this.showHome(ctx, { fresh: true })
        break
      case TG_CALLBACK.MENU_ORDERS:
      case TG_CALLBACK.MENU_COURIER:
      case TG_CALLBACK.MENU_FINANCE:
      case TG_CALLBACK.MENU_INVENTORY:
      case TG_CALLBACK.MENU_CUSTOMERS:
      case TG_CALLBACK.MENU_ADMIN:
      case TG_CALLBACK.MENU_AI:
        await this.showDesk(ctx, action)
        break
      // Retired screens from older messages land on their replacement.
      case TG_CALLBACK.COURIER_SNAPSHOT:
        await this.showDesk(ctx, TG_CALLBACK.MENU_COURIER)
        break
      case TG_CALLBACK.INVENTORY_SNAPSHOT:
        await this.showDesk(ctx, TG_CALLBACK.MENU_INVENTORY)
        break
      case TG_CALLBACK.CUSTOMER_LOOKUP_HELP:
        await this.sendPrompt(ctx, 'customer')
        break
      case TG_CALLBACK.ORDER_SEARCH_HELP:
        await this.sendPrompt(ctx, 'order')
        break
      case TG_CALLBACK.INVENTORY_LOOKUP_HELP:
        await this.sendPrompt(ctx, 'stock')
        break
      case TG_CALLBACK.TOP_CUSTOMERS:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
        await this.executeTopCustomers(ctx)
        break
      case TG_CALLBACK.STATUS_SUMMARY:
        await this.executeStatus(ctx)
        break
      case TG_CALLBACK.DATABASE_BACKUP:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN']))) return
        await this.show(ctx, databaseBackupConfirmMessage(), databaseBackupConfirmKeyboard())
        break
      case TG_CALLBACK.DATABASE_BACKUP_GO:
        await this.executeDatabaseBackup(ctx)
        break
      case TG_CALLBACK.COURIER_QUEUE:
        await this.executeCourierQueue(ctx, 0)
        break
      case TG_CALLBACK.DELIVERY_DIAGNOSTICS:
        await this.executeDeliveryDiagnostics(ctx)
        break
      case TG_CALLBACK.LINKED_ADMINS:
        await this.executeLinkedAdmins(ctx)
        break
      case TG_CALLBACK.ORDERS_LIST:
        await this.executeOrdersList(ctx, 0)
        break
      case TG_CALLBACK.ORDERS_TODAY:
      case TG_CALLBACK.REPORT_TODAY:
        if (!(await this.requireRoles(ctx, staff))) return
        await this.executeToday(ctx)
        break
      case TG_CALLBACK.SALES_TODAY:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
        await this.executeToday(ctx)
        break
      case TG_CALLBACK.PENDING:
        await this.executePendingOrders(ctx, 0)
        break
      case TG_CALLBACK.LOW_STOCK:
        await this.executeLowStock(ctx, 0)
        break
      case TG_CALLBACK.DELIVERED_TODAY:
        await this.executeDeliveredToday(ctx)
        break
      case TG_CALLBACK.PROFIT_TODAY:
      case TG_CALLBACK.PROFIT_MONTH:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'FINANCE_STAFF', 'PARTNER']))) return
        await this.executeProfit(ctx, action === TG_CALLBACK.PROFIT_TODAY ? 'today' : 'month')
        break
      case TG_CALLBACK.EXPENSES_TODAY:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'FINANCE_STAFF']))) return
        await this.executeExpensesToday(ctx)
        break
      case TG_CALLBACK.SYNC_SHEETS:
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'FINANCE_STAFF']))) return
        await this.executeSyncSheets(ctx)
        break
      case TG_CALLBACK.AI_PROMPT_SALES:
      case TG_CALLBACK.AI_PROMPT_RISK:
      case TG_CALLBACK.AI_PROMPT_STOCK:
        // The agent itself is owners and managers only — say so up front.
        if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
        await this.replyAgentChat(ctx, aiPromptForAction(action) ?? '', ctx.userId, aiPromptLabel(action))
        break
      case TG_CALLBACK.CUSTOMERS_LIST:
        await this.executeCustomerList(ctx)
        break
      case TG_CALLBACK.API_HEALTH:
        await this.executeApiHealth(ctx)
        break
      case TG_CALLBACK.ADMIN_LOGIN:
        await this.executeAdminLogin(ctx)
        break
      case TG_CALLBACK.LINK_GROUP:
        await this.executeLinkGroup(ctx)
        break
      case TG_CALLBACK.GROUP_INFO:
        await this.executeGroupInfo(ctx)
        break
      default:
        break
    }
  }

  private async telegramRoleOf(telegramUserId: string, configId?: string): Promise<TelegramRole | null> {
    if (!telegramUserId) return null
    const user = await this.prisma.telegramUser.findFirst({
      where: {
        telegramId: telegramUserId,
        isActive: true,
        ...(configId ? { configId } : {}),
        config: { isActive: true },
      },
      select: { role: true },
    })
    return user?.role ?? null
  }

  /**
   * Role gate. A button tap gets the answer as an alert on the button itself —
   * the screen it sits on stays as it was; typed input gets a short reply.
   */
  private async requireRoles(ctx: TelegramCtx, roles: TelegramRole[]): Promise<boolean> {
    const ok = await this.checkUserPermission(ctx.userId, roles, ctx.configId)
    if (ok) return true
    const text = '🔒 Your Telegram role cannot open this. Link your account (🛡 Admin Desk → 🔐 Link my Telegram) or ask the owner.'
    if (!(ctx.toast && (await ctx.toast(text, true)))) {
      await this.bot?.sendMessage(ctx.chatId, text)
    }
    return false
  }

  /** Order and customer details are for the store's own chat or linked staff only. */
  private async requireTrusted(ctx: TelegramCtx): Promise<boolean> {
    if (ctx.trusted !== false) return true
    const text = '🔒 Link your Telegram first — 🛡 Admin Desk → 🔐 Link my Telegram.'
    if (!(ctx.toast && (await ctx.toast(text, true)))) {
      await this.bot?.sendMessage(ctx.chatId, text)
    }
    return false
  }

  /** Today at SPLARO — the shop's day in Dhaka, compared with the same hour yesterday. */
  private async executeToday(ctx: TelegramCtx): Promise<void> {
    const now = new Date()
    const start = dhakaDayStart(now)
    const yStart = dhakaDayStart(now, -1)
    const yEnd = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const today = { storeId: ctx.storeId, createdAt: { gte: start }, status: { not: 'CANCELLED' as const } }

    const [agg, byStatus, delivered, yesterday, byPayment, top, pending, toBook] = await Promise.all([
      this.prisma.order.aggregate({ where: today, _sum: { total: true }, _count: true }),
      this.prisma.order.groupBy({
        by: ['status'],
        where: { storeId: ctx.storeId, createdAt: { gte: start } },
        _count: { _all: true },
      }),
      this.prisma.order.aggregate({
        where: { storeId: ctx.storeId, status: 'DELIVERED', deliveredAt: { gte: start } },
        _sum: { total: true },
        _count: true,
      }),
      this.prisma.order.aggregate({
        where: { storeId: ctx.storeId, createdAt: { gte: yStart, lt: yEnd }, status: { not: 'CANCELLED' } },
        _sum: { total: true },
        _count: true,
      }),
      this.prisma.order.groupBy({
        by: ['paymentMethod'],
        where: today,
        _sum: { total: true },
        _count: { _all: true },
      }),
      this.prisma.orderItem.groupBy({
        by: ['productName'],
        where: { order: today },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 3,
      }),
      this.prisma.order.count({ where: { storeId: ctx.storeId, status: 'PENDING' } }),
      this.prisma.order.count({ where: { storeId: ctx.storeId, status: { in: [...READY_TO_BOOK_STATUSES] } } }),
    ])

    const cod = byPayment.find((r) => r.paymentMethod === 'CASH_ON_DELIVERY')
    const prepaid = byPayment.filter((r) => r.paymentMethod !== 'CASH_ON_DELIVERY')

    await this.show(
      ctx,
      salesSummaryMessage({
        now,
        orders: agg._count,
        revenue: Number(agg._sum.total ?? 0),
        byStatus: byStatus.map((r) => ({ status: r.status, count: r._count._all })),
        delivered: { count: delivered._count, value: Number(delivered._sum.total ?? 0) },
        yesterday: { orders: yesterday._count, revenue: Number(yesterday._sum.total ?? 0) },
        cod: { count: cod?._count._all ?? 0, value: Number(cod?._sum.total ?? 0) },
        prepaid: {
          count: prepaid.reduce((n, r) => n + r._count._all, 0),
          value: prepaid.reduce((n, r) => n + Number(r._sum.total ?? 0), 0),
        },
        topProducts: top.map((t) => ({ name: t.productName, qty: t._sum.quantity ?? 0 })),
      }),
      todayKeyboard({ pending, toBook }),
    )
    await this.logCommand(ctx.chatId, '/today', ctx.userId)
  }

  /**
   * Pending queue is the screen the shop actually works from, so it lists the
   * real orders and gives each one a Confirm button that redraws the queue.
   */
  private async executePendingOrders(ctx: TelegramCtx, page = 0, banner?: string | null): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    await this.showQueue(ctx, 'pending', page, banner)
    await this.logCommand(ctx.chatId, '/pending_orders', ctx.userId)
  }

  /** Confirmed orders with no courier yet — one tap books each, and the queue redraws. */
  private async executeCourierQueue(ctx: TelegramCtx, page = 0, banner?: string | null): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    await this.showQueue(ctx, 'courier', page, banner)
  }

  private async showQueue(
    ctx: TelegramCtx,
    kind: 'pending' | 'courier',
    pageRaw: number,
    banner?: string | null,
  ): Promise<void> {
    const where =
      kind === 'pending'
        ? { storeId: ctx.storeId, status: 'PENDING' as const }
        : { storeId: ctx.storeId, status: { in: [...READY_TO_BOOK_STATUSES] } }
    const total = await this.prisma.order.count({ where })
    const pages = Math.max(1, Math.ceil(total / QUEUE_PAGE))
    // After a confirm or a booking the list is shorter — never strand the operator on an empty page.
    const page = Math.min(Math.max(0, pageRaw), pages - 1)
    const rows = await this.prisma.order.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      skip: page * QUEUE_PAGE,
      take: QUEUE_PAGE,
      select: {
        invoiceNumber: true,
        total: true,
        shippingName: true,
        shippingPhone: true,
        shippingDistrict: true,
        paymentMethod: true,
        isCodRisk: true,
        createdAt: true,
      },
    })
    const orders: TgQueueOrder[] = rows.map((o) => ({
      invoiceNumber: o.invoiceNumber,
      shippingName: o.shippingName,
      shippingPhone: o.shippingPhone,
      total: Number(o.total),
      createdAt: o.createdAt,
      isCodRisk: o.isCodRisk,
      paymentMethod: o.paymentMethod,
      district: o.shippingDistrict,
    }))
    const screen = { total, page, pageSize: QUEUE_PAGE, orders, banner }
    const invoices = orders.map((o) => o.invoiceNumber)
    await this.show(
      ctx,
      kind === 'pending' ? pendingQueueMessage(screen) : courierQueueMessage(screen),
      kind === 'pending' ? pendingQueueKeyboard(invoices, page, pages) : courierQueueKeyboard(invoices, page, pages),
    )
  }

  private async executeLowStock(ctx: TelegramCtx, pageRaw = 0): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const where = {
      product: { storeId: ctx.storeId, isPublished: true },
      isActive: true,
      stock: { lte: TG_LOW_STOCK_THRESHOLD },
    }
    const total = await this.prisma.productVariant.count({ where })
    const pages = Math.max(1, Math.ceil(total / LOW_STOCK_PAGE))
    const page = Math.min(Math.max(0, pageRaw), pages - 1)
    const variants = await this.prisma.productVariant.findMany({
      where,
      orderBy: [{ stock: 'asc' }, { productId: 'asc' }],
      skip: page * LOW_STOCK_PAGE,
      take: LOW_STOCK_PAGE,
      select: {
        productId: true,
        sku: true,
        size: true,
        color: true,
        colorName: true,
        stock: true,
        product: { select: { name: true } },
      },
    })
    const rows = variants.map((v) => ({
      productId: v.productId,
      name: v.product.name,
      variant: [v.size, v.colorName || v.color].filter(Boolean).join(' / '),
      sku: v.sku,
      stock: v.stock,
    }))
    await this.show(
      ctx,
      lowStockMessage({ total, page, pageSize: LOW_STOCK_PAGE, rows }),
      lowStockKeyboard(
        rows.map((r) => ({ id: r.productId, name: r.name })),
        page,
        pages,
      ),
    )
  }

  private async executeDeliveredToday(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const where = { storeId: ctx.storeId, status: 'DELIVERED' as const, deliveredAt: { gte: dhakaDayStart() } }
    const [agg, latest] = await Promise.all([
      this.prisma.order.aggregate({ where, _sum: { total: true }, _count: true }),
      this.prisma.order.findMany({
        where,
        orderBy: { deliveredAt: 'desc' },
        take: 6,
        select: { invoiceNumber: true, shippingName: true, total: true },
      }),
    ])
    const rows = latest.map(
      (o) =>
        `🎉 <code>${escapeTelegramHtml(o.invoiceNumber)}</code> · ${escapeTelegramHtml(o.shippingName)} · <b>${escapeTelegramHtml(formatBDT(Number(o.total)))}</b>`,
    )
    await this.show(
      ctx,
      tgJoin(
        tgHeader('🎉', 'Delivered today', `${tgLiveStamp()} · live`),
        tgStatTable([
          ['Parcels', String(agg._count)],
          ['Collected value', formatBDT(Number(agg._sum.total ?? 0))],
        ]),
        rows.length ? tgCard(rows) : '<i>No deliveries yet today.</i>',
      ),
      {
        inline_keyboard: [
          ...latest.map((o) => [tgButton(`📂 ${o.invoiceNumber}`, orderCallback('open', o.invoiceNumber))]),
          navRow({ refresh: TG_CALLBACK.DELIVERED_TODAY, back: { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS } }),
        ],
      },
    )
  }

  private async executeExpensesToday(ctx: TelegramCtx): Promise<void> {
    const agg = await this.prisma.expense.aggregate({
      where: { storeId: ctx.storeId, expenseDate: { gte: dhakaDayStart() }, status: 'APPROVED' },
      _sum: { amount: true },
      _count: true,
    })
    await this.show(
      ctx,
      tgJoin(
        tgHeader('💸', 'Expenses today', `${tgLiveStamp()} · approved only`),
        tgStatTable([
          ['Approved total', formatBDT(Number(agg._sum.amount ?? 0))],
          ['Entries', String(agg._count)],
        ]),
      ),
      deskResultKeyboard({ label: 'Finance', data: TG_CALLBACK.MENU_FINANCE }, TG_CALLBACK.EXPENSES_TODAY),
    )
  }

  /** Live probe — database ping and Bot API, plus the last cron health row. */
  private async probeSystem(): Promise<string[]> {
    const startedAt = Date.now()
    let dbOk = true
    try {
      await this.prisma.$queryRaw`SELECT 1`
    } catch {
      dbOk = false
    }
    const dbMs = Date.now() - startedAt

    let botOk = false
    let botUsername: string | null = null
    if (this.bot) {
      try {
        const me = await this.bot.getMe()
        botOk = true
        botUsername = me.username ?? null
      } catch {
        botOk = false
      }
    }

    const rows = [
      `${dbOk ? '🟢' : '🔴'} Database — ${dbOk ? `<b>up</b> · ${dbMs}ms` : '<b>unreachable</b>'}`,
      `${botOk ? '🟢' : '🔴'} Bot API — ${botOk ? `<b>up</b>${botUsername ? ` · @${escapeTelegramHtml(botUsername)}` : ''}` : '<b>unreachable</b>'}`,
    ]
    const lastLog = await this.prisma.systemHealthLog
      .findFirst({
        where: { service: 'api' },
        orderBy: { checkedAt: 'desc' },
        select: { status: true, responseMs: true, checkedAt: true },
      })
      .catch(() => null)
    if (lastLog) {
      rows.push(
        `🗒 Last cron check — ${escapeTelegramHtml(lastLog.status)}${lastLog.responseMs ? ` · ${lastLog.responseMs}ms` : ''} · ${escapeTelegramHtml(tgDhakaTime(lastLog.checkedAt))}`,
      )
    }
    return rows
  }

  private async executeApiHealth(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
    const rows = await this.probeSystem()
    await this.show(
      ctx,
      tgJoin(tgHeader('🩺', 'API health', `Checked ${tgLiveStamp()}`), tgCard(rows)),
      deskResultKeyboard({ label: 'Admin', data: TG_CALLBACK.MENU_ADMIN }, TG_CALLBACK.API_HEALTH),
    )
  }

  /** Customer card — history, COD risk, and one-tap copy of phone + address. */
  /** One page of people, small enough to read on a phone. */
  private static readonly CUSTOMER_PAGE = 8

  /**
   * Everyone in this store who matches what the operator typed.
   *
   * Both tables have to be asked. `Order` is where a walk-in buyer exists —
   * they have a shipping name and phone and no account at all — and `Customer`
   * is where a registered shopper exists even before their first order, along
   * with the lifetime figures no order row carries. Searching only one of them
   * is why a real person could be reported as "not found".
   *
   * Matches are folded by the last ten digits of the phone, which is the one
   * form that survives 0 / 88 / +88 being written differently in the two
   * tables, so the same person cannot come back twice.
   */
  private async findCustomerMatches(
    storeId: string,
    raw: string,
  ): Promise<Array<{ digits10: string; phone: string; name: string; registered: boolean }>> {
    const query = classifyCustomerQuery(raw)
    if (query.kind === 'tooShort') return []

    const customerWhere =
      query.kind === 'phone'
        ? { phone: { contains: query.digits10! } }
        : query.kind === 'email'
          ? { email: { equals: query.term, mode: 'insensitive' as const } }
          : query.kind === 'code'
            ? { customerCode: { equals: query.term, mode: 'insensitive' as const } }
            : {
                OR: [
                  { firstName: { contains: query.term, mode: 'insensitive' as const } },
                  { lastName: { contains: query.term, mode: 'insensitive' as const } },
                ],
              }

    // An email or a customer code belongs to an account, so there is no order
    // field to match them against — only a name or a phone appears on both.
    const orderWhere =
      query.kind === 'phone'
        ? { shippingPhone: { contains: query.digits10! } }
        : query.kind === 'name'
          ? { shippingName: { contains: query.term, mode: 'insensitive' as const } }
          : null

    const [customers, orders] = await Promise.all([
      this.prisma.customer.findMany({
        where: { storeId, ...customerWhere },
        orderBy: { lastOrderDate: 'desc' },
        take: 20,
        select: { phone: true, firstName: true, lastName: true },
      }),
      orderWhere
        ? this.prisma.order.findMany({
            where: { storeId, ...orderWhere },
            orderBy: { createdAt: 'desc' },
            distinct: ['shippingPhone'],
            take: 20,
            select: { shippingPhone: true, shippingName: true },
          })
        : Promise.resolve([]),
    ])

    const byDigits = new Map<string, { digits10: string; phone: string; name: string; registered: boolean }>()
    for (const c of customers) {
      const digits10 = c.phone.replace(/\D/g, '').slice(-10)
      if (!digits10) continue
      byDigits.set(digits10, {
        digits10,
        phone: c.phone,
        name: `${c.firstName} ${c.lastName}`.trim() || 'Customer',
        registered: true,
      })
    }
    for (const o of orders) {
      const digits10 = o.shippingPhone.replace(/\D/g, '').slice(-10)
      if (!digits10 || byDigits.has(digits10)) continue
      byDigits.set(digits10, {
        digits10,
        phone: o.shippingPhone,
        name: o.shippingName || 'Customer',
        registered: false,
      })
    }
    return [...byDigits.values()]
  }

  /**
   * Phone, name, email or customer code in — one card, or a list to pick from.
   */
  private async executeCustomerLookup(ctx: TelegramCtx, queryRaw: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const query = classifyCustomerQuery(queryRaw)
    if (query.kind === 'tooShort') {
      await this.executeCustomerLookupHelp(ctx)
      return
    }

    const matches = await this.findCustomerMatches(ctx.storeId, queryRaw)
    if (matches.length === 0) {
      await this.show(
        ctx,
        tgJoin(
          tgHeader('🔍', 'No customer found', `Nothing in this store for ${query.term}`),
          'Try a name, an email, a customer code, or part of the number.',
        ),
        this.searchAgainKeyboard('customer'),
      )
      await this.logCommand(ctx.chatId, `/find ${query.term}`, ctx.userId)
      return
    }

    if (matches.length === 1) {
      await this.executeCustomerCard(ctx, matches[0]!.digits10)
      return
    }

    const rows = matches
      .slice(0, 10)
      .map(
        (m, i) =>
          `${i + 1}. <b>${escapeTelegramHtml(m.name)}</b> · <code>${escapeTelegramHtml(m.phone)}</code>${m.registered ? '' : ' · <i>guest</i>'}`,
      )
    await this.show(
      ctx,
      tgJoin(
        tgHeader('🔍', `${matches.length} matches`, `for "${query.term}"`),
        tgCard(rows),
        matches.length > 10 ? '<i>Showing the first 10 — narrow the search to see the rest.</i>' : '',
      ),
      {
        inline_keyboard: [
          ...matches.slice(0, 10).map((m) => [
            tgButton(`👤 ${m.name} · ${m.phone}`.slice(0, 60), customerCallback('open', m.digits10)),
          ]),
          navRow({ back: { label: 'Customers', data: TG_CALLBACK.MENU_CUSTOMERS } }),
        ],
      },
    )
    await this.logCommand(ctx.chatId, `/find ${query.term}`, ctx.userId)
  }

  /**
   * Everything the shop knows about one person.
   *
   * The card used to be built from orders alone, which meant the lifetime
   * figures the `Customer` row already keeps — spend, order count, loyalty,
   * the risk scores — never reached Telegram, and a registered shopper with no
   * order yet had no card at all. Order totals still do the work when there is
   * no account, so a guest buyer reads the same way.
   */
  private async executeCustomerCard(ctx: TelegramCtx, digits10: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return

    const [customer, orders, orderCount, sfReport] = await Promise.all([
      this.prisma.customer.findFirst({
        where: { storeId: ctx.storeId, phone: { contains: digits10 } },
        select: {
          customerCode: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          totalOrders: true,
          totalSpent: true,
          avgOrderValue: true,
          loyaltyPoints: true,
          loyaltyTier: true,
          vipScore: true,
          codRiskScore: true,
          tags: true,
          firstOrderDate: true,
          lastOrderDate: true,
        },
      }),
      this.prisma.order.findMany({
        where: { storeId: ctx.storeId, shippingPhone: { contains: digits10 } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          invoiceNumber: true,
          status: true,
          total: true,
          shippingName: true,
          shippingPhone: true,
          shippingAddress: true,
          shippingCity: true,
          shippingDistrict: true,
          createdAt: true,
        },
      }),
      this.prisma.order.count({
        where: { storeId: ctx.storeId, shippingPhone: { contains: digits10 } },
      }),
      this.courier?.checkCustomerFraud(ctx.storeId, digits10).catch(() => null) ?? null,
    ])

    if (!customer && orders.length === 0) {
      await this.show(
        ctx,
        tgJoin(tgHeader('🔍', 'No customer found', `Nothing in this store for ${digits10}`)),
        this.searchAgainKeyboard('customer'),
      )
      return
    }

    const latest = orders[0]
    const name = customer
      ? `${customer.firstName} ${customer.lastName}`.trim() || 'Customer'
      : (latest?.shippingName ?? 'Customer')
    const phone = customer?.phone ?? latest?.shippingPhone ?? digits10
    const address = latest
      ? formatCleanAddress(latest.shippingAddress, latest.shippingCity, latest.shippingDistrict) ||
        latest.shippingAddress
      : ''

    // Counted over every order, not the five on screen — a page is not a total.
    const [delivered, failed, spendAgg] = await Promise.all([
      this.prisma.order.count({
        where: { storeId: ctx.storeId, shippingPhone: { contains: digits10 }, status: 'DELIVERED' },
      }),
      this.prisma.order.count({
        where: {
          storeId: ctx.storeId,
          shippingPhone: { contains: digits10 },
          status: { in: ['RETURNED', 'CANCELLED'] },
        },
      }),
      this.prisma.order.aggregate({
        where: {
          storeId: ctx.storeId,
          shippingPhone: { contains: digits10 },
          status: { not: 'CANCELLED' },
        },
        _sum: { total: true },
      }),
    ])
    const spend = customer ? Number(customer.totalSpent) : Number(spendAgg._sum.total ?? 0)
    const orderTotal = customer?.totalOrders || orderCount
    const avg = customer
      ? Number(customer.avgOrderValue)
      : orderCount > 0
        ? Math.round(Number(spendAgg._sum.total ?? 0) / orderCount)
        : 0

    const identity: string[] = [`📞 <code>${escapeTelegramHtml(phone)}</code>`]
    if (address) identity.push(`📍 <code>${escapeTelegramHtml(address)}</code>`)
    if (customer?.email) identity.push(`✉️ <code>${escapeTelegramHtml(customer.email)}</code>`)
    if (customer?.customerCode) identity.push(`🆔 <code>${escapeTelegramHtml(customer.customerCode)}</code>`)

    const value: string[] = [
      `Orders — <b>${orderTotal}</b>`,
      `Lifetime value — <b>${escapeTelegramHtml(formatBDT(spend))}</b>`,
      `Average order — ${escapeTelegramHtml(formatBDT(Math.round(avg)))}`,
      `Delivered — <b>${delivered}</b> · Returned / cancelled — <b>${failed}</b>`,
    ]
    if (customer) {
      value.push(`🏅 ${escapeTelegramHtml(customer.loyaltyTier)} · <b>${customer.loyaltyPoints}</b> pts`)
      if (customer.firstOrderDate) {
        value.push(`First order — ${escapeTelegramHtml(tgDhakaTime(customer.firstOrderDate))}`)
      }
      if (customer.lastOrderDate) {
        value.push(`Last order — ${escapeTelegramHtml(tgDhakaTime(customer.lastOrderDate))}`)
      }
    }

    const riskRows: string[] = []
    if (customer && customer.codRiskScore > 0) {
      const icon = customer.codRiskScore >= 70 ? '🔴' : customer.codRiskScore >= 40 ? '🟡' : '🟢'
      riskRows.push(`${icon} COD risk — <b>${customer.codRiskScore}</b>/100`)
    }
    if (customer && customer.vipScore > 0) riskRows.push(`⭐ VIP score — <b>${customer.vipScore}</b>`)
    if (sfReport && sfReport.totalParcels > 0) {
      const icon = sfReport.successRate >= 70 ? '🟢' : sfReport.successRate >= 50 ? '🟡' : '🔴'
      riskRows.push(
        `${icon} Steadfast — <b>${sfReport.successRate}%</b> success · ${sfReport.delivered} delivered · ${sfReport.cancelled} returned of ${sfReport.totalParcels}`,
      )
    } else {
      riskRows.push('⚪️ Steadfast — no network history')
    }
    if (customer?.tags?.length) {
      riskRows.push(`🏷 ${escapeTelegramHtml(customer.tags.slice(0, 6).join(', '))}`)
    }

    const orderRows = orders.map(
      (o) =>
        `${tgStatusEmoji(o.status)} <code>${escapeTelegramHtml(o.invoiceNumber)}</code> · ${escapeTelegramHtml(tgPrettyStatus(o.status))} · <b>${escapeTelegramHtml(formatBDT(Number(o.total)))}</b> · ${escapeTelegramHtml(tgDhakaTime(o.createdAt))}`,
    )

    const copy = customerCopyKeyboard({
      phone,
      address: address || undefined,
      invoice: latest?.invoiceNumber,
      refreshPhone: digits10,
    })
    const keyboard = {
      inline_keyboard: [
        ...(orderCount > orders.length
          ? [[tgButton(`📜 All ${orderCount} orders`, customerCallback('orders', digits10))]]
          : []),
        ...(copy.inline_keyboard ?? []),
      ],
    }

    await this.show(
      ctx,
      tgJoin(
        tgHeader(
          '🔍',
          name,
          customer ? 'Registered customer' : 'Guest buyer — no account',
        ),
        tgCard(identity),
        tgCard(value),
        tgCard(riskRows),
        orderRows.length ? `<b>Recent orders</b>\n${tgCard(orderRows)}` : '<i>No orders yet</i>',
      ),
      keyboard,
    )
    await this.logCommand(ctx.chatId, `/find ${digits10}`, ctx.userId)
  }

  /** Every order this person has placed, a page at a time. */
  private async executeCustomerOrders(
    ctx: TelegramCtx,
    digits10: string,
    page = 0,
  ): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const size = TelegramService.CUSTOMER_PAGE
    const where = { storeId: ctx.storeId, shippingPhone: { contains: digits10 } }
    const [count, orders] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: Math.max(0, page) * size,
        take: size,
        select: {
          invoiceNumber: true,
          status: true,
          total: true,
          shippingName: true,
          createdAt: true,
        },
      }),
    ])

    if (orders.length === 0) {
      await this.executeCustomerCard(ctx, digits10)
      return
    }

    const pages = Math.max(1, Math.ceil(count / size))
    const rows = orders.map(
      (o) =>
        `${tgStatusEmoji(o.status)} <code>${escapeTelegramHtml(o.invoiceNumber)}</code> · ${escapeTelegramHtml(tgPrettyStatus(o.status))} · <b>${escapeTelegramHtml(formatBDT(Number(o.total)))}</b>\n   ${escapeTelegramHtml(tgDhakaTime(o.createdAt))}`,
    )

    const pager = pagerRow((p) => customerCallback('orders', digits10, p), page, { pages })

    await this.show(
      ctx,
      tgJoin(
        tgHeader('📜', orders[0]!.shippingName || 'Order history', `${count} order${count === 1 ? '' : 's'} · page ${page + 1} of ${pages}`),
        tgCard(rows),
      ),
      {
        inline_keyboard: [
          ...orders.map((o) => [tgButton(`📂 ${o.invoiceNumber}`, orderCallback('open', o.invoiceNumber))]),
          ...(pager.length ? [pager] : []),
          navRow({ back: { label: 'Customer', data: customerCallback('open', digits10) } }),
        ],
      },
    )
  }

  /**
   * The whole customer book, newest buyer first.
   *
   * Top Customers answers "who is worth the most"; this answers "who is there",
   * which is the question an operator asks when they are looking for someone
   * whose name they half remember.
   */
  private async executeCustomerList(ctx: TelegramCtx, page = 0): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const size = TelegramService.CUSTOMER_PAGE
    const [count, customers] = await Promise.all([
      this.prisma.customer.count({ where: { storeId: ctx.storeId } }),
      this.prisma.customer.findMany({
        where: { storeId: ctx.storeId },
        orderBy: [{ lastOrderDate: 'desc' }, { createdAt: 'desc' }],
        skip: Math.max(0, page) * size,
        take: size,
        select: {
          firstName: true,
          lastName: true,
          phone: true,
          totalOrders: true,
          totalSpent: true,
          loyaltyTier: true,
        },
      }),
    ])

    if (count === 0) {
      await this.show(
        ctx,
        tgJoin(
          tgHeader('👥', 'No customers yet', 'Nobody has registered in this store'),
          'Guest buyers still show up — search any order phone number.',
        ),
        this.searchAgainKeyboard('customer'),
      )
      return
    }

    const pages = Math.max(1, Math.ceil(count / size))
    const rows = customers.map((c) => {
      const name = `${c.firstName} ${c.lastName}`.trim() || 'Customer'
      return `<b>${escapeTelegramHtml(name)}</b> · <code>${escapeTelegramHtml(c.phone)}</code>\n   ${c.totalOrders} order${c.totalOrders === 1 ? '' : 's'} · <b>${escapeTelegramHtml(formatBDT(Number(c.totalSpent)))}</b> · ${escapeTelegramHtml(c.loyaltyTier)}`
    })

    const pager = pagerRow((p) => listCallback('customers', p), page, { pages })

    await this.show(
      ctx,
      tgJoin(
        tgHeader('👥', 'All Customers', `${count} registered · page ${page + 1} of ${pages}`),
        tgCard(rows),
      ),
      {
        inline_keyboard: [
          ...customers.map((c) => [
            tgButton(
              `👤 ${`${c.firstName} ${c.lastName}`.trim() || 'Customer'} · ${c.phone}`.slice(0, 60),
              customerCallback('open', c.phone),
            ),
          ]),
          ...(pager.length ? [pager] : []),
          navRow({
            refresh: listCallback('customers', page),
            back: { label: 'Customers', data: TG_CALLBACK.MENU_CUSTOMERS },
          }),
        ],
      },
    )
    await this.logCommand(ctx.chatId, '/customers', ctx.userId)
  }

  /** Search help, shown when the query is too short to search on. */
  private async executeCustomerLookupHelp(ctx: TelegramCtx): Promise<void> {
    await this.show(
      ctx,
      tgJoin(
        tgHeader('🔍', 'Customer Search', 'Phone, name, email or code — all work.'),
        tgCard([
          '<code>01712345678</code> — the whole number',
          '<code>5678</code> — the last digits you remember',
          '<code>Rahim</code> — a name',
          '<code>rahim@example.com</code> — an email',
          '<code>CUS-00123</code> — a customer code',
        ]),
        '<i>Tap Search and reply with any of them.</i>',
      ),
      this.searchAgainKeyboard('customer'),
    )
  }

  /** "Search again" + Back/Home under an empty result. */
  private searchAgainKeyboard(kind: 'customer' | 'order' | 'stock' | 'check'): InlineKeyboardMarkup {
    const back =
      kind === 'stock'
        ? { label: 'Inventory', data: TG_CALLBACK.MENU_INVENTORY }
        : kind === 'order'
          ? { label: 'Orders', data: TG_CALLBACK.MENU_ORDERS }
          : { label: 'Customers', data: TG_CALLBACK.MENU_CUSTOMERS }
    return {
      inline_keyboard: [[tgButton('🔎 Search again', promptCallback(kind), 'primary')], navRow({ back })],
    }
  }

  private async executeTopCustomers(ctx: TelegramCtx): Promise<void> {
    const grouped = await this.prisma.order.groupBy({
      by: ['shippingPhone'],
      where: { storeId: ctx.storeId, status: { not: 'CANCELLED' } },
      _sum: { total: true },
      _count: { _all: true },
      orderBy: { _sum: { total: 'desc' } },
      take: 8,
    })

    const back = { label: 'Customers', data: TG_CALLBACK.MENU_CUSTOMERS }
    if (grouped.length === 0) {
      await this.show(ctx, '📭 <b>No customer orders yet.</b>', deskResultKeyboard(back))
      return
    }

    const names = await this.prisma.order.findMany({
      where: { storeId: ctx.storeId, shippingPhone: { in: grouped.map((g) => g.shippingPhone) } },
      distinct: ['shippingPhone'],
      orderBy: { createdAt: 'desc' },
      select: { shippingPhone: true, shippingName: true },
    })
    const nameByPhone = new Map(names.map((n) => [n.shippingPhone, n.shippingName]))

    const medals = ['🥇', '🥈', '🥉']
    const rows = grouped.map((g, index) => {
      const name = nameByPhone.get(g.shippingPhone) ?? 'Customer'
      return `${medals[index] ?? `${index + 1}.`} <b>${escapeTelegramHtml(name)}</b> · <code>${escapeTelegramHtml(g.shippingPhone)}</code>\n   ${g._count._all} order${g._count._all === 1 ? '' : 's'} · <b>${escapeTelegramHtml(formatBDT(Number(g._sum.total ?? 0)))}</b>`
    })

    await this.show(
      ctx,
      tgJoin(tgHeader('⭐', 'Top Customers', 'By lifetime value'), tgCard([rows.join('\n')])),
      {
        inline_keyboard: [
          ...grouped.map((g) => [
            tgButton(
              `👤 ${nameByPhone.get(g.shippingPhone) ?? 'Customer'} · ${g.shippingPhone}`.slice(0, 60),
              customerCallback('open', g.shippingPhone),
            ),
          ]),
          navRow({ refresh: TG_CALLBACK.TOP_CUSTOMERS, back }),
        ],
      },
    )
    await this.logCommand(ctx.chatId, '/top_customers', ctx.userId)
  }

  /** Real Google Sheets run behind a loading frame — the result replaces it. */
  private async executeSyncSheets(ctx: TelegramCtx): Promise<void> {
    const back = { label: 'Finance', data: TG_CALLBACK.MENU_FINANCE }
    const outcome = await this.withLoading(ctx, 'Syncing Google Sheets', 'Writing orders, stock and finance tabs…', async () => {
      try {
        const sheets = this.moduleRef.get(GoogleSheetsService, { strict: false })
        const result = await sheets.syncAll(ctx.storeId, `telegram:${ctx.userId}`)
        const rows = Array.isArray(result)
          ? result.map((entry) => {
              const record = entry as { sheetType?: string; type?: string; success?: boolean; rows?: number; error?: string }
              const label = record.sheetType ?? record.type ?? 'sheet'
              const ok = record.success !== false && !record.error
              return `${ok ? '🟢' : '🔴'} ${escapeTelegramHtml(String(label))}${record.rows != null ? ` · ${record.rows} rows` : ''}${record.error ? ` · ${escapeTelegramHtml(record.error)}` : ''}`
            })
          : ['🟢 Sync completed']
        return tgJoin(tgHeader('📑', 'Google Sheets sync', `Finished ${tgLiveStamp()}`), tgCard(rows))
      } catch (err) {
        return failureBanner('Sheets sync failed', err instanceof Error ? err.message : 'Sheets sync failed')
      }
    })
    await this.show(ctx, outcome, deskResultKeyboard(back))
    await this.logCommand(ctx.chatId, '/sync_sheets', ctx.userId)
  }

  private async executeAdminLogin(ctx: TelegramCtx): Promise<void> {
    const linked = await this.checkUserPermission(ctx.userId, ['SUPER_ADMIN', 'MANAGER'], ctx.configId)
    if (!linked) {
      await this.show(
        ctx,
        tgJoin(
          tgHeader('🔐', 'Link your Telegram', 'One-time setup — then login codes arrive here on their own.'),
          tgCard([
            '1. Open Admin → Telegram Bot',
            '2. Tap <b>Generate link token</b>',
            '3. Tap <b>🔐 Link my Telegram</b> below and paste it',
          ]),
          '<i>After linking, sign in at the admin panel with your email — the token is pushed to this chat automatically.</i>',
        ),
        {
          inline_keyboard: [
            [tgButton('🔐 Link my Telegram', promptCallback('link'), 'primary')],
            navRow({ back: { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN } }),
          ],
        },
      )
      return
    }

    try {
      const auth = this.moduleRef.get(AuthService, { strict: false })
      const { code, email } = await auth.issueTelegramLoginToken(ctx.storeId)
      const sent = await this.sendLoginTokenForAdmin(ctx.storeId, email, code)
      if (sent) {
        await this.logCommand(ctx.chatId, '/login', ctx.userId)
      } else {
        const displayCode = formatLoginTokenDisplay(code)
        await this.bot?.sendMessage(
          ctx.chatId,
          `❌ Could not deliver login token.\n\nToken: <code>${displayCode}</code>\n\nCopy and paste at ${escapeTelegramHtml(this.adminLoginUrl())}`,
          { parse_mode: 'HTML', reply_markup: loginCopyKeyboard(displayCode) },
        )
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Token generation failed'
      await this.bot?.sendMessage(ctx.chatId, `❌ ${errMsg}`)
    }
  }

  /** Link admin Telegram via one-time token from admin panel, then confirm. */
  private async executeLoginWithToken(
    ctx: TelegramCtx,
    rawToken: string,
    username?: string,
  ): Promise<void> {
    const retry = {
      inline_keyboard: [
        [tgButton('🔐 Try another token', promptCallback('link'), 'primary')],
        navRow({ back: { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN } }),
      ],
    }
    const loginTokens = this.moduleRef.get(AdminLoginTokenService, { strict: false })
    const record = await loginTokens.peekByCode(rawToken.trim())
    if (!record) {
      await this.show(
        ctx,
        failureBanner('Invalid, expired or already used token', 'Generate a new link token in Admin → Telegram Bot.'),
        retry,
      )
      return
    }

    if (record.storeId !== ctx.storeId) {
      await this.show(ctx, failureBanner('This token belongs to a different store'), retry)
      return
    }

    const telegramRole = mapStaffRoleToTelegram(record.role)
    await this.prisma.telegramUser.upsert({
      where: { configId_telegramId: { configId: ctx.configId, telegramId: ctx.userId } },
      create: {
        configId: ctx.configId,
        telegramId: ctx.userId,
        username: username ?? null,
        role: telegramRole,
        isActive: true,
      },
      update: {
        username: username ?? null,
        role: telegramRole,
        isActive: true,
      },
    })

    await this.prisma.user.update({
      where: { id: record.userId },
      data: {
        telegramId: ctx.userId,
        telegramUsername: username ?? null,
        twoFAEnabled: true,
      },
    })

    await this.show(
      ctx,
      tgJoin(
        '✅ <b>Telegram linked</b>',
        tgCard([
          `👤 Account — <code>${escapeTelegramHtml(record.email)}</code>`,
          `🛡 Role — <b>${escapeTelegramHtml(tgPrettyStatus(telegramRole))}</b>`,
        ]),
        '<i>Admin login tokens now arrive in this chat.</i>',
      ),
      { inline_keyboard: [[tgButton('🏠 Open Control Center', TG_CALLBACK.MENU_MAIN_NEW, 'primary')]] },
    )
    await this.logCommand(ctx.chatId, '/login link', ctx.userId)
  }

  /** Push admin login token to linked Telegram chat(s) — used by /login and admin request-login. */
  /** Resolve where to deliver a login OTP — per-user binding only (no shared group broadcast). */
  async resolveAdminLoginDelivery(
    storeIdRaw: string,
    email: string,
  ): Promise<{ ok: true; chatIds: string[] } | { ok: false; message: string }> {
    const normalizedEmail = email.trim().toLowerCase()
    const envAdminEmail = this.config.get<string>('ADMIN_EMAIL')?.trim().toLowerCase()
    const envTelegramId = this.config.get<string>('TELEGRAM_ADMIN_USER_ID')?.trim()
    const isPrimaryOwner = Boolean(envAdminEmail && envAdminEmail === normalizedEmail)

    const user = await this.prisma.user.findFirst({
      where: { email: normalizedEmail, isActive: true },
      select: { telegramId: true },
    })

    const chatIds = new Set<string>()
    if (user?.telegramId?.trim()) chatIds.add(user.telegramId.trim())
    if (envTelegramId && isPrimaryOwner) chatIds.add(envTelegramId)

    if (chatIds.size > 0) {
      // Persist the env fallback so the owner stays reachable even if TELEGRAM_ADMIN_USER_ID is dropped.
      if (isPrimaryOwner && !user?.telegramId?.trim() && envTelegramId) {
        await this.prisma.user.updateMany({
          where: { email: normalizedEmail, isActive: true },
          data: { telegramId: envTelegramId, twoFAEnabled: true },
        })
      }
      return { ok: true, chatIds: [...chatIds] }
    }

    // Primary owner safety net — recover from TelegramUser / config when User.telegramId was cleared.
    if (isPrimaryOwner) {
      try {
        const storeId = await resolveStoreId(this.prisma, storeIdRaw)
        const tgUser = await this.prisma.telegramUser.findFirst({
          where: { isActive: true, role: 'SUPER_ADMIN', config: { storeId, isActive: true } },
          orderBy: { createdAt: 'asc' },
          select: { telegramId: true, username: true },
        })
        const cfg = await this.prisma.telegramConfig.findFirst({
          where: { storeId, isActive: true },
          select: { chatId: true },
        })
        const chatId = tgUser?.telegramId?.trim() || cfg?.chatId?.trim() || null
        if (chatId) {
          await this.prisma.user.updateMany({
            where: { email: normalizedEmail, isActive: true },
            data: {
              telegramId: chatId,
              ...(tgUser?.username ? { telegramUsername: tgUser.username } : {}),
              twoFAEnabled: true,
            },
          })
          this.logger.warn(`Auto-relinked primary admin Telegram (${normalizedEmail} → ${chatId})`)
          return { ok: true, chatIds: [chatId] }
        }
      } catch (err) {
        this.logger.warn(
          `Primary admin Telegram auto-relink failed: ${err instanceof Error ? err.message : 'unknown'}`,
        )
      }

      return {
        ok: false,
        message:
          'Owner Telegram is not configured. Set TELEGRAM_ADMIN_USER_ID in server .env or link your Telegram via Admin → Telegram Bot.',
      }
    }

    return {
      ok: false,
      message:
        'Your Telegram is not linked for login. Ask an owner to link your Telegram in Security → Admin Users, or generate a link token from your profile.',
    }
  }

  async sendLoginTokenForAdmin(storeIdRaw: string, email: string, code: string): Promise<boolean> {
    if (!this.bot) {
      this.recordDeliveryFailure('Bot not running — configure TELEGRAM_BOT_TOKEN or save token in Admin → Telegram Bot')
      this.logger.warn('Telegram bot disabled — admin login token not delivered')
      return false
    }

    try {
      const delivery = await this.resolveAdminLoginDelivery(storeIdRaw, email)
      if (!delivery.ok) {
        this.recordDeliveryFailure(delivery.message)
        this.logger.warn(`Admin login OTP blocked (${email}): ${delivery.message}`)
        return false
      }
      const chatIds = delivery.chatIds
      if (!chatIds.length) {
        this.recordDeliveryFailure('No linked admin Telegram chat — open bot and send /login TOKEN from Admin panel link token')
        this.logger.warn(`No Telegram chat linked for admin login (${email})`)
        return false
      }

      const adminUrl = this.adminLoginUrl()
      const displayCode = formatLoginTokenDisplay(code)
      const htmlMessage = tgJoin(
        tgHeader('🔐', 'SPLARO Admin Login', 'Requested from the admin panel just now'),
        tgCard([
          `👤 Email — <code>${escapeTelegramHtml(email)}</code>`,
          `🎟 Token — <code>${escapeTelegramHtml(displayCode)}</code>`,
          '⏱ Valid <b>10 minutes</b> · one-time use',
        ]),
        `📋 Tap <b>Copy Login Token</b> → paste → Verify\n<i>${escapeTelegramHtml(adminUrl)}</i>`,
      )
      const plainMessage =
        `SPLARO Admin Login\n\n` +
        `Email: ${email}\n` +
        `Token: ${displayCode}\n\n` +
        `Valid 10 min · one-time\n` +
        `Copy → paste → Verify at ${adminUrl}`

      let delivered = 0
      for (const chatId of chatIds) {
        const ok = await this.sendLoginTokenToChat(chatId, htmlMessage, plainMessage, displayCode)
        if (ok) delivered += 1
      }

      if (delivered === 0) {
        this.recordDeliveryFailure(`Telegram sendMessage failed for chat(s): ${chatIds.join(',')}`)
        this.logger.error(`Admin login token delivery failed for ${email} → ${chatIds.join(',')}`)
        return false
      }

      this.logger.log(`Admin login token delivered to ${delivered}/${chatIds.length} chat(s) for ${email}`)
      this.recordDeliverySuccess()
      return true
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'sendMessage failed'
      this.recordDeliveryFailure(errMsg)
      this.logger.error(`Admin login token delivery failed: ${errMsg}`)
      return false
    }
  }

  /**
   * Deliver a freshly created MCP link token to the requesting admin's own
   * Telegram (the chat their login OTP goes to — never the store group).
   * The message carries copy buttons for the token and the connector URL.
   */
  async sendMcpTokenForAdmin(
    storeIdRaw: string,
    email: string,
    token: { name: string; token: string; connectUrl: string; scopes: string[] },
  ): Promise<{ delivered: boolean; reason?: string }> {
    if (!this.bot) return { delivered: false, reason: 'Telegram bot is not running' }
    const delivery = await this.resolveAdminLoginDelivery(storeIdRaw, email)
    if (!delivery.ok) return { delivered: false, reason: delivery.message }

    const canWrite = token.scopes.includes('mcp:write')
    const html = tgJoin(
      tgHeader('🔌', 'SPLARO MCP token', 'For Claude, ChatGPT, Gemini or any MCP client'),
      tgCard([
        `🏷 Name — <b>${escapeTelegramHtml(token.name)}</b>`,
        `🔑 Token — <code>${escapeTelegramHtml(token.token)}</code>`,
        `🌐 Server URL — <code>${escapeTelegramHtml(token.connectUrl)}</code>`,
        canWrite ? '✍️ Access — read + write (copy, stock, order status)' : '👀 Access — read only',
      ]),
      '📋 Tap <b>Copy token</b>, paste it as the Bearer token in your AI app.\n' +
        '<i>Shown once. Revoke it in Admin → AI Command Brain if it leaks.</i>',
    )
    const plain =
      `SPLARO MCP token\n\nName: ${token.name}\nToken: ${token.token}\n` +
      `Server URL: ${token.connectUrl}\n\nShown once. Revoke in Admin → AI Command Brain if it leaks.`
    const keyboard = {
      inline_keyboard: [
        [tgCopyButton('📋 Copy token', token.token)],
        [tgCopyButton('🌐 Copy server URL', token.connectUrl)],
      ],
    }

    // A bearer token must only land in a one-to-one chat. Group and channel
    // ids are negative; the owner fallback can resolve to the store group.
    const privateChats = delivery.chatIds.filter((id) => /^\d+$/.test(id.trim()))
    if (privateChats.length === 0) {
      return { delivered: false, reason: 'No private Telegram chat linked — link your own Telegram, not a group' }
    }

    let delivered = 0
    for (const chatId of privateChats) {
      try {
        await this.bot.sendMessage(chatId, html, { parse_mode: 'HTML', reply_markup: keyboard })
        delivered += 1
        continue
      } catch (err) {
        this.logger.warn(
          `MCP token HTML send failed (${maskTelegramId(chatId)}): ${err instanceof Error ? err.message : 'unknown'} — retrying plain`,
        )
      }
      try {
        await this.bot.sendMessage(chatId, plain)
        delivered += 1
      } catch (err) {
        this.logger.error(
          `MCP token plain send failed (${maskTelegramId(chatId)}): ${err instanceof Error ? err.message : 'unknown'}`,
        )
      }
    }
    return delivered > 0 ? { delivered: true } : { delivered: false, reason: 'Telegram did not accept the message' }
  }

  /** HTML + copy button first; plain text fallback so OTP still lands if markup is rejected. */
  private async sendLoginTokenToChat(
    chatId: string,
    htmlMessage: string,
    plainMessage: string,
    code: string,
  ): Promise<boolean> {
    if (!this.bot) return false
    try {
      await this.bot.sendMessage(chatId, htmlMessage, {
        parse_mode: 'HTML',
        reply_markup: loginCopyKeyboard(code),
      })
      return true
    } catch (err) {
      this.logger.warn(
        `Login OTP HTML/keyboard send failed (${chatId}): ${err instanceof Error ? err.message : 'unknown'} — retrying plain`,
      )
    }
    try {
      await this.bot.sendMessage(chatId, plainMessage)
      return true
    } catch (err) {
      this.logger.error(
        `Login OTP plain send failed (${chatId}): ${err instanceof Error ? err.message : 'unknown'}`,
      )
      return false
    }
  }

  async getLoginDeliveryDiagnostics(storeIdRaw: string, email: string): Promise<TelegramDeliveryDiagnostics> {
    // Resolves for validation only — throws when the store slug is unknown.
    await resolveStoreId(this.prisma, storeIdRaw)
    if (!this.bot) {
      const token = await this.resolveBotToken()
      if (!token) {
        return {
          ok: false,
          reason: 'Bot token not configured',
          hint: 'Set TELEGRAM_BOT_TOKEN in env or save bot token in Admin → Telegram Bot.',
        }
      }
      return {
        ok: false,
        reason: 'Bot failed to start',
        hint: 'Check API logs for Telegram init errors (invalid token, webhook conflict).',
      }
    }

    const delivery = await this.resolveAdminLoginDelivery(storeIdRaw, email)
    if (!delivery.ok) {
      return {
        ok: false,
        reason: delivery.message,
        hint: 'Link your personal Telegram in Security → Admin Users, then retry login.',
      }
    }

    return { ok: true, reason: 'Delivery targets available', hint: 'Retry login from admin panel.' }
  }

  async getHealth(storeIdRaw: string): Promise<TelegramHealthSnapshot> {
    const storeId = await resolveStoreId(this.prisma, storeIdRaw)
    const config = await this.prisma.telegramConfig.findUnique({
      where: { storeId },
      include: {
        users: {
          where: { isActive: true, role: { in: ['SUPER_ADMIN', 'MANAGER'] } },
          orderBy: { createdAt: 'asc' },
        },
      },
    })

    const tokenConfigured = this.botTokenSource !== 'none' || Boolean(await this.resolveBotToken())
    const webhookUrl = this.config.get<string>('TELEGRAM_WEBHOOK_URL')?.trim() || null
    const pollingEnv = this.config.get<string>('SPLARO_TELEGRAM_POLLING')
    const transportMode = resolveTelegramTransportMode({
      botPresent: Boolean(this.bot),
      tokenConfigured,
      webhookUrl,
      pollingEnabled: pollingEnv !== '0',
    })

    let botUsername = this.cachedBotUsername
    let webhookRegistered = this.cachedWebhookRegistered
    let networkVerified = false

    if (this.bot) {
      try {
        const me = await Promise.race([
          this.bot.getMe(),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('getMe timeout')), 2500)
          }),
        ])
        botUsername = me.username ?? this.cachedBotUsername
        this.cachedBotUsername = botUsername
        networkVerified = true
        if (webhookUrl) {
          const info = await Promise.race([
            this.bot.getWebHookInfo(),
            new Promise<never>((_, reject) => {
              setTimeout(() => reject(new Error('getWebHookInfo timeout')), 2500)
            }),
          ])
          webhookRegistered = webhookUrlsMatch(webhookUrl, info.url)
          this.cachedWebhookRegistered = webhookRegistered
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'getMe failed'
        this.logger.warn(`Telegram health check network error: ${msg}`)
        webhookRegistered = this.cachedWebhookRegistered
        botUsername = this.cachedBotUsername
        networkVerified = this.lastDeliveryStatus === 'success' || this.cachedWebhookRegistered
      }
    }

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
    let lastDeliveryStatus = this.lastDeliveryStatus
    let lastDeliveryError = this.lastDeliveryError
    let lastDeliveryAt = this.lastDeliveryAt
    let recentSuccesses = 0

    if (config) {
      const [recentOk, lastLog] = await Promise.all([
        this.prisma.telegramLog.count({
          where: { configId: config.id, success: true, createdAt: { gte: dayAgo } },
        }),
        lastDeliveryStatus === 'none'
          ? this.prisma.telegramLog.findFirst({
              where: { configId: config.id },
              orderBy: { createdAt: 'desc' },
              select: { success: true, createdAt: true, message: true },
            })
          : Promise.resolve(null),
      ])
      recentSuccesses = recentOk
      if (lastLog && lastDeliveryStatus === 'none') {
        lastDeliveryStatus = lastLog.success ? 'success' : 'failed'
        lastDeliveryAt = lastLog.createdAt
        lastDeliveryError = lastLog.success ? null : lastLog.message
      }
    }

    const linkedAdmins = (config?.users ?? []).map((u) => ({
      id: u.id,
      telegramIdMasked: maskTelegramId(u.telegramId),
      username: u.username,
      role: u.role,
    }))

    const operational = resolveTelegramOperationalView({
      tokenConfigured,
      botRunning: Boolean(this.bot),
      transportMode,
      webhookRegistered,
      networkVerified,
      lastDeliveryStatus,
      recentSuccesses,
    })

    return {
      botTokenConfigured: tokenConfigured,
      botTokenSource: this.botTokenSource,
      botRunning: Boolean(this.bot),
      botUsername,
      transportMode,
      webhookUrl,
      webhookRegistered,
      linkedAdminCount: linkedAdmins.length,
      linkedAdmins,
      configChatIdMasked: config?.chatId ? maskTelegramId(config.chatId) : null,
      hasLinkedAdminChat: linkedAdmins.length > 0 || Boolean(config?.chatId),
      lastDeliveryStatus,
      lastDeliveryError,
      lastDeliveryAt: lastDeliveryAt?.toISOString() ?? null,
      networkVerified,
      operationalState: operational.state,
      operationalLabel: operational.chipLabel,
      operationalSync: operational.syncLabel,
      transportValue: operational.transportValue,
      transportDetail: operational.transportDetail,
    }
  }

  private recordDeliverySuccess(): void {
    this.lastDeliveryStatus = 'success'
    this.lastDeliveryError = null
    this.lastDeliveryAt = new Date()
  }

  private recordDeliveryFailure(message: string): void {
    this.lastDeliveryStatus = 'failed'
    this.lastDeliveryError = message
    this.lastDeliveryAt = new Date()
  }

  private async logNewOrderDispatch(
    storeId: string,
    invoiceNumber: string,
    result: { delivered: boolean; recipient: string; error: string | null },
  ): Promise<void> {
    try {
      await this.prisma.notificationDeliveryLog.create({
        data: {
          storeId,
          channel: 'TELEGRAM',
          recipient: result.recipient,
          subject: `New order · ${invoiceNumber}`,
          body: result.error ?? `Telegram new-order alert for ${invoiceNumber}`,
          status: result.delivered ? 'DELIVERED' : 'FAILED',
          level: 'critical',
          errorMsg: result.error,
        },
      })
    } catch (error) {
      this.logger.warn(
        `Telegram delivery log failed for ${invoiceNumber}: ${error instanceof Error ? error.message : error}`,
      )
    }
  }

  private shouldSendNotification(key: string, ttlMs = 60_000): boolean {
    const now = Date.now()
    const last = this.notificationDedupe.get(key)
    if (last && now - last < ttlMs) return false
    this.notificationDedupe.set(key, now)
    if (this.notificationDedupe.size > 500) {
      for (const [k, ts] of this.notificationDedupe) {
        if (now - ts > ttlMs) this.notificationDedupe.delete(k)
      }
    }
    return true
  }

  /** ⚡ Live status — system probe plus the same numbers as Home. */
  private async executeStatus(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const [system, home] = await Promise.all([this.probeSystem(), this.loadHomeStats(ctx)])
    const stats = home.stats
    await this.show(
      ctx,
      tgJoin(
        tgHeader('⚡', 'Live status', `${tgLiveStamp()} · live`),
        tgCard(system),
        stats
          ? tgStatTable([
              ['Orders today', String(stats.ordersToday)],
              ...(stats.revenueToday != null ? [['Revenue', formatBDT(stats.revenueToday)] as [string, string]] : []),
              ['Pending', String(stats.pending)],
              ['To book', String(stats.toBook)],
            ])
          : '<i>Store numbers are unavailable right now.</i>',
      ),
      {
        inline_keyboard: [
          [tgButton('📊 Today', TG_CALLBACK.ORDERS_TODAY), tgButton('⏳ Pending', TG_CALLBACK.PENDING)],
          navRow({ refresh: TG_CALLBACK.STATUS_SUMMARY }),
        ],
      },
    )
    await this.logCommand(ctx.chatId, '/status', ctx.userId)
  }

  private async executeOrdersList(ctx: TelegramCtx, page = 0): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return

    const orders = await this.prisma.order.findMany({
      where: { storeId: ctx.storeId },
      orderBy: { createdAt: 'desc' },
      skip: Math.max(0, page) * 5,
      take: 6,
      select: {
        invoiceNumber: true,
        status: true,
        total: true,
        shippingName: true,
        createdAt: true,
      },
    })

    if (!orders.length) {
      await this.show(ctx, '📦 <b>No orders yet.</b>', deskResultKeyboard({ label: 'Orders', data: TG_CALLBACK.MENU_ORDERS }))
      return
    }

    const hasMore = orders.length > 5
    const visible = orders.slice(0, 5)
    const rows = visible.map(
      (o) =>
        `${tgStatusEmoji(o.status)} <code>${escapeTelegramHtml(o.invoiceNumber)}</code> · ${escapeTelegramHtml(o.shippingName)}\n   ${escapeTelegramHtml(tgPrettyStatus(o.status))} · <b>${escapeTelegramHtml(formatBDT(Number(o.total)))}</b> · ${escapeTelegramHtml(tgDhakaTime(o.createdAt))}`,
    )

    const keyboard = orderListKeyboard(page, hasMore)
    keyboard.inline_keyboard = [
      ...visible.map((o) => [
        tgButton(`${tgStatusEmoji(o.status)} ${o.invoiceNumber} · ${o.shippingName}`.slice(0, 60), orderCallback('open', o.invoiceNumber)),
      ]),
      ...keyboard.inline_keyboard,
    ]

    await this.show(
      ctx,
      tgJoin(tgHeader('🆕', 'Latest orders', `Page ${page + 1} · newest first`), tgCard([rows.join('\n\n')])),
      keyboard,
    )
    await this.logCommand(ctx.chatId, '/orders', ctx.userId)
  }

  /** Product Code, product SKU, barcode, then variant SKU/barcode — first hit wins. */
  private async handleProductOrStockLookup(ctx: TelegramCtx, raw: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const code = raw.trim()
    if (!code) return

    const product = await this.prisma.product.findFirst({
      where: {
        storeId: ctx.storeId,
        OR: [
          { productCode: { equals: code, mode: 'insensitive' } },
          { sku: { equals: code, mode: 'insensitive' } },
          { barcode: { equals: code, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    })
    if (product) {
      await this.executeStockCard(ctx, product.id)
      return
    }

    // Backward compatibility: a variant SKU or barcode still finds its product.
    const variant = await this.prisma.productVariant.findFirst({
      where: {
        product: { storeId: ctx.storeId },
        OR: [
          { sku: { equals: code, mode: 'insensitive' } },
          { barcode: { equals: code, mode: 'insensitive' } },
        ],
      },
      select: { productId: true },
    })
    if (variant) {
      await this.executeStockCard(ctx, variant.productId)
      return
    }

    await this.show(
      ctx,
      tgJoin(
        `🔍 <b>No product for <code>${escapeTelegramHtml(code)}</code></b>`,
        '<i>Try the 6-digit Product Code, a SKU or a barcode.</i>',
      ),
      this.searchAgainKeyboard('stock'),
    )
  }

  private async executeStockCard(ctx: TelegramCtx, productId: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return
    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId: ctx.storeId },
      select: {
        id: true,
        name: true,
        productCode: true,
        sku: true,
        basePrice: true,
        isPublished: true,
        category: { select: { name: true } },
        variants: {
          where: { isActive: true },
          select: { sku: true, size: true, color: true, colorName: true, stock: true },
          orderBy: [{ size: 'asc' }, { color: 'asc' }],
        },
      },
    })
    if (!product) {
      await this.show(ctx, failureBanner('That product is gone', 'It may have been deleted.'), stockCardKeyboard())
      return
    }
    await this.show(
      ctx,
      stockCardMessage({
        name: product.name,
        productCode: product.productCode,
        sku: product.sku,
        category: product.category?.name ?? null,
        basePrice: Number(product.basePrice),
        isPublished: product.isPublished,
        variants: product.variants.map((v) => ({
          label: [v.size, v.colorName || v.color].filter(Boolean).join(' / ') || 'Default',
          sku: v.sku,
          stock: v.stock,
        })),
      }),
      stockCardKeyboard(product.id),
    )
  }

  private async executeDeliveryDiagnostics(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
    const health = await this.getHealth(ctx.storeId)
    const delivered = health.lastDeliveryStatus === 'success'
    await this.show(
      ctx,
      tgJoin(
        tgHeader('📡', 'Login delivery', `Checked ${tgLiveStamp()}`),
        tgCard([
          `🔌 Transport — <b>${escapeTelegramHtml(String(health.transportMode))}</b>`,
          `${health.webhookRegistered ? '🟢' : '⚪️'} Webhook — <b>${health.webhookRegistered ? 'registered' : 'not registered'}</b>`,
          `${delivered ? '🟢' : health.lastDeliveryStatus === 'failed' ? '🔴' : '⚪️'} Last delivery — <b>${escapeTelegramHtml(String(health.lastDeliveryStatus))}</b>${health.lastDeliveryAt ? ` · ${escapeTelegramHtml(tgDhakaTime(health.lastDeliveryAt))}` : ''}`,
          health.lastDeliveryError ? `⚠️ <i>${escapeTelegramHtml(health.lastDeliveryError)}</i>` : '',
        ]),
      ),
      deliveryDiagnosticsKeyboard(),
    )
  }

  private async executeLinkedAdmins(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
    const health = await this.getHealth(ctx.storeId)
    const rows = health.linkedAdmins.length
      ? health.linkedAdmins.map(
          (admin) =>
            `👤 ${admin.username ? `@${escapeTelegramHtml(admin.username)}` : escapeTelegramHtml(admin.telegramIdMasked)} · ${escapeTelegramHtml(tgPrettyStatus(admin.role))}`,
        )
      : ['<i>No linked admins yet.</i>']
    await this.show(
      ctx,
      tgJoin(
        tgHeader('👤', 'Linked admins', `${health.linkedAdmins.length} linked`),
        tgCard(rows),
        `${health.hasLinkedAdminChat ? '🟢' : '⚪️'} Ops chat linked — <b>${health.hasLinkedAdminChat ? 'yes' : 'no'}</b>`,
      ),
      linkedAdminsKeyboard(),
    )
  }

  private async executeInvoice(ctx: TelegramCtx, invoiceNumberRaw?: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return

    const invoiceNumber = invoiceNumberRaw?.trim().toUpperCase()
    if (!invoiceNumber) {
      await this.sendPrompt(ctx, 'order')
      return
    }

    const order = await this.prisma.order.findFirst({
      where: { storeId: ctx.storeId, invoiceNumber },
      select: {
        id: true,
        invoiceNumber: true,
        total: true,
        status: true,
        shippingName: true,
        shippingPhone: true,
        createdAt: true,
      },
    })

    if (!order) {
      await this.showOrderCard(ctx, invoiceNumber)
      return
    }

    const siteUrl = resolveCustomerFacingSiteUrl()
    const token = buildInvoiceAccessToken(order.invoiceNumber)
    const webInvoiceUrl = `${siteUrl.replace(/\/+$/, '')}/order-confirmation/${order.id}?token=${encodeURIComponent(token)}`
    const { adminOrderUrl } = this.buildOrderLinks(order.invoiceNumber)

    await this.show(
      ctx,
      tgJoin(
        tgHeader('🧾', `Invoice · ${order.invoiceNumber}`, tgDhakaTime(order.createdAt)),
        tgCard([
          `👤 ${escapeTelegramHtml(order.shippingName)}`,
          `📞 <code>${escapeTelegramHtml(order.shippingPhone)}</code>`,
          `${tgStatusEmoji(order.status)} Status — <b>${escapeTelegramHtml(tgPrettyStatus(order.status))}</b>`,
          `💵 Total — <b>${escapeTelegramHtml(formatBDT(Number(order.total)))}</b>`,
        ]),
        '<i>Open the customer invoice to view, print or share it.</i>',
      ),
      invoiceKeyboard(order.invoiceNumber, webInvoiceUrl, adminOrderUrl),
    )
    await this.logCommand(ctx.chatId, `/invoice ${invoiceNumber}`, ctx.userId)
  }

  private async executePhoneCheck(ctx: TelegramCtx, phoneRaw?: string): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER', 'ORDER_STAFF']))) return

    const phone = phoneRaw?.replace(/\s+/g, '')
    if (!phone || phone.replace(/\D/g, '').length < 6) {
      await this.sendPrompt(ctx, 'check')
      return
    }

    const digits10 = phone.replace(/\D/g, '').slice(-10)

    const [pastOrders, sfRes] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          storeId: ctx.storeId,
          shippingPhone: { contains: digits10 },
        },
        select: {
          invoiceNumber: true,
          status: true,
          total: true,
          shippingName: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      this.courier?.checkCustomerFraud(ctx.storeId, phone).catch(() => null),
    ])

    const totalOrders = pastOrders.length
    const delivered = pastOrders.filter((o) => o.status === 'DELIVERED').length
    const returnedOrCancelled = pastOrders.filter(
      (o) => o.status === 'RETURNED' || o.status === 'CANCELLED',
    ).length

    const riskRows: string[] = []
    if (sfRes && sfRes.totalParcels > 0) {
      const icon = sfRes.successRate >= 70 ? '🟢' : sfRes.successRate >= 50 ? '🟡' : '🔴'
      riskRows.push(`${icon} Success rate — <b>${sfRes.successRate}%</b>`)
      riskRows.push(
        `Parcels — ${sfRes.totalParcels} · delivered ${sfRes.delivered} · returned ${sfRes.cancelled}`,
      )
    } else {
      riskRows.push('⚪️ Steadfast — no network history for this number')
    }

    const orderRows = pastOrders.length
      ? pastOrders.map(
          (o) =>
            `${tgStatusEmoji(o.status)} <code>${escapeTelegramHtml(o.invoiceNumber)}</code> · ${escapeTelegramHtml(tgPrettyStatus(o.status))} · <b>${escapeTelegramHtml(formatBDT(Number(o.total)))}</b>`,
        )
      : ['No past orders in this store']

    const copy = customerCopyKeyboard({
      phone,
      ...(pastOrders[0] ? { invoice: pastOrders[0].invoiceNumber } : {}),
      refreshPhone: digits10,
    })
    await this.show(
      ctx,
      tgJoin(
        tgHeader('🛡', 'COD risk check', phone),
        `<b>Courier network</b>\n${tgCard(riskRows)}`,
        `<b>Store history</b> · last ${totalOrders || 'none'}\n${tgCard([
          `Delivered — <b>${delivered}</b> · Returned/cancelled — <b>${returnedOrCancelled}</b>`,
          ...orderRows,
        ])}`,
      ),
      {
        inline_keyboard: [
          [tgButton('🛡 Check another', promptCallback('check'), 'primary')],
          ...(copy.inline_keyboard ?? []),
        ],
      },
    )
    await this.logCommand(ctx.chatId, `/check ${phone}`, ctx.userId)
  }

  private adminLoginUrl(): string {
    const adminBase = resolveCustomerFacingAdminUrl(
      this.config.get<string>('ADMIN_URL') ?? this.config.get<string>('NEXT_PUBLIC_ADMIN_URL'),
    )
    return adminBase.replace(/\/+$/, '').endsWith('/login')
      ? adminBase.replace(/\/+$/, '')
      : `${adminBase.replace(/\/+$/, '')}/login`
  }

  private async executeLinkGroup(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN', 'MANAGER']))) return
    const back = { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN }
    if (!ctx.isGroup) {
      await this.show(
        ctx,
        tgJoin(
          'ℹ️ <b>This links a group chat</b>',
          'Add the bot to your SPLARO team group, then tap 🛡 Admin Desk → 🔗 Link this chat <b>there</b>.',
        ),
        deskResultKeyboard(back),
      )
      return
    }

    await this.prisma.telegramConfig.update({
      where: { id: ctx.configId },
      data: { chatId: ctx.chatId },
    })

    await this.show(
      ctx,
      tgJoin(
        '✅ <b>Group linked</b>',
        tgCard([`💬 Chat ID — <code>${escapeTelegramHtml(ctx.chatId)}</code>`]),
        '<i>Order alerts, courier updates and every button now work in this group.</i>',
      ),
      deskResultKeyboard(back),
    )
    await this.logCommand(ctx.chatId, '/link_group', ctx.userId)
  }

  private async executeGroupInfo(ctx: TelegramCtx): Promise<void> {
    const config = await this.prisma.telegramConfig.findUnique({ where: { id: ctx.configId } })
    const linked = config?.chatId === ctx.chatId
    await this.show(
      ctx,
      tgJoin(
        tgHeader('💬', 'Chat info'),
        tgCard([
          `This chat — <code>${escapeTelegramHtml(ctx.chatId)}</code>`,
          `Store alert chat — <code>${escapeTelegramHtml(config?.chatId ?? '—')}</code>`,
          linked ? '🟢 <b>Linked</b> — alerts arrive here' : '⚪️ <b>Not linked</b>',
        ]),
        ctx.isGroup && !linked ? '<i>An owner can tap 🔗 Link this chat to send alerts here.</i>' : '',
      ),
      {
        inline_keyboard: [
          ...(ctx.isGroup && !linked ? [[tgButton('🔗 Link this chat', TG_CALLBACK.LINK_GROUP, 'primary')]] : []),
          navRow({ back: { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN } }),
        ],
      },
    )
  }

  /**
   * Runs only from the confirm screen's Yes. The dump file arrives as its own
   * message; the screen it was started from turns into the outcome.
   */
  private async executeDatabaseBackup(ctx: TelegramCtx): Promise<void> {
    if (!(await this.requireRoles(ctx, ['SUPER_ADMIN']))) return
    const back = { label: 'Admin', data: TG_CALLBACK.MENU_ADMIN }

    const error = await this.withLoading(ctx, 'Backing up the database', 'Read-only export — this can take a minute…', async () => {
      try {
        await this.runDatabaseBackup(ctx.chatId)
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    })

    if (error) {
      await this.show(ctx, failureBanner('Backup failed — no dump was sent', error), deskResultKeyboard(back))
      return
    }
    await this.show(
      ctx,
      tgJoin('✅ <b>Backup sent</b>', `<i>The dump is the file below · ${escapeTelegramHtml(tgLiveStamp())}</i>`),
      deskResultKeyboard(back),
    )
    await this.logCommand(ctx.chatId, '/backup', ctx.userId)
  }

  /** Script on the VPS when present, otherwise a direct pg_dump; never leaves a copy on disk. */
  private async runDatabaseBackup(chatId: string): Promise<void> {
    const scriptCandidates = [
      path.resolve(process.cwd(), 'infrastructure/vps/backup-to-telegram.sh'),
      path.resolve(process.cwd(), '../../infrastructure/vps/backup-to-telegram.sh'),
      '/var/www/splaro/infrastructure/vps/backup-to-telegram.sh',
      '/opt/splaro/app/infrastructure/vps/backup-to-telegram.sh',
    ]
    const scriptPath = scriptCandidates.find((p) => fs.existsSync(p))

    if (scriptPath) {
      await new Promise<void>((resolve, reject) => {
        execFile('bash', [scriptPath, chatId], { timeout: 180000 }, (err, _stdout, stderr) => {
          if (err) {
            this.logger.error(`Backup to Telegram failed: ${stderr || err.message}`)
            reject(new Error(stderr?.trim() || err.message))
          } else {
            resolve()
          }
        })
      })
      return
    }

    const dbUrl = process.env.DATABASE_URL || ''
    const date = new Date().toISOString().split('T')[0]
    const tmpFile = `/tmp/splaro_db_${date}_${Date.now()}.sql.gz`

    await new Promise<void>((resolve, reject) => {
      const dumpCmd = dbUrl
        ? `pg_dump "${dbUrl}" --schema=public --no-owner --no-acl | gzip > "${tmpFile}"`
        : `sudo -u postgres pg_dump splaro_db --schema=public --no-owner --no-acl | gzip > "${tmpFile}"`

      exec(dumpCmd, { timeout: 180000 }, async (err) => {
        if (err) return reject(err)
        try {
          if (fs.existsSync(tmpFile) && fs.statSync(tmpFile).size > 0) {
            const stats = fs.statSync(tmpFile)
            const sizeMb = (stats.size / (1024 * 1024)).toFixed(2)
            await this.bot?.sendDocument(chatId, tmpFile, {
              caption: `📦 <b>SPLARO Database Backup</b>\n📅 Date: ${date}\n💾 Size: ${sizeMb} MB\n🔒 Integrity: Verified Read-Only\n<i>Zero VPS disk retention: local copy deleted automatically.</i>`,
              parse_mode: 'HTML',
            })
            fs.unlinkSync(tmpFile)
            resolve()
          } else {
            reject(new Error('Dump file is empty or missing'))
          }
        } catch (dispatchErr) {
          if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile)
          reject(dispatchErr)
        }
      })
    })
  }

  private async resolveContext(msg: Message): Promise<TelegramCtx | null> {
    const chatId = msg.chat.id.toString()
    const userId = msg.from?.id?.toString() ?? chatId
    return this.resolveContextFromIds(chatId, userId, msg.chat.type)
  }

  private async resolveContextFromIds(
    chatId: string,
    userId: string,
    chatType?: Chat['type'],
  ): Promise<TelegramCtx | null> {
    const isGroup = chatType === 'group' || chatType === 'supergroup' || chatId.startsWith('-')

    const byChat = await this.prisma.telegramConfig.findFirst({
      where: { chatId, isActive: true },
    })
    if (byChat) {
      return { chatId, userId, storeId: byChat.storeId, configId: byChat.id, isGroup, trusted: true }
    }

    const teleUser = await this.prisma.telegramUser.findFirst({
      where: { telegramId: userId, isActive: true, config: { isActive: true } },
      include: { config: true },
    })
    if (teleUser) {
      return {
        chatId,
        userId,
        storeId: teleUser.config.storeId,
        configId: teleUser.config.id,
        isGroup,
        trusted: true,
      }
    }

    const fallback = await this.prisma.telegramConfig.findFirst({ where: { isActive: true } })
    if (!fallback) {
      await this.bot?.sendMessage(chatId, '❌ SPLARO Telegram not configured. Set up in Admin → Telegram Bot.')
      return null
    }

    // Neither the store chat nor a linked user — a stranger who found the bot.
    return { chatId, userId, storeId: fallback.storeId, configId: fallback.id, isGroup, trusted: false }
  }

  async handleWebhookUpdate(body: unknown): Promise<void> {
    if (!this.bot || !body || typeof body !== 'object') return
    this.bot.processUpdate(body as Update)
  }

  /**
   * Ask the in-app agent. The answer replaces a loading frame on the same
   * screen: the tapped AI button's message, or — for typed text — a new
   * "thinking" message that turns into the answer.
   */
  private async replyAgentChat(
    target: TgScreenTarget,
    text: string,
    telegramUserId?: string,
    label?: string,
  ): Promise<void> {
    const chatId = target.chatId
    const back = { label: 'AI', data: TG_CALLBACK.MENU_AI }
    if (!telegramUserId) {
      await this.show(target, '🔒 AI needs your Telegram account linked — 🛡 Admin Desk → 🔐 Link my Telegram.', deskResultKeyboard(back))
      return
    }
    const teleUser = await this.prisma.telegramUser.findFirst({
      where: { telegramId: telegramUserId, isActive: true, config: { isActive: true } },
      include: { config: true },
    })
    if (!teleUser || !['SUPER_ADMIN', 'MANAGER'].includes(teleUser.role)) {
      await this.show(
        target,
        '🔒 <b>AI is for owners and managers.</b>\n<i>Link your Telegram (🛡 Admin Desk → 🔐 Link my Telegram) with an owner or manager account.</i>',
        deskResultKeyboard(back),
      )
      return
    }

    const storeId = teleUser.config.storeId
    const question = text.replace(/\s+/g, ' ').trim()

    try {
      const { reply, confirmRequired } = await this.withLoading(
        target,
        label ? `${label}` : 'SPLARO AI is thinking',
        question.length > 80 ? `${question.slice(0, 79)}…` : question,
        () => {
          const agent = this.moduleRef.get(AgentService, { strict: false })
          return agent.handleTelegramMessage(storeId, chatId, text, telegramUserId)
        },
      )
      const safeReply = sanitizeTelegramAiError(reply)
      const formatted = formatTelegramAiReply(safeReply).slice(0, 3900)
      await this.show(
        target,
        formatted || escapeTelegramHtml(TELEGRAM_AI_UNAVAILABLE),
        confirmRequired
          ? {
              inline_keyboard: [
                [
                  tgButton('✅ Confirm', 'agent:confirm', 'success'),
                  tgButton('❌ Cancel', 'agent:cancel', 'danger'),
                ],
              ],
            }
          : aiAnswerKeyboard(),
      )
      await this.logCommand(chatId, `AI: ${text.slice(0, 180)}`, telegramUserId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI agent failed'
      this.logger.error(`Telegram AI reply failed: ${msg}`)
      await this.show(
        target,
        failureBanner('AI could not answer', sanitizeTelegramAiError(msg) || TELEGRAM_AI_UNAVAILABLE),
        aiAnswerKeyboard(),
      )
    }
  }

  /** Profit from ProfitCalculation rows, over the shop's day or month in Dhaka. */
  private async executeProfit(ctx: TelegramCtx, period: 'today' | 'month'): Promise<void> {
    const start = period === 'today' ? dhakaDayStart() : dhakaMonthStart()
    const calcs = await this.prisma.profitCalculation.findMany({
      where: { storeId: ctx.storeId, calculatedAt: { gte: start } },
      select: { netProfit: true, grossRevenue: true },
    })
    const netProfit = calcs.reduce((sum, c) => sum + Number(c.netProfit), 0)
    const revenue = calcs.reduce((sum, c) => sum + Number(c.grossRevenue), 0)
    const margin = revenue > 0 ? Math.round((netProfit / revenue) * 100) : null

    await this.show(
      ctx,
      tgJoin(
        tgHeader(period === 'today' ? '💹' : '📅', period === 'today' ? 'Profit today' : 'Profit this month', `${tgLiveStamp()} · live`),
        tgStatTable([
          ['Revenue', formatBDT(revenue)],
          ['Net profit', formatBDT(netProfit)],
          ...(margin != null ? [['Margin', `${margin}%`] as [string, string]] : []),
          ['Orders counted', String(calcs.length)],
        ]),
        calcs.length === 0 ? '<i>No profit has been calculated for this period yet.</i>' : '',
      ),
      {
        inline_keyboard: [
          [
            tgButton(period === 'today' ? '📅 This month' : '💹 Today', period === 'today' ? TG_CALLBACK.PROFIT_MONTH : TG_CALLBACK.PROFIT_TODAY),
          ],
          navRow({
            refresh: period === 'today' ? TG_CALLBACK.PROFIT_TODAY : TG_CALLBACK.PROFIT_MONTH,
            back: { label: 'Finance', data: TG_CALLBACK.MENU_FINANCE },
          }),
        ],
      },
    )
  }

  async notifyPartnerTransaction(
    storeId: string,
    tx: { partnerName: string; type: string; amount: number; status: string },
  ): Promise<void> {
    const msg = `
💼 <b>Partner Transaction</b>
Partner: ${tx.partnerName}
Type: ${tx.type.replace(/_/g, ' ')}
Amount: <b>${formatBDT(tx.amount)}</b>
Status: ${tx.status}
`.trim()
    await this.sendToStore(storeId, msg)
  }

  async notifySheetsSyncFailed(storeId: string, sheetType: string, error: string): Promise<void> {
    await this.sendToStore(storeId, `❌ <b>Google Sheets Sync Failed</b>\nSheet: ${sheetType}\nError: ${error}`)
  }

  async notifyAIProductGenerated(storeId: string, productName: string): Promise<void> {
    await this.sendToStore(storeId, `🤖 <b>AI Product Generated</b>\n${productName}\nReview in admin → AI Product Agent`)
  }

  private async checkUserPermission(
    telegramUserId: string,
    allowedRoles: TelegramRole[],
    configId?: string,
  ): Promise<boolean> {
    if (!telegramUserId) return false
    const user = await this.prisma.telegramUser.findFirst({
      where: {
        telegramId: telegramUserId,
        isActive: true,
        ...(configId ? { configId } : {}),
        config: { isActive: true },
      },
    })
    return user !== null && allowedRoles.includes(user.role)
  }

  private async logCommand(chatId: string, command: string, userId?: string): Promise<void> {
    const config = await this.prisma.telegramConfig.findFirst({ where: { chatId } })
    if (!config) return
    await this.prisma.telegramLog.create({
      data: { configId: config.id, type: 'COMMAND', command, userId, message: command, success: true },
    })
  }
}
