/**
 * Premium icons for every emoji the bot puts on a button or a heading.
 *
 * Each entry is an animated custom emoji picked from four packs:
 * Telegram Premium (UI icons), Finance Emoji, Telegram's forum-topic icons
 * and Telegram's Animated Emoji. Colour status dots (🟢 🟠 🔴 ⚪) have no
 * premium version there and stay plain. Custom emoji ids are fixed documents, so an
 * entry always shows the same picture; the bot checks the ids once at start
 * (getCustomEmojiStickers) and leaves out any that no longer exist.
 *
 * Showing them needs the bot owner's Telegram Premium. Without it the engine
 * turns icons off and every button keeps its plain emoji.
 *
 * Keys are emoji without the VS16 selector (see emojiKey). `alt` is the
 * icon's own emoji, the fallback text Telegram requires in <tg-emoji>.
 */
export const TG_PREMIUM_ICONS: Readonly<Record<string, { id: string; alt: string }>> = {
  '🏠': { id: '5312486108309757006', alt: '🏠' }, // Topics 🏠 · home
  '⚡': { id: '5789716881099199246', alt: '⚡️' }, // TgPremiumIcons ⚡ · live status, quick actions
  '📊': { id: '5190806721286657692', alt: '📊' }, // FinanceEmoji 📊 · today, reports
  '💹': { id: '5197503331215361533', alt: '📈' }, // FinanceEmoji 📈 · sales
  '📈': { id: '5197503331215361533', alt: '📈' }, // FinanceEmoji 📈 · growth
  '📉': { id: '5429518319243775957', alt: '📉' }, // FinanceEmoji 📉 · low stock, drop
  '⏳': { id: '5897490345133872272', alt: '⏱' }, // TgPremiumIcons ⏱ · pending
  '⏱': { id: '5897490345133872272', alt: '⏱' }, // TgPremiumIcons ⏱ · timer
  '🧵': { id: '5451646226975955576', alt: '⌛️' }, // RestrictedEmoji ⌛ · processing
  '💰': { id: '5287231198098117669', alt: '💰' }, // FinanceEmoji 💰 · finance
  '💵': { id: '5197434882321567830', alt: '💵' }, // FinanceEmoji 💵 · cash
  '💸': { id: '5309929258443874898', alt: '💸' }, // Topics 💸 · expenses, refunds
  '🧾': { id: '5444856076954520455', alt: '🧾' }, // FinanceEmoji 🧾 · invoice
  '🏷': { id: '5240228673738527951', alt: '🏷' }, // FinanceEmoji 🏷 · price tag
  '🧮': { id: '5303214794336125778', alt: '🧮' }, // FinanceEmoji 🧮 · count
  '📦': { id: '5303214794336125778', alt: '🧮' }, // FinanceEmoji 🧮 · inventory, stock
  '🛒': { id: '5312361253610475399', alt: '🛒' }, // FinanceEmoji 🛒 · orders
  '🛍': { id: '5294167145079395967', alt: '🛍' }, // FinanceEmoji 🛍 · orders desk
  '🚚': { id: '5312322066328853156', alt: '🚗' }, // Topics 🚗 · courier
  '🛵': { id: '5201691993775818138', alt: '🛫' }, // FinanceEmoji 🛫 · out for delivery
  '🛣': { id: '5195033767969839232', alt: '🚀' }, // FinanceEmoji 🚀 · in transit
  '🚀': { id: '5195033767969839232', alt: '🚀' }, // FinanceEmoji 🚀 · launch
  '🛡': { id: '5197288647275071607', alt: '🛡' }, // FinanceEmoji 🛡 · admin
  '👥': { id: '5372926953978341366', alt: '👥' }, // RestrictedEmoji 👥 · customers
  '👤': { id: '5373012449597335010', alt: '👤' }, // RestrictedEmoji 👤 · customer
  '🤖': { id: '5983582264502523326', alt: '🤖' }, // TgPremiumIcons 🤖 · AI
  '🔎': { id: '5309965701241379366', alt: '🔎' }, // Topics 🔎 · search
  '🔄': { id: '5264727218734524899', alt: '🔄' }, // RestrictedEmoji 🔄 · refresh
  '◀': { id: '5983279327574233274', alt: '⬅️' }, // TgPremiumIcons ⬅️ · back
  '↩': { id: '5983279327574233274', alt: '⬅️' }, // TgPremiumIcons ⬅️ · returned
  '✅': { id: '5237699328843200968', alt: '✅' }, // Topics ✅ · confirm
  '❌': { id: '5465665476971471368', alt: '❌' }, // RestrictedEmoji ❌ · cancel
  '⚠': { id: '5379748062124056162', alt: '❗️' }, // Topics ❗ · warning
  '✍': { id: '5197269100878907942', alt: '✍️' }, // FinanceEmoji ✍️ · notes
  '⭐': { id: '5848259999763011021', alt: '⭐️' }, // TgPremiumIcons ⭐ · star
  '🆕': { id: '5902108152236613812', alt: '🆕' }, // TgPremiumIcons 🆕 · new
  '🌐': { id: '5778660986739233831', alt: '🔗' }, // TgPremiumIcons 🔗 · open link
  '🔗': { id: '5778660986739233831', alt: '🔗' }, // TgPremiumIcons 🔗 · link
  '🔐': { id: '5983458930221650762', alt: '🔒' }, // TgPremiumIcons 🔒 · login, link Telegram
  '🔒': { id: '5983458930221650762', alt: '🔒' }, // TgPremiumIcons 🔒 · locked
  '🎉': { id: '5310228579009699834', alt: '🎉' }, // Topics 🎉 · delivered
  '💬': { id: '5789724345752358924', alt: '💬' }, // TgPremiumIcons 💬 · message
  '💾': { id: '5897942815643537848', alt: '💽' }, // TgPremiumIcons 💽 · backup
  '📂': { id: '5431721976769027887', alt: '📂' }, // RestrictedEmoji 📂 · lists
  '📅': { id: '5274055917766202507', alt: '🗓' }, // FinanceEmoji 🗓 · date
  '🗓': { id: '5274055917766202507', alt: '🗓' }, // FinanceEmoji 🗓 · date
  '📆': { id: '5433614043006903194', alt: '📆' }, // Topics 📆 · calendar
  '📍': { id: '5983410710623818626', alt: '📍' }, // TgPremiumIcons 📍 · address
  '📑': { id: '5897517150024766102', alt: '📝' }, // TgPremiumIcons 📝 · report
  '📝': { id: '5897517150024766102', alt: '📝' }, // TgPremiumIcons 📝 · note
  '📜': { id: '5789864365981175420', alt: '📄' }, // TgPremiumIcons 📄 · log
  '📄': { id: '5789864365981175420', alt: '📄' }, // TgPremiumIcons 📄 · document
  '📡': { id: '5789559036756104168', alt: '📢' }, // TgPremiumIcons 📢 · diagnostics
  '📢': { id: '5789559036756104168', alt: '📢' }, // TgPremiumIcons 📢 · announce
  '🖥': { id: '5193177581888755275', alt: '💻' }, // FinanceEmoji 💻 · admin panel
  '💻': { id: '5193177581888755275', alt: '💻' }, // FinanceEmoji 💻 · computer
  '🖼': { id: '5962853957763076609', alt: '🖼' }, // TgPremiumIcons 🖼 · photo
  '🩺': { id: '5350307998340226571', alt: '🩺' }, // Topics 🩺 · health
  '📞': { id: '5467539229468793355', alt: '📞' }, // RestrictedEmoji 📞 · call
  '📱': { id: '6035206109248098882', alt: '📱' }, // TgPremiumIcons 📱 · phone
  '🖨': { id: '5386379624773066504', alt: '🖨' }, // Topics 🖨 · print
  'ℹ': { id: '5775869215047160245', alt: 'ℹ️' }, // TgPremiumIcons ℹ️ · info
  '🎁': { id: '5938345530047337186', alt: '🎁' }, // TgPremiumIcons 🎁 · gift
  '👑': { id: '5357107601584693888', alt: '👑' }, // Topics 👑 · VIP
  '🔥': { id: '5312241539987020022', alt: '🔥' }, // Topics 🔥 · hot
  '💎': { id: '5309958691854754293', alt: '💎' }, // Topics 💎 · premium
  '🏪': { id: '5983050852493955743', alt: '🏪' }, // TgPremiumIcons 🏪 · store
  '💼': { id: '5983276784953594276', alt: '💼' }, // TgPremiumIcons 💼 · business
  '🤝': { id: '5944927588903294140', alt: '🤝' }, // TgPremiumIcons 🤝 · partner
  '💳': { id: '5445353829304387411', alt: '💳' }, // FinanceEmoji 💳 · card
  '🏦': { id: '5332455502917949981', alt: '🏦' }, // FinanceEmoji 🏦 · bank
  '🪙': { id: '5996797032763760544', alt: '🪙' }, // TgPremiumIcons 🪙 · coin
  '🔔': { id: '5242628160297641831', alt: '🔔' }, // RestrictedEmoji 🔔 · alerts
  '📣': { id: '5309984423003823246', alt: '📣' }, // Topics 📣 · alerts
  '🏁': { id: '5408906741125490282', alt: '🏁' }, // Topics 🏁 · done
  '🧪': { id: '5411138633765757782', alt: '🧪' }, // Topics 🧪 · test
  '📚': { id: '5350481781306958339', alt: '📚' }, // Topics 📚 · guides
  '💡': { id: '5262844652964303985', alt: '💡' }, // FinanceEmoji 💡 · tip
  '🎯': { id: '5310278924616356636', alt: '🎯' }, // FinanceEmoji 🎯 · target
  '⏰': { id: '5985570164345671799', alt: '⏰️' }, // TgPremiumIcons ⏰ · reminder
  '✨': { id: '5472164874886846699', alt: '✨' }, // RestrictedEmoji ✨ · control center
  '📋': { id: '5897517150024766102', alt: '📝' }, // TgPremiumIcons 📝 · list
  '🗒': { id: '5897517150024766102', alt: '📝' }, // TgPremiumIcons 📝 · notes
  '🔍': { id: '5309965701241379366', alt: '🔎' }, // Topics 🔎 · search
  '🔁': { id: '5264727218734524899', alt: '🔄' }, // RestrictedEmoji 🔄 · repeat
  '🏢': { id: '5264733042710181045', alt: '🏢' }, // RestrictedEmoji 🏢 · company
  '📧': { id: '5406631276042002796', alt: '📨' }, // RestrictedEmoji 📨 · email
  '✉': { id: '5406631276042002796', alt: '📨' }, // RestrictedEmoji 📨 · email
  '🚨': { id: '5379748062124056162', alt: '❗️' }, // Topics ❗ · alert
  '📤': { id: '5445355530111437729', alt: '📤' }, // FinanceEmoji 📤 · sent
  '👋': { id: '5787347261742649411', alt: '👋' }, // TgPremiumIcons 👋 · welcome
  '🆔': { id: '5418115271267197333', alt: '🪪' }, // Topics 🪪 · id
  '🪪': { id: '5418115271267197333', alt: '🪪' }, // Topics 🪪 · id card
  '🏅': { id: '5334644364280866007', alt: '🏅' }, // RestrictedEmoji 🏅 · top
  '📭': { id: '5352896944496728039', alt: '📭' }, // RestrictedEmoji 📭 · empty
  '🎟': { id: '5377624166436445368', alt: '🎟' }, // Topics 🎟 · coupon
  '🔑': { id: '5330115548900501467', alt: '🔑' }, // RestrictedEmoji 🔑 · key
  '👀': { id: '5357121491508928442', alt: '👀' }, // Topics 👀 · watch
  '🔌': { id: '5789716881099199246', alt: '⚡️' }, // TgPremiumIcons ⚡ · connection
}
