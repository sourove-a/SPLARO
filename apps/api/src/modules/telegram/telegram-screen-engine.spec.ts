import { TelegramService } from './telegram.service'

/**
 * The screen engine and the gates around it, with the bot and Prisma stubbed:
 * a tap edits its own message, a failed edit falls back to a fresh message
 * that becomes the screen, a stranger never sees an order, and a test-only
 * courier booking is never reported as booked.
 */

type Target = { chatId: string; messageId?: number; editable?: boolean; isGroup?: boolean }
type Ctx = Target & {
  userId: string
  storeId: string
  configId: string
  isGroup: boolean
  trusted?: boolean
  toast?: jest.Mock
}

function build(opts: { edit?: jest.Mock; prisma?: Record<string, unknown>; courier?: unknown; orderStatus?: unknown } = {}) {
  const bot = {
    editMessageText: opts.edit ?? jest.fn().mockResolvedValue(true),
    sendMessage: jest.fn().mockResolvedValue({ message_id: 777 }),
  }
  const prisma = {
    order: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    telegramCommandLog: { create: jest.fn().mockResolvedValue({}) },
    ...opts.prisma,
  }
  const service = new TelegramService(
    { get: () => undefined } as never,
    prisma as never,
    {} as never,
    (opts.courier ?? {}) as never,
    (opts.orderStatus ?? {}) as never,
    {} as never,
    {} as never,
  )
  const inner = service as unknown as Record<string, unknown>
  inner.bot = bot
  inner.checkUserPermission = jest.fn().mockResolvedValue(true)
  inner.logCommand = jest.fn().mockResolvedValue(undefined)
  const call = <T>(name: string, ...args: unknown[]) =>
    (inner[name] as (...a: unknown[]) => Promise<T>).apply(service, args)
  return { bot, prisma, call }
}

const ctx = (over: Partial<Ctx> = {}): Ctx => ({
  chatId: '100',
  userId: '200',
  storeId: 'store-1',
  configId: 'cfg-1',
  isGroup: false,
  messageId: 42,
  editable: true,
  toast: jest.fn().mockResolvedValue(true),
  ...over,
})

const KB = { inline_keyboard: [[{ text: '🏠 Home', callback_data: 'menu:main' }]] }

describe('screen engine', () => {
  it('edits the tapped message in place', async () => {
    const { bot, call } = build()
    const id = await call<number>('show', ctx(), '<b>Hi</b>', KB)
    expect(id).toBe(42)
    expect(bot.sendMessage).not.toHaveBeenCalled()
    expect(bot.editMessageText).toHaveBeenCalledWith('<b>Hi</b>', expect.objectContaining({
      chat_id: '100',
      message_id: 42,
      parse_mode: 'HTML',
      reply_markup: KB,
    }))
  })

  it('treats a Refresh with nothing new as success', async () => {
    const edit = jest.fn().mockRejectedValue(new Error('ETELEGRAM: 400 Bad Request: message is not modified'))
    const { bot, call } = build({ edit })
    expect(await call<number>('show', ctx(), 'same', KB)).toBe(42)
    expect(bot.sendMessage).not.toHaveBeenCalled()
  })

  it('retries a rejected HTML edit as plain text on the same message', async () => {
    const edit = jest
      .fn()
      .mockRejectedValueOnce(new Error("ETELEGRAM: 400 Bad Request: can't parse entities"))
      .mockResolvedValueOnce(true)
    const { bot, call } = build({ edit })
    expect(await call<number>('show', ctx(), '<b>x</b> & <i>y', KB)).toBe(42)
    expect(edit).toHaveBeenCalledTimes(2)
    expect(edit.mock.calls[1][1]).not.toHaveProperty('parse_mode')
    expect(bot.sendMessage).not.toHaveBeenCalled()
  })

  it('sends a fresh message when the edit fails, and edits that one next time', async () => {
    const edit = jest.fn().mockRejectedValue(new Error('ETELEGRAM: 400 Bad Request: message to edit not found'))
    const { bot, call } = build({ edit })
    const target = ctx()
    expect(await call<number>('show', target, 'card', KB)).toBe(777)
    expect(bot.sendMessage).toHaveBeenCalledWith('100', 'card', expect.objectContaining({ reply_markup: KB }))
    expect(target.messageId).toBe(777)
  })

  it('never edits a typed command’s message or a fresh request', async () => {
    const { bot, call } = build()
    await call('show', ctx({ editable: false }), 'a')
    await call('show', ctx(), 'b', undefined, { fresh: true })
    await call('show', ctx({ messageId: undefined }), 'c')
    expect(bot.editMessageText).not.toHaveBeenCalled()
    expect(bot.sendMessage).toHaveBeenCalledTimes(3)
  })
})

describe('order privacy', () => {
  it('shows a stranger no order — not even whether it exists', async () => {
    const { bot, prisma, call } = build()
    const stranger = ctx({ trusted: false })
    await call('showOrderCard', stranger, 'spl-1001')
    expect((prisma.order as { findFirst: jest.Mock }).findFirst).not.toHaveBeenCalled()
    expect(bot.editMessageText).not.toHaveBeenCalled()
    expect(stranger.toast).toHaveBeenCalledWith(expect.stringContaining('Link your Telegram'), true)
  })

  it('answers a typed lookup from a stranger with a plain lock message', async () => {
    const { bot, call } = build()
    await call('showOrderCard', ctx({ trusted: false, toast: undefined }), 'SPL-1001')
    expect(bot.sendMessage).toHaveBeenCalledWith('100', expect.stringContaining('Link your Telegram'))
  })
})

describe('confirm and book from a button', () => {
  it('does not confirm twice or resend the invoice', async () => {
    const applyStatusChange = jest.fn()
    const { call } = build({
      prisma: { order: { findFirst: jest.fn().mockResolvedValue({ id: 'o1', status: 'CONFIRMED' }) } },
      orderStatus: { applyStatusChange },
    })
    const banner = await call<string>('confirmFromBot', ctx(), 'SPL-1')
    expect(applyStatusChange).not.toHaveBeenCalled()
    expect(banner).toContain('no second invoice sent')
  })

  it('reports a dev-stub booking as not booked', async () => {
    const bookCourier = jest.fn().mockResolvedValue({ success: true, consignmentId: 'DEV-123' })
    const { call } = build({
      prisma: { order: { findFirst: jest.fn().mockResolvedValue({ id: 'o1' }) } },
      courier: { bookCourier },
    })
    const c = ctx()
    const banner = await call<string>('bookFromBot', c, 'SPL-1')
    expect(bookCourier).toHaveBeenCalledWith('o1')
    expect(banner).toContain('⚠️')
    expect(banner).not.toContain('✅')
    expect(c.toast).toHaveBeenCalledWith('SPL-1 — not booked')
  })

  it('turns a thrown booking error into a red banner instead of a crash', async () => {
    const { call } = build({
      prisma: { order: { findFirst: jest.fn().mockResolvedValue({ id: 'o1' }) } },
      courier: { bookCourier: jest.fn().mockRejectedValue(new Error('Steadfast 500')) },
    })
    const banner = await call<string>('bookFromBot', ctx(), 'SPL-1')
    expect(banner).toContain('Steadfast 500')
    expect(banner).not.toContain('✅')
  })
})

describe('daily closing summary switch', () => {
  const closing = { closingDate: new Date('2026-12-10T00:00:00Z'), totalOrders: 3, totalRevenue: 4500 }
  const withConfig = (config: Record<string, unknown> | null) =>
    build({
      prisma: {
        telegramConfig: { findUnique: jest.fn().mockResolvedValue(config) },
        telegramLog: { create: jest.fn().mockResolvedValue({}) },
      },
    })

  it('posts to the store chat when the switch is on', async () => {
    const { bot, call } = withConfig({ id: 'cfg-1', isActive: true, reportDaily: true, chatId: '-100500' })
    expect(await call<boolean>('sendDailyClosingSummary', 'store-1', closing)).toBe(true)
    expect(bot.sendMessage).toHaveBeenCalledWith('-100500', expect.stringContaining('Day closed'), expect.anything())
  })

  it.each([
    ['switched off', { id: 'cfg-1', isActive: true, reportDaily: false, chatId: '-1' }],
    ['bot disabled', { id: 'cfg-1', isActive: false, reportDaily: true, chatId: '-1' }],
    ['no chat linked', null],
  ])('stays quiet when %s', async (_label, config) => {
    const { bot, call } = withConfig(config)
    expect(await call<boolean>('sendDailyClosingSummary', 'store-1', closing)).toBe(false)
    expect(bot.sendMessage).not.toHaveBeenCalled()
  })
})
