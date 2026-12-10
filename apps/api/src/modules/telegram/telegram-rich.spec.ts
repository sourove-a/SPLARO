import { TG_PREMIUM_ICONS } from './telegram-icons'
import {
  TG_MAX_ICONS_PER_MESSAGE,
  decorateMarkup,
  emojiKey,
  iconMapFrom,
  keyboardHasIcons,
  needsRich,
  splitLeadingEmoji,
  toClassicHtml,
  toRichHtml,
  tgIconHtml,
} from './telegram-rich'
import { TG_UI } from './telegram-ui-config'
import { TG_BTN_LABEL } from './telegram-ui'

const ICONS = iconMapFrom({
  '🛒': { id: '5431492767249342908', alt: '🛒' },
  '🚚': { id: '5350554349074391003', alt: '🚗' },
  '⚡️': { id: '5350305691942788490', alt: '⚡️' },
  '📊': { id: '5350305691942788491', alt: '📈' },
  '🏠': { id: '5350305691942788492', alt: '🏠' },
  '🔄': { id: '5350305691942788493', alt: '🔄' },
  '📍': { id: '5350305691942788494', alt: '📍' },
  bad: { id: 'not-a-number', alt: '?' },
})

describe('icon map', () => {
  it('maps each emoji to its premium icon, VS16 or not', () => {
    expect(ICONS.get('🛒')?.id).toBe('5431492767249342908')
    expect(ICONS.get('⚡')?.id).toBe('5350305691942788490')
    expect(ICONS.get('🚚')).toEqual({ id: '5350554349074391003', emoji: '🚗' })
  })

  it('drops entries without a numeric custom emoji id, and ids Telegram no longer knows', () => {
    expect([...ICONS.values()].some((i) => i.id === 'not-a-number')).toBe(false)
    const kept = iconMapFrom({ '🛒': { id: '111111', alt: '🛒' }, '🚚': { id: '222222', alt: '🚗' } }, (id) => id !== '222222')
    expect([...kept.keys()]).toEqual(['🛒'])
  })

  it('has a premium icon for every bottom-keyboard button and every desk', () => {
    const lead = (label: string) => emojiKey(splitLeadingEmoji(label)?.emoji ?? '')
    for (const label of Object.values(TG_BTN_LABEL)) expect([label, TG_PREMIUM_ICONS[lead(label)]?.id]).toEqual([label, expect.stringMatching(/^\d{5,25}$/)])
    for (const desk of Object.values(TG_UI.sections)) expect([desk.icon, TG_PREMIUM_ICONS[emojiKey(desk.icon)]?.id]).toEqual([desk.icon, expect.stringMatching(/^\d{5,25}$/)])
  })

  it('keys the premium table without the VS16 selector', () => {
    for (const key of Object.keys(TG_PREMIUM_ICONS)) expect(key).toBe(emojiKey(key))
  })

  it('writes a live icon with the icon’s own emoji as fallback text', () => {
    expect(tgIconHtml('🚚', ICONS)).toBe('<tg-emoji emoji-id="5350554349074391003">🚗</tg-emoji>')
    expect(tgIconHtml('⏳', ICONS)).toBe('⏳')
  })

  it('splits a leading emoji, including VS16 and ZWJ sequences', () => {
    expect(splitLeadingEmoji('🛒 Orders')).toEqual({ emoji: '🛒', rest: 'Orders' })
    expect(splitLeadingEmoji('↩️ Back')).toEqual({ emoji: '↩️', rest: 'Back' })
    expect(splitLeadingEmoji('👨‍👩‍👧 Family')?.rest).toBe('Family')
    expect(splitLeadingEmoji('Orders')).toBeNull()
  })
})

describe('decorateMarkup', () => {
  const keyboard = {
    inline_keyboard: [
      [
        { text: '🛒 Orders', callback_data: 'a', style: 'primary' as const },
        { text: '⏳ Pending', callback_data: 'b' },
      ],
      [{ text: '◀️', callback_data: 'c' }, { text: '·', callback_data: 'noop' }],
      [{ text: '🔄 Refresh', callback_data: 'd' }],
    ],
  }

  it('moves a known emoji into the icon slot and keeps everything else', () => {
    const { markup, changed } = decorateMarkup(keyboard, ICONS)
    expect(changed).toBe(true)
    const [[orders, pending], [prev, dot], [refresh]] = markup.inline_keyboard as Array<Array<Record<string, unknown>>>
    expect(orders).toEqual({ text: 'Orders', callback_data: 'a', style: 'primary', icon_custom_emoji_id: '5431492767249342908' })
    // No topic icon for ⏳ — the button is untouched.
    expect(pending).toEqual({ text: '⏳ Pending', callback_data: 'b' })
    // An emoji-only button keeps its emoji: stripping it would leave no label.
    expect(prev).toEqual({ text: '◀️', callback_data: 'c' })
    expect(dot).toEqual({ text: '·', callback_data: 'noop' })
    expect(refresh?.text).toBe('Refresh')
    // The source keyboard is not mutated.
    expect(keyboard.inline_keyboard[0]![0]!.text).toBe('🛒 Orders')
  })

  it('decorates a reply keyboard only when asked — its text is what a tap sends back', () => {
    const reply = { keyboard: [[{ text: '🏠 Control Center' }, { text: '⏳ Pending Orders' }]], resize_keyboard: true }
    expect(decorateMarkup(reply, ICONS)).toEqual({ markup: reply, changed: false })
    expect(decorateMarkup(reply, ICONS, { reply: true })).toEqual({
      markup: {
        keyboard: [[{ text: 'Control Center', icon_custom_emoji_id: '5350305691942788492' }, { text: '⏳ Pending Orders' }]],
        resize_keyboard: true,
      },
      changed: true,
    })
    expect(reply.keyboard[0]![0]!.text).toBe('🏠 Control Center')
  })

  it('does nothing without icons or markup', () => {
    expect(decorateMarkup(keyboard, new Map()).changed).toBe(false)
    expect(decorateMarkup(undefined, ICONS)).toEqual({ markup: undefined, changed: false })
    expect(decorateMarkup({ force_reply: true }, ICONS).changed).toBe(false)
  })

  it('reads whether Telegram kept the icons', () => {
    expect(keyboardHasIcons(decorateMarkup(keyboard, ICONS).markup)).toBe(true)
    expect(keyboardHasIcons(keyboard)).toBe(false)
    expect(keyboardHasIcons(undefined)).toBe(false)
  })
})

describe('toRichHtml', () => {
  it('turns the title line into a heading with a live icon', () => {
    const html = toRichHtml('📊 <b>Today at SPLARO</b>\n<i>Wed · live</i>', ICONS)
    expect(html).toBe(
      '<h3><tg-emoji emoji-id="5350305691942788491">📈</tg-emoji> Today at SPLARO</h3><p><i>Wed · live</i></p>',
    )
  })

  it('keeps line breaks inside one paragraph and splits on blank lines', () => {
    expect(toRichHtml('plain first\nsecond\n\nthird')).toBe('<p>plain first<br/>second</p><p>third</p>')
  })

  it('draws tables with borders and an icon on the label cell', () => {
    const html = toRichHtml('<table><tr><td>🛒 Orders</td><td align="right"><b>14</b></td></tr></table>', ICONS)
    expect(html).toBe(
      '<table bordered striped><tr><td><tg-emoji emoji-id="5431492767249342908">🛒</tg-emoji> Orders</td><td align="right"><b>14</b></td></tr></table>',
    )
  })

  it('gives the emoji that opens a line its premium icon', () => {
    expect(toRichHtml('x\n\n🛒 3 new orders\n<blockquote>📍 Road 12\n⏳ waiting</blockquote>', ICONS)).toBe(
      '<p>x</p><p><tg-emoji emoji-id="5431492767249342908">🛒</tg-emoji> 3 new orders</p>' +
        '<blockquote><p><tg-emoji emoji-id="5350305691942788494">📍</tg-emoji> Road 12<br/>⏳ waiting</p></blockquote>',
    )
    // An emoji alone on its line, or one in the middle, stays as it is.
    expect(toRichHtml('x\n\n🛒\nsee 🛒 here', ICONS)).toBe('<p>x</p><p>🛒<br/>see 🛒 here</p>')
  })

  it('keeps at most TG_MAX_ICONS_PER_MESSAGE icons in one message', () => {
    const lines = Array.from({ length: TG_MAX_ICONS_PER_MESSAGE + 5 }, (_, i) => `🛒 line ${i}`).join('\n')
    const html = toRichHtml(`x\n\n${lines}`, ICONS)
    expect(html.match(/<tg-emoji /g)).toHaveLength(TG_MAX_ICONS_PER_MESSAGE)
    expect(html).toContain('<br/>🛒 line 44</p>')
  })

  it('splits blockquote lines into paragraphs and removes every code span', () => {
    const html = toRichHtml('x\n\n<blockquote>📞 <code>017</code>\n📍 Road 12</blockquote>')
    expect(html).toBe('<p>x</p><blockquote><p>📞 <b>017</b><br/>📍 Road 12</p></blockquote>')
    expect(toRichHtml('<pre>a   1\nb   2</pre>')).toBe('<p>a   1<br/>b   2</p>')
    expect(html).not.toContain('<code>')
  })

  it('keeps expandable quotes expandable', () => {
    expect(toRichHtml('x\n<blockquote expandable>a\nb</blockquote>')).toBe(
      '<p>x</p><blockquote expandable><p>a<br/>b</p></blockquote>',
    )
  })

  it('makes a lone bold line above a card a section heading', () => {
    const html = toRichHtml('🛍 <b>Order</b>\n\n<b>Timeline</b>\n<ul><li><input type="checkbox" checked/> Placed</li></ul>')
    expect(html).toBe('<h3>🛍 Order</h3><h4>Timeline</h4><ul><li><input type="checkbox" checked/> Placed</li></ul>')
  })

  it('does not promote a bold line that ends the screen or carries more text', () => {
    expect(toRichHtml('🛍 <b>A</b>\n\n<b>Only line</b>')).toBe('<h3>🛍 A</h3><p><b>Only line</b></p>')
    expect(toRichHtml('🛍 <b>A</b>\n\n<b>3 orders</b> waiting\n\n<hr/>')).toBe(
      '<h3>🛍 A</h3><p><b>3 orders</b> waiting</p><hr/>',
    )
  })

  it('keeps a first line that is not a title as text', () => {
    expect(toRichHtml('Hello <b>there</b> friend')).toBe('<p>Hello <b>there</b> friend</p>')
    expect(toRichHtml('<b>Rahim</b> placed an order')).toBe('<p><b>Rahim</b> placed an order</p>')
    expect(toRichHtml('<b>SPL-1</b> · Confirmed')).toBe('<h3>SPL-1 · Confirmed</h3>')
    expect(toRichHtml('<blockquote>a</blockquote>\n🛍 <b>Late title</b>')).toBe(
      '<blockquote><p>a</p></blockquote><p>🛍 <b>Late title</b></p>',
    )
  })

  it('converts the classic spoiler span', () => {
    expect(toRichHtml('<span class="tg-spoiler">x</span>')).toBe('<p><tg-spoiler>x</tg-spoiler></p>')
  })
})

describe('toClassicHtml', () => {
  it('turns a table into a quoted card of label · value lines', () => {
    expect(
      toClassicHtml('<table><tr><th>A</th><th>B</th></tr><tr><td>Orders</td><td align="right"><b>14</b></td></tr></table>'),
    ).toBe('<blockquote><b>A</b> · <b>B</b>\nOrders · <b>14</b></blockquote>')
  })

  it('turns a checklist into ticked lines and drops dividers', () => {
    expect(
      toClassicHtml('Top\n<hr/>\n<ul><li><input type="checkbox" checked/> Placed</li><li><input type="checkbox"/> <i>Delivered</i></li></ul>'),
    ).toBe('Top\n\n☑️ Placed\n⬜️ <i>Delivered</i>')
  })

  it('leaves plain classic screens unchanged', () => {
    const classic = '✨ <b>Home</b>\n<i>live</i>\n\n<blockquote>a\nb</blockquote>'
    expect(toClassicHtml(classic)).toBe(classic)
    expect(needsRich(classic)).toBe(false)
    expect(needsRich('<table></table>')).toBe(true)
  })
})
