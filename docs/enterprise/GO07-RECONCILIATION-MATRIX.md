# GO 07 — Enterprise Reconciliation Matrix

**Branch:** `feature/go07-enterprise-launch-integration`  
**Base (`origin/main`):** `ea86455f5bb81c4295d85ed64f3d74be551f3254` (includes GO 01, GO 02 PR #130, GO 03, GO 05 PR #126, PR #127, PR #128)  
**Legal Entity:** `EYE KART HEALTHCARE LIMITED` (`PVT-8LU79RXX`) | **Public Brand:** `Spexlens` (`spexlens1@gmail.com`)

---

## 1. Source Branch Classification

| Source Ref | Commit SHA | Diff vs `origin/main` | Role in GO 07 | Disposition |
| --- | --- | --- | --- | --- |
| `origin/main` | `ea86455f5bb81c4295d85ed64f3d74be551f3254` | Baseline | Canonical GO 01 3D stages, GO 02 Spexlens Aurora opening, GO 03 VTO, GO 05 Spexlens branding (`businessAuthority.js`), PR #112/114 `admin/catalog.html`, PR #127 hero top-alignment, PR #128 `#hero-carousel` | **Preserved & protected**; all enterprise features merged around these assets without visual/UX regression |
| `origin/integration/pr40-reconcile-b7e1380` | `dd5dbcde2dc6c75a317fc3492563057ab0b119ed` | 211 files | Primary backend core, PostgreSQL schema/migrations (`001`–`012`), RBAC/TOTP MFA/staff invitations, `assets/admin/*` enterprise console, security headers/CSP/CORS/CSRF, `server/test/*`, `server/qa/*` | **Recovered & reconciled** (rebranded public strings to Spexlens, extended for GO 07 admin views & PR #119) |
| `origin/enterprise/integration` | `3bb2b4760f9a41fdd8d991dc2d79bc05df23c442` | 255 files | Storefront API integration modules (`server-checkout.js`, `server-customer.js`, `server-password-recovery.js`, `server-product-reviews.js`, `eyekart-site-content.js`, `eyekart-accessibility.js`, local `material-symbols` WOFF2, compiled Tailwind) + `tests/qa/*` | **Semantically reconciled** onto `origin/main` HTML/JS preserving GO 02, GO 03, GO 05, PR #127/#128 |
| `origin/launch-sprint/catalog-quote` (PR #119) | `a67a05597ba03beb6388056d230689665e8c82bc` | 158 files | Catalog-only importer (`server/src/db/seedCatalog.js`), `checks.catalog` readiness gate in `health.js`, owner-approved lens pricing (`013-lens-prices-pr119` + `opticalConfigService.js` + `pricingService.js`), storefront price truth | **Reconciled cleanly** without reverting GO 02/03/05 or PR #127/#128 |
| `origin/feature/go04-google-business-ecosystem` (PR #123) | `1523ba18b564591a97f98348560a73a8972b56b4` | Reference only | Full Google OAuth / GIS / Gmail / Drive / Sheets / Calendar / GA4 / Search Console integration | **Deferred to PR #123**; GO 07 exposes only read-only status seam (`GET /api/admin/google/integrations`) + outbox contracts in [GO07-GO04-HANDOFF.md](./GO07-GO04-HANDOFF.md) |

---

## 2. Significant Conflict Resolutions

| Area | Conflict / Tension | Resolution in GO 07 |
| --- | --- | --- |
| **Root `/` & `index.html` forwarding** | `origin/main` `index.html` redirected to the homepage panel and dropped query/hash in static mode; `app.js` needed clean root serving | `server/src/app.js` serves `Stitch/.../eyekart_grand_optical_homepage/code.html` directly at `/` and `/index.html` (HTTP 200, preserving `?sku=` / `?view=` / `#hash`); `index.html` forwards `window.location.search + window.location.hash` |
| **`/admin`, `/admin/`, & `admin/catalog.html`** | `origin/main` (PR #114) mounted `fastifyStatic` on `/admin/` for `admin/catalog.html`; `pr40-reconcile` served `assets/admin/admin.html` at `/admin` with strict `default-src 'self'` CSP (blocking `catalog.html`'s inline `<style>` and Tailwind CDN) | `server/src/app.js` serves `assets/admin/admin.html` for both `GET /admin` and `GET /admin/` (`ADMIN_STRICT_CSP`, `Cache-Control: no-store`) and keeps `fastifyStatic` on `/admin/` with `index: false` for `/admin/catalog.html`. `admin/catalog.html` inline styles were extracted to `assets/admin/catalog-local.css`, external CDN removed, and a direct link to `/admin` added |
| **Admin console branding & completeness** | `pr40-reconcile` `assets/admin/*` used `EyeKart` strings, lacked Customers, Payments, Notifications log, Audit log, System readiness, GO 04 read-only seam, catalog import modal, `LAB_TECH` view, and prominent Demo banner | Rebranded all public UI strings in `assets/admin/admin.{html,css,js}` to **Spexlens** (`spexlens1@gmail.com`, `EYE KART HEALTHCARE LIMITED` legal notice); added full Customers, Payments & Reconciliation, Fulfilment lookup (`ADMIN`/`LAB_TECH`/`STORE_STAFF`), Notifications log, Audit log, System & GO 04 read-only seam, Catalog import modal, MFA policy modal, modal Tab focus trap + focus restoration, and prominent Demo Mode banners |
| **Catalog & lens pricing truth (PR #119 vs `pr40-reconcile`)** | `pr40-reconcile` `011-lens-prices` seeded dead `Digital Free-Form Progressive` (KES 12,500) and lacked `checks.catalog` readiness gate; PR #119 lacked `009`–`012` enterprise migrations | Retained `009`–`012` intact and added migration `013-lens-prices-pr119` (removes `Digital Free-Form Progressive`, sets `Free-Form Progressive` = `850000` minor / KSh 8,500, `Digital Non-Rx Screen` = `180000`, `1.61` = `500000`, bundled coatings = `0`); reconciled `pricingService.js` (plano index surcharge = `0`), `seedCatalog.js`, and `health.js` `checks.catalog` |
| **GO 05 Spexlens branding vs legacy `EyeKart`** | `enterprise/integration` and `launch-sprint/catalog-quote` contained `EyeKart` public titles/emails (`Eyekarthealthcare@gmail.com`) and simulated M-PESA PIN / `Till 889211` text | `server/src/config/businessAuthority.js` and `assets/js/business-authority.js` preserved as authoritative (`Spexlens`, `spexlens.com`, `spexlens1@gmail.com`, `EYE KART HEALTHCARE LIMITED`); `staffMfaService.js` issuer updated to `Spexlens` / `Spexlens Demo`; storefront and 404/checkout/account panels rebranded and stripped of unconfirmed `tel:` / simulated PIN prompts |
| **Service Worker (`sw.js`)** | `origin/main` (`v6`) added GO 02 Aurora assets (`spexlens-aurora.css`, `aurora-controller.js`, `aurora-ui.js`, WebP posters); `pr40-reconcile` (`v7`) added strict `isProtected()`, `isCacheable()`, `/api/*`/`/admin` exclusion, and online `.js` revalidation | Merged both: bumped cache version, retained strict protection/isolation rules and `.js` online revalidation, included GO 02 Aurora CSS/JS/poster WebPs and PR #128 hero carousel images, and strictly excluded large `.mp4` files from install precache |
| **Security & RBAC hardening** | Audit found 4-arg `updateOrderStatus` missing `actorId`/`ip` in `orders.js`, non-constant-time secret comparison in `webhooks.js`, host-only origin check in `middleware/auth.js`, unthrottled `/api/pricing/quote`, and missing `STAFF_MFA_KEY`/GO 05 vars in `.env.example` | Fixed across `server/src/routes/orders.js`, `server/src/routes/webhooks.js` (`crypto.timingSafeEqual`), `server/src/middleware/auth.js` (`${req.protocol}://${req.headers.host}`), `server/src/routes/pricing.js` (`rateLimitCheckout`), and `.env.example` |

---

## 3. Protected File SHA Confirmations (`origin/main` Integrity)

The following protected files from GO 01, GO 02 (PR #130), GO 03, GO 05 (PR #126), PR #127, and PR #128 were verified byte-identical in `HEAD` (`git ls-files -s`):

| Track / PR | Protected Path | Git Blob SHA-1 |
| --- | --- | --- |
| **GO 01 (3D Stages)** | `assets/threeui/threeui-hero.css` | `b8e406a071782cad2fec018833fc0bbff402eba4` |
| **GO 01 (3D Stages)** | `assets/threeui/threeui-hero.js` | `37efbbc79777fc4fa104e709d8c33a8f3106793f` |
| **GO 01 (3D Stages)** | `assets/js/three-studio.js` | `777fab6e3434e67a56751964d4aa77fbba0a5e2d` |
| **GO 01 (3D Stages)** | `assets/js/eyekart-section-3d.js` | `8598598a8c5e05397d994056136fb16c6f05b529` |
| **GO 01 (3D Stages)** | `assets/js/eyekart-feature-shelf.js` | `bebe5151136152728d75664e003b0b33d08aa0dd` |
| **GO 01 (3D Stages)** | `assets/js/eyekart-three-shared.js` | `45655df923203223597f000ec38e947863f4f344` |
| **GO 01 (3D Stages)** | `assets/js/eyekart-envmap.js` | `fde46324c1d779ff21780af8b6f1ec390795c468` |
| **GO 02 (Aurora, PR #130)** | `assets/css/spexlens-aurora.css` | `3336fc72ed3d4816e56b34142d9e297339302636` |
| **GO 02 (Aurora, PR #130)** | `assets/js/spexlens-aurora/aurora-controller.js` | `632841211a2b6d07b15a541811b3a5f08f842318` |
| **GO 02 (Aurora, PR #130)** | `assets/js/spexlens-aurora/aurora-ui.js` | `cd520287126f9fa06e2906691238e991e9f9e1b9` |
| **GO 02 (Aurora, PR #130)** | `assets/aurora/web/01-daylight-coast.webp` | `9b848e57f90becfb2d5ec55429149b7e2a618584` |
| **GO 02 (Aurora, PR #130)** | `assets/aurora/web/02-eyewear-discovery.webp` | `33e9fefe377b64e34327ac0ed37c786ae82ae1bc` |
| **GO 02 (Aurora, PR #130)** | `assets/aurora/web/03-aurora-coast.webp` | `376b7d04413670ee668e7ef76f5f1d1c6d99ad53` |
| **GO 03 (VTO)** | `assets/css/eyekart-vto.css` | `ddea3e253abb159cfdd506ea1c59f2d8b3d441f8` |
| **GO 03 (VTO)** | `assets/js/vto-engine.js` | `63bd48eea7b50f03654f182c85275c667ab93831` |
| **GO 03 (VTO)** | `assets/js/eyekart-vto-fit.js` | `0358f2f15990ed53996f3a8dc4c9e1fae6da6d30` |
| **GO 03 (VTO)** | `assets/js/eyekart-vto-renderer.js` | `8f2e9fd9136c068a35fdc82fec70831c15ed37c1` |
| **GO 03 (VTO)** | `assets/js/eyekart-vto-worker-client.js` | `cd05da3bd75ea1ec0b926d45f5f81a7d00aff596` |
| **GO 03 (VTO)** | `assets/js/eyekart-vto-worker.js` | `ba1c34b8e95d184eba017180b4bcd3ea0c984e43` |
| **GO 05 (Spexlens, PR #126)** | `server/src/config/businessAuthority.js` | `83c30db3991c4f943c76578d722181e5b6ca0740` |
| **GO 05 (Spexlens, PR #126)** | `assets/js/business-authority.js` | `f2fdde36b1ca0f2d1c2512ab48d781e92e2675bf` |
| **GO 05 (Spexlens, PR #126)** | `assets/images/spexlens-wordmark.svg` | `5a03952114712b90bad9186e5de048c12b15952d` |
| **PR #128 (Hero Carousel)** | `assets/js/eyekart-hero-carousel.js` | `611479d504181a08609ec79e55f66a33056da92a` |
| **PR #128 (Hero Carousel)** | `assets/css/eyekart-hero-carousel.css` | `13354fd1e0fe48b2fdedf5d76e29325f72fe2484` |
| **PR #128 (Hero Carousel)** | `assets/img/hero-carousel-01-gold-titanium-woman.webp` | `105041b99d9307736b5bcb72a48475bd2ab9a06d` |
| **PR #128 (Hero Carousel)** | `assets/img/hero-carousel-06-brown-acetate-sunglasses-man.webp` | `d7488507eb604ad304c4f9e6d86a87bf0c08f36e` |
