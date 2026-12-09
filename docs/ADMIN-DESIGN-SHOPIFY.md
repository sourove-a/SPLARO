# Admin design — Shopify only

Owner rule, 2026-12-09. Applies to everything under `apps/admin/`.

> **Look like Shopify admin. Follow no other design.**
> Keep the existing UX. Backend may gain things; nothing gets removed.

This supersedes every earlier visual direction for the admin: the Claude Design
handoff look (`docs/DC-REDESIGN-PLAN.md` — its *layout and data rules* still hold,
its *visuals* do not), "Uber-style" pills and grey wells, violet, warm ivory/gold,
and glossy monochrome slabs. If a note, memory or comment says otherwise, this file wins.

References: Shopify admin screens on Mobbin (home, orders, customers, add product,
navigation). When unsure how something should look, find the Shopify screen that does
the same job and match it.

---

## 1. What may change and what may not

| Allowed | Not allowed |
|---|---|
| Colours, radius, shadows, spacing, type size, icons | Removing a feature, field, button, column, filter or screen |
| Making a control look like its Shopify counterpart | Changing what a control does, or the order of a flow |
| Moving secondary info out of the way (hover tools, collapsible) | Hiding information an operator needs with no way to reach it |
| Backend: new endpoints, new fields, new flags | Backend: deleting or renaming anything a screen uses |

Existing UX (steps, shortcuts, honesty toasts from `lib/admin/feedback.ts`, offline
states, confirm dialogs) stays exactly as it works today.

## 2. Tokens

All colours live in `apps/admin/src/styles/admin-tokens.css` (the hex gate in
`pnpm check:admin` rejects raw hex anywhere else, comments included).

| Role | Light | Notes |
|---|---|---|
| Page canvas | `#f1f1f1` (`--bg`) | |
| Sidebar canvas | `#ebebeb` (`--dc-nav-canvas`) | |
| Card | `#ffffff` (`--surface`) | |
| Secondary surface / table header / hover | `#f7f7f7`–`#fafafa` (`--surface-2`) | |
| Neutral badge / chip | `#e3e3e3` (`--surface-3`) | |
| Text | `--ink`, secondary `--ink-2`, muted `--ink-3` | sentence case, never ALL CAPS |
| Field border | `--dc-field-line` (≈ 20 % black) | hover `--dc-field-line-hover` |
| Card edge | `--dc-card-shadow` | hairline ring + 1px drop, no drawn border |

Dark mode keeps the same structure with its own values; never make dark mode
brighter than it is.

## 3. Components

| Thing | Shopify spec used here |
|---|---|
| Card | white, 12px radius, `--dc-card-shadow`, 16px padding, title 14px/700 |
| Page title | 21px/700, small; actions top-right |
| Primary button | black, white text, 10px radius, 34px tall |
| Secondary button | white on the grey page (grey inside a white card), 10px radius, 34px |
| Icon button | rounded square (10px), never a circle |
| Filter / segment tabs | plain text; the chosen one is a soft grey fill (`--dc-btn-fill`), 9px radius — not a black pill |
| Text field / select / search | white, 1px `--dc-field-line` border, 9px radius; focus = dark 1px ring |
| Table | grey header row, 12px/600 sentence-case labels, 13px rows, row tools shown on hover |
| Badge | 8px radius, small, tinted by tone; neutral = `--surface-3` |
| Choice list (e.g. product Status) | white rows; chosen row = 2px dark ring + filled dot |
| Sidebar | grey canvas, 18px icons (stroke 2), current page = white pill with hairline shadow, sub-pages on a thin tree line, counts in a grey chip |
| Switch | unchanged (already matches) |
| Avatar | round |
| Settings | section list flat on the grey page (no card), open section = white pill; content = one column (max 860px) of white cards straight on the page, plain section title (no icon box), fields with a real 1px border |
| Order detail | drawer opens wide (up to 1080px) as Shopify's order page: left = progress, items + totals, timeline; right (330px) = customer, payment & courier. One column under 900px |
| Customer profile | header card, metric cards, tabs + table on the left, Profile / Notes rail on the right |
| Add product | **one page, no steps** (owner, 2026-12-09), as Shopify's product page: Title & description → Media → Category → Price → Inventory & shipping → Colours → Variants → Search engine listing (holds the URL handle) → System identifiers. Right column: Status, AI assistant, Product organization (open), checklist, shop preview. Save bar fixed at the bottom |
| AI (Shopify Magic) | Shopify Magic's purple (`--dc-magic*`) on AI controls only. Description editor has a toolbar sparkle → instructions + tone → suggestion with Keep / Try again / Discard (nothing applied until Keep). Side "AI assistant" fills empty fields from one line, with Undo. Search engine listing has "Write with AI". All call the real `POST /ai-product-agent/generate`; no canned text |
| Numbers and codes | body font, never monospace (order no., consignment, money) |
| Security center | metric cards with a neutral icon tile (only warnings keep colour); card headings = quiet glyph + 14px title, no tinted icon box; audit actions read as words (`UPDATE_ORDER_STATUS` → "Update order status", CSV keeps the raw key) |
| AI agent | every section a white card (MCP Link included, no tint); model labels without emoji; "+ Add key" = plain secondary button; connect URL shown in a field, not a code chip; server setting names only in a hover title |
| All integrations | catalog shares the page head's left edge (no extra 24px inset); provider cards = white Shopify cards, neutral icon tile |
| Media library | Shopify Files: toolbar and files share one white card; square thumbnails, name, one quiet line (format · pixels · size); select box and ⋯ appear on hover (always on touch); drop files anywhere on the page or paste an image to upload; upload modal shows a real progress bar |
| Switches in modals | `DcModal` portals outside `.dc-root`, so switch CSS is scoped to `:is(.dc-root, .dc-modal-panel)` — never scope a primitive to `.dc-root` alone if it can appear in a modal |
| Verifying data-less screens | the dev harness has no data for Security / AI agent / Integrations — check them with network mocks (Playwright `page.route`), never judge them from the skeleton or error state |

## 4. Feel

- Press: a small settle (`scale(0.97–0.985)`), 90 ms in, ~280 ms out. No colour flash.
- Mouse and touch clicks never show a focus ring or tap highlight; keyboard focus does.
- Motion ≤ 280 ms, respects `prefers-reduced-motion`.
- No code-looking text in the UI: no route paths, enum names (`SUPER_ADMIN`), raw ids
  or monospace blocks where a person reads. Show `Super admin`, `#1042`, plain words.

## 5. Where it is implemented

- `apps/admin/src/styles/dc-primitives.css` — blocks **Shopify menu**, **Shopify layout
  pass**, **Shopify global pass**, **Shopify audit fixes** (end of file). Shared
  primitives first; inline-styled screens are covered by attribute selectors in the
  global pass.
- Audit: `.playwright-mcp/audit.js` (local, untracked) sweeps every
  `/dev-preview/screens?screen=…` for pills, black tabs, grey/edgeless fields, ALL CAPS,
  monospace and code-looking text. Last sweep 2026-12-09: clean except intentional
  rounded chart bars and phone mock-ups.
- `apps/admin/src/components/dc/DcSidebar.tsx` — menu icons.
- Screen files only where an inline style cannot be reached from CSS.

New admin UI: build it with the shared classes (`dc-card`, `dc-table`, `dc-btn`,
`dc-toolbar__*`, `dc-pform-*`) so it is Shopify-styled by default. Do not hand-roll
inline colours, radii or shadows.
