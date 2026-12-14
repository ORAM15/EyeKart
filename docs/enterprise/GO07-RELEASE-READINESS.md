# GO 07 — Release Readiness & Launch Gate Assessment

**Branch:** `feature/go07-enterprise-launch-integration`  
**Legal Entity:** `EYE KART HEALTHCARE LIMITED` | **Public Brand:** `Spexlens` (`spexlens1@gmail.com`)

---

## 1. Executive Summary: Engineering Completion vs Commercial Launch

GO 07 establishes a **clean, reconciled, security-audited engineering baseline** combining:
- `origin/main` visual/3D/brand tracks (**GO 01**, **GO 02 Aurora PR #130**, **GO 03 VTO**, **GO 05 Spexlens PR #126**, **PR #127**, **PR #128**, **PR #112/114**),
- `origin/integration/pr40-reconcile-b7e1380` & `origin/enterprise/integration` enterprise backend, PostgreSQL schema/migrations (`001`–`013`), security hardening, admin workspace, and storefront API integration, and
- `origin/launch-sprint/catalog-quote` (**PR #119**) catalog-only importer, `checks.catalog` readiness gate, and owner-approved lens pricing truth.

However, **GO 07 engineering completion does NOT equal commercial production readiness**. External commercial integrations, live database seeding, production MFA provisioning, and `spexlens.com` domain/SEO activation remain **fail-closed by design** pending owner actions.

---

## 2. GO 07 Engineering Completion Status

| Capability Domain | Engineering Status | Verification Basis |
| --- | --- | --- |
| **PostgreSQL Schema & Migrations (`001`–`013`)** | Complete | Idempotent `eyekart_schema_migrations` with SHA-256 checksums + `pg_advisory_xact_lock`; PR #119 `013-lens-prices-pr119` reconciled |
| **Catalog & Authoritative Pricing (PR #119)** | Complete | `seedCatalog.js` dry-run/apply, `EK-902` KSh 18,500 lock, `1.61` +KSh 5,000, Free-Form Progressive +KSh 8,500 (dead 12,500 removed), coatings KSh 0, plano index surcharge 0 |
| **Checkout, Orders & Pooled Inventory** | Complete | Immutable server quotes + expiry, `Idempotency-Key` order creation, pooled parent-SKU locking (`FOR UPDATE`) preventing negative stock |
| **Payment & Clinical Fail-Closed Gates** | Complete | `MPESA_ENVIRONMENT=DISABLED` blocks live payment simulation; `LIVE_CLINICAL_INTAKE_ENABLED=false` returns `503 CLINICAL_INTAKE_DISABLED`; `demoExamReports` disabled outside `demo` |
| **Enterprise Admin Console (`/admin`)** | Complete | Spexlens-rebranded `assets/admin/admin.{html,css,js}` covering Overview (gross/net/refunds in EAT), Products/Variants/Import/Inventory/Lens Prices, Orders/Payments/Fulfilment, Customers, Appointments, Clinical (demo), Staff/MFA/Invitations, Promotions, CMS, Reviews, Outbox/Notifications, Audit Log, System Readiness & GO 04 read-only seam, Demo banner, modal focus trap & `360px`–`1920px` responsive layout |
| **`/admin/catalog.html` Coherence** | Complete | Both `/admin` and `/admin/` serve the enterprise console; `/admin/catalog.html` preserved with extracted `catalog-local.css` (CSP-clean) and link to `/admin` |
| **Storefront Integration & Service Worker** | Reconciled | GO 02/03/05/PR #127/#128 preserved; root `/` & `index.html` preserve query/hash; `sw.js` enforces strict `/api`, `/admin`, `/health`, `/ready`, and protected-page cache isolation |
| **CI & Automated Verification** | See Test Report | Refer to [GO07-TEST-REPORT.md](./GO07-TEST-REPORT.md) and [GO07-QA-REGISTER.md](./GO07-QA-REGISTER.md) for exact tested SHAs, PostgreSQL integration results, and Playwright evidence |

---

## 3. Security, Privacy & RBAC Audit Summary

| Audit Control | Implementation & Verified Posture |
| --- | --- |
| **CSP & Security Headers (`server/src/app.js`)** | `ADMIN_STRICT_CSP` (`default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`) on `/admin` & `/assets/admin/*`; storefront `CONTENT_SECURITY_POLICY` with `'wasm-unsafe-eval'` for local MediaPipe WASM; `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, `Cache-Control: no-store` on `/api/*` & `/admin*` |
| **CORS & CSRF (`app.js`, `middleware/auth.js`, `env.js`)** | Production boot rejects empty, `*`, or `localhost` `CORS_ORIGIN`. `csrfCheckPassed` enforces trusted `Origin`/`Referer` with scheme+host check (`${req.protocol}://${req.headers.host}`) on all state-changing `/api/*` calls except `/api/webhooks/*` |
| **Cookies & Sessions (`routes/auth.js`, `authService.js`)** | `eyekart_session` cookie is `HttpOnly`, `SameSite=lax`, `Secure` in production (`NODE_ENV=production`); raw token never returned in JSON; SHA-256 token hash stored in `sessions`; password change & reset atomically revoke other/all sessions |
| **SQL Injection Prevention** | All queries across `server/src/routes/**` and `server/src/services/**` use parameterized `$1..$N` bindings; `catalogService.js` sort/facet keys come from allowlisted `CATALOG_ORDERS` / `CATALOG_FACETS` maps |
| **XSS Prevention** | `assets/admin/admin.js` constructs all DOM nodes via `document.createElement` and `textContent` (zero `innerHTML`); storefront `server-*.js` uses `textContent`/`replaceChildren`; `mpesa-service.js` unescaped `phone` `innerHTML` flagged and remediated |
| **Rate Limiting (`middleware/rateLimit.js`)** | Per-IP and per-account (`rateLimitLoginPerAccount`, `rateLimitChangePasswordPerAccount`) throttling on auth, password reset, payments, checkout/pricing quotes, orders, appointments, storage uploads, and notifications |
| **File Upload & Storage Safety (`routes/storage.js`)** | `10 MB` limit (`15 MB` JSON body cap), `ALLOWED_MIME_TYPES`, magic-byte `validateFileContent`, atomic single-use `storage_upload_intents`, `Content-Disposition: attachment`, `nosniff`, assignment-scoped staff reads, `LOCAL` provider blocked in live/prod |
| **DB TLS Strictness (`config/env.js`)** | Production boot fails fast if `DB_SSL` is disabled, `rejectUnauthorized !== true`, or any TLS bypass env var (`DB_SSL_INSECURE_SKIP_VERIFY`, `NODE_TLS_REJECT_UNAUTHORIZED=0`) is set |
| **Secret Redaction & Data Minimization** | Fastify logger redacts auth headers, cookies, passwords, keys, and tokens; `auditService.js` scrubs `FORBIDDEN_KEYS`; `/api/admin/customers` excludes `password_hash`/tokens; `/api/storage/documents` excludes `storage_path` & metadata |
| **RBAC & TOTP MFA (`staffMfaService.js`, `authService.js`)** | Self-registration locked to `CUSTOMER`; `PATCH /api/orders/:id/status` restricted to `['ADMIN', 'STORE_STAFF']` with full actor/IP audit; `fulfillment.js` enforces per-role stage permissions; `createLoginSession` locks `users FOR UPDATE` and atomically `DELETE`s single-use recovery codes; `last_totp_step` blocks TOTP replay; 5 failures trigger 5-minute lockout |
| **Webhook Verification (`routes/webhooks.js`, `webhookService.js`)** | `x-webhook-secret` verified with constant-time `crypto.timingSafeEqual`; without shared secret, callbacks must be corroborated via Daraja STK query before moving payment state; amount/receipt tampering and duplicate receipts rejected |
| **Pre-Launch Privacy & Indexing Gate** | `X-Robots-Tag: noindex, nofollow` on all responses; `GET /robots.txt` unconditionally returns `Disallow: /`; protected pages carry `<meta name="robots" content="noindex, nofollow">`; inherited clinical/insurance/tax Stitch mockups blocked outside `demo` mode |

---

## 4. Commercial Production Launch Blockers (NOT Resolved by Code Alone)

Production commercial go-live remains **NO-GO** until the owner completes the external items tracked in [GO07-OWNER-ACTIONS.md](./GO07-OWNER-ACTIONS.md):

1. **Neon Production Database Migration & Catalog Seed:** Run `db:migrate` and `db:seed:catalog` (never `db:seed`) against the live Neon database (`OWN-01`, `OWN-04`).
2. **Production Secrets & Staff MFA Provisioning:** Set `STAFF_MFA_KEY`, `CORS_ORIGIN`, `SESSION_SECRET`, `COOKIE_SECRET` on Render and enroll TOTP MFA for real staff accounts (`OWN-02`, `OWN-03`, `OWN-05`).
3. **Safaricom Daraja Live Paybill Onboarding:** Replace `MPESA_ENVIRONMENT=DISABLED` and placeholder Till `889211` with live Daraja credentials (`OWN-08`).
4. **KRA eTIMS VSCU Integration:** Live fiscalization middleware required for statutory tax invoices (`OWN-09`).
5. **Private S3/R2 Storage & Clinical Governance:** Provision S3/R2 bucket (`STORAGE_PROVIDER=S3`) and approve clinical consent/optometrist licensing before setting `LIVE_CLINICAL_INTAKE_ENABLED=true` (`OWN-10`, `OWN-11`).
6. **Confirmed Business Truth & Commercial Asset Rights:** Confirm telephone/WhatsApp/hours/branches/clinicians/courier SLAs and Spexlens logo/photography/Aurora media rights (`OWN-13`–`OWN-18`).
7. **GO 04 OAuth (PR #123) & GO 08 Domain Cutover (`spexlens.com`):** Deferred follow-on releases after GO 07 (`OWN-19`, `OWN-20`).
