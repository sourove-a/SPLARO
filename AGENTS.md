# SPLARO Agent Instructions

Cursor agents: read this first, then apply skills `.cursor/skills/ultra-token-saver/SKILL.md`, `.cursor/skills/splaro-platform/SKILL.md`, and `.cursor/skills/d2c-funnel-engine/SKILL.md`, then `AI_GUIDE.md` for design/module depth.

---

## Agent workflow (every task)

Launch stabilization evidence/limits: `docs/LAUNCH-STABILIZATION-2026-08-01.md`. Never turn its
local pass into a “100% perfect” or production-ready claim; external gates listed there still apply.

### Before editing
1. Read existing files in the target module — match naming, imports, patterns.
2. Apply `splaro-platform` skill for routes, env vars, and honesty rules.
3. Confirm scope: one module per turn when possible; minimal diff only.

### While editing
- **Never fake success** — green toast / “saved” only after verified API `res.ok`.
- **Never guess** — use grep/read/terminal; cite real file paths and env vars.
- **No drive-by refactors** — don’t touch unrelated files or “clean up” without ask.
- **Preserve existing design** — do not change theme, colors, fonts, layout, or UI patterns on a bug/logic fix. Reuse the current design system; no new look. Visual change only when the owner explicitly asks.
- **No commits/PRs** unless owner explicitly asks.

### After editing (agent does this — not the owner)
| Changed area | Agent must run |
|--------------|----------------|
| `apps/web/` | `pnpm check:web` + verify `:3000` |
| `apps/admin/` | `pnpm check:admin` + verify `:3001/login` |
| `apps/api/` | `pnpm check:api` or `pnpm --filter @splaro/api test:e2e` + verify `:4000/health` |
| CSS / Next config / `.next` issues | `pnpm dev:reset` (background) — **do not ask owner to restart** |
| Any cross-app change | `pnpm dev:reset` then curl all three ports |

End every implementation turn with stack live or clearly report what failed.

---

## Dev stack

| Port | App | URL |
|------|-----|-----|
| 3000 | Web storefront | http://localhost:3000 |
| 3001 | Admin dashboard | http://localhost:3001 |
| 4000 | Nest API | http://localhost:4000/api/v1/health |

```bash
pnpm dev:stack    # start web + admin + api (one terminal)
pnpm dev:reset    # kill stale ports, clear .next, restart stack — agent default after fixes
pnpm dev:web      # web only
pnpm dev:admin    # admin only
pnpm dev:api      # api only
```

**Broken CSS / vendor-chunks / motion-dom / “missing required error components”:**
1. Agent runs `pnpm dev:reset` (not owner).
2. Owner only hard-refreshes browser: `Cmd+Shift+R` (Windows: `Ctrl+Shift+R`).
3. Never start a second `dev:stack` while one is already running.

**Health probes (agent):**
```bash
pnpm css:health          # layout.css 200 on :3000 / :3001
pnpm doctor              # full project health
curl http://127.0.0.1:4000/api/v1/health
```

---

## Owner preferences

- **Deep Analysis Before Coding (Mandatory):** Never rush or make hasty ("হুটহাট") assumptions/edits. Always investigate the full lifecycle, dependencies, and root cause deeply to be 100% sure before touching code. Write clean, elegant, robust, and well-tested code calmly and methodically.
- Language: **Bangla / Banglish / English** — match owner’s style.
- **Honest feedback** — red for real errors; green only for verified success.
- **Telegram** = primary mobile ops channel.
- **Agent owns dev restarts** — after web/admin/api/CSS/config changes, run `pnpm dev:reset` or verify ports; never tell owner “terminal এ restart করুন”.
- **Ship order (mandatory):** finish **all** code fixes first → local verify → **ask owner for push/deploy permission** → only then one push/deploy. Never deploy mid-fix; never ship production without explicit yes (`push koro` / `deploy koro`).
- Banglish intent:

| Owner says | Do |
|------------|-----|
| thik koro / fix koro | Diagnose with code + logs, then fix |
| connection nai | Check env, API health, proxy `/api/proxy/*` |
| problem ki | Full diagnostic: API, DB, Redis, CORS |
| ordar / courier book | Orders module + real API, no fake booking |
| admin panel | `apps/admin/` + honesty toasts |

---

## Admin design — Shopify only (owner rule 2026-12-09)

Admin visuals follow **Shopify admin and nothing else** — full spec in
`docs/ADMIN-DESIGN-SHOPIFY.md`. It supersedes the DC handoff look, Uber pills, violet,
gold and glossy monochrome. Keep the existing UX exactly (flows, fields, toasts);
backend may add, never remove. The "Preserve existing design" rule above means
"preserve the Shopify design" for `apps/admin/`.

---

## Admin UI honesty (mandatory)

Use `apps/admin/src/lib/admin/feedback.ts` — **not** raw `react-hot-toast` for new admin code.

| Helper | When |
|--------|------|
| `toastOk` | Verified API success, or honest **non-save** client action (CSV export, clipboard copy, local draft ready) — message must **not** say “saved” unless server confirmed |
| `toastFail` | API offline, `!res.ok`, network error |
| `toastWarn` | Partial success, dev stub, queued — never green |
| `toastInfo` | Neutral local UI feedback (not success, not error) |
| `toastApiSaved` | Settings PATCH verified via `verifySettingsApplied` in `settings-save.ts` |
| `notifyBackendMissing` | Amber — backend not connected; **nothing was saved** |
| `toastCourierResult` | Courier booking — green only for real Steadfast `consignmentId` (not `DEV-*`) |

- `notifySaved` → **fully removed** from codebase. Do **not** reintroduce amber fake-save toasts.
- Offline: show `ApiOfflineBanner` / empty state — never fake live data.
- Admin API calls go through `apiFetch` (`lib/api/client.ts`) or server proxy routes (`/api/proxy/*`).
- `apiFetch` throws `ApiError` on `!res.ok` — success toasts belong only **after** that resolves or in mutation `onSuccess`.

---

## Code rules

- TypeScript: avoid `any`; match existing types in `packages/types`.
- Imports: verify file exists before adding.
- API prefix: `/api/v1` (Nest). Admin browser → `/api/proxy/...` → API.
- Storefront browser → prefer same-origin BFF (`apps/web/src/app/api/*`) over direct `:4000` fetch.
- Prisma schema: `packages/database/prisma/schema.prisma` — migrate after schema edits.
- Windows + Mac parity: use `127.0.0.1` for local SSR (`packages/config`); no Windows-only scroll/CSS hacks unless measured.

---

## Web storefront (`apps/web/`)

Customer site — luxury UI, mobile-first, BDT (`formatBDT` in `lib/utils/currency.ts`).

### Architecture rules

- **BFF pattern:** browser/client calls same-origin `apps/web/src/app/api/*` — **not** `localhost:4000` directly (avoids CORS, hides secrets).
- **Server proxies:** `apps/web/src/lib/server/*` (`api-orders`, `api-cart`, `api-auth`, `payment-api-proxy`) talk to Nest API.
- **Delivery charge:** never trust client-submitted fee — recompute in BFF (`app/api/orders/route.ts`) + API (`delivery-charge.util.ts`) from district/zone (`packages/config`, `lib/checkout/shipping.ts`).
- **Checkout:** `lib/checkout/checkout-schema.ts` + `checkout-validation.ts`; payments via `lib/checkout/payments.ts` (COD, bKash, Nagad, SSLCommerz).
- **Cart:** Zustand `store/cartStore.ts` + server sync `CartSyncHydrator` + `/api/cart/[sessionId]/*`.
- **Auth:** OTP + email/password + Google (`app/api/auth/*`, `components/auth/AuthGoogleProvider.tsx`); session cookie via BFF.
- **Catalog:** SSR/ISR in `lib/catalog/`; product pages `app/products/[slug]/`.
- **Performance:** lazy earth globe (`components/footer/earth-live/`), `ChunkReloadGuard`, `CssHealthGuard` — broken chunks → agent runs `pnpm dev:reset`.

### Footer — do not touch (owner lock)

Unless the owner **explicitly** asks to change the footer in that message, agents must **not** edit:
- `apps/web/src/components/layout/Footer/`
- `apps/web/src/components/footer/EarthBackdrop.tsx`
- `apps/web/src/styles/earth-backdrop.css`
- Footer CSS in `globals.css` (`.site-footer*`, `.footer-lux*`)

No swaps (e.g. `LazyFooterEarthGlobe` ↔ `EarthBackdrop`), no overlay/blur/reload tweaks, no drive-by “fixes”.

**Current state (verified 2026-08-02):** the footer renders **no** backdrop video.
`EarthBackdrop.tsx` and `earth-backdrop.css` still exist but are **not imported
anywhere** — `Footer.tsx` has no Earth, globe, or `<video>` element. The files are
kept because the owner locked this area, not because they are mounted.

An earlier version of this note asserted the backdrop was mounted in `Footer.tsx`.
It was not, and reviewers kept re-reporting the mismatch. Check the imports before
trusting any claim about what the footer renders.

### Performance / CDN (owner — 2026-07-15)

| Rule | Detail |
|------|--------|
| Default heroes | Self-hosted WebP `/images/hero/*-1600.webp` + `*-828.webp` (`packages/config` `HERO_DEFAULT_SLIDES`). Never hotlink Unsplash `@1920` for defaults. |
| Hero LCP | `HeroSlider` uses `<picture>` mobile/desktop via `lib/assets/hero-cdn.ts`. Do not reintroduce `heroImageSrc` forced `w=1920`. |
| Logos | Prefer `/images/logo/splaro-logo-*-premium.webp` (~10KB) over 500KB+ PNG wordmarks. |
| Dead CDN hosts | `cdn.splaro.co` / `cdn.splaro.com.bd` have **no DNS** — `resolve-asset-url.ts` + `layout.tsx` skip them and use `splaro.co`. Do not set `NEXT_PUBLIC_CDN_URL` to a dead host on VPS. |
| VPS Next optimizer | `SPLARO_VPS=1` → `images.unoptimized` — size must be in the URL/file itself (WebP / Unsplash `w=`). |
| Windows header | Never force solid white glass on `.site-header-glass--over-hero` — white nav/logo go invisible (`performance.css`). Over-hero = transparent; scrolled = white + dark text. Native scroll on Windows (`shouldUseNativeScroll`). |

### Scroll engine (owner final — 2026-07-21)

| Surface | Engine |
|---------|--------|
| Mac / Linux fine desktop | **Lenis** (`LenisSmoothScrollInner`, `lerp ~0.085`, rail-safe) |
| Windows / mobile / lite / reduced-motion | **Native** — never Lenis on Windows |

- Gate: `shouldUseNativeScroll()` in `globe-performance.ts`. Mount: `SmoothScroll.tsx`.
- Never blanket-prevent `[data-h-scroll]` (mid-page freeze). Vertical wheel over rails must page-scroll.
- Overlay lock: `OverlayScrollLockAttr` + body `position:fixed` pin; Lenis uses `LenisScrollLock` + `lastLenisScrollY` restore.
- Full rules: `.cursor/skills/splaro-platform/SKILL.md` → Scroll + click.

After web image changes: rebuild/deploy web so `public/images/hero` ships.

### Auth / Google sign-in — locked (owner verified)

Login/signup Google button works and must stay. Do not edit without explicit owner request:
- `apps/web/src/components/auth/AuthGoogleGlassFooter.tsx`, `AuthGoogleProvider.tsx`, `auth-google-bridge.tsx`, `AuthExperience.tsx`
- `apps/web/src/app/api/auth/config/route.ts` — two separate fields, do not collapse them:
  - `googleSignInEnabled` depends **only** on `NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID`. The web
    process cannot see root `.env` server vars, so gating on those hides the button after
    config loads (flash-then-vanish bug).
  - `googleClientId` — the id actually handed to GIS — **does** fall back to the server-side
    `GOOGLE_OAUTH_CLIENT_ID`, so a VPS that sets only the server var still gets a working
    button without a rebuild. `AuthGoogleGlassFooter` hides the button only when
    `!googleSignInEnabled && !googleClientId`, i.e. when *neither* is set.

    This fallback is deliberate. Reading the `googleSignInEnabled` rule alone and “tidying”
    the fallback away breaks Google login on any host configured through server env only.
- Env: `apps/web/.env.local` holds `NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID`; Nest API verifies credentials with `GOOGLE_OAUTH_CLIENT_ID` from root `.env`.

**Google button UI (owner request — 2026-12-09, supersedes the 2026-07-19 GIS iframe rule):**
SPLARO's own `Continue with Google` button (`.auth-secondary.auth-google-button`, four-colour G
mark) — **no Google iframe**, so it follows the page's type, size and English copy. It is a plain
link to `GET /api/auth/google/start`, which runs the OAuth authorization-code flow with PKCE
(`lib/server/google-oauth-code.ts`, state + verifier in the httpOnly Lax cookie
`splaro_google_flow`) and returns via `GET /api/auth/google/callback`; Nest
`POST /storefront/auth/google/code` trades the code using `GOOGLE_OAUTH_CLIENT_SECRET` (API env —
**required in production**, else Google shows “not available right now”). Callback is pinned to
`https://splaro.co/api/auth/google/callback` (start hops `www` → apex first); local uses
`http://127.0.0.1:3000/api/auth/google/callback`. All three are registered redirect URIs (checked
2026-12-09). Do not bring back `GoogleLogin` / GIS iframe for this button, and never overlay a
transparent GIS button or show a second Google mark. The legacy GIS `POST` callback and One Tap
(`GoogleOneTap.tsx`, `AuthGoogleProvider.tsx`) are unchanged.

**Sign-in flow (owner request — 2026-12-09):** login and signup open on one question (email or
phone) → BFF `POST /api/auth/lookup` → Nest `auth/lookup` decides the screen: `password` →
password, `google` → Continue with Google, `no-password` → email a set-password link,
`phone-only` → contact store, `new` → name → (email, if they began with a number) → password.
Signing up by email creates the login without a phone (`registerWithoutPhone`) and the existing
phone step (`user.needsPhone` → `complete-phone`) asks for the number last.

### Key web routes

| Route | Purpose |
|-------|---------|
| `/shop`, `/collections/[slug]`, `/new-arrivals`, `/best-sellers` | Catalog |
| `/products/[slug]` | PDP + reviews + sticky purchase (only when inline CTAs off-screen; no gallery thumb strip when colour thumbs exist; never double Add to bag) |
| `/cart`, `/checkout`, `/checkout/mobile-payment` | Cart + payment |
| `/order-confirmation/[id]`, `/track-order` | Post-purchase |
| `/account`, `/(auth)/login`, `/signup` | Customer account |
| `/about`, `/faq`, `/contact`, legal pages | Content (`lib/content/`) |

### After web edits

`pnpm check:web` → if CSS/chunk errors → `pnpm dev:reset` → verify `:3000`.

---

## Key paths

| Area | Path |
|------|------|
| Storefront | `apps/web/` |
| Web BFF routes | `apps/web/src/app/api/` |
| Web checkout | `apps/web/src/lib/checkout/` |
| Delivery zones | `packages/config/src/delivery-zones.ts` |
| Admin dashboard | `apps/admin/` |
| Admin nav | `apps/admin/src/lib/navigation/admin-nav.ts` |
| Admin modules | `apps/admin/src/lib/modules/registry.ts` |
| Admin proxy | `apps/admin/src/app/api/proxy/[...path]/route.ts` |
| API | `apps/api/` |
| Auth / sessions | `apps/api/src/modules/auth/`, `apps/api/src/common/auth/` |
| Database | `packages/database/` |
| Shared config | `packages/config/` |
| Agent (in-app AI) | `apps/api/src/modules/agent/` |
| Courier | `apps/api/src/modules/courier/` |
| Env template | `.env.example` |

---

## In-app AI (SPLARO Command)

**v2:** cost budget (`AGENT_DAILY_COST_LIMIT_USD`), tool tiers (READ/WRITE/DANGEROUS), confirm gate for dangerous actions, audit log (`GET /agent/activity`), read-cache, difficulty-based model routing. Floating FAB chat unchanged; Activity table on `/dashboard/ai-agent`.

Knowledge injected via:
- `apps/api/src/modules/agent/prompts/system.prompt.ts`
- `apps/api/src/modules/agent/prompts/platform-knowledge.prompt.ts` (always appended)

After prompt edits: restart API (`pnpm dev:api` or `pnpm dev:reset`). Tools must fetch live data — never invent counts.

---

## Common failures → agent fix

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Admin unstyled / chunk 404 | Stale `.next` or duplicate dev servers | `pnpm dev:reset` |
| “missing required error components” | Stale cache + missing error boundary | `pnpm dev:reset`; ensure `apps/admin/src/app/error.tsx` exists |
| Admin data empty | API down / DB disconnected | Check `:4000/health`, `DATABASE_URL`, `pnpm db:push` |
| Save green but data unchanged | Client toast without `res.ok` | Use `toastFail` + verify response |
| CORS in dev | Browser → `:4000` direct | Use web BFF route or ensure `CORS_ORIGINS` includes `:3000` |
| Presence heartbeat returns false `502` | API throttle/status hidden by BFF | Preserve upstream status/`Retry-After`; forward resolved client address; keep heartbeat limit concurrency-safe |
| Local login logs Google unauthorized origin | GIS initialized before loopback origin is registered | Keep `NEXT_PUBLIC_GOOGLE_OAUTH_LOCAL_ENABLED=false`; register both local origins in Google Cloud, then enable |
| Mobile checkout CTA hides behind keyboard | Fixed bar follows layout viewport, not visible viewport | Keep `CheckoutMobileBar` visual-viewport offset + same-tap keyboard blur/submit |
| OTP / rate-limit flaky | Redis down | `REDIS_URL`, `pnpm infra:redis` (Docker on Windows) |
| Windows port stuck | Old listener / duplicate dev | `pnpm dev:reset` (`taskkill /T` tree kill via `killProcessTree`) |
| `db:*` fails on Windows | Was bash-only | Now `node scripts/db-run.mjs` — cross-platform |
| Windows scroll hang / dead click | Stale Lenis lock **or** dual scrollport (`body overflow-x:hidden` → `overflow-y:auto`) | Windows must stay **native**; `overflow-x: clip` on body; `windows-native-scroll-script`; never dual `overflow-y:auto` on html+body |
| Mid-page scroll freeze (Mac Lenis) | Blanket prevent on `[data-h-scroll]` or height limit desync | Rail-safe `virtualScroll` in `scroll.ts`; `autoResize` + `LenisHeightSync`; never prevent vertical wheel over rails |
| Windows SSR slow to API | `localhost` → IPv6 | `getServerApiBaseUrl()` uses `127.0.0.1` in dev |
| Print/PDF does nothing | `noopener` / await-then-open popup block | Sync `window.open` first; invoice URL use `SPL-####` |
| Invoice footer `www.localhost` | Brand derived from local SITE_URL | `splaro-invoice-brand.ts` sanitizer — restart API |
| Fake courier BOOKED | Simulated persist | Never persist `DEV-*` / stub as live BOOKED |
| Double Steadfast book | Redis lock fallthrough | Contended lock → null; no local fallback when Redis ready |

---

## Deploy paths — one is live, one is not

Verified 2026-08-02. Two workflows exist and reviewers keep flagging this as a
risk of “the wrong deploy running”. It is not one:

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `.github/workflows/deploy-vps.yml` | `workflow_run` after **CI green on main** | **The only auto-deploy.** SSH → VPS → `/opt/splaro/deploy.sh` |
| `.github/workflows/deploy-hostinger.yml` | `workflow_dispatch` only | Legacy URL smoke. Never fires on push, never SSHes, writes to no host |

Root-level Playwright dump files formerly named `deploy-run.yml` / `gh-actions.yml` /
etc. were removed (2026-08-04) — they were never real workflows. Root
`docker-compose.yml` / `docker-compose.prod.yml` stay for local Redis/Postgres and
optional VPS DB; they are not GitHub Actions and are not a second deploy path.

---

## Security reminders

- Never commit `.env`, secrets, or real API keys.
- **Current state (verified 2026-08-02):** no env file with real values is tracked.
  Only `.env.example` and `infrastructure/hostinger/.env.splaro.co.production.example`
  are in git; `.env` and `apps/web/.env.local` are ignored and appear nowhere in
  history. A scan of tracked files for private keys, `sk-…` and `AIza…` returns
  nothing. Re-run before trusting an older note that says otherwise.
- `infrastructure/hostinger/.env.splaro.co.production` must remain ignored/untracked; only redacted
  `.example` may be committed. CI tracked-env blocker + Gitleaks gate must remain enabled.
- Encryption rotation uses new `ENCRYPTION_KEY` plus temporary `ENCRYPTION_KEY_PREVIOUS`; re-save
  integrations before removing previous key. Production secret rotation does not wait for history purge.
- Production requires: `ADMIN_SESSION_SECRET`, `ENCRYPTION_KEY`, `CORS_ORIGINS` (no trailing slash).
- Production also: `REDIS_ENABLED=true`, `COURIER_DEV_STUB=false` — `scripts/validate-production-env.mjs`.
- Admin sessions: JWT verified **and** live DB `isActive` + staff role (`AdminSessionResolver`).
- Password login: opt-in via `ALLOW_ADMIN_PASSWORD_LOGIN=true`; Telegram OTP is default admin path.
- **Feature flags** (`FEATURE_*` in `.env`, defaults in `packages/config/src/feature-flags.ts`): enforced via API `@RequireFeature` + admin nav/UI (`GET /api/v1/features`). SaaS / vendor / loyalty default **off** — do not expose half-built panels.
- Half-built admin panels: `ModuleWorkspace` hides `beta`/`prototype` body (banner only).

---

## Orders / courier / invoices (do not regress)

- Status changes: `OrderStatusService.applyStatusChange` only (admin + AI agent).
- Courier: no fake BOOKED; Steadfast honesty via `hasRealCredentials`; redis lock no fallthrough.
- Invoice Print/PDF: `admin-actions.ts` — sync open, no `noopener` in features, prefer `SPL-####` in URL.
- Invoice brand: never localhost in footer (`packages/config/src/splaro-invoice-brand.ts`).

---

## Windows + Mac parity

- **Dev scripts:** all core `.mjs` runners (`dev-stack`, `dev-reset`, `db-run`, `doctor`, `port-utils`) work on Windows without Git Bash.
- **Ports:** `scripts/port-utils.mjs` — `netstat` + `taskkill /T` on Windows, `lsof` on Mac/Linux.
- **Shutdown:** use `killProcessTree` — plain `child.kill` leaves zombies on Windows when `shell: true`.
- **DB commands:** `pnpm db:generate`, `db:migrate`, `db:push`, `db:seed` → `node scripts/db-run.mjs` (loads `.env` cross-platform).
- **Redis on Windows:** `pnpm infra:redis` → Docker Compose (install Docker Desktop). No Homebrew. Prefer `redis://127.0.0.1:6379`.
- **SSR/API loopback:** `packages/config` `getServerApiBaseUrl()` prefers `127.0.0.1` over `localhost` (fixes Windows IPv6 stalls).
- **Scroll/perf (final 2026-07-21):** Mac/Linux fine desktop → Lenis; Windows/mobile/lite → native (`shouldUseNativeScroll`). `windows-native-scroll-script.ts` clears stale Lenis on Windows boot. `data-perf=lite` only on low memory / save-data — Windows desktop still gets full glass/motion like Mac.
- **Hard refresh:** Windows `Ctrl+Shift+R`, Mac `Cmd+Shift+R` after `pnpm dev:reset`.
- Deploy/bash scripts (`infrastructure/`) remain Mac/Linux VPS tools — daily dev on Windows uses `pnpm dev:stack` only.

---

## Git

- Commit or push **only when owner asks**.
- Follow existing commit message style; use Conventional Commits when drafting.
- **CI gate (GitHub + pre-push):** web lint, admin lint, **API lint (tsc)**, **API unit**, **API e2e**. Local full mirror: `pnpm ci:verify`.
