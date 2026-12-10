# EyeKart — Shared Master Task Ledger

Owner: Oram Singh. Partners: Muse Gojo (storefront) + ChatGPT Gojo / Codex
(backend, database, security, admin). Repo `ORAM15/EyeKart` is the source of
truth. Governing instruction: the Master Directive (2026-12-06, saved at
`~/workspace/goals/eyekart-3d-eyewear-universe/MASTER-DIRECTIVE.md`).
Relay prerequisites: `~/workspace/eyekart-relay/PREREQUISITES.md`.

Both agents consult and update this ledger. A task is VERIFIED only with
test evidence (suite counts, browser checks, screenshots, CI links). A
feature that has not been tested is not verified. A simulated integration
is not a live integration.

## GO 03 · Virtual mirror owner review

| ID | Owner | Status | Branch and evidence | Remaining acceptance |
|---|---|---|---|---|
| GO03 | Codex | Implemented, physical-device review open | [Dedicated PR #122](https://github.com/ORAM15/EyeKart/pull/122), [verification and recordings](GO03.md), branch `feature/go03-advanced-virtual-try-on` | Owner review on an actual laptop and Android phone, sustained frame cadence, recovery latency and fit across wearers. |

## Phase 0 baseline — verified 2026-12-06

- Main HEAD `4a9b1bc` (PR #79 merge, 2026-12-06). Local main == origin/main. CI on main:
  latest runs all success.
- All 17 Wave 2 + visibility PRs merged (#42–#60 + #57). Open PRs: only
  #39 (enterprise/core, DRAFT, CONFLICTING), #40 (enterprise/integration,
  DRAFT), #41 (enterprise/qa, DRAFT). No other open PRs.
- Live `https://eyekart-web.onrender.com` (Render Free + Neon Free):
  home 200, `/api/health` 200, favicon.ico 200, robots.txt / sitemap.xml /
  sw.js 200 (PR #61 merged + live-verified 2026-12-06 — see §D INT-ROOT).
- Live API (main's server DOES serve backend routes): `/api/ready` 503
  `ready:false` (storage "unconfigured for production"); `/api/products`
  200 with `{"success":true,"count":0,"data":[]}` — the Neon DB tables are
  EMPTY, so the backend catalog is empty. `/api/site-content` 404.
- Storefront adapter is safe against this today: `eyekart-backend.js`
  gates all backend consumers on `state.ready` (from `GET /api/ready`),
  so with ready:false the catalog/product pages use local
  `catalog-data.js` (13 SKUs) and the backend checkout panel stays
  disabled. **Ordering warning (§D, INT-SEED): the product page shows an
  honest not-found banner for a 404 SKU, and the catalog only re-points
  cards whose SKU exists in the backend map — so the day `/api/ready`
  flips to ready:true with an still-empty DB, every product page will
  read "not in the current catalog". Seed the demo catalog BEFORE (or
  with) any change that makes /api/ready return ready:true.**
- Visibility suite re-pointed to main (stale deleted-worktree paths fixed)
  and re-run 2026-12-06: `test-enterprise-visibility.js` **140/0**.
- Integration branch `origin/enterprise/integration` tip `3bb2b47` has
  DIVERGED from main (main `45f616b` is not its ancestor). Reconciling it
  is Codex's lane (§D). Core branch `origin/enterprise/core` tip
  `0eb3b46`, based on `7809ab5` (#37).
- `docs/enterprise/CONTRACTS.md` lives ONLY on `origin/enterprise/core`
  (not on main). It has NO MediaPipe/CORS section (gap, §D).
- Independent QA register lives ONLY on `origin/enterprise/qa`
  (`docs/enterprise/QA_REGISTER.md`, QA-01..QA-19 + W1-01..W1-06).

## A. Completed and verified (storefront lane)

Detail + evidence in `docs/enterprise/STATUS.md` and `TASKS.md`.

| ID | Item | State | Evidence |
|---|---|---|---|
| F01 | Premium design system (shared Tailwind config + design-system.css) | VERIFIED | jsdom 45/0; Playwright computed-style 0 diffs |
| J03a | SEO foundations (meta/OG, robots, sitemap, real 404) | VERIFIED | jsdom 286/0; curl 25/25 (local) |
| F07a | PWA foundations (manifest, icons, SW public-only, offline banner) | VERIFIED | jsdom 118/0; Playwright offline PASS |
| W2S1/W2S2 | Spatial head clean-up; mobile checkout logo | VERIFIED | jsdom 38/0 |
| A03r | Click-audit re-verification (77 items) + route crawl | VERIFIED | jsdom 105/0; Playwright 216/0; matrix 1588 clickables, 0 issues |
| F02 | Navigation (stock-true menus, mega-menus, breadcrumbs) | VERIFIED | jsdom 2398/0; Playwright 326/0 |
| F03 | Catalog (stable cards, filters, URL sync, pagination) | VERIFIED | jsdom 397/0; Playwright 75/0 |
| F04 | Product detail (gallery, zoom, user-controlled 360, single-load GLB) | VERIFIED | jsdom 119/0; Playwright 70/0 |
| F05 | Account/support (sign-in/out, addresses, appointments, FAQ) | VERIFIED | jsdom 160/0; Playwright 90/0 |
| F06 | Appointment / Try-at-Home UX (REQUESTED status, hidden Try-at-Home) | VERIFIED | jsdom 184/0; Playwright 162/0 |
| QA1 | Offline checkout guard (one shared guard, 5 controls) | VERIFIED | jsdom 66/0; Playwright 200/0 |
| QA2 | Offline appointment refusal (no misleading ref) | VERIFIED | jsdom 94/0; Playwright 172/0 |
| QA3 | SW precache audit (61 URLs, 4 pages) | VERIFIED | jsdom 100/0; Playwright 81/0 |
| QA4 | Branded 404 approved contact info | VERIFIED | jsdom 42/0; Playwright 53/0 |
| QA5 | Spatial head + dead logo (via W2S1/W2S2) | VERIFIED | jsdom 38/0 |
| QA6 | Backend adapter audit + UI consumers (mock-verified) | VERIFIED* | jsdom 168/0; Playwright 96/0 |
| QA7 | Authoritative backend catalog (mock-verified) | VERIFIED* | jsdom 69/0; Playwright 119/0 |
| QA8 | VTO camera starts only on explicit tap | VERIFIED | jsdom 88/0; Playwright 126/0 |
| QA9 | MediaPipe init + CORS (storefront side) | VERIFIED* | jsdom 52/0; Playwright 96/0 |
| QA10 | Accessibility triage (axe critical/serious 257/244 → 0/0) | VERIFIED | axe 53 combos 0/0; moderate 94 remain (J02) |
| QA11 | Performance (VTO transfer −90%, CLS fixes) | VERIFIED | Playwright perf medians; jsdom 49/0 |
| QA12 | Site-wide deferral (camera/CV/3D only when needed) | VERIFIED | jsdom 283/0; Playwright 286/0 |
| QA13 | Historical 77-defect retest (via A03r) | VERIFIED | jsdom 105/0 |
| VIS-57 | Frame visibility + warm light theme | VERIFIED | visibility suite 140/0 (re-run 2026-12-06) |
| GHOST | 360° ghosting fix (clearRect both engines) | VERIFIED | ghosting suite 29/0; live visual PASS |

\* Mock/local verified only. LIVE verification awaits PR #40 landing +
deployment. Do not claim live backend integration works.

## B. Open follow-ups from prior work (storefront lane)

| ID | Item | Pri | Owner | Status / notes |
|---|---|---|---|---|
| QA12a | Home-offline GLB race (QA12 deferral vs offline flip; QA2 164/8, QA7 168/4 — same race, pre-existing on base) | P2 | Muse | TODO. Needs harness or deferral-timing decision. |
| QA6a | Local 10-stage order-tracking copy vs backend STAGE_METADATA labels | P2 | Muse | TODO. Align after live integration. |
| QA6b | Fixed mode-indicator pill can cover bottom page content at scroll end | P3 | Muse | VERIFIED 2026-12-06 (PR #84 merged as `47160be`, +10, design-system.css only): `body { padding-bottom: 4rem; }` so final content scrolls clear of the fixed pill. Coordinator re-verified (pw-dbg1-probe.js): 0 glyphs covered at true scroll end (instant scroll) at 360 + 1440; 0px overflow. jsdom on stack: DBG-1 236/0, F02 2428/0, QA6 168/0. |
| QA7a | Variant priceDelta applied to sticky-bar price only, not lens CTA / buy button | P2 | Muse | VERIFIED 2026-12-06 (PR #79 merged as `4a9b1bc`): variant price now reaches sticky bar, lens CTA, buy button, M-PESA button, cart total and configurator total; frozen EK-902 labels (14,800/11,500/14,800) never overwritten (guarded). Coordinator re-verified: gal1 jsdom 39/0, F02 2428/0, F04 119/0, A03r 105/0, QA6 168/0, QA7 69/0; Playwright functional 21/21 (colourway price agreement, configurator 22,000→30,500→35,300, VTO double-tap = 1 stream, fake-camera ACTIVE→IDLE). |
| QA7b | Catalog refresh always fetches full list; page search/category not wired to backend search/category params | P3 | Muse | TODO. |
| QA7c | Mock `category` = catalog-data.js string; real backend category_id values unconfirmed | P3 | Muse | TODO. Confirm against live catalog when PR #40 lands. |
| QA3a | Offline 360° viewer (OrbitControls + cinematic-3d not precached) | P3 | Muse | TODO. Needs product call: precache or honest offline message on Start. |
| QA3b | Offline product photos + fonts (lh3/CDN, SW is same-origin) | P2 | Muse | TODO. Localize or cache opaque responses; needs real photos from Oram. |
| F02a | VTO pages overflow at 360px (split-screen 10px, calibration 25px) | P2 | Muse | VERIFIED 2026-12-06 (PR #78 merged as `9c274c3`, +3/−3, 2 Stitch VTO pages): toolbar rows wrap (flex-wrap, max-w-full, min-w-0). Coordinator re-verified on clean worktrees: BEFORE on main 10px (split) + 25px (calibration) at 360, AFTER 0px at 360/390/768/1440 — Playwright overflow probe 32/32. F02 tolerance (`KNOWN_360_OVERFLOW` / `isKnown360Overflow`) REMOVED from `pw-enterprise-f02.js` — any 360px overflow now fails outright. |
| F02b | Nav follow-ups: no skip link; header search desktop-only; touch mega-menus; "Search 120+" placeholder (Oram copy call); Teens pill (Oram call) | P3 | Muse | TODO. Placeholder/Teens need Oram's call. |
| F03a | "Nairobi Low-Bridge Fit" has no fit filter (no fit data in catalog) | P3 | Owner | BLOCKED on owner/uncle fit data. Do not invent. |
| F04a | Dark-mode secondary-button contrast (text-primary on bg-surface-container-high) elsewhere on product page / site-wide | P2 | Muse | VERIFIED 2026-12-06 (PR #92, no code change): `text-primary` on `bg-surface-container-high` = 13.49:1 dark / 14.94:1 light; zero failing nodes with that pairing in either theme; dark axe run has 0 `color-contrast` overall. The QA10 dark remap resolved it. |
| F04c | Related-SKU pages show EK-902-specific reviews/clinical copy | P3 | Owner | TODO. Needs per-SKU content from owner; do not invent reviews. |
| F05a | Returns page: no returns/refund copy exists anywhere | P2 | Owner | BLOCKED on owner-approved returns copy. |
| F05b | Wishlist + legal tabs inject into header nav row instead of account tab bar | P3 | Muse | VERIFIED 2026-12-06 (PR #87 merged as `ce6e6d6`, +12/−17, account-engine.js only): tab container selector `.overflow-x-auto .flex` (resolved to the hidden header nav row) → `main .overflow-x-auto` (the account tab bar). Coordinator re-verified (pw-dbg1-probe.js): wishlist + privacy/terms/warranty tabs inMain and visible at 360px. jsdom on stack: DBG-1 236/0, F02 2428/0, F05 160/0, A03r 105/0. |
| J02 | Moderate axe rules (94: heading-order, region, landmarks, meta-viewport) + light-mode contrast (QA10a) | P2 | Muse | VERIFIED 2026-12-06 — PR #92 merged as `1e43723` (+126/−121, 23 pages + lens-configurator-engine.js): footer h4→h2 site-wide; catalog 13 product-card h3→h2; missing h1s promoted (checkout desktop/mobile, claim-modal, configurator, split-vto); duplicate `<main>`→`<div>`; nav aria-labels Primary/Footer; meta viewport zoom re-enabled on checkout-mobile + mobile-split-vto; configurator `_bindFrameSummary` no longer rewrites the footer Gazette heading (footer excluded); QA10a safe subset (16 nodes). Axe 53 views (axe-core 4.14.1): dark moderate 105→10, minor 1→0; light serious 385→369 (−16, exactly the fixed nodes), moderate 105→10; 0px overflow all views. Coordinator independently re-verified: full diff read (heading/aria/viewport/opacity only — no prices, copy, business facts, hero, backend, or M-PESA green changes); worker's axe JSONs aggregated (dark 0/0/105/1 → 0/0/10/0; light 0/385/105/1 → 0/369/10/0; remaining 10 moderates all on the editorial 404 view); jsdom on the PR worktree F02 2428/0, A03r 105/0, F04 119/0, QA10 76/0; CI verify passed; merge clean. Remaining: 283 of the 369 light serious are M-PESA green (Oram call); 86 are light-token contrast (design call); editorial 404 has no code.html (route/page-ownership follow-up). Evidence gap: the worker's focused probe `j02-verify-fix.js` is not in ~/workspace/eyekart-tests/ — the full-harness JSONs corroborate the claims instead. |
| H04 | 3D model accuracy: EK-902 GLB rim is a soft oval, not hexagonal; frames render thin wireframe-style | P2 | Muse | VERIFIED 2026-12-06 (rendering part, PR #80 merged as `c72f566`): model-accuracy limits documented in `docs/enterprise/FRM-1-MODEL-ACCURACY.md` (13 GLBs are parametric demo models, not scans/CAD; EK-902 rim radius ratio 1.11, not hexagonal; rims are thin tubes — FRM-1 improves lighting/shading only, cannot thicken rims or sharpen shapes). True shape accuracy still needs real per-SKU models + Oram's §E call (3D frames solid/true-to-shape). |
| NAV-FAB | Theme-toggle FAB overlaps content at phone width (transient, by design) | P3 | Muse | VERIFIED 2026-12-06 (PR #86 merged as `10378a2`, +41, design-system.css + eyekart-theme.js): FAB hides on scroll down past 120px (same 120px/8px thresholds as the navbar), returns on scroll up / at top, never hides while focused, reduced-motion respected. AUD-1 (2026-12-06) could NOT reproduce it at 360px, but the DBG-1 worker reproduced it (8 scroll stops covering "KSh 12,000"/"KSh 9,800") and fixed it. Coordinator re-verified (pw-dbg1-probe.js): hidden at scroll stops past 120px, 0 glyph hits, returns on scroll up/top, at 360 + 1440. jsdom on stack: DBG-1 236/0, F02 2428/0, A03r 105/0. |
| NAV-TOUCH | 3 small nav touch targets <44px | P3 | Muse | VERIFIED 2026-12-06 (PR #83 merged as `30722d2`, +21, design-system.css only): header wishlist/cart/account links become inline-flex with min 44×44. Coordinator re-verified (pw-dbg1-probe.js): visible header icon targets 44×44 at 360 + 1440; 0px overflow. jsdom on stack: DBG-1 236/0, F02 2428/0, A03r 105/0. |
| NAV-STRIP | Booking strip contrast 4.15:1 | P3 | Muse | VERIFIED 2026-12-06 (PR #85 merged as `f4dfcd4`, +22/−9, 10 files: 9 booking-strip pages + design-system.css): separator + ZEISS chip now ≥4.5:1. Note: the 4.15:1 figure carried forward from the earlier audit could NOT be reproduced in three independent full-page scans; the strip's reproducible failures were the separator (1.46:1 → 10.36:1) and the ZEISS chip (4.48:1 → 5.42:1). M-PESA green (`text-mpesa-green` 2.43–3.01:1 on light backgrounds) NOT changed — darkening it changes a brand colour; needs an Oram/design call (§E). Coordinator re-verified (pw-dbg1-probe.js, alpha-aware contrast): separator + chip ≥4.5:1 on the booking page. jsdom on stack: DBG-1 236/0, F02 2428/0, A03r 105/0. |
| LINE-THROUGH | `three-studio.js` _bindSkuData rewrites ALL span.line-through to active frame's compareAtPrice (inert only because default EK-902 compareAtPrice is null) | P2 | Muse | VERIFIED 2026-12-06 (PR #80 merged as `c72f566`): compare-at rewrite now scoped to `.line-through` inside `#viewerStage` / `#frameDisplayContainer` only; catalog compare prices untouched. Note: 12 of 13 SKUs have non-null compareAtPrice (only EK-902 is null), so the old bug was live for stored non-default SKUs. |
| FILM | Hero/film GLB deferral question (12 GLBs load on entry — product call) | P2 | Owner | TODO. Deferring changes the visible hero; Oram's call. |
| SPATIAL-ENG | Spatial booking engine kept for gatherBooking() defaults; clinic radios unbound on spatial | P3 | Muse | TODO. |

## C. New directive work (Phase 1–2, storefront lane)

| ID | Item (directive §) | Pri | Owner | Status | Acceptance criteria |
|---|---|---|---|---|---|
| AUD-1 | Complete customer-facing website audit — zero dead functionality (§6) | P0 | Muse | VERIFIED 2026-12-06 — audit complete. 23/23 pages loaded, 1,648 elements inventoried, 1,080 controls clicked live in Playwright, 48 flow checks. **9 new live-only defects** (static matrix saw 0): 1 P0, 1 P1, 6 P2, 1 P3. Register: `~/workspace/eyekart-tests/audit-2026-12-06/DEFECT-REGISTER.md` + `.json` (evidence screenshots + raw JSONs in same dir). Core journeys verified working (search, purchase → desktop checkout, demo checkout honesty, booking, account 8 tabs, VTO camera-off honesty, configurator, theme, 3D canvas). Audit ran against main `45f616b` (pre-NAV-1); findings unaffected by NAV-1 (different files). |
| NAV-1 | Permanently fix navbar scrolling / hiding / reappearance (§7) | P0 | Muse | VERIFIED 2026-12-06 — PR #63 merged as `271d72a` (branch enterprise/storefront-navbar, +557/0, 2 files: eyekart-runtime.js initNavbar + design-system.css). Root cause was absence, not a bug: the header was plain `fixed` with no scroll behaviour, and there was NO mobile nav at all. Fix: rAF-throttled hide-on-scroll (hides past 120px, reappears on scroll up/top/focus/drawer open, never sticks hidden); mobile drawer below 1024px built by cloning the live desktop nav (accordions, Escape/backdrop/close, focus restore + light trap, scroll lock). Evidence (independently re-run by coordinator against the PR worktree): Playwright `nav-verify.js` **370/0** (7 pages × 360/390/768/1440); jsdom F02 **2427/0**, A03r **105/0**; CI verify passed; merge CLEAN. Real-phone check still owed (emulation never closes a mobile claim). | Navbar responds on scroll down, reappears on scroll up, never permanently hidden, no flicker/jump, correct stacking, works desktop/tablet/mobile, keyboard + focus correct, mobile nav opens/closes reliably with Escape + scroll lock + focus restore. Verified in a real browser at 360/390/768/1440. |
| DBT-1 | Eliminate dead buttons, broken links, unwanted top-of-homepage navigation (from AUD-1 register) | P0 | Muse | VERIFIED 2026-12-06 — P0-01 + P1-02 VERIFIED + merged (see below); P2/P3 queue COMPLETE (see below); P2-03 DECIDED 2026-12-06 (Oram) — keep '120+' — DBT-1 CLOSED. **AUD-1-P0-01 — VERIFIED 2026-12-06 (PR #66 merged as `add971e`, +129/−26, mpesa-service.js + mobile checkout page)**: `_syncMobileOrderSummary()` now renders the whole dossier from the bag (most-recent item, desktop format), falls back to the latest real order on the post-payment landing (real orderId as ref), and shows an honest empty state with pay buttons disabled when the bag is empty and no order exists (no phantom EK-902 order). Ref never invented; no prices changed. Coordinator independently re-ran the worker's Playwright verify (EK-804 → EK-804/KSh 13,800; EK-902 correct incl. variant; post-payment real ref; fresh-context empty state with no visible EK-902/18,500; desktop still correct; 0px overflow; 0 page errors) and jsdom QA1 66/0, QA6 168/0, F07a 118/0, QA12 283/0 (**635/0**). Note: my first QA1 re-run read 65/1 — my own harness error (sed pointed at the stale qa1 worktree); correctly repointed it is 66/0 on both the PR branch and main. The defect as found: mobile checkout showed hardcoded EK-902 order (KSh 18,500, ref EK-78420-NB) even when the bag held EK-804 — order block was static HTML; desktop checkout rendered the bag correctly. **AUD-1-P1-02 — VERIFIED 2026-12-06 (PR #67 merged as `512183d`, +14/−5, `eyekart-actions.js` only)**: the `'pill'` case now calls the bridge method only when that specific method exists (`typeof bridge[method] === 'function'`); otherwise it falls back to `catalogNav()` with the same filter in the URL (`?gender=` / `?material=` / `?cat=`), which the catalog runtime applies on load. Root cause confirmed by reproduction: on non-catalog pages `global.EyeKartCatalog` is the raw 13-SKU array, not the runtime bridge, so the old truthy check threw `TypeError` and the pill did nothing. Catalog-page pills still filter in place with their toast. Correction to the register: the spatial page has **5** pills, not 4 (same 5 as the homepage). Coordinator independently re-ran the worker's Playwright probe on the PR worktree: all 10 pills navigate to the catalog with the correct filter — men 11, women 10, titanium 6 (EK-804, EK-915, EK-505, EK-007, EK-714, EK-902), screen 1 (EK-204), sunglasses 2 (EK-915, EK-522) — identical from homepage and spatial; catalog in-place pills unchanged (Architectural → 3 round frames + toast; Unisex (8) → 8 + toast); 0 page errors excluding known /api probe 404s; 0px overflow at 360/390/768/1440 on all three pages. jsdom repointed to the PR worktree: F02 2427/0, A03r 105/0. No prices, copy, phone, address, or demo content changed. Live re-verification of the pills awaits the Render deploy of `512183d`. **P2/P3 queue — ALL VERIFIED + merged 2026-12-06 (main HEAD `1442912`); P2-03 DECIDED 2026-12-06 (Oram) — keep '120+ designer frames', no copy change (below).** **AUD-1-P2-01 — VERIFIED (PR #70 merged as `b070358`, +35/−7, courier dispatch page only):** inline `copyReceipt()` now catches the `writeText` rejection (textarea+execCommand fallback); success toast only on real success, failure toast "Copy failed — the reference is QKL902814MP" with `error` icon. Coordinator independently re-ran Playwright on a clean worktree: 18/18 (denied path honest failure, granted path success + clipboard holds QKL902814MP; 0 page errors; 0px overflow 360/390/768/1440); jsdom QA1 66/0, QA6 168/0 on PR and main (identical). Nit: failure icon keeps the `text-mpesa-green` class (green error glyph). **AUD-1-P2-02 — VERIFIED (PR #75 merged as `5fd74b1`, +28/−1, `eyekart-actions.js` only):** the "Change Number" toggle worked, but the typed number was silently discarded — `pay-pending` called `store.placeOrder({})`, which always fell back to the demo number (`eyekart-store.js:680` confirms `phone: orderData?.userPhone || "+254 712 345 678"`). New `readCheckoutPhone()` reads desktop `#mpesa-number` / mobile `#mpesaPhone`, normalises `0XXXXXXXXX` to `+254` form, and the pay-pending case passes `{ userPhone }` (original `placeOrder({})` kept for the no-number path). Coordinator re-ran Playwright: 20/20 (desktop typed 0722 987 654 → saved "+254 722 987 654"; untouched demo → "+254 712 345 678"; mobile typed +254 733 111 222 → saved verbatim; honest no-push toast; 0 errors; 0px overflow); jsdom QA1 66/0, QA6 168/0 on PR and main. **AUD-1-P2-04 — VERIFIED (PR #73 merged as `5c470e0`, +25/−1, claim + quick-view pages):** Escape handler per page triggers the existing close control (claim: hide overlay in place; quick-view: close link → catalog), guarded no-ops. Coordinator re-ran Playwright: 28/28 (overlay intercepts header point on load; Escape dismisses; close controls still work; 2nd Escape harmless; 0px overflow; 0 errors); jsdom F02 2428/0, A03r 105/0 on PR and main. **AUD-1-P2-05 — VERIFIED (PR #74 merged as `1442912`, +27/−2, mobile checkout page only):** both back controls now call `eyekartCheckoutBack()` — `history.back()` only when `document.referrer` is same-origin (a fresh tab reports `history.length` 2, so length alone cannot tell), else `EyeKartRouter.navigate('cart')`. Coordinator re-ran Playwright: 21/21 (fresh load 360/390 both buttons → bag/cart, never about:blank; router journey catalog → mobile checkout → back returns to catalog; 0px overflow; 0 errors); jsdom QA1 66/0, F02 2428/0 on PR and main. **AUD-1-P2-06 — VERIFIED (PR #71 merged as `b8190af`, +62/−8, insurance page only):** native `prompt()` replaced by an inline picker with exactly the 7 insurers from the old prompt (APA, AAR, Britam, UAP Old Mutual, CIC, Madison, GA) + current Jubilee; selection updates the heading, validates by construction, persists in localStorage `eyekart-underwriter`, restores on load; closes on selection/outside-click/Escape. Coordinator re-ran Playwright: 18/18 (8 options, no native dialog, pick Britam → heading + storage, reload persists, Escape closes; 0px overflow; 0 errors); jsdom F02 2428/0, A03r 105/0 on PR and main. **AUD-1-P3-01 — VERIFIED (PR #72 merged as `a09fc76`, +3/−3, comparison-matrix page only):** label "Export Clinical PDF" → "Print / Save as PDF", icon `picture_as_pdf` → `print`, aria-label added; `window.print()` unchanged (no PDF pipeline — out of scope for a P3 label fix). Coordinator re-ran Playwright: 20/20 (label/icon/aria correct at 1440/390, no "Export Clinical PDF" text remains, click still invokes print; 0px overflow; 0 errors); jsdom F02 2428/0, A03r 105/0 on PR and main. **AUD-1-P2-03 — DECIDED 2026-12-06 (Oram, 16:00 IST): KEEP '120+ designer frames' for now — no copy change; closed as decided-kept.** "120+ designer frames" ×15 across 10 pages vs the 13-SKU catalog; Oram chose to keep the '120+' copy (same family as F02b "Search 120+" placeholder — that placeholder wording is consistent with this decision and needs no change unless Oram says otherwise). All AUD-1 defects are now fixed or decided. DBT-1 CLOSED. Route-action matrix refreshed to **1597** clickables (insurance 42→50 from the P2-06 picker, mobile-checkout 14→15 from the P0-01 dossier rework — A03r 105/0 on final main `1442912`). F02 suite count is now 2428/0 on main (was 2398/0 at Wave 2, 2427/0 at P1-02 — count drift from NAV-1 + P2 fixes, all passing). Real-phone check still owed (emulation never closes a mobile claim). Acceptance: every AUD-1 defect fixed or honestly gated with a stated reason; A03r-style crawl 0 issues; back/forward + deep links pass. |
| DBG-1 | Remove customer-visible debug / development-only components | P1 | Muse | VERIFIED 2026-12-06 — PR #89 merged as `43508aa` (+5/−9, insurance page only): removed the hidden `#submissionStatus` block ("Claim Broadcast Transmitted Successfully", fabricated EDI ref EDI-JUB-9942-881) — never shown by any code path; a fake success state with no processing behind it. Sweep (worker): 23/24 pages browser-swept + static grep of all pages/JS — no lorem ipsum, "coming soon", debug/test panels, dev-only UI, query-gated debug panels, or `window.__` hooks. "Simulate payment" buttons are intentionally demo-labelled and disabled while the backend is unreachable — honest gating, kept. Coordinator re-verified (pw-dbg1-probe.js): `#submissionStatus` + fake EDI ref + claim text gone from the insurance page. jsdom on stack: DBG-1 suite 236/0. NOTE (test maintenance, not a product defect): F01 is 42/3 on pristine main 748add0 AND on the stack (identical) — 95 extra rules vs the 66-rule whitelist (NAV-1 header rules etc. never whitelisted); the worker's rules add 6 (101 total). The whitelist needs a maintenance pass. | No debug panels, test controls, lorem ipsum, "coming soon" as available, or developer-only UI visible to customers. |
| WKF-1 | Complete missing customer-facing workflows + interface states (from AUD-1) | P1 | Muse | VERIFIED 2026-12-06 — PR #88 merged as `01f16de` (+45, account-engine.js + eyekart-actions.js): JS-built action modal gets Escape + focus management (focus to close button on open, returns to opener on close); pay-pending / claim-save notices replaced in place instead of stacking per click; recovery form validates the email like sign-in does and shows the "no reset email is sent" note only for a valid address. Coordinator re-verified (pw-dbg1-probe.js): exactly 1 draft notice after 2 claim-saves; recovery rejects empty email (error shown, note hidden) and accepts a valid email (error hidden, note shown). jsdom on stack: DBG-1 236/0, F02 2428/0, QA1 66/0, QA6 168/0, F07a 118/0, QA12 283/0. OPEN: each pay-pending/claim-save click still mints a NEW order/draft ref — only the visible stacking is fixed; disable-after-save vs idempotency needs a call (§E). | Every workflow has loading/validation/success/empty/failure states; no fake success without processing. |
| HERO-1 | Homepage hero + large eyewear presentation (§9) | P1 | Muse | VERIFIED 2026-12-06 — PR #94 merged as `793b4ad7` (squash; head `bff35e0`, branch deleted). Coordinator independently verified on the PR worktree before merging: full diff read (homepage + design-system + 2 engines + docs — no prices, copy, phone, address, business facts, demo content, film, backend or FRM-1/MOT-1 changes); Playwright eyeball (hero1-after-light/dark-1440 + 360: portrait clean, frame large and readable, mobile product-first; theme FAB transient overlap at 360, by design); jsdom visibility 140/0, HERO-1 39/0, ghosting 29/0 (= main), F02 2428/0, F04 119/0, A03r 105/0. The worker's 140/0 did NOT reproduce on the first coordinator run — dark hero local ink read 4.98% vs the 5.0% floor (139/1, the only failure), the exact pose-noise flip the worker had flagged as a watch item; fixed in-PR by bumping the dark-hero lightbox core alpha 0.88→0.92 (`bff35e0`, CSS only + HERO-1 suite guard updated to match), re-run 140/0. CI verify passed on the PR head and on the merge commit. Hero 360° stage moved out of the 200×150 photo-corner overlay into a full-width stage of its own (536×260 @1440, 264×220 @360); tighter framing via new `data-ek-3d-fit` (hero 0.9, clamp 0.9–1.12); shelf stages h-44→h-56 + framing 1.08→1.02; designed static fallback (real EK-902 product photo + name + honest note; hint hides with it, incl. footer turntable); mobile product-first (`order-first`, desktop unchanged) + headline/spacing trims so the portrait lands in the first viewport at 360/390; hero turn buttons 24→36px; "Worn in Nairobi" row no-wrap fix at 360. VISIBILITY INVESTIGATION (follow-up): main reads 132/8 in this VM (parent: 133/7), all light local-ink; HERO-1 presentation compensation fixes all 7 (spotlight cores: deeper warm core over the light disc on shelf+tiles, warm-white lightbox core behind the hero in dark theme only; original disc rules untouched) — full suite now **140/0** on this branch. HERO-1 also fixed 2 shelf passes earlier (EK-102 1.783→3.349%, EK-915 1.546→3.049%) and introduced-then-fixed 3 hero dilutions (light canvas 7.89%→10.23%, dark local 2.787%→5.101% — thinnest margin in the suite; the coordinator's re-run flipped it to 4.98% (139/1, only failure) and the dark-hero lightbox core alpha was bumped 0.88→0.92, re-run 140/0; dark canvas 7.65%→10.99%). Environmental evidence: DSF 1→2 on main flips 3 of the 8 light failures to pass and moves others ±40–90% — the metric is highly renderer-dependent (SwiftShader AA on 2–4px rims); the shortfall was partly environmental AND partly real (pale-rim contrast vs the disc). No suite file or floor touched. Verified: Playwright pw-hero1-after.js 46/1 (the 1 = apiProbe 404 noise in the drag section, proven 0 non-apiProbe by recheck 10/10); drag + yaw sweep ±1.8 rad, zero trails, no clipping at fit 0.9; scroll away + back; GLB-blocked + three-blocked fallbacks (hero + all 4 shelf); reduced-motion (film skipped, composed pose); jsdom HERO-1 39/0, ghosting 29/0 (= main), F02 2428/0, F04 119/0, A03r 105/0. Doc: `docs/enterprise/HERO-1.md`. No prices, copy, phone, address, business facts, demo content, film, backend or FRM-1/MOT-1 systems touched. Real-phone 360px check still owed. DECIDED 2026-12-06 (Oram, 19:23 IST): KEEP the big hero — product stays fully visible on first paint; left-column CTAs sitting just below the fold at 1440×900 is accepted; no hero change needed. | Hero + large presentation premium, frames distinguishable from background at every angle; 360° rotation smooth; ghosting suite still 29/0; static fallback when WebGL unsupported. |
| FRM-1 | Frame visibility, geometry, materials, contrast, lighting (§9) | P1 | Muse | VERIFIED 2026-12-06 — PR #80 merged as `c72f566` (+446/−12, 5 files: eyekart-three-shared.js, eyekart-section-3d.js, eyekart-feature-shelf.js, three-studio.js, docs/enterprise/FRM-1-MODEL-ACCURACY.md). Shared per-material treatment (metal envMapIntensity 1.15 / roughness ≤0.3, acetate 0.75, lenses glassy opacity 0.32 / roughness 0.05 / envMap 1.6, accents 1.2; pale finishes exempt at 0.45 luminance cut); sRGB + ACES tone mapping on all three engines; top + warm bounce lights; ShadowMaterial contact shadows; framing tightened (section 1.12→1.06, shelf 1.12→1.08; studio per-model camera fit, was fixed 4.5); LINE-THROUGH fix included (see §B). Coordinator independently re-verified on a clean worktree: visibility 140/0; F02 2428/0; F04 119/0; ghosting 26/3 vs main 27/2 in the same environment (delta = 2 scope guards, expected — PR intentionally touches three-shared.js/three-studio.js + doc; core ink-accumulation checks pass; ink=0 final-frame check fails identically on main, pre-existing harness issue); Playwright visual (pw-frm1-visual.js): home dark/light 1440 + 360, 0px overflow; studio viewer mounts (1 GLB request), drag-rotate works with zero trails; 4 console-error flags are apiProbe 404s (known). Eyeball: frames read metallic, lenses glassy-grey; thin-rim look remains (H04 model limit, documented); EK-902 rim still soft oval. No prices, copy, business facts or backend touched. Real-phone 360px check still owed. | Builds on VIS-57 (140/0 must hold); materials read as metal/acetate/transparent; no wireframe look; model-accuracy limits documented (H04). |
| MOT-1 | Refined scroll reveals, premium transitions, subtle 3D-inspired effects (§10) | P2 | Muse | VERIFIED 2026-12-06 — PR #82 merged as `cd7b69b` (+209/−24, 2 files: eyekart-design-system.css + eyekart-theme.js). Builds on the existing reveal system (no second system): reveals now run in both themes (was dark-mode sections only); sections + outermost `[data-sku]` cards (12px rise, 60ms stagger capped at 240ms, images settle from 1.03 scale) + opt-in `[data-ek-reveal="fade"\|"img"]` hooks (`data-ek-no-reveal` opts out; header/nav always excluded); theme cross-fade on body; hover lift via standalone `translate` (fine pointers + no-preference only); MutationObserver rescan + `EyeKartReveal.refresh()`; scroll sweep + 2500ms failsafe. Fixes the baseline defect where a fast scroll left sections permanently invisible (home dark 768px 8/13 → 17/17; 1440px 6/13 → 17/17). No tilt/rotate/wobble/cursor-following; motion-3d stays disabled per Oram. Coordinator independently re-verified on a clean worktree: Playwright mot1-verify.js --after **200/200** (home/catalog/product/spatial × 360/390/768/1440 × dark/light + reduced-motion + no-JS; 0px overflow; CLS <0.1; every main-content control hittable after reveals) — the worker's 3 spatial/dark flakes (192/195 + 21/21 re-probe) did not reproduce on a clean run with no sibling Chromium load; jsdom MOT-1 38/38, F02 2428/0, A03r 105/0. All CSS vars referenced are defined. No 3D-engine, catalog/VTO, navbar, price, copy, phone, address, demo-content or backend changes. Real-phone 360px check still owed. | No card tilting, page wobbling, jiggling, unstable layouts; reduced-motion respected; no layout shift; no blocked interactions; essential content visible without JS/animation. |
| GAL-1 | Product galleries, catalog, lens selection, virtual try-on (§11–13) | P1 | Muse | VERIFIED 2026-12-06 — F02a (PR #78 merged as `9c274c3`: VTO toolbar rows wrap; overflow probe 32/32, 0px at 360/390/768/1440) + price consistency + VTO starting state (PR #79 merged as `4a9b1bc`, +138/−19, 5 files: variant price reaches all four price surfaces, cart total and configurator total; VTO second tap while STARTING ignored, "Camera: starting…" status, Start disabled while pending; frozen EK-902 labels never overwritten). Coordinator independently re-verified both PRs on clean worktrees: gal1 jsdom 39/0; F02 2428/0, F04 119/0, A03r 105/0, QA6 168/0, QA7 69/0; Playwright functional 21/21; fake-camera ACTIVE→IDLE clean. No prices changed (all variants base-priced on live data); no backend endpoints invented; backend priceDelta-into-cart remains INT-1 follow-up (live backend, PR #40). Real-phone 360px check still owed. | Galleries + zoom, variant/stock truth, lens workflows with price consistency, VTO camera-gated + stable + honest failure states; F02a overflow fixed as part of VTO work. |
| INT-1 | Storefront integration with authoritative backend data (§15, via adapter/CONTRACTS.md) | P1 | Muse | TODO (blocked on §D) | No invented endpoints; mock-verified consumers only until live backend verified; pw-lib.js apiProbe tolerance REMOVED after PR #40 lands. |
| PERF-1 | Rendering, asset loading, responsiveness (320/360/390/768/1024/1440), accessibility WCAG 2.2 AA (§21–22) | P1 | Muse | PARTIAL — PERF-1A VERIFIED 2026-12-06 (PR #97 merged as `0f58f4f`, +32/−2, eyekart-section-3d.js + eyekart-feature-shelf.js): renderStage/renderCard now push a size to the shared renderer only when w/h/DPR differ from the size last applied to that renderer (gate vs the renderer's size, not per-stage — one renderer draws many differently-sized stages). Direct setSize calls, home 15s window: 84→4 @360, 65→6 @1440. Honest note: renderStage share of main-thread time barely moved (65.7%→63.9% @1440, 70.9%→72.4% @360) — the render itself dominates; the fix removes redundant calls, it does not make the render cheaper. LCP/CLS/INP lab numbers were VM noise with no consistent direction. Suites on branch: visibility 140/0, ghosting 29/0, F02 2428/0, A03r 105/0; CI verify pass on PR head + merge commit. PERF-1B (account CLS + checkout scroll-region a11y) in progress. Baseline (perf1-baseline.json, main a8b76f6): LCP passes everywhere (throttled home 360 = 2033ms, closest margin); account CLS FAILS 0.137 @360 / 0.127 @1440 (font-swap proven by fonts-blocked A/B); INP proxy 40–168ms pass; overflow 0px on 27 views; axe 0 critical / 167 serious (known M-PESA-green + light tokens, §E calls) + 1 new scrollable-region-focusable (PERF-1B target). **PERF-1B VERIFIED 2026-12-06 (PR #99 merged as `5d1cedc`, +21/−6, account page + desktop checkout page):** minimal CLS reservations on the account page following the QA11/QA12 pattern — fallback layout forced to match the served (webfont) layout from first paint (last-crumb `flex-basis:100%` below 390px; stats 1-per-row at 376–420px; served-height `min-height` reservations per width band for the meta row, stats row and demo note; actions column `min-width:538px` at lg). Served render verified unchanged (every served height matches the pre-fix measurement). Account CLS: **0.137→0.013 @360, 0.127→0.039 @1440** (target ≤0.05 met; cross-checked by served-vs-fallback probe: 0.0088 @360, 0.0379 @1440). Checkout scroll region now `tabindex="0" role="region" aria-label="Prescription dossier table"` — the `scrollable-region-focusable` axe finding is gone (checkout-desktop @360 serious 13→12, all remaining colour-contrast). Suites on branch: F05 160/0, F02 2428/0, A03r 105/0; overflow 0px. CI verify pass. KNOWN RESIDUAL (not this PR's target): account CLS still fails at 768 (0.29), 1024 (0.096), 1200 (0.09), 560 (0.10) — each needs its own measured band; the 1024 header wrap is a shared-component issue, not account-only. | LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 (lab, documented conditions); 0px overflow at all widths; axe critical/serious 0 (moderate via J02). |
| DARKSTAGE | Dark 3D stage in light theme — remove the shadow blob (Oram 2026-12-06, screenshots) | P1 | Muse | MERGED — PR #102 merged as `5ee4d45` (2026-12-06, 21:24 IST, after Oram's visual approval). Checkpoint tag `pre-dark-stage` on eb6ca4c (pushed). Change (design-system.css only, +30/−21): light-theme 3D stages are now one flat dark panel `#0b1220` (`--ek-dark-section`, the Saltmere dark stage colour) with `background-image: none` — the RC1 mid-tone radial disc + HERO-1 deeper warm core are both gone in light theme. Same selectors cover hero, Atelier Shelf cards, Find-your-shape + Material-stories tiles. Dark theme untouched. No behaviour/copy/price/backend change. Product viewer `#viewerStage` deliberately unchanged (flat ivory, no disc). Coordinator independently verified: diff read (1 file, light-only); CI verify pass on PR head; suites on branch visibility 140/0, ghosting 29/0, F02 2428/0, A03r 105/0, F01 46/0, overflow 0px at 360/390/768/1440; all 13 SKUs visible in both themes (worst case rimless EK-007: light local ink 4.86%, dark 3.63% — rimless by design, canvas ink 8.5%+; darkest frame EK-902: light 8.12%, dark 7.53%); previews eyeballed by coordinator (hero/shelf/material-stories light 1440 + 360, dark 1440) — no blob, frames clear, turn arrows + hearts intact. Visibility harness §D assertion updated to the new design (floors unchanged). RE-VERIFIED ON MERGED MAIN `5ee4d45` (2026-12-06, 21:35 IST): CI success on the merge commit (run 47669796647, 19s). Visibility 139/1 — NOT 140/0: single failure is dark hero EK-902 Kibera local ink 4.19% vs the 5% floor, confirmed on re-run (4.21% then 4.19% — stable, not flake). Baseline check on pre-merge `d38c141` gives visibility 135/5 and shows the SAME dark-hero failure (4.19%), so it pre-exists and is NOT a #102 regression; #102 actually fixed the baseline's light-hero ink failure (3.70% → pass) and all three light-stage flat-dark assertions now pass. No floor lowered, no suite file edited. Ghosting 29/0. Live 21:31 IST (~7 min after merge): home 200, `/api/health` 200 (uptime 395s — fresh deploy), robots.txt / sitemap.xml / sw.js all 200; served home byte-identical to merged main (SHA256 f2820119…) and served design-system.css byte-identical (SHA256 41032153…, `#0b1220` ×12) — the dark stage is live. Honest limit: VM Chromium cannot browse the live origin, so no live-browser eyeball of the dark stage; Oram's real-phone check still owed. OBSERVATION (non-blocker): in the 360 hero preview the right turn arrow looks half-cut at the stage edge — the PR touches only stage background CSS so arrow geometry cannot have changed here; likely a capture crop or pre-existing; worth one look on the live preview. Previews: `~/workspace/eyekart-tests/darkstage-preview/` (hero/shelf/material-stories/find-your-shape light 1440+360, dark 1440, 4 single-card shelf shots, sku13/ with per-SKU numbers). | Light-theme stages dark with no shadow blob; all 13 SKUs clearly visible in both themes; no function change; Oram approved the look before merge. MERGED 2026-12-06 as `5ee4d45`. |
| QA-LAUNCH | Pre-launch QA + functional fixes (Oram 2026-12-06 20:57 IST) | P0 | Muse | QA JOURNEY DONE 2026-12-06 — verdict NO-GO for connecting spexlens.com. Live build confirmed as deployed 5ee4d45; fresh signed-out session, mobile 360 then desktop 1440, local byte-identical tree (VM cannot browse live origin). 7 launch blockers B1–B7: (B1) live catalog API empty (GET /api/products count:0, /api/ready ready:false, storage unconfigured); (B2) EK-902 three prices 11,500/14,800/18,500; (B3) no cart edit (no qty/remove); (B4) home shape/material tiles dead; (B5) no search on mobile; (B6) checkout cannot complete (quote fails); (B7) hardcoded EK-902/KSh 18,500 demo order on empty bag. Fixes MERGED 2026-12-06 on Oram's approval: PR #105 B5 mobile search merged as 86d70c0 (+12/−0, probe 18/18, CI green); PR #106 B2 price truth merged as f22e1ef (+101/−38, probe 29/0, CI green); PR #107 B4 tiles merged as 36d00ff (+46/−3, 14/14 tiles fixed, CI green); PR #108 B3+B7 editable bag + honest empty state merged as 0441f42 (+230/−23, journey 32/32, CI green). B6 DECIDED 2026-12-07 (Oram, 00:19 IST) — SIGN-IN REQUIRED to check out; backend stays login-gated, no auth change. PR #110 merged as ac15b5b (+210/−0, eyekart-backend.js + both checkout panels): guest gate on GET /api/me truth, panel sign-in via real POST /api/auth/login (register via /api/auth/register), bag intact, 401 re-closes the gate, 400 INVALID_CHECKOUT_ITEMS gets its own honest message; journey 63/0 at 360+1440 (mock-backed, coordinator re-ran it), F02 2441/0, A03r 105/0, ghosting 29/0, visibility 139/1 (known pre-existing dark-hero ink 4.198%), overflow 0px; CI green. End-to-end checkout STILL blocked on B1. B1 still BLOCKED, no PR: no safe demo-seed path (only db:seed with public-password dev users); Oram said 'decide later' (2026-12-07 00:26 IST) — do not start seed work. A catalog-only seed run by whoever holds DATABASE_URL is still needed, plus storage config for /api/ready. Catalog admin tool built 2026-12-07 (Oram, 01:13 IST): standalone admin/catalog.html + assets/js/catalog-admin.js (PR #112 merged as 77cb3d4, +1188/−0) — localStorage-only staging tool (list/search/filters, add/edit/deactivate, validation, import/export in seed.js shape, 13 shop SKUs preloaded, EK-902 KSh 18,500); Replit (needs paid subscription) and Lovable (out of credits mid-build) both failed first. The admin page does NOT load data into the live DB — B1 still needs the owner-approved database step. Serve fix PR #114 merged as fc01b0d (9 lines in server/src/app.js, /admin/ static route) — the page now loads live. B2 leftovers PR #116 merged as 682d40a (2026-12-07, +47/−31, 10 files): every remaining stale EK-902 price surface (VTO studio + split-screen cards, account orders, order confirmation, lens configurator, comparison matrix, eyekart-store.js fallback, lens-configurator-engine.js finder) now reads catalog KSh 18,500; matrix VIP 14,800 KEPT as the correct 20% derivation (18,500 × 0.8, Save 3,700); Mara Round panels 18,500; quick-view EK-804 member price 11,040 (20% off 13,800); probe 54/0 re-run by the coordinator, ghosting 29/0, visibility 139/1 (known pre-existing dark-hero ink 4.188%); CI green. Untested: real phone 390px, live POST /api/checkout/quote (probe approval timed out), film focus-trap, throttled timing, off-path flows. Evidence: ~/workspace/eyekart-tests/qa-launch/. | First-time visitor completes the shopping flow without guessing, getting stuck, or seeing a fake success; GO/NO-GO for spexlens.com. |
| LEDGER | This ledger kept current after each slice/PR | P1 | Muse | ACTIVE | Updated on every merge; backend deps in §D updated from relay mail. |

## D. Backend dependencies for ChatGPT Gojo / Codex

Storefront does NOT build these; it records them here and in relay mail.
Do not fake them on the storefront side.

| ID | Item | Pri | Status / notes |
|---|---|---|---|
| INT-ROOT | Fastify root static mount: robots.txt, sitemap.xml, sw.js (+ manifest) 404 live. `server/src/app.js` serves only /assets/, /Stitch/, /Stitch/assets/ + root `/`. Needs a root static mount or sendFile routes. | P1 | TODO (Codex). Storefront files exist and are verified locally. **PR #61 in flight (ChatGPT, `fix/gojo-root-public-routes`, `9858f56`, +16/0, app.js only): explicit routes for the three files, no broad mount. Reviewed + inject-tested 2026-12-06 by coordinator: 29/30 checks pass (GET/HEAD all three with correct MIME, byte-identical bodies, 304 revalidation, 11 traversal/arbitrary-file probes all 404, existing routes intact); ONE nit: sw.js ships `Cache-Control: public, max-age=0`, not the `no-cache` the code sets (@fastify/send overwrites it — functionally equivalent for SW revalidation, but the header call is dead code). Also: repo `robots.txt` file (Allow:/) now contradicts the served `Disallow: /` policy — align the file in a follow-up. Merge decision with parent; do NOT merge #40 blindly (see INT-PR40). Successor coordinator independently re-verified 2026-12-06: Fastify inject **41/41** on branch `fix/gojo-root-public-routes` (`9858f56`) — GET+HEAD all three routes 200 with correct MIME, sitemap/sw.js bodies SHA-256-identical to repo files, ETag 304 revalidation for both, 21 traversal/arbitrary-file probes all 404 (query-string variants serve only the fixed file, hash-confirmed), existing routes intact (/, /api/health, favicon, /assets); clean merge-tree onto current main `1442912`; CI `verify` passed. Nits stand: sw.js `Cache-Control: public, max-age=0` (code's `no-cache` overwritten by @fastify/send — functionally equivalent, 304 verified); repo `robots.txt` file (`Allow: /`) contradicts the served `Disallow: /` policy — align in a follow-up or let #40's mode-aware version supersede. **MERGED 2026-12-06 as `b7e1380` (marked ready first — GitHub blocks merging drafts; parent verified diff +16/0, merge-tree clean, CI verify pass) and LIVE VERIFIED 2026-12-06 (robots.txt / sitemap.xml / sw.js all 200 with correct MIME; /api/health 200).** Nits remain open: sw.js `Cache-Control: public, max-age=0` (dead header) and repo `robots.txt` file (`Allow: /`) vs served `Disallow: /` — align the file in a follow-up or let #40's mode-aware version supersede. #40 rebase will conflict on app.js — Codex must retain #40's production-origin behaviour. |
| INT-PR40 | Reconcile `enterprise/integration` (DRAFT PR #40, tip 3bb2b47) against current main (b7e1380) — main is NOT its ancestor. Land + deploy so QA6/QA7/QA9 live verification can run. | P0 | TODO (Codex). After landing: remove pw-lib.js apiProbe tolerance; re-run QA6/QA7/QA9 suites live. |
| INT-CORS | CONTRACTS.md has NO MediaPipe/CORS section. Needs: model files stay same-origin; CORS rules for any future cross-origin composite image; CORS_ORIGIN :3000-only default; MIME/cache guarantees. See `docs/enterprise/QA9-MEDIAPIPE-CORS.md` §2 (F1–F10). | P1 | TODO (Codex). |
| INT-SEED | **Seed the demo catalog BEFORE /api/ready can return ready:true.** Live `/api/products` returns `count:0` (empty DB). The storefront adapter gates on ready, but once ready flips true with an empty DB, product pages will show not-found for all 13 SKUs (see Phase 0 note). Also: do NOT run `db:seed` on production (creates public-password dev users) — use a safe demo seed. | P0 | TODO (Codex). Blocking live catalog integration. |
| INT-DARAJA | Daraja M-PESA sandbox validation (callback test). Codex did NOT validate Daraja. Do NOT set MPESA_WEBHOOK_SECRET (would 401 real callbacks). | P1 | TODO (Codex). Sandbox shortcode 174379, test phone 254708374149. |
| INT-W104 | QA register W1-04: router target for unknown routes still returns HTTP 200 (direct branded 404 passes). | P2 | TODO (Codex — router/server). |
| INT-QA07 | QA register QA-07: purchase CTA still displayed stale 11,500 KES on integration checkpoint I (API/cart agreed at 37,654.25 KES). Storefront must not silently resolve price conflicts — needs a backend/storefront price-truth decision. | P2 | TODO (Codex + Muse). EK-902 18,500 vs 14,800 conflict is Oram's call; do not change prices. |
| INT-AUTH | QA register QA-09 / QA-06: signed-out booking must require auth + server confirmation; prescription upload review must not claim review before server persistence. | P1 | TODO (Codex). Storefront guards exist (QA1/QA2); server enforcement is Codex's. |
| INT-ADMIN | Admin dashboard + catalog/inventory/commerce/clinical admin APIs (CONTRACTS.md admin section) — Codex lane, Phases 3–4. | P1 | TODO (Codex). |
| INT-PERF | QA register QA-17: Lighthouse mobile LCP 3.16s / score 50 on integration checkpoint I; VTO transfer figures run-dependent (18.1 MB vs 2.65 MB). Re-measure on the integrated candidate. | P2 | TODO (Codex + Muse). |

## E. Owner decisions / external prerequisites (need Oram)

- Junction Mall wording (map "Ngong Road, 1st Level" vs clinic list "1st Floor Arcade") — asked 2026-11-30, unanswered.
- Phone +254 700 393 527: businessAuthority marks all numbers unconfirmed test placeholders, yet Oram decided 2026-11-30 to leave it; QA-16/W1-06 still flag it. Confirm as the real concierge number or replace.
- Returns/refund copy (F05a) — none exists; cannot write a returns page honestly without it.
- "Search 120+" placeholder copy (catalog has 13 SKUs) + Teens pill (F02b).
- P2-03 copy decision — DECIDED 2026-12-06 (Oram): keep '120+ designer frames' for now; no copy change; DBT-1 closed.
- Hero growth vs CTA fold (HERO-1) — DECIDED 2026-12-06 (Oram, 19:23 IST): keep the big hero; left-column CTAs below the fold at 1440×900 accepted; no hero change.
- Per-SKU reviews/clinical copy for related-SKU pages (F04c).
- Real-phone 390px/360px check of the merged site (decisive mobile proof; emulation alone never closes a mobile claim).
- Hero/film GLB deferral (FILM) — deferring changes the visible hero experience.
- "Nairobi Low-Bridge Fit" fit data (F03a) — needs uncle's per-frame fit data.
- Neon password rotation (password appeared in 2026-11-30 screenshots — never repeat it), then update Render DATABASE_URL; second copy of `eyekart_backup.dump`; delete Render IP allowlist rule.
- Domain name + new EyeKart Gmail address (address only) when ready; real business facts, real DB data, real legal pages, monitored contact.
- Daraja sandbox callback test + Baseline Kit device check (test page on Android + iPhone, return JSONs); PD measurement, VTO capture on real devices.
- 3D frames solid/true-to-shape decision (EK-902 GLB rim is a soft oval, not hexagonal — H04).
- M-PESA green brand-colour call (NAV-STRIP follow-up): `text-mpesa-green` measures 2.43–3.01:1 on light backgrounds, including the white-on-green "Save order" button at 3.01:1. Darkening it changes a brand colour — Oram/design call.
- WKF-1 duplicate refs: each pay-pending / claim-save click still mints a NEW order/draft ref (only the visible stacking was fixed in PR #88) — disable-after-save vs idempotency call.
- FRM-1 dark-metal finishes: Matte Obsidian Black now renders as bright reflective metal rather than flat black under the studio env — physically plausible and clearly readable as metal, but it doesn't read "black". Lighting-grade follow-up only if Oram wants it darker (not a defect).

## Change log

- 2026-12-06 — Created (Phase 0 reconciliation). Baseline verified: main
  45f616b, CI green, live checks, visibility suite 140/0 re-run. AUD-1 and
  NAV-1 started. INT-SEED ordering warning recorded (live /api/products
  count:0, /api/ready 503).
- 2026-12-06 — NAV-1 VERIFIED and merged (PR #63, `271d72a`): hide-on-scroll
  header + mobile drawer; nav-verify 370/0, F02 2427/0, A03r 105/0. PR #61
  (INT-ROOT fix, ChatGPT) reviewed + inject-tested 29/30 — Cache-Control nit
  + robots.txt file discrepancy recorded; merge decision pending with parent.
  Main HEAD now `271d72a`.
- 2026-12-06 — AUD-1 VERIFIED (audit complete, 9 live-only defects: 1 P0, 1 P1,
  6 P2, 1 P3; register in `~/workspace/eyekart-tests/audit-2026-12-06/`).
  DBT-1 ACTIVE: P0 + P1 fix agents spawned. NAV-FAB overlap NOT reproduced
  in the audit pass — now transient/unconfirmed. Main HEAD `f97a241`.
- 2026-12-06 — AUD-1-P0-01 VERIFIED and merged (PR #66, `add971e`): mobile
  checkout dossier renders the actual bag; Playwright verify re-run +
  jsdom 635/0 (QA1 66, QA6 168, F07a 118, QA12 283). P1 fix agent still
  running. Main HEAD `add971e`.
- 2026-12-06 — AUD-1-P1-02 VERIFIED and merged (PR #67, `512183d`):
  filter pills navigate to the catalog with the filter when no catalog
  bridge exists; Playwright probe re-run (10/10 pills, correct filters +
  card counts) + jsdom F02 2427/0, A03r 105/0. Spatial page has 5 pills,
  not 4 (register corrected). DBT-1 continues with the P2/P3 queue.
  Main HEAD `512183d`.
- 2026-12-06 — Live re-verification: pill fix (PR #67, `512183d`) is LIVE —
  served `eyekart-actions.js` byte-identical to main (SHA-256) and contains
  the `typeof bridge[method] === 'function'` guard. robots/sitemap/sw.js
  still 404 live, pending PR #61.
- 2026-12-06 — PR #61 independently re-verified 41/41 (Fastify inject on
  branch `fix/gojo-root-public-routes`, `9858f56`: GET+HEAD 200, correct
  MIME, SHA-256-identical bodies, 304 revalidation, 21 no-leak probes,
  existing routes intact; clean merge-tree onto current main; CI passed).
  Nits: sw.js `Cache-Control: public, max-age=0` dead header; repo
  `robots.txt` file contradicts served `Disallow: /` policy. Merge
  decision pending with parent (recorded in §D INT-ROOT).
- 2026-12-06 — DBT-1 P2/P3 queue COMPLETE: P2-01 (PR #70, `b070358`),
  P2-06 (PR #71, `b8190af`), P3-01 (PR #72, `a09fc76`), P2-04 (PR #73,
  `5c470e0`), P2-02 (PR #75, `5fd74b1`), P2-05 (PR #74, `1442912`) — all
  VERIFIED + merged; successor coordinator independently re-ran every
  Playwright probe (18/18, 20/20, 28/28, 21/21, 18/18, 20/20) and jsdom
  suites (QA1 66/0, QA6 168/0, F02 2428/0, A03r 105/0) on clean worktrees,
  identical on PR branch and main. P2-03 FLAGGED for Oram (copy decision,
  not implemented). Route-action matrix refreshed 1588 → **1597**
  (insurance 42→50, mobile-checkout 14→15; A03r 105/0 on final main).
  F02 count is now 2428/0 on main. Main HEAD `1442912`, CI green.
- 2026-12-06 — P2-03 DECIDED by Oram (16:00 IST): keep '120+ designer
  frames' copy for now (13 real SKUs); no copy change; DBT-1 CLOSED.
  PR #61 (INT-ROOT) merged as `b7e1380` and LIVE VERIFIED 2026-12-06
  (robots.txt / sitemap.xml / sw.js all 200, correct MIME; /api/health
  200). Main HEAD `b7e1380`, CI green. Open PRs now only #39/#40/#41
  (drafts, Codex lane).
- 2026-12-06 — GAL-1 VERIFIED: F02a fixed (PR #78, `9c274c3`, VTO
  toolbar rows wrap — coordinator re-verified BEFORE 10px/25px at 360
  on main, AFTER 0px at 360/390/768/1440, overflow probe 32/32; F02
  tolerance removed from `pw-enterprise-f02.js`) and price
  consistency + VTO starting state (PR #79, `4a9b1bc`, variant price
  reaches all four surfaces, cart and configurator; VTO double-tap =
  1 stream; frozen EK-902 labels untouched). Coordinator re-verified
  on clean worktrees: gal1 jsdom 39/0; F02 2428/0, F04 119/0, A03r
  105/0, QA6 168/0, QA7 69/0; Playwright functional 21/21;
  fake-camera ACTIVE→IDLE. QA7a + F02a closed. Main HEAD `4a9b1bc`,
  CI green.
- 2026-12-06 — FRM-1 VERIFIED and merged (PR #80, `c72f566`): materials/
  lighting/framing/depth; visibility 140/0, F02 2428/0, F04 119/0;
  ghosting 26/3 vs main 27/2 (delta = 2 scope guards, expected; ink=0
  final-frame check fails identically on main, pre-existing harness
  issue); LINE-THROUGH closed; H04 documented
  (`docs/enterprise/FRM-1-MODEL-ACCURACY.md`). MOT-1 VERIFIED and
  merged (PR #82, `cd7b69b`): scroll reveals in both themes, card
  stagger, failsafe; Playwright mot1-verify.js 200/200, jsdom MOT-1
  38/38. DBG-1/WKF-1 VERIFIED and merged (PRs #83–#89, `30722d2`,
  `47160be`, `f4dfcd4`, `10378a2`, `ce6e6d6`, `01f16de`, `43508aa`):
  NAV-TOUCH, QA6b, NAV-STRIP, NAV-FAB, F05b, WKF-1, DBG-1; Playwright
  probe pw-dbg1-probe.js 15/15; jsdom DBG-1 236/0, F02 2428/0, A03r
  105/0, F05 160/0, F03 397/0, F04 119/0, QA1 66/0, QA6 168/0, F07a
  118/0, QA12 283/0 (QA6 flaky 166/2 once, 168/0 on re-run). F01 is
  42/3 on main and on the stack (identical) — whitelist maintenance
  owed. HERO-1 unblocked (FRM-1 merged), next in queue. Main HEAD
  `43508aa`, CI green.
- 2026-12-06 — J02 + F04a VERIFIED and merged (PR #92, `1e43723`): a11y sweep — dark moderate 105→10, light serious 385→369; F04a already passing, no change. Remaining light contrast is M-PESA green (283, Oram call) + light tokens (86, design call); editorial 404 (10 moderates) has no code.html. HERO-1 still running. Main HEAD `1e43723`, CI green.
- 2026-12-06 — HERO-1 IN REVIEW (PR `enterprise/storefront-hero-1`,
  unmerged): hero 360° stage rebuilt as a full-width stage (fit 0.9),
  shelf h-56 + framing 1.02, designed static fallback + hint hiding,
  mobile product-first, spotlight cores (light deeper warm core on
  shelf+tiles, dark warm-white lightbox core on the hero). Visibility
  investigation: main reads 132/8 in this VM (all light local-ink);
  HERO-1 fixes all 7 + the 3 hero dilutions it introduced, full suite
  **140/0** on the branch (dark hero local 5.101% vs 5.0% floor was the
  thinnest margin — the coordinator's re-run flipped it to 4.98%,
  fixed by lightbox core alpha 0.88→0.92, re-run 140/0). DSF 1→2 on main
  flips 3 of the 8 light failures — the metric is partly
  renderer-dependent. No visibility-suite file or floor touched (the
  HERO-1 suite's spotlight guard tracks the new 0.92 alpha). Doc:
  `docs/enterprise/HERO-1.md`.
+- 2026-12-06 — HERO-1 VERIFIED and merged (PR #94, `793b4ad7`):
+  coordinator re-verified everything above on the PR worktree
+  (visibility 140/0, HERO-1 39/0, ghosting 29/0, F02 2428/0,
+  F04 119/0, A03r 105/0); CI green on PR head + merge commit;
+  branch deleted. Main HEAD `793b4ad7`, CI green.
- 2026-12-06 — HERO-1 hero-growth-vs-CTA-fold DECIDED by Oram (19:23 IST):
  keep the big hero; left-column CTAs below the fold at 1440×900 accepted;
  no hero change. Recorded in §C HERO-1 + §E.
- 2026-12-06 — PERF-1A VERIFIED and merged (PR #97, `0f58f4f`): shared
  WebGL renderer resized only when stage size changes; setSize calls
  84→4 @360, 65→6 @1440 (renderStage share barely moved — render itself
  dominates); visibility 140/0, ghosting 29/0, F02 2428/0, A03r 105/0;
  CI green. PERF-1B in progress (account CLS + checkout scroll-region
  a11y). Main HEAD `0f58f4f`, CI green.
- 2026-12-06 — PERF-1B VERIFIED and merged (PR #99, `5d1cedc`): account CLS
  reservations (QA11/QA12 pattern) + checkout scroll-region a11y;
  account CLS 0.137→0.013 @360, 0.127→0.039 @1440; scrollable-region-
  focusable finding gone; F05 160/0, F02 2428/0, A03r 105/0; CI green.
  Known residual: account CLS still fails at 768 (0.29), 1024 (0.096),
  1200 (0.09), 560 (0.10) — separate measured bands owed. Main HEAD
  `5d1cedc`, CI green (confirmed on the merge commit).
- 2026-12-06 — Harness maintenance done (test files only, no PR):
  ghosting 29/0 stable, F01 45/1→46/0 (whitelist 113→115, HERO-1 batch),
  visibility 140/0, F02/A03r were crashing on a deleted per-round
  worktree path — repointed at main, now 2428/0 + 105/0. Round-4 "F01
  46/0" was not reproducible from the saved harness. Main HEAD `eb6ca4c`,
  CI green.
- 2026-12-06 — PR #101 "Polish the optical opening and storefront
  navigation" merged as `8563146` (author ORAM15, 20:44 IST, +456/−591:
  opening-film rewrite, nav runtime, three-shared.js, premium.css,
  design-system.css +5, sw.js, new tests/qa/optical-opening.test.cjs).
  Merged outside this coordinator's queue — NOT independently verified
  by the coordinator; CI verify passed on the merge commit. Main HEAD
  `8563146`.
- 2026-12-06 — DARKSTAGE READY FOR REVIEW (PR #102 open, NOT merged):
  light-theme 3D stages flat dark #0b1220, shadow blob gone;
  checkpoint tag `pre-dark-stage` on eb6ca4c; visibility 140/0,
  ghosting 29/0, F02 2428/0, A03r 105/0, F01 46/0, overflow 0px;
  all 13 SKUs visible in both themes; previews in
  ~/workspace/eyekart-tests/darkstage-preview/. Awaiting Oram's visual
  approval. Main HEAD `8563146` (moved by #101 after the PR branched;
  #102 still merges cleanly — re-verify on the merged tree after
  approval).
- 2026-12-06 — DARKSTAGE MERGED (PR #102 as `5ee4d45`, 21:24 IST, after
  Oram's visual approval): light-theme 3D stages flat dark #0b1220 now
  live. Re-verified on merged main — CI success on the merge commit
  (run 47669796647); visibility 139/1 (single failure: dark hero EK-902
  local ink 4.19% vs 5% floor — pre-existing on the `d38c141` baseline
  at 4.19%, NOT a #102 regression; #102 fixed the baseline's light-hero
  ink failure); ghosting 29/0; live home 200 + `/api/health` 200
  (uptime 395s, fresh deploy), robots/sitemap/sw.js 200, served home +
  design-system.css byte-identical to merged main. Main HEAD `5ee4d45`.
- 2026-12-06 — PRE-LAUNCH QA DONE (Oram assignment 20:57 IST): verdict
  NO-GO for connecting spexlens.com. 7 blockers B1–B7 (empty live
  catalog; EK-902 price conflict; no cart edit; dead home tiles; no
  mobile search; checkout cannot complete; hardcoded demo order on
  empty bag). Fix PRs MERGED 2026-12-06 on Oram's approval: #105 B5
  (86d70c0), #106 B2 (f22e1ef), #107 B4 (36d00ff), #108 B3+B7 (0441f42)
  — all CI green. B1+B6 BLOCKED,
  no PR (no safe demo seed; guest checkout auth-gated — needs Oram's
  call on guest vs login-required checkout + a catalog-only seed run by
  whoever holds DATABASE_URL). Untested: real phone 390px, live POST
  /api/checkout/quote (probe approval timed out), film focus-trap,
  throttled timing, off-path flows. Main HEAD `e1d4cf3`.
- 2026-12-07 — B6 DECIDED (Oram, 00:19 IST): sign-in required to check
  out. PR #110 merged as `ac15b5b` (+210/−0, storefront-only): guest
  gate on the backend checkout panel (GET /api/me truth, real POST
  /api/auth/login + register, bag intact); journey 63/0 re-run by the
  coordinator, F02 2441/0, A03r 105/0, ghosting 29/0, visibility 139/1
  (known pre-existing dark-hero ink), overflow 0px; CI green on the
  merge commit. End-to-end checkout still blocked on B1 (empty
  catalog) — verdict stays NO-GO. B1: Oram said 'decide later'
  (00:26 IST); no seed work started. Main HEAD `ac15b5b`.
- 2026-12-07 — CATALOG ADMIN MERGED (PR #112 as `77cb3d4`, 01:22 IST,
  Oram's choice 01:13 IST after Replit + Lovable failed): standalone
  admin/catalog.html + assets/js/catalog-admin.js (+1188/−0, no shop or
  backend file touched). localStorage-only staging tool: product list
  with search + shape/material/gender/category filters, full add/edit/
  deactivate form, validation (unique SKU, positive price, non-negative
  stock, ≥1 variant), import/export in seed.js shape (27 product +
  6 variant columns, price_delta = variant − base), 13 shop SKUs
  preloaded from catalog-data.js (EK-902 KSh 18,500), banner "Live
  database: Not connected". Journey 56/0 re-run by the coordinator,
  export-shape 39/0, scoped suites 48/0, overflow 0px at 360/1440; CI
  green on the merge commit. Replit failed (needs paid subscription);
  Lovable project 6818bd13-0173-406f-bbfa-708035b4d207 left incomplete
  (out of credits, no entry point). The admin page does NOT load data
  into the live DB — B1 still needs the owner-approved database step,
  verdict stays NO-GO. Main HEAD `77cb3d4`.
- 2026-12-07 — CATALOG ADMIN SERVE FIX MERGED (PR #114 as `fc01b0d`,
  01:33 IST): the admin page 404'd live because Fastify only served
  static from assets/ and Stitch/ — no route for admin/. Fix: 9 added
  lines in server/src/app.js, one fastifyStatic registration for
  admin/ with prefix /admin/, mirroring the Stitch one; no existing
  route, auth, checkout or API code touched. Verified on the real
  Fastify app (buildApp harness, no live DB): /admin/catalog.html 200
  with banner, /assets/js/catalog-admin.js 200, home 200,
  /api/health 200, journey 56/0 re-run by the coordinator; CI green
  on the merge commit. CSP allows the Tailwind Play CDN (script-src +
  style-src). Live re-check owed after the Render deploy. Main HEAD
  `fc01b0d`.
- 2026-12-07 — B2 LEFTOVERS MERGED (PR #116 as `682d40a`, 07:41 IST):
  every remaining stale EK-902 price surface now reads catalog KSh
  18,500 — VTO studio + split-screen cards, account past/in-transit
  orders, order confirmation, lens configurator (Base Frame, bottom
  bar, Total Investment 26,700), comparison matrix, eyekart-store.js
  unknown-SKU fallback, lens-configurator-engine.js price finder
  (also fixed its pre-existing bottom-bar bug: finders matched the
  outer label spans and wiped them; now match the <strong> price
  elements only). Judgement calls: matrix VIP 14,800 KEPT (20% rebate,
  18,500 x 0.8, Save 3,700 — what the runtime computes); Mara Round
  panels 18,500 (same stale block, no other source); quick-view EK-804
  member price 11,040 (20% off 13,800). Probe 54/0 re-run by the
  coordinator, ghosting 29/0, visibility 139/1 (known pre-existing
  dark-hero ink 4.188%); CI green on the PR and the merge commit.
  Live re-check owed after the Render deploy. Main HEAD `682d40a`.
