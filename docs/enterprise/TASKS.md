# EyeKart — Storefront Lane Task Ledger

Departments: A, F, H, J, F07. One row per slice. Work in independently mergeable
slices: inspect -> reproduce -> minimal fix -> test -> report. No merges without
explicit owner authorization. No production writes.

## Wave 1 — foundations (start now)

| ID | Task | Priority | State | Owner | Notes / evidence |
|---|---|---|---|---|---|
| F01 | Premium design system: centralized tokens (type, color, spacing, radii, shadows, motion, breakpoints) + shared header/footer/cards/buttons/forms/toasts/dialogs/skeletons; apply consistently; stable 2D grid, no scroll jiggle | P1 | VERIFIED | storefront | VERIFIED 2026-12-03: (1) One shared Tailwind config `assets/js/eyekart-tailwind-config.js` (6,481 B, 57 colours = 56 + cobalt-diopter #0047BA from the spatial page, 14 fonts, 9 spacing, 4 radii, 14 fontSize, darkMode class) — the exact union of the per-page configs (audit: FULL and STD configs had identical values, zero conflicts; only key order differed); all 23 pages now load it instead of an inline block. (2) New central stylesheet `assets/css/eyekart-design-system.css` (15,845 B): tokens as CSS custom properties (:root light + .dark Saltmere, generated from the config + the dark remap values) + the 38 shared component classes moved VERBATIM out of dark.css (eyebrow, reveal, starfield, forms, theme toggle, carousel/shelf, 3D stages, buttons, header, clinic map, offline banner). (3) `assets/css/eyekart-dark.css` is now remaps only (9,470 B, 65 rules). Rule-set equivalence PROVEN: union of (new dark.css + design-system.css) contains every git-HEAD dark.css rule, the only extras being the 3 F07a offline-banner rules (jsdom `test-enterprise-f01.js` 45/0). Playwright before/after computed-style snapshot (home/catalog/product/account × 390/1440, 10 selectors × 10 properties): ZERO differences (only the expected Tailwind colour count 56→57); 0px overflow, 0 console errors on all 8 combos; screenshots `enterprise-f01-before-*.png` / `enterprise-f01-after-*.png` visually inspected (homepage 390 identical). All regression suites still pass (36/0, 15/15, 89/0, 17/17, J03a 286/0, F07a 118/0). No copy/price/phone/address/brand changed; no jiggle/wobble/rotate/float added. Layering documented in the file: premium/editorial/flow stay page-specific (homepage/catalog/product/VTO) and were deliberately NOT spread site-wide — that would change those pages' look (a redesign). STILL OPEN (pre-existing, not fixed by F01): the spatial page's malformed head (charset/viewport/title in the body + stray ```html fence + duplicated head block) — needs a dedicated clean-up; the mobile checkout page's dead lh3 logo URL (flagged in J03a, for A03r). |
| J03a | SEO foundations: unique meta description + Open Graph/Twitter tags on all 22 pages; `robots.txt`; `sitemap.xml` from published products; real 404 page; canonical config (domain-independent) | P1 | VERIFIED | storefront | VERIFIED 2026-12-03: jsdom `test-enterprise-j03a.js` 286/0 (meta x1 in head on 23 pages incl. 404; descriptions 111–152 chars, 22/22 unique; noindex correct on 9 sensitive pages; router fallback: unknown→404, traversal→home); Playwright `pw-enterprise-j03a.js` 4/4 (404 at 390/768/1440 = 0px overflow, 0 console errors; router e2e unknown route → 404 with attempted path shown); curl 25/25 (22 pages + 404 + robots + sitemap, all 200); div balance 24/24; node --check router OK; screenshots `enterprise-404-*.png`. Metadata source: `docs/enterprise/seo-metadata.json`. Sitemap lists 13 indexable pages with relative <loc> (domain-independent). Canonical links deliberately omitted — they need an absolute URL; deferred to L02 domain gate. CONTRACT (Codex/integrator): Fastify serves only /assets/ + /Stitch/ + / — root files (robots.txt, sitemap.xml, manifest, sw.js) need a root static mount (or sendFile routes) before they work in production; verified locally via project-root server. Known pre-existing defect found (not fixed): spatial page head is malformed (charset/viewport/title in body + stray ```html fence + duplicated head block); meta now sits in its real head, but the head needs a clean-up in F01. |
| F07a | PWA foundations: `manifest.webmanifest` + icons, service worker caching public assets + catalog snapshots only, versioned caches, offline read-only notice, online checkout only, logout purges cache | P1 | VERIFIED | storefront | VERIFIED 2026-12-03: jsdom `test-enterprise-f07a.js` 118/0 (manifest valid + icons exist; links x1 on 23 pages; SW lists match metadata — 13 public cached, 9 protected denied; checkout guard refuses offline at both entry points, proceeds online; offline banner shows/hides with data-ek-offline); Playwright `pw-enterprise-f07a.js` ALL PASS (SW registers, scope root, active + controlling; offline reload serves cached homepage + banner shows, 0px overflow; account page NOT served offline — navigation fails; back online banner hides; 0 console errors); curl 6/6 (manifest, 3 icons, sw.js, favicon.ico all 200); node --check sw.js/theme.js/mpesa-service.js OK; screenshots `enterprise-pwa-online-390.png`, `enterprise-pwa-offline-390.png`. Icons generated from the existing logo SVG on the Saltmere dark tile (same invert treatment as dark-mode header) — no new logo invented. Logout purge: SW PURGE handler + window.EyeKartPWA.purgeCaches() implemented and wired defensively to [data-ek-action="sign-out"], but NO sign-out control exists in the demo UI (shared demo account) — the purge is implemented + tested, not yet reachable from the UI. CONTRACT (Codex/integrator): sw.js + robots.txt + sitemap.xml + favicon.ico live at the site root and need a Fastify root static mount before they work in production; verified locally. |
| F01b | Favicon: replace empty 0-byte `favicon.ico` with a real mark once logo exists; add `rel="icon"` links. | P1 | VERIFIED | storefront | VERIFIED 2026-12-03 (as part of F07a): favicon.ico is now a real 798-byte file generated from the existing logo SVG asset (dark Saltmere tile, same invert treatment as the dark-mode header) + `rel="icon"` and `rel="apple-touch-icon"` links on all 23 pages (jsdom 118/0; serves 200). Caveat: the mark is the existing Stitch-derived SVG, not a newly designed logo — a professionally designed logo would replace it when the owner approves one. |

## Wave 2 — customer experience

| ID | Task | Priority | State | Owner | Notes |
|---|---|---|---|---|---|
| A03r | Re-verify click audit on current HEAD (PR #33/#34 fixes) + route crawl, no console errors/404 resources, back/forward + deep links | P0 | TODO | storefront | Verify, do not redo; machine-readable route/action matrix |
| F02 | Navigation: categories from actual stock only, search, wishlist, cart, account, eye exam, verified locations; accessible desktop/mobile menus, breadcrumbs | P1 | TODO | storefront | No placeholder links |
| F03 | Catalog: stable 2D cards, accurate photo/SKU/price/stock, favorite, compare, try-on only when eligible; filter drawer, chips, URL sync, real counts + pagination, skeleton/error/empty states | P1 | TODO | storefront | Single source of truth: `catalog-data.js` |
| F04 | Product detail: gallery + zoom, user-controlled 360 viewer (real SKU), dimensions with units, fit guide, lens options, availability, delivery/pickup estimates only when approved, related products | P1 | TODO | storefront | Selected SKU/variant preserved into VTO/cart/lens flow |
| F05 | Account/support: sign-in/recovery, orders + tracking, addresses, wishlist, prescriptions if enabled, appointments, FAQ, contact + hours from confirmed details, real legal pages | P1 | TODO | storefront | No dead footer links; customer cannot see another user |
| F06 | Appointment / Try-at-Home UX: date/time, actual clinic, service, practitioner, status pending vs confirmed; hide Try-at-Home unless owner confirms real operations | P1 | TODO | storefront | No fake SMS/confirmation |

## Wave 3 — VTO flagship (H)

| ID | Task | Priority | State | Owner | Notes |
|---|---|---|---|---|---|
| H01 | SKU asset manifest: inventory GLBs + licenses, dimensions/provenance per SKU; flag uncalibrated frames preview-only | P1 | TODO | VTO | Never present generated lookalike as measured SKU |
| H02 | Camera lifecycle: explicit start/stop, permission/denied/no-camera states, HTTPS, orientation, cleanup (stop all tracks + GPU on exit), lazy load | P1 | TODO | VTO | Camera off on leave; no leaks |
| H03 | Tracking: MediaPipe Face Landmarker, stable anchors/pose, perspective mapping, confidence gating, hysteresis, smoothing without lag | P1 | TODO | VTO | Deterministic landmark fixtures |
| H04 | Rendering: real GLB with anchor transform, face-depth occlusion, transparent lens + PBR frame, lighting; fallback 2D preview clearly labeled | P1 | TODO | VTO | Compare front + three-quarter pose to physical reference |
| H05 | Measurement honesty: PD sample labeled as sample; no medical-grade PD claim; uncertain result prompts manual/clinic input | P1 | TODO | VTO | Clinician signoff before PD drives manufacture |
| H06 | VTO UX: product -> try on -> variant switching -> compare two frames on one stream, snapshot on explicit action only, local privacy, no upload | P1 | TODO | VTO | Metrics only after actual measurement (no default 60 FPS/11 ms) |
| H07 | VTO test matrix + metrics: anchor error, jitter, tracking loss/recovery, FPS/latency method; Android/iPhone JSONs | P1 | BLOCKED | owner | Needs consented participants + real devices; emulation is not validation |

## Wave 4 — performance, accessibility, connection

| ID | Task | Priority | State | Owner | Notes |
|---|---|---|---|---|---|
| J01 | Performance baseline: Lighthouse mobile/desktop (homepage, listing, PDP, cart/checkout, VTO); budgets; image srcset/dimensions, lazy loading, remove duplicate Three.js + unused scripts | P1 | TODO | storefront | Lab metrics labeled as lab |
| J02 | Accessibility WCAG 2.2 AA: landmarks/headings, labels, contrast, keyboard focus, skip link, dialogs, live regions, touch targets, reduced motion | P1 | TODO | storefront | axe-core + manual keyboard; no serious/critical failures on launch journeys |
| F07b | PWA installability verification + offline behavior tests | P2 | TODO | storefront | After F07a |
| API | Connect shop interfaces to Codex backend APIs (catalog, cart, orders) via adapter; swap localStorage demo state for server state where backend serves real data | P1 | BLOCKED | Codex | Backend demo DB empty; needs Codex data + contracts. Frontend builds adapter layer only until then |
| J04 | Analytics: first-party minimal events with consent; no PII/medical data | P2 | TODO | storefront | Aggregate SQL first |
| J05 | Local discoverability: verified listing, store locator with verified coordinates | P2 | BLOCKED | owner | Needs verified coordinates + facts |

## Deferred / not in this lane

- Backend, DB migrations, security, admin dashboard, integrations: Codex lane.
- Domain/DNS/HTTPS, real provider credentials, live payments: post-sprint gate.
- Gold membership, coupons, document uploads, loyalty: P2/P3, after core gate passes.

## Independent acceptance

See the [independent QA register](QA_REGISTER.md) for release gates, verified commit IDs and failures. The regression harnesses are in [tests/qa](../../tests/qa). QA owns verification and defect status. Codex and Muse retain application ownership.
