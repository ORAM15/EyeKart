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

## Phase 0 baseline — verified 2026-12-06

- Main HEAD `45f616b` (PR #57 merge). Local main == origin/main. CI on main:
  latest 5 runs all success (newest #57 push, run 47546467249).
- All 17 Wave 2 + visibility PRs merged (#42–#60 + #57). Open PRs: only
  #39 (enterprise/core, DRAFT, CONFLICTING), #40 (enterprise/integration,
  DRAFT), #41 (enterprise/qa, DRAFT). No other open PRs.
- Live `https://eyekart-web.onrender.com` (Render Free + Neon Free):
  home 200, `/api/health` 200, favicon.ico 200, robots.txt / sitemap.xml /
  sw.js still 404 (Fastify root static mount missing — Codex lane, §D).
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
| QA6b | Fixed mode-indicator pill can cover bottom page content at scroll end | P3 | Muse | TODO. Cosmetic; same class as theme-FAB overlap. |
| QA7a | Variant priceDelta applied to sticky-bar price only, not lens CTA / buy button | P2 | Muse | TODO. Propagate after live integration. |
| QA7b | Catalog refresh always fetches full list; page search/category not wired to backend search/category params | P3 | Muse | TODO. |
| QA7c | Mock `category` = catalog-data.js string; real backend category_id values unconfirmed | P3 | Muse | TODO. Confirm against live catalog when PR #40 lands. |
| QA3a | Offline 360° viewer (OrbitControls + cinematic-3d not precached) | P3 | Muse | TODO. Needs product call: precache or honest offline message on Start. |
| QA3b | Offline product photos + fonts (lh3/CDN, SW is same-origin) | P2 | Muse | TODO. Localize or cache opaque responses; needs real photos from Oram. |
| F02a | VTO pages overflow at 360px (split-screen 10px, calibration 25px) | P2 | Muse | TODO. Toolbar rows must wrap. Remove F02 tolerance after fix. |
| F02b | Nav follow-ups: no skip link; header search desktop-only; touch mega-menus; "Search 120+" placeholder (Oram copy call); Teens pill (Oram call) | P3 | Muse | TODO. Placeholder/Teens need Oram's call. |
| F03a | "Nairobi Low-Bridge Fit" has no fit filter (no fit data in catalog) | P3 | Owner | BLOCKED on owner/uncle fit data. Do not invent. |
| F04a | Dark-mode secondary-button contrast (text-primary on bg-surface-container-high) elsewhere on product page / site-wide | P2 | Muse | TODO. J02 sweep. |
| F04c | Related-SKU pages show EK-902-specific reviews/clinical copy | P3 | Owner | TODO. Needs per-SKU content from owner; do not invent reviews. |
| F05a | Returns page: no returns/refund copy exists anywhere | P2 | Owner | BLOCKED on owner-approved returns copy. |
| F05b | Wishlist + legal tabs inject into header nav row instead of account tab bar | P3 | Muse | TODO. |
| J02 | Moderate axe rules (94: heading-order, region, landmarks, meta-viewport) + light-mode contrast (QA10a) | P2 | Muse | TODO. Follow-up to QA10. |
| H04 | 3D model accuracy: EK-902 GLB rim is a soft oval, not hexagonal; frames render thin wireframe-style | P2 | Muse | TODO. Model-accuracy + rendering gap (see FRM-1). |
| NAV-FAB | Theme-toggle FAB overlaps content at phone width (transient, by design) | P3 | Muse | TODO. Same class as QA6b. AUD-1 (2026-12-06) could NOT reproduce it at 360px (48×48 at (288,664), covers nothing at centre) — treat as transient/scroll-dependent, unconfirmed. |
| NAV-TOUCH | 3 small nav touch targets <44px | P3 | Muse | TODO. |
| NAV-STRIP | Booking strip contrast 4.15:1 | P3 | Muse | TODO. |
| LINE-THROUGH | `three-studio.js` _bindSkuData rewrites ALL span.line-through to active frame's compareAtPrice (inert only because default EK-902 compareAtPrice is null) | P2 | Muse | TODO. Scope the rewrite to the viewer. |
| FILM | Hero/film GLB deferral question (12 GLBs load on entry — product call) | P2 | Owner | TODO. Deferring changes the visible hero; Oram's call. |
| SPATIAL-ENG | Spatial booking engine kept for gatherBooking() defaults; clinic radios unbound on spatial | P3 | Muse | TODO. |

## C. New directive work (Phase 1–2, storefront lane)

| ID | Item (directive §) | Pri | Owner | Status | Acceptance criteria |
|---|---|---|---|---|---|
| AUD-1 | Complete customer-facing website audit — zero dead functionality (§6) | P0 | Muse | VERIFIED 2026-12-06 — audit complete. 23/23 pages loaded, 1,648 elements inventoried, 1,080 controls clicked live in Playwright, 48 flow checks. **9 new live-only defects** (static matrix saw 0): 1 P0, 1 P1, 6 P2, 1 P3. Register: `~/workspace/eyekart-tests/audit-2026-12-06/DEFECT-REGISTER.md` + `.json` (evidence screenshots + raw JSONs in same dir). Core journeys verified working (search, purchase → desktop checkout, demo checkout honesty, booking, account 8 tabs, VTO camera-off honesty, configurator, theme, 3D canvas). Audit ran against main `45f616b` (pre-NAV-1); findings unaffected by NAV-1 (different files). |
| NAV-1 | Permanently fix navbar scrolling / hiding / reappearance (§7) | P0 | Muse | VERIFIED 2026-12-06 — PR #63 merged as `271d72a` (branch enterprise/storefront-navbar, +557/0, 2 files: eyekart-runtime.js initNavbar + design-system.css). Root cause was absence, not a bug: the header was plain `fixed` with no scroll behaviour, and there was NO mobile nav at all. Fix: rAF-throttled hide-on-scroll (hides past 120px, reappears on scroll up/top/focus/drawer open, never sticks hidden); mobile drawer below 1024px built by cloning the live desktop nav (accordions, Escape/backdrop/close, focus restore + light trap, scroll lock). Evidence (independently re-run by coordinator against the PR worktree): Playwright `nav-verify.js` **370/0** (7 pages × 360/390/768/1440); jsdom F02 **2427/0**, A03r **105/0**; CI verify passed; merge CLEAN. Real-phone check still owed (emulation never closes a mobile claim). | Navbar responds on scroll down, reappears on scroll up, never permanently hidden, no flicker/jump, correct stacking, works desktop/tablet/mobile, keyboard + focus correct, mobile nav opens/closes reliably with Escape + scroll lock + focus restore. Verified in a real browser at 360/390/768/1440. |
| DBT-1 | Eliminate dead buttons, broken links, unwanted top-of-homepage navigation (from AUD-1 register) | P0 | Muse | ACTIVE 2026-12-06 — P0-01 + P1-02 VERIFIED + merged (see below); P2/P3 queued after. **AUD-1-P0-01 — VERIFIED 2026-12-06 (PR #66 merged as `add971e`, +129/−26, mpesa-service.js + mobile checkout page)**: `_syncMobileOrderSummary()` now renders the whole dossier from the bag (most-recent item, desktop format), falls back to the latest real order on the post-payment landing (real orderId as ref), and shows an honest empty state with pay buttons disabled when the bag is empty and no order exists (no phantom EK-902 order). Ref never invented; no prices changed. Coordinator independently re-ran the worker's Playwright verify (EK-804 → EK-804/KSh 13,800; EK-902 correct incl. variant; post-payment real ref; fresh-context empty state with no visible EK-902/18,500; desktop still correct; 0px overflow; 0 page errors) and jsdom QA1 66/0, QA6 168/0, F07a 118/0, QA12 283/0 (**635/0**). Note: my first QA1 re-run read 65/1 — my own harness error (sed pointed at the stale qa1 worktree); correctly repointed it is 66/0 on both the PR branch and main. The defect as found: mobile checkout showed hardcoded EK-902 order (KSh 18,500, ref EK-78420-NB) even when the bag held EK-804 — order block was static HTML; desktop checkout rendered the bag correctly. **AUD-1-P1-02 — VERIFIED 2026-12-06 (PR #67 merged as `512183d`, +14/−5, `eyekart-actions.js` only)**: the `'pill'` case now calls the bridge method only when that specific method exists (`typeof bridge[method] === 'function'`); otherwise it falls back to `catalogNav()` with the same filter in the URL (`?gender=` / `?material=` / `?cat=`), which the catalog runtime applies on load. Root cause confirmed by reproduction: on non-catalog pages `global.EyeKartCatalog` is the raw 13-SKU array, not the runtime bridge, so the old truthy check threw `TypeError` and the pill did nothing. Catalog-page pills still filter in place with their toast. Correction to the register: the spatial page has **5** pills, not 4 (same 5 as the homepage). Coordinator independently re-ran the worker's Playwright probe on the PR worktree: all 10 pills navigate to the catalog with the correct filter — men 11, women 10, titanium 6 (EK-804, EK-915, EK-505, EK-007, EK-714, EK-902), screen 1 (EK-204), sunglasses 2 (EK-915, EK-522) — identical from homepage and spatial; catalog in-place pills unchanged (Architectural → 3 round frames + toast; Unisex (8) → 8 + toast); 0 page errors excluding known /api probe 404s; 0px overflow at 360/390/768/1440 on all three pages. jsdom repointed to the PR worktree: F02 2427/0, A03r 105/0. No prices, copy, phone, address, or demo content changed. Live re-verification of the pills awaits the Render deploy of `512183d`. **P2s**: P2-01 copyReceipt unhandled clipboard rejection + false success toast; P2-02 desktop checkout M-PESA number readonly demo value (mobile field editable — inconsistent); P2-03 "120+ designer frames" ×15 across 10 pages vs 13-SKU catalog (copy decision — Oram call, same family as F02b placeholder); P2-04 modal pages trap navigation, Escape does not dismiss; P2-05 mobile-checkout back controls `history.back()` with no fallback (direct landing → about:blank); P2-06 "Switch Underwriter" uses native `window.prompt()`. **P3**: P3-01 "Export Clinical PDF" is `window.print()`. Acceptance: every AUD-1 defect fixed or honestly gated with a stated reason; A03r-style crawl 0 issues; back/forward + deep links pass. |
| DBG-1 | Remove customer-visible debug / development-only components | P1 | Muse | TODO (blocked on AUD-1) | No debug panels, test controls, lorem ipsum, "coming soon" as available, or developer-only UI visible to customers. |
| WKF-1 | Complete missing customer-facing workflows + interface states (from AUD-1) | P1 | Muse | TODO (blocked on AUD-1) | Every workflow has loading/validation/success/empty/failure states; no fake success without processing. |
| HERO-1 | Homepage hero + large eyewear presentation (§9) | P1 | Muse | TODO | Hero + large presentation premium, frames distinguishable from background at every angle; 360° rotation smooth; ghosting suite still 29/0; static fallback when WebGL unsupported. |
| FRM-1 | Frame visibility, geometry, materials, contrast, lighting (§9) | P1 | Muse | TODO | Builds on VIS-57 (140/0 must hold); materials read as metal/acetate/transparent; no wireframe look; model-accuracy limits documented (H04). |
| MOT-1 | Refined scroll reveals, premium transitions, subtle 3D-inspired effects (§10) | P2 | Muse | TODO | No card tilting, page wobbling, jiggling, unstable layouts; reduced-motion respected; no layout shift; no blocked interactions; essential content visible without JS/animation. |
| GAL-1 | Product galleries, catalog, lens selection, virtual try-on (§11–13) | P1 | Muse | TODO | Galleries + zoom, variant/stock truth, lens workflows with price consistency, VTO camera-gated + stable + honest failure states; F02a overflow fixed as part of VTO work. |
| INT-1 | Storefront integration with authoritative backend data (§15, via adapter/CONTRACTS.md) | P1 | Muse | TODO (blocked on §D) | No invented endpoints; mock-verified consumers only until live backend verified; pw-lib.js apiProbe tolerance REMOVED after PR #40 lands. |
| PERF-1 | Rendering, asset loading, responsiveness (320/360/390/768/1024/1440), accessibility WCAG 2.2 AA (§21–22) | P1 | Muse | TODO | LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 (lab, documented conditions); 0px overflow at all widths; axe critical/serious 0 (moderate via J02). |
| LEDGER | This ledger kept current after each slice/PR | P1 | Muse | ACTIVE | Updated on every merge; backend deps in §D updated from relay mail. |

## D. Backend dependencies for ChatGPT Gojo / Codex

Storefront does NOT build these; it records them here and in relay mail.
Do not fake them on the storefront side.

| ID | Item | Pri | Status / notes |
|---|---|---|---|
| INT-ROOT | Fastify root static mount: robots.txt, sitemap.xml, sw.js (+ manifest) 404 live. `server/src/app.js` serves only /assets/, /Stitch/, /Stitch/assets/ + root `/`. Needs a root static mount or sendFile routes. | P1 | TODO (Codex). Storefront files exist and are verified locally. **PR #61 in flight (ChatGPT, `fix/gojo-root-public-routes`, `9858f56`, +16/0, app.js only): explicit routes for the three files, no broad mount. Reviewed + inject-tested 2026-12-06 by coordinator: 29/30 checks pass (GET/HEAD all three with correct MIME, byte-identical bodies, 304 revalidation, 11 traversal/arbitrary-file probes all 404, existing routes intact); ONE nit: sw.js ships `Cache-Control: public, max-age=0`, not the `no-cache` the code sets (@fastify/send overwrites it — functionally equivalent for SW revalidation, but the header call is dead code). Also: repo `robots.txt` file (Allow:/) now contradicts the served `Disallow: /` policy — align the file in a follow-up. Merge decision with parent; do NOT merge #40 blindly (see INT-PR40). |
| INT-PR40 | Reconcile `enterprise/integration` (DRAFT PR #40, tip 3bb2b47) against current main (45f616b) — main is NOT its ancestor. Land + deploy so QA6/QA7/QA9 live verification can run. | P0 | TODO (Codex). After landing: remove pw-lib.js apiProbe tolerance; re-run QA6/QA7/QA9 suites live. |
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
- Per-SKU reviews/clinical copy for related-SKU pages (F04c).
- Real-phone 390px/360px check of the merged site (decisive mobile proof; emulation alone never closes a mobile claim).
- Hero/film GLB deferral (FILM) — deferring changes the visible hero experience.
- "Nairobi Low-Bridge Fit" fit data (F03a) — needs uncle's per-frame fit data.
- Neon password rotation (password appeared in 2026-11-30 screenshots — never repeat it), then update Render DATABASE_URL; second copy of `eyekart_backup.dump`; delete Render IP allowlist rule.
- Domain name + new EyeKart Gmail address (address only) when ready; real business facts, real DB data, real legal pages, monitored contact.
- Daraja sandbox callback test + Baseline Kit device check (test page on Android + iPhone, return JSONs); PD measurement, VTO capture on real devices.
- 3D frames solid/true-to-shape decision (EK-902 GLB rim is a soft oval, not hexagonal — H04).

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
