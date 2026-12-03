# EyeKart — Storefront Lane Status Board

Owner: Muse (storefront lane). Departments: A (frontend stabilization), F (customer
experience), H (premium VTO), J (performance, accessibility, SEO), F07 (PWA).
Backend, database, security, admin dashboard and integrations are Codex's lane —
this lane does not touch them.

## Baseline

- Base: origin/main `7809ab5` (PR #37 merged 2026-12-03). Zero open PRs.
- Branch/worktree: `enterprise/storefront` at `~/workspace/projects/EyeKart-storefront`.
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

## Known gaps (verified, not assumed)

- Shop UI never calls the real `/api` backend (localStorage demo). Backend demo DB
  tables exist but are EMPTY. Connecting the shop to the backend needs Codex's
  data + contracts; frontend will build the adapter layer, not invent data.
- 3D frames render as thin wireframe lines; EK-902 GLB rim is a soft oval, not
  the hexagonal product photo. Model-accuracy gap, open.
- No logo asset (favicon/icons are rendered from the existing Stitch-derived SVG,
  not a newly designed logo). No test suite (`npm test` is a placeholder).
- Render Free spins down (50s+ first load). Neon Free: 6-hour point-in-time
  restore + 1 manual snapshot + 10 branches; password rotation owed (old password
  appeared in screenshots — never repeat it).
- Spatial page head is still malformed (charset/viewport/title in the body, stray
  ```html fence, duplicated head block) — needs a dedicated clean-up.
- Mobile checkout page header still uses a dead lh3 logo URL (flagged in J03a,
  for A03r).
- No sign-out control exists in the storefront UI (shared demo account), so the
  F07a logout cache purge is implemented + tested but not yet reachable from the UI.

## Release status

NOT READY for commercial launch. Current verdict: DEMO / LIMITED PILOT
(see `~/workspace/your_files/EyeKart_Acceptance_Report_2026-11-30.md`).
This sprint targets a defensible tested staging candidate, not a launch.

## Status vocabulary

TODO, ACTIVE, REVIEW, VERIFIED, BLOCKED, DEFERRED, FAILED.
VERIFIED requires test evidence; implementation only is REVIEW.
