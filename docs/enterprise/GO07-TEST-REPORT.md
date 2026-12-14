# GO 07 Independent Verification & Test Report

**Branch:** `feature/go07-enterprise-launch-integration`  
**Base (`origin/main`):** `ea86455f5bb81c4295d85ed64f3d74be551f3254`  
**Live Preview URL:** `http://127.0.0.1:3030/` (Fastify Demo Mode backed by local PostgreSQL 18 `eyekart_go07_preview`)  
**Evidence Directory:** `C:\Users\oram9\.gemini\antigravity\brain\472ab099-c5fa-4af5-b196-8b75157877d4\go07_evidence\`

---

## 1. Static, Build & Dependency Checks

| Check | Command | Result |
| --- | --- | --- |
| **JS / CJS Syntax (`160` files)** | `node --check` over `sw.js`, `server/{src,scripts,test,qa}`, `assets/{admin,js}`, `threeui-island/src`, `tests/qa` | **160/160 passed (0 failures)** |
| **Storefront Tailwind CSS Build** | `npm run build:storefront && git diff --exit-code assets/css/eyekart-tailwind.css` | **Passed (`exit 0`, 78,656 B)** |
| **Protected Assets Integrity** | `git diff --exit-code origin/main -- assets/threeui assets/js/spexlens-aurora ... businessAuthority.js` | **Passed (`exit 0`, 0 diff)** |
| **Server Dependency Audit** | `npm audit --prefix server --omit=dev --audit-level=moderate` | **Passed (`0 vulnerabilities`)** |

---

## 2. Real PostgreSQL 18 Backend & Integration Suites

| Suite | Database(s) | Result | Coverage |
| --- | --- | --- | --- |
| `npm test` (`server/test/runtime.test.js`, `server/test/go07-integration.test.js`, `server/test/service-worker.test.js`) | `eyekart_go07_test`, `eyekart_test_go07`, `eyekart_test_go07_upgrade` | **44/44 passed (0 skipped)** | Fresh install, concurrent migration advisory lock, pre-enterprise `origin/main` upgrade preserving legacy rows + `013-lens-prices-pr119`, PR #119 `seedCatalog.js` dry-run/import + `checks.catalog` readiness + `EK-902` KSh 18,500 / `1.61` +5,000 / `Free-Form Progressive` +8,500 / coatings 0 / plano index 0, immutable quote snapshots & expiry, `Idempotency-Key` replay & 409 conflict, pooled parent-SKU multi-variant & concurrent last-unit contention (`0` negative stock), duplicate M-PESA webhook idempotency & `timingSafeEqual`, RBAC isolation & single-use TOTP recovery, disabled live clinical intake & fail-closed live payments, notification outbox lease recovery, root `?query#hash` preservation, SW `/api`/`/admin`/`no-store` isolation |
| `server/qa/staff-invitations.test.cjs` | `eyekart_test_invitation` | **4/4 passed (0 skipped)** | Owner-only RBAC, concurrent invitation uniqueness, private mailbox token redemption preserving staff MFA, live-mode disablement |

---

## 3. Storefront Unit, Contract & Live Playwright Suites (`http://127.0.0.1:3030/` & `http://127.0.0.1:3324/`)

| Suite | Target Origin | Result | Notes |
| --- | --- | --- | --- |
| `vto-fit.test.cjs`, `hero-alignment.test.cjs`, `hero-carousel.test.cjs` | Offline / unit | **10/10 passed** | Fit math, hero top alignment, 6-portrait carousel |
| `api.test.cjs` + `browser.test.cjs` | `http://127.0.0.1:3324` (`eyekart_test_browser`, `STORAGE_PROVIDER=DISABLED`) | **24/24 passed** *(1 skipped: `QA_ENABLED_STORAGE=1` run separately below)* | `QA-01`, `QA-03`, `QA-12`, `W1-01`, `W1-04`, `W1-05`, `W1-06`, `QA-05/W1-02` desktop & mobile checkout, `QA-09/W1-03`, `QA-06`, `QA-15`, `QA-16`, `QA-07`, `QA-14`, `A03r` legal links, owner dispatch -> customer tracking, clinician exam print |
| `browser.test.cjs` (`QA_ENABLED_STORAGE=1`) | `http://127.0.0.1:3030` (`STORAGE_PROVIDER=LOCAL`) | **1/1 passed** | `QA-06` enabled local storage upload & review persistence |
| `go02-aurora.test.cjs` | `http://127.0.0.1:3030` | **5/5 passed** | Unit gating/projection + full Chromium Aurora journey, bypasses, skips, blocked-media fallback, 7 viewports |
| `optical-homepage.test.cjs` | `http://127.0.0.1:3030` | **4/4 passed** | Aurora GLB deferral & handover, touch drawer, desktop mega-menu, featured SKU finish |
| `navigation.test.cjs` | `http://127.0.0.1:3030` | **3/3 passed** | `F02` Escape focus/visibility, filtered catalog breadcrumb, 360px mobile fit |
| `product-detail.test.cjs` | `http://127.0.0.1:3030` | **5/5 passed** | Exact DB SKU load, unpublished 404, unreachable preview-only hiding price panel, lens configurator price/variant fidelity |
| `product-reviews.test.cjs` | `http://127.0.0.1:3030` | **1/1 passed** | Published DB reviews + sign-in requirement |
| `site-content.test.cjs` | `http://127.0.0.1:3030` | **1/1 passed** | `G08` admin CMS publish/unpublish reflected live on homepage & booking |
| `password-recovery.test.cjs` | `http://127.0.0.1:3030` | **1/1 passed** | `C01` private demo mailbox recovery & sign-in |
| `staff-invitation.test.cjs` | `http://127.0.0.1:3030` | **1/1 passed** | `G05` admin invite -> invitee recovery -> store-staff sign-in & RBAC |
| `storefront-accessibility.test.cjs` | `http://127.0.0.1:3030` | **6/6 passed** | `QA-16` skip link + `axe-core` 0 serious/critical across all 6 core pages |
| `vto-consent.test.cjs` | `http://127.0.0.1:3030` | **1/1 passed** | `QA-15` camera consent, WASM model load, stream stop, PD calibration |
| `vto-renderer.test.cjs` | `http://127.0.0.1:3030` | **5/5 passed** | GLB calibration, depth cap, rejection, WebGL loss recovery |
| `vto-worker.test.cjs` | `http://127.0.0.1:3030` | **3/3 passed** | Worker transport, timeout, 640x640 video tracking (`42.2 ms` median) |
| `vto-go03.test.cjs` | `http://127.0.0.1:3030` | **8/8 passed** (`task-293`); **7/8 passed** (`task-507`) | Photo upload, missing SKU safety, fallback, invalid face rejection, portrait/landscape fit, pending-permission cleanup, 4-viewport responsiveness, comparison handoff; *Note: `camera consent, optional background inference...` passed in `task-293` (`12.6s`) and hit a 45s SwiftShader worker-stream timeout in `task-507`.* |
| `vto-navigation.test.cjs` | `http://127.0.0.1:3030` | **7/7 passed** | VTO/comparison/PD responsive navigation & state preservation |

---

## 4. End-to-End Journeys, Responsive Matrix, Themes, A11y, Performance & SQL Evidence

### Video Recordings (`go07_evidence\`)
1. `01-customer-e2e-purchase.webm`: Aurora opening -> skip handover -> homepage -> DB catalog search (`EK-902`) -> PDP (`KSh 18,500`) -> VTO Studio -> Lens Configurator (`Digital Non-Rx Screen`, `KSh 20,300`) -> Checkout -> Customer sign-in -> Server Quote -> Order (`EK-NBI-64251`) -> Demo Payment (`SUCCESS`) -> **Fastify server stop & restart on port `3030`** -> Customer account persistence check -> Admin fulfilment progression through `DISPATCHED` -> Customer live tracking readback (`Status: dispatched`).
2. `02-owner-admin-journey.webm`: `/admin` Demo Mode banner -> Sign-in -> Overview (`Africa/Nairobi` metrics) -> Products -> Orders -> Payments -> Fulfilment -> Customers -> Appointments -> Staff -> Promotions -> Website content -> Product reviews -> Notifications -> Audit log -> System readiness & GO 04 Google integration status seam.
3. `03-admin-product-stock-live-storefront.webm`: Admin creates draft `GO07-545751` (`Spexlens GO07 Horizon Titanium`) -> publishes & edits price to `22,750` -> adjusts stock to `7` -> live Storefront catalog search & PDP reflect `KSh 22,750` & `In stock — 7 available.`.
4. `04-go02-aurora-go03-vto-regression.webm`: GO 02 Aurora opening + handover -> GO 03 VTO Studio (`?sku=EK-902`) photo upload & placement check.

### Responsive Matrix, Themes, Reduced Motion, `axe-core` & Performance (`go07_evidence\metrics.json`)
- **Responsive Matrix (Storefront `/` + Admin `/admin`):** `1920x1080`, `1440x900`, `1366x768`, `1024x768`, `768x1024`, `390x844`, `360x800` — **0 horizontal overflow (`scrollWidth <= innerWidth`)** across all 14 checks.
- **Themes & Reduced Motion:** Captured `theme-storefront-light.png`, `theme-storefront-dark.png`, `theme-admin-dark.png`; `prefers-reduced-motion: reduce` confirmed `auroraHidden: true`.
- **Accessibility (`axe-core` WCAG 2.0/2.1/2.2 A/AA):** Homepage `/` = **0** serious/critical violations; `/admin` sign-in = **0** serious/critical violations; `/admin` workspace = **0** serious/critical violations.
- **Performance (`/` on `127.0.0.1:3030`):** `domContentLoaded = 681 ms`, `FCP = 680 ms`, `load = 2869 ms`, `transferSize = 131,834 B`.

### Real PostgreSQL 18 Readback (`go07_evidence\postgres-readback.txt`)
- Persisted E2E order `EK-NBI-64251` (`20300.00 KES`, `payment_status: SUCCESS`, `status: PROCESSING`), payment attempt `4be1f818-f1a6-431d-83d3-693d769f1932` (`provider: DEMO`, `status: SUCCESS`), fulfillment `f9cdf9e7-8f3a-456b-bfdd-f12fd72f4289` (`status: DISPATCHED`, `tracking_number: DEMO-TRK-d0aae16f-69a8-49f9-850e-7b373e385810`), live admin product `GO07-545751` (`base_price: 22750.00`, `stock: 7`, `is_active: true`), and corresponding `audit_logs` rows verified in `eyekart_go07_preview`.
