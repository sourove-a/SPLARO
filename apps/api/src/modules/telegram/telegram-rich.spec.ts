import {
  buildIconMap,
  decorateMarkup,
  keyboardHasIcons,
  needsRich,
  splitLeadingEmoji,
  toClassicHtml,
  toRichHtml,
  tgIconHtml,
} from './telegram-rich'

const ICONS = buildIconMap([
  { emoji: '🛒', custom_emoji_id: '5431492767249342908' },
  { emoji: '🚗', custom_emoji_id: '5350554349074391003' },
  { emoji: '⚡️', custom_emoji_id: '5350305691942788490' },
  { emoji: '📈', custom_emoji_id: '5350305691942788491' },
  { emoji: '🏠', custom_emoji_id: '5350305691942788492' },
  { emoji: 'bad', custom_emoji_id: 'not-a-number' },
])

describe('icon map', () => {
  it('maps topic icons and folds in aliases for the bot’s own emoji', () => {
    expect(ICONS.get('🛒')?.id).toBe('5431492767249342908')
    // VS16 or not, ⚡ and ⚡️ are the same key.
    expect(ICONS.get('⚡')?.id).toBe('5350305691942788490')
    // 🚚 has no topic icon; it borrows 🚗, and 🔄 borrows ⚡.
    expect(ICONS.get('🚚')?.id).toBe('5350554349074391003')
    expect(ICONS.get('🔄')?.id).toBe('5350305691942788490')
    expect(ICONS.get('📊')?.id).toBe('5350305691942788491')
  })

  it('drops entries without a numeric custom emoji id', () => {
    expect([...ICONS.values()].some((i) => i.id === 'not-a-number')).toBe(false)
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

  it('leaves reply keyboards alone — their text is what a tap sends back', () => {
    const reply = { keyboard: [[{ text: '🏠 Control Center' }]], resize_keyboard: true }
    expect(decorateMarkup(reply, ICONS)).toEqual({ markup: reply, changed: false })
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
