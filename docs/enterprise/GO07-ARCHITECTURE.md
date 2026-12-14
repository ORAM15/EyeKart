# GO 07 Enterprise Architecture — Reconciled Spexlens Platform

**Legal Entity:** EYE KART HEALTHCARE LIMITED (`PVT-8LU79RXX`, Nairobi, Kenya)  
**Trading Brand:** Spexlens (`spexlens.com`, `spexlens1@gmail.com`)  
**Branch:** `feature/go07-enterprise-launch-integration`  
**Base Commit:** `ea86455f5bb81c4295d85ed64f3d74be551f3254` (`origin/main`)

---

## 1. System Overview & Runtime Topology

Spexlens runs as a unified same-origin Fastify v5 + PostgreSQL 18 application (`server/src/server.js` -> `server/src/app.js`), serving:
- **Public Storefront & Static Assets:** `/`, `/index.html`, `/Stitch/*`, `/assets/*`, `/sw.js`, `/robots.txt`, `/sitemap.xml`, `/favicon.ico`
- **Enterprise Admin Operations Console:** `/admin`, `/admin/` (`assets/admin/admin.html`, `Cache-Control: no-store`, strict `'self'` CSP) and legacy local catalog admin `/admin/catalog.html`
- **Authoritative REST API (`/api/*`):** Stateless-HTTP / stateful-DB session architecture with PostgreSQL as the single source of truth.

### Runtime Modes (`EYEKART_MODE`)
1. **`demo` mode (`EYEKART_MODE=demo`):**
   - Strictly restricted to loopback PostgreSQL databases named `eyekart_demo*`, `eyekart_test*`, or `eyekart_go07_*` (`server/src/config/env.js`).
   - Allows `DemoPaymentProvider`, `TestNotificationProvider`, `TestCourierProvider`, `LocalStorageProvider` (development only), `demoExamReports` routes, and `DEMO_RESET_MAILBOX` file-based password reset / staff invitations for `.test` accounts.
   - Boots background outbox worker (`processOutbox` every 30s, drained cleanly on `onClose`).
2. **`live` mode (`EYEKART_MODE=live`, default):**
   - Refuses to boot if `eyekart_demo_dataset` marker exists (`server/src/server.js`), blocking synthetic fixtures in live environments.
   - Fails closed on demo payments (`PAYMENT_PROVIDER_DISABLED` 403), local storage (`LOCAL_STORAGE_FORBIDDEN`), demo password reset/staff invitations, and live clinical intake (`CLINICAL_INTAKE_DISABLED` 503 unless `LIVE_CLINICAL_INTAKE_ENABLED=true` AND `STORAGE_PROVIDER=S3`).
   - Production (`NODE_ENV=production`) additionally enforces 32+ char `SESSION_SECRET`/`COOKIE_SECRET`, strict DB TLS (`DB_SSL=true`, `rejectUnauthorized: true`, never `NODE_TLS_REJECT_UNAUTHORIZED=0`), explicit non-wildcard `CORS_ORIGIN`, and Daraja webhook authentication (`MPESA_WEBHOOK_SECRET` or full Daraja credentials).

---

## 2. Core Backend Modules & Domain Boundaries

### 2.1 Identity, RBAC, Staff MFA & Password Recovery
- **Customer & Staff Sessions (`server/src/services/authService.js`, `server/src/routes/auth.js`, `server/src/middleware/auth.js`):**
  - Scrypt password hashing, 32-byte random session tokens stored as SHA-256 hashes in `sessions`, delivered exclusively via `HttpOnly`, `SameSite=Lax`, `Secure` (in prod) `eyekart_session` cookie.
  - Self-registration strictly forces `CUSTOMER` role; client role tampering is logged (`PRIVILEGE_ESCALATION_ATTEMPT`) and rejected.
  - CSRF protection (`csrfCheckPassed` in `middleware/auth.js`) validates `Origin`/`Referer` scheme+host (`${req.protocol}://${req.headers.host}`) or exact `CORS_ORIGIN` allowlist on all state-changing `/api/*` requests (excluding `/api/webhooks/*`).
- **Staff TOTP MFA (`server/src/services/staffMfaService.js`, `server/scripts/provision-staff-mfa.js`):**
  - AES-256-GCM encrypted TOTP secrets (`STAFF_MFA_KEY`, 64 hex chars required in prod/live) with `userId` AAD, step-replay protection (`last_totp_step`), 5-attempt lockout (`retry_after`), and single-use SHA-256 hashed recovery codes (`staff_mfa_recovery_codes`).
  - Issuer normalized to `Spexlens` / `Spexlens Demo` (GO 05).
- **Password Recovery & Staff Invitations (`server/src/services/passwordResetService.js`, `server/src/services/staffInvitationService.js`):**
  - Gated strictly to `demo` + non-production + private `DEMO_RESET_MAILBOX` outside the repository checkout + `.test` addresses; completely disabled in `live` mode.

### 2.2 Catalog, Search, Pricing & Quotes (PR #119 Reconciled)
- **Catalog (`server/src/services/catalogService.js`, `server/src/routes/products.js`, `server/src/db/seedCatalog.js`):**
  - PostgreSQL-backed faceted search, sorting (`relevance`, `price-asc`, `price-desc`, `name`), pagination, and sellable stock (`GREATEST(stock - reserved_stock, 0)`).
  - GO 05 `normalizePublicBrand` applied on all catalog reads and imports (`Spexlens Nairobi Atelier`).
  - `seedCatalog.js` provides idempotent, validate-first, catalog-only import (`categories`, `collections`, `products`, `product_variants` — never users/clinics/slots) with `--dry-run`, `EK-902` price lock (`18500`), and explicit execution authorization (`--confirm-live` / `confirm: true` in API).
- **Authoritative Lens Pricing & Immutable Quotes (`server/src/services/opticalConfigService.js`, `server/src/services/pricingService.js`, `server/src/services/checkoutService.js`):**
  - Database-backed `lens_prices` table (minor KES cents) seeded by `011-lens-prices` and reconciled by `013-lens-prices-pr119`:
    - `EK-902` base frame: **KES 18,500**
    - `Free-Form Progressive`: **KES 8,500** (`850000` minor); dead `Digital Free-Form Progressive` (`12,500`) removed.
    - Index `'1.61'`: **KES 5,000** (`500000` minor).
    - Panel lens aliases: `'Digital Non-Rx Screen'` (`180000`), `'Single Vision (Distance)'` (`0`), `'Single Vision (Near)'` (`0`), `'anti_fatigue'` (`180000`).
    - Bundled default coatings (`BlueShield UV420 High-Energy Filter`, `Crizal-Grade Hydrophobic Anti-Glare`, `Diamond Hard-Coat Scratch Armour`): **KES 0**.
    - `isNonRxLensConfig` zeroes lens index surcharge for plano/non-Rx orders: `EK-902` plano default = **KES 20,300**; Rx control (`EK-902` + `Single Vision` + `1.60` + `Anti-Glare AR`) = **KES 24,800**.
  - `checkout_quotes` table persists immutable quote snapshots with 15-minute TTL, ownership enforcement, and single-use `order_id` binding.
  - `POST /api/pricing/quote` protected by `rateLimitCheckout`.

### 2.3 Inventory Reservation, Orders, Payments & Fulfilment
- **Pooled Parent-SKU Inventory (`server/src/services/inventoryService.js`, `server/src/services/orderService.js`):**
  - Variants of the same frame SKU share parent `products.stock` and `products.reserved_stock`; `createOrderFromQuote` aggregates quantities per SKU in sorted order and locks rows with `FOR NO KEY UPDATE` to prevent overselling and deadlocks under concurrent last-unit checkout.
  - Idempotency keys (`idempotency_keys`) are checked under advisory transaction locks (`pg_advisory_xact_lock`) and scoped to user + route + payload hash.
- **Payments & Webhooks (`server/src/services/payment/*`, `server/src/services/webhookService.js`, `server/src/routes/webhooks.js`):**
  - `getPaymentProvider` fails closed (`403 PAYMENT_PROVIDER_DISABLED`) outside `demo` unless `MPESA_ENVIRONMENT` is `SANDBOX` or `LIVE`.
  - `routes/webhooks.js` verifies `x-webhook-secret` with constant-time `crypto.timingSafeEqual` when configured, and `webhookService.js` acquires locks in canonical `orders` -> `payment_attempts` order and verifies callbacks against Daraja STK Query when no proxy secret is present.
  - `expirePendingPayments` closes timed-out unpaid orders (`EXPIRED`) and releases reserved stock atomically in one transaction.
- **Fulfilment (`server/src/services/fulfillmentService.js`):**
  - Enforces payment gate + optical prescription gate (when applicable) before eligibility.
  - Zero fabricated rider/courier telemetry (`carrier = 'Manual delivery'` or demo label; `rider_name`, `rider_phone`, `vehicle_reg` nullable).

### 2.4 CMS, Moderated Reviews, Clinical Intake Gate, Admin & Health
- **CMS & Promotions (`server/src/services/businessContentService.js`, `server/src/routes/businessContent.js`):**
  - Versioned `site_content_versions` with optimistic concurrency (`expectedRevision`) and `promotions` with atomic `redemption_count < max_redemptions` enforcement.
- **Moderated Reviews (`server/src/routes/productReviews.js`):**
  - Verified-buyer only (`COMPLETED` + `SUCCESS` order required); new reviews start `PENDING` and publish only after `ADMIN` moderation.
- **Clinical Intake Gate (`server/src/services/clinicalIntakeService.js`):**
  - Disabled in live mode (`503 CLINICAL_INTAKE_DISABLED` / `STORAGE_PROVIDER_DISABLED`) unless explicitly opted in with private S3 storage; non-clinical eyewear commerce continues uninterrupted.
- **Admin Workspace (`server/src/routes/admin.js`, `server/src/routes/adminWorkspace.js`, `server/src/services/adminWorkspaceService.js`):**
  - `GET /api/admin/overview` (Africa/Nairobi day boundaries; gross orders, net settled payments, pending refunds, alerts), `POST /api/admin/catalog/import`, `GET /api/admin/payments`, `GET /api/admin/staff` (with `mfa_enrolled`), `GET /api/admin/google/integrations` (read-only GO 04 seam).
- **Health, Readiness, 404 & Pre-Launch Protections (`server/src/routes/health.js`, `server/src/app.js`):**
  - `GET /ready` & `/api/ready` verify DB, storage, config, outbox, AND non-empty active catalog (`checks.catalog.productCount > 0`).
  - Unmatched HTML routes return HTTP `404` with the Spexlens 404 page; `/`, `/index.html`, `/admin`, `/admin/` preserve `location.search` and `location.hash`.
  - Pre-launch `X-Robots-Tag: noindex, nofollow` and `robots.txt` (`Disallow: /`) enforced unconditionally across both `demo` and `live`.
