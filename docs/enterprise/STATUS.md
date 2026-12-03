# EyeKart — Storefront Lane Status Board

Owner: Muse (storefront lane). Departments: A (frontend stabilization), F (customer
experience), H (premium VTO), J (performance, accessibility, SEO), F07 (PWA).
Backend, database, security, admin dashboard and integrations are Codex's lane —
this lane does not touch them.

## Baseline

- Base: origin/main `eddb1b2` (PR #38 merged 2026-12-03). PR #42 (F02) OPEN, awaiting review — not merged.
- Branch/worktree: `enterprise/storefront-wave2` at `~/workspace/projects/EyeKart-storefront-w2`; F03 stacked branch `enterprise/storefront-wave2-f03` at `~/workspace/projects/EyeKart-storefront-f03`; F04 stacked branch `enterprise/storefront-wave2-f04` at `~/workspace/projects/EyeKart-storefront-f04` (base 772b896, F03 PR #43 — OPEN, not merged); F05 stacked branch `enterprise/storefront-wave2-f05` at `~/workspace/projects/EyeKart-storefront-f05` (base 9043398, F04 PR #44 — OPEN, not merged); F06 stacked branch `enterprise/storefront-wave2-f06` at `~/workspace/projects/EyeKart-storefront-f06` (base 988e7ae, F05 PR #47 — OPEN, not merged); QA1 stacked branch `enterprise/storefront-wave2-qa1` at `~/workspace/projects/EyeKart-storefront-qa1` (base 545636d, F06 PR #48 — OPEN, not merged). QA2 stacked branch `enterprise/storefront-wave2-qa2` at `~/workspace/projects/EyeKart-storefront-qa2` (base c19c66c, QA1 PR #49 — OPEN, not merged).
- Standing authorization (Oram, 2026-12-03): continue the roadmap without asking per wave — complete each slice, test, commit, push, publish a reviewable PR, move to the next unblocked task. Merges still need explicit approval.
- QA queue: 13 independent-QA defects folded into `docs/enterprise/TASKS.md` (QA1–QA13); QA1 VERIFIED 2026-12-03 (takeover — see row below); QA5 done (W2S1/W2S2); QA6/QA7/QA9 PARTLY UNBLOCKED — Codex published contracts (origin/enterprise/core, DRAFT PR #39); LIVE verification awaits enterprise/integration (DRAFT PR #40).
- Live: https://eyekart-web.onrender.com (Render Free + Neon Free, Frankfurt).
- Business context: fully functional commercial DEMONSTRATION for the owner of an
  existing physical optical business in Kenya. Realistic demo data is authorized
  (products, prices, stock, offers, practitioner profiles, appointments, reviews,
  synthetic clinical records, simulated workflows). Identify as a demonstration;
  keep the presentation polished and commercially credible.
- Single source of truth for demo catalog data: `assets/js/catalog-data.js`
  (13 SKUs). Never hardcode conflicting prices/details on individual pages.
- Constraints: free tier only, no purchases, no domain changes, no merges without
  explicit owner authorization. No wholesale framework migration. Stable 2D core;
  no jiggling/wobbling/rotating cards or layouts on scroll. ThreeUI restrained.

## Already verified — do not redo

| Item | Evidence | State |
|---|---|---|
| A03 click audit — 77 broken clickables fixed (43 dead, 16 fake-feedback, 18 missing-page) | PR #33 `3f387a4`, PR #34 `71ded6b`; audit doc `docs/click-audit-2026-12-01.md`; jsdom 137/138 + 89/0 | VERIFIED |
| Responsive audit — 8 defects (GLB 404, toolbar, stats, buy bar, sub-header contrast, etc.), 0px overflow at 9 viewports | PR #36 `cab3016`; Playwright 108+108 page loads; jsdom 15/15 | VERIFIED |
| Real-phone fixes — film crop, hero card overlap, header wordmark collision (360 CSS px) | PR #37 `7809ab5`; film canvas captures; jsdom 17/17 | VERIFIED |
| Dark Saltmere theme site-wide, opening film, clinic contour map, live 3D shelf/sections | PRs #28–#32 | VERIFIED |
| Security PRs #13–#18 merged; live gates (Daraja callback, VTO/download, login) still open | `54932e9`–`5a84cc9` | REVIEW (Codex lane) |
| J03a SEO foundations — unique meta + OG/Twitter on all 23 pages, robots.txt, sitemap.xml (13 indexable pages), real 404 page wired into the router | jsdom 286/0; Playwright 4/4; curl 25/25; screenshots `enterprise-404-*.png` | VERIFIED |
| F07a PWA foundations — manifest + 3 icons + favicon.ico (now real, 798 B), service worker (public-only cache, versioned, offline banner, online-only checkout, logout purge) | jsdom 118/0; Playwright ALL PASS (offline homepage serves, banner shows, account NOT cached, 0 errors); screenshots `enterprise-pwa-*.png` | VERIFIED |
| F01 premium design system — one shared Tailwind config (57 colours) + central `eyekart-design-system.css` (tokens + 38 component classes moved verbatim); dark.css now remaps only | jsdom 45/0; Playwright before/after computed-style snapshot 0 differences (8 page/viewport combos); rule-set equivalence proven; all regression suites still pass | VERIFIED |
| A03r click-audit re-verification — all 77 PR #33/#34 items still fixed after Wave 1 + W2S1/S2; route crawl of 23 pages (1,613 clickables, 0 issues); matrix `docs/enterprise/route-action-matrix-2026-12-03.json`; Playwright 23 pages × 390/768/1440, 0 console errors, 0px overflow; back/forward + deep links pass; one-line catalog page-3 button added | jsdom `test-enterprise-a03r.js` 105/0; Playwright `pw-enterprise-a03r.js` 213/216 full run (3 fails = pre-existing ek902.glb duplicate-load abort, identical on main) + 18/0 product-page re-run; all regression suites still pass (89/0, 36/0, 15/15, 17/17, 286/0, 118/0, 45/0, 38/0) | VERIFIED |
| W2S1 spatial head clean-up — one valid head (DOCTYPE + charset/viewport/fonts/style/Tailwind moved out of the body, stray fence + duplicate title removed); Wave 1 SEO meta intact | jsdom 38/0; Playwright before/after 390/768/1440, 0px overflow, 0 errors; also fixed visible mojibake the missing charset caused | VERIFIED |
| W2S2 mobile checkout logo — dead lh3 brand logo replaced with local `/assets/images/eyekart-logo.svg` (h-6 + max-w cap so the wide wordmark fits the tight header); product photo untouched | jsdom 38/0; Playwright 390/768/1440, logo loads (300×64), 0px overflow, 0 errors; header overlap measured + mitigated | VERIFIED |
| F02 navigation — stock-true menus (dead categories removed, every submenu link filters for real), accessible mega-menus (aria-expanded, keyboard/focus open, Escape), breadcrumbs on 18 inner pages (visible below the fixed header), focus-visible outline; premium editorial elevation (header hairline, cobalt underline, panel accent + ruled headings, small-caps breadcrumbs); pre-existing hover-invisible trigger fixed; provisional mark-only logo (old asset kept as `eyekart-logo-legacy.svg`); mobile checkout subtitle now 1 line at 360/390, no overlap | jsdom `test-enterprise-f02.js` 2398/0; Playwright `pw-enterprise-f02.js` 326/0 (23 pages × 360/390/768/1440, 0 console errors, 0 failed local requests); all regression suites still pass (105/0, 38/0, 286/0, 118/0, 45/0, 89/0, 36/0, 15/15, 17/17); screenshots `enterprise-w2-f02-*` | VERIFIED |
| F03 catalog — stable 2D cards (photo/SKU/price/compare-at/swatches/stock from catalog-data.js, all 13), favorite/compare/try-on-only-when-eligible; filter drawer (mobile, Escape/backdrop/close + focus-in), chips + clear-all, URL sync + back/forward, real counts + pagination incl. page 3 + ?page= deep links, skeleton/error/empty states; QA11 stability + QA12 deferral on the catalog page (~811 KB of 3D/camera/CV scripts removed, VTO lazy-loads on demand); ruled-heading editorial elevation, no copy/price/phone/address changes | jsdom `test-enterprise-f03.js` 397/0; Playwright `pw-enterprise-f03.js` 75/0 (catalog × 360/390/768/1440, 0px overflow, 0 console errors); regressions vs this worktree — jsdom F02 2398/0, A03r 105/0, W2S1+2 38/0, J03a 286/0, F07a 118/0, F01 45/0, PR33 89/0, responsive-audit 15/0, real-phone 17/0 (test-responsive 35/1 = one stale assertion hardcoding old chassis counts 78/26/12/08 vs real 11/1/1/1); Playwright F02 326/0, A03r 216/0, J03a ALL PASS, F07a ALL PASS; screenshots `enterprise-w2-f03-*` | VERIFIED |
| F05 account/support — sign-in/recovery (demo session flag), sign-out control wired to the F07a purge (real actions-layer dispatch fix), addresses/appointments/FAQ/help-&-contact tabs, demo banner, footer Terms link, 6 design-system rules; CONFIRMED_DEMO displays as pending; QA6 seams documented (adapter gaps: no addresses/password-reset methods) | jsdom `test-enterprise-f05.js` 160/0; Playwright `pw-enterprise-f05.js` 90/0 (account + 7 ?tab= links × 360/390/768/1440, 0px overflow, 0 console errors, 0 failed local requests); all regression suites still pass (jsdom F04 119/0, F03 397/0, F02 2399/0, A03r 105/0, W2S1+2 38/0, J03a 286/0, F07a 118/0, F01 45/0, PR33 89/0, responsive 36/0, responsive-audit 16/0, real-phone 17/0; Playwright F02 326/0, A03r 216/0, F03 75/0, J03a ALL PASS, F07a ALL PASS); route-action matrix regenerated (account 48 → 50 clickables, total 1547 → 1549, 0 issues); screenshots `enterprise-w2-f05-*`. NOTE (2026-12-03, found during QA1 re-runs): Playwright `pw-enterprise-f05.js` now 89/1 — "footer: Privacy link opens the privacy tab" flaked intermittently across runs/servers (Terms once, Privacy once, both once) — a timing-flaky harness check (fixed sleep(800) + isVisible()), NOT a QA1 regression and NOT a deterministic site defect; coordinator fixed the harness (waitForVisible poll); two consecutive runs now 90/0; jsdom still 160/0. See TASKS.md F05 row. | VERIFIED |
| F06 appointment/Try-at-Home UX — booking flow carries clinic/service/practitioner/date/time into the saved request (status REQUESTED, not confirmed); homepage/spatial forms fixed too (time select read, frozen date default removed, clinic radio maps to its lead practitioner); Try-at-Home hidden across the whole surface (owner has not confirmed operations — header strip, footer, catalog banner, VTO studio, calibration, split-screens, product chip); no fake SMS/slot claims; clinic hours enforced (Sun 10:00–17:00 rule); date chips are the next 5 real days; real bug fixed: the homepage/spatial forms never submitted in a browser (click delegation swallowed the submit — 2-line guard); editorial elevation on the booking stages | jsdom `test-enterprise-f06.js` 184/0; Playwright `pw-enterprise-f06.js` 162/0 (booking + homepage × 360/390/768/1440, 0px overflow, 0 console errors, full booking journey + homepage-form journey, Sunday rule, back/forward); all regression suites re-run against the final state and still pass (jsdom F05 160/0, F04 119/0, F03 397/0, F02 2398/0, A03r 105/0, W2S1+2 38/0, J03a 286/0, F07a 118/0, F01 45/0, PR33 89/0, responsive 36/0, responsive-audit 16/0, real-phone 17/0; Playwright F02 326/0, A03r 216/0, F03 75/0, J03a ALL PASS, F07a ALL PASS); route-action matrix 1545 clickables, 0 issues; screenshots `enterprise-w2-f06-*` (8 files) | VERIFIED |
| QA1 offline checkout guard — all five visible payment controls refuse offline checkout through ONE shared guard (`requireOnlineForCheckout()` in `mpesa-service.js`, exposed as `window.EyeKartCheckoutGuard`); live path is the single `pay-pending` case in `eyekart-actions.js` (capture-phase delegation stops the service's own listeners); offline creates NO order/quote/id/localStorage order; online behaviour unchanged; QA6 adapter seam documented (adapter must call the guard first) | jsdom `test-enterprise-qa1.js` 66/0; Playwright `pw-enterprise-qa1.js` 200/0 (5 controls × 360/390/768/1440 offline + online); screenshots `enterprise-w2-qa1-*-offline.png` (8, toast visually confirmed); node --check 99 files 0 failures; all 14 jsdom + 8 Playwright regression suites re-run vs this worktree (F06 184/0 + 162/0, F05 160/0, F04 119/0 + 70/0, F03 397/0 + 75/0, F02 2398/0 + 326/0, A03r 105/0 + 216/0, J03a 286/0 + ALL PASS, F07a 118/0 + ALL PASS, F01 45/0, PR33 89/0, responsive 36/0, responsive-audit 16/0, real-phone 17/0); TAKEOVER: previous worker's uncommitted diff audited line-by-line and confirmed correct (one harness fix: tautological `|| true` check replaced with two real assertions) | VERIFIED |
| QA2 offline appointment reference — offline appointment submissions are REFUSED (not marked-unsaved drafts) at three layers: both actions-layer entry points (`booking-confirm` case + `booking-form` submit handler, before validation) and inside `EyeKartStore.bookAppointment()` itself (returns null offline — no ref minted, nothing persisted); `bookingConfirmation()` returns null offline when there is no saved appointment, so the fallback can never mint a ref offline; honest toast "You're offline — your eye-test request was not saved. Reconnect and submit again — no reference was issued."; online behaviour unchanged. Shared `isOnline()` helper in `eyekart-store.js` (`window.EyeKartIsOnline`) now serves both guards — QA1's checkout guard calls it with its message/semantics unchanged. Enumeration (verified from code): 2 mint sites (store + actions fallback), 3 entry points (booking-confirm, booking-form, engine direct call — currently DEAD, binds `button[onclick*="alert"]`, 0 on any page — still guarded via the store), display/persist sites covered by no-creation (#dossier-ref ×2, confirmation block, localStorage persist, account tab). QA6 seam documented (adapter's bookAppointment must call `EyeKartAppointmentGuard()` first) | jsdom `test-enterprise-qa2.js` 94/0; Playwright `pw-enterprise-qa2.js` 172/0 (booking + homepage + spatial × 360/390/768/1440 offline — refused, no ref, 0px overflow, 0 console errors; online at 390/1440 — booking proceeds, ref shows; account-tab artifact check); screenshots `enterprise-w2-qa2-*` (9, offline toast visually confirmed on booking-390); local full-verify: server npm ci OK, node --check 99 JS files 0 failures, island npm ci OK, vite build OK (88 modules, 2.64s), threeui bundle clean; regressions vs this worktree: jsdom QA1 66/0, F06 184/0, F05 160/0, F04 119/0, F03 397/0, F02 2398/0, A03r 105/0, W2S1+2 38/0, J03a 286/0, F07a 118/0, F01 45/0, PR33 89/0, responsive 36/0, responsive-audit 16/0, real-phone 17/0; Playwright QA1 200/0, F06 162/0, F05 90/0, F02 326/0 | VERIFIED |
| QA3 service-worker cache audit — supported offline pages are the 4 precached (homepage, catalog, product detail, VTO studio); install precache now covers EVERY local URL they request on load (61 URLs: 57 assets + 4 pages; was 13 assets + 4 pages), VERSION v1 → v2, MediaPipe best-effort so a 16 MB fetch failure cannot block activation; protected pages + /api/* stay uncached; offline banner unchanged | jsdom `test-enterprise-qa3.js` 100/0; Playwright `pw-enterprise-qa3.js` 81/0 (install proof: Cache Storage holds exactly the 57 audited assets + 4 pages, v1 caches gone; offline 4 pages × 360/390/768/1440 renders, banner shows, 0px overflow, 0 failed local requests, 0 console errors; account + checkout NOT served offline; online re-check clean); screenshots `enterprise-w2-qa3-offline-*-390.png`; all 16 jsdom + F07a/QA1/QA2/F05/F06 Playwright regression suites still pass) | VERIFIED |
| F04 product detail — gallery (thumbs swap the main photo) + zoom (transform-only, 0px overflow while zoomed), user-controlled 360 viewer (Three.js + GLB load ONLY on explicit Start; Stop returns to the 2D photo; honest ready/active/stopped status), single-load GLB (HEAD check removed — exactly 1 ek902.glb request per viewer start, 0 before, net::ERR_ABORTED GONE, model still mounts), dimensions with units, fit guide dialog + Escape, lens-option chips, availability from catalog stock, deterministic related products (same collection → same shape → catalog order) with ?sku= switching that re-points title/price/photo/dims/colourways/sticky bar/lens+VTO links, SKU/variant preserved into VTO/cart/lens; M-PESA label made honest ("1-Tap" dropped, KSh 14,800 value unchanged); Stop-button + sticky-bar dark-mode legibility fixes; editorial elevation, no copy/price/phone/address changes | jsdom `test-enterprise-f04.js` 119/0; Playwright `pw-enterprise-f04.js` 70/0 (product page × 360/390/768/1440, 0px overflow, 0 console errors, 0 failed local requests STRICT; viewer/lens/VTO/buy/related/back-forward journeys); all regression suites still pass vs this worktree (F03 397/0, F02 2398/0, A03r 105/0, W2S1+2 38/0, J03a 286/0, F07a 118/0, F01 45/0, PR33 89/0, responsive 36/0, responsive-audit 16/0, real-phone 17/0); screenshots `enterprise-w2-f04-*` | VERIFIED |

## Known gaps (verified, not assumed)

- Shop UI never calls the real `/api` backend (localStorage demo). Backend demo DB
  tables exist but are EMPTY. Codex HAS published contracts (2026-12-03):
  origin/enterprise/core (DRAFT PR #39) with docs/enterprise/CONTRACTS.md
  (quote/order/simulator, products, reviews, site-content, admin APIs, mode
  indicator) — adapter + stub/mock work is now unblocked (QA6/QA7/QA9); LIVE
  verification awaits enterprise/integration (DRAFT PR #40) landing + deployment.
  Frontend builds the adapter layer, never invents data. Independent QA register:
  DRAFT PR #41 (enterprise/qa) with docs/enterprise/QA_REGISTER.md — read it
  before QA-item work (a11y counts and VTO transfer figures are run-dependent:
  register cites 64 critical + 42 serious across eight views, but the ec26790 run
  recorded 39 critical + 20 serious; VTO 18.1 MB in one run, 2.65 MB in another).
- 3D frames render as thin wireframe lines; EK-902 GLB rim is a soft oval, not
  the hexagonal product photo. Model-accuracy gap, open.
- Product studio requests ek902.glb twice (HEAD existence check + GLTFLoader
  GET); the second request is aborted (net::ERR_ABORTED) while the first
  returns 200 and the model mounts. Pre-existing on origin/main, not a
  Wave 1/Wave 2 regression; harmless but wasteful — FIXED by F04 (single-load:
  HEAD check removed, exactly 1 GLB request per viewer start, abort gone,
  model still mounts — jsdom 119/0 + Playwright 70/0).
- On a related SKU's page (?sku=EK-804 etc.) the dynamic fields re-point but
  EK-902-specific reviews/clinical copy stays (F04c, P3 — needs owner
  per-SKU content; do not invent reviews).
- Provisional logo asset exists (`assets/images/eyekart-logo.svg`, mark-only,
  F02 2026-12-03; previous asset kept as `eyekart-logo-legacy.svg`) — the
  final commercial brand identity remains subject to approval. No test suite
  (`npm test` is a placeholder).
- Two VTO pages overflow at 360px (pre-existing, found by F02's 360px crawl):
  split-screen VTO comparison 10px, calibration scanner 25px — toolbar rows
  that do not wrap. Identical on origin/main; recorded as TASKS.md F02a for
  the VTO lane.
- Render Free spins down (50s+ first load). Neon Free: 6-hour point-in-time
  restore + 1 manual snapshot + 10 branches; password rotation owed (old password
  appeared in screenshots — never repeat it).
- No sign-out control exists in the storefront UI (shared demo account), so the
  F07a logout cache purge is implemented + tested but not yet reachable from the UI.
  (CLOSED by F05 on branch `enterprise/storefront-wave2-f05`, awaiting review:
  sign-out button added to the account page and wired through the actions
  layer's `sign-out` case to the purge + demo-session clear — see the F05 row
  above. Not merged yet.)

## Release status

NOT READY for commercial launch. Current verdict: DEMO / LIMITED PILOT
(see `~/workspace/your_files/EyeKart_Acceptance_Report_2026-11-30.md`).
This sprint targets a defensible tested staging candidate, not a launch.

## Status vocabulary

TODO, ACTIVE, REVIEW, VERIFIED, BLOCKED, DEFERRED, FAILED.
VERIFIED requires test evidence; implementation only is REVIEW.
