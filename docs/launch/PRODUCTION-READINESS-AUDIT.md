# Spexlens Production Readiness Audit

**Legal Entity:** `EYE KART HEALTHCARE LIMITED` (`PVT-8LU79RXX`, incorporated 5 May 2022, Kenya)  
**Public Brand & Contact:** `Spexlens` / `spexlens1@gmail.com` / `spexlens.com`  
**Audit Baseline Branch:** `feature/spexlens-final-launch-baseline` (merged cleanly with `origin/main` `88c7b4a`, where PRs #132, #133, #134, #135, #136, #137, #138, #140, and #141 are already merged, plus the approved Spexlens Emblem/Brand Integration & Launch Audit)  
**Live Service Checked:** `https://eyekart-web.onrender.com` & `https://spexlens.com` (inspected **2026-12-29**)

---

## 1. Executive Readiness Summary

| Domain | Status | Summary |
| --- | --- | --- |
| **Application & DB Architecture** | **READY (Code)** | Fastify v5 API + PostgreSQL migrations `001`–`014` (advisory lock + SHA-256 checksums), immutable server checkout quotes, row-locked inventory reservations, idempotency keys, and lease-based notification outbox. |
| **GO 04 Gmail & Drive Hub** | **READY (Fail-Closed)** | `GOOGLE_MODE=disabled`, `GOOGLE_WORKER_ENABLED=false`, `GOOGLE_LIVE_APPROVED=false`, `GOOGLE_GMAIL_ENABLED=false` by default; `googleHub.js` isolated under `/api/admin/google/hub` + `/admin/google-integrations.html` (`Cache-Control: no-store`, `noindex`). |
| **Security Headers, Auth & CSRF** | **READY** | `HttpOnly` + `SameSite=lax` + `Secure` (`NODE_ENV=production`) session cookies, origin-verified CSRF (`requestOriginIsTrusted` + `TRUST_PROXY=1`), staff TOTP MFA (`STAFF_MFA_KEY`), query-free request logging & secret redaction (`app.js`, `errorHandler.js`, `auth.js`). |
| **Hostinger DNS & Render TLS** | **CONNECTED (Verify Redirect & Env)** | `spexlens.com` (`216.24.57.1`) and `www.spexlens.com` (`eyekart-web.onrender.com`) both serve `HTTP 200 OK` over HTTPS from Render (`x-eyekart-mode: live`). Render env cutover (`PUBLIC_DOMAIN_CONNECTED=true`, `PUBLIC_SITE_ORIGIN=https://spexlens.com`, `CORS_ORIGIN`) and `www -> apex` redirect must be confirmed. |
| **Live Render Catalog & Providers** | **BLOCKED (Pre-Cutover Actions Required)** | Live `https://spexlens.com/ready` currently reports **`"catalog": { "status": "withheld", "productCount": 0 }`** and **`"storage": { "provider": "DISABLED" }`**; M-PESA Daraja, KRA eTIMS, S3/R2 storage, and live staff MFA enrollment remain pending owner execution. |

---

## 2. Live Production Probe Snapshot (`eyekart-web.onrender.com` & `spexlens.com`)

Observed `HEAD /health` and `GET /ready` responses on **2026-12-29**:

- **`GET https://eyekart-web.onrender.com/health`** → `200 OK` (`x-render-origin-server: Render`, `x-eyekart-mode: live`, `strict-transport-security: max-age=31536000; includeSubDomains`, `x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `x-robots-tag: noindex, nofollow`).
- **`GET https://spexlens.com/ready`** → `200 OK`:
  ```json
  {
    "ready": true,
    "mode": "live",
    "status": "ready",
    "checks": {
      "database": { "status": "ok" },
      "storage": { "status": "ok", "provider": "DISABLED" },
      "configuration": { "status": "ok", "environment": "production" },
      "outbox": { "status": "ok", "pendingCount": 0 },
      "catalog": { "status": "withheld", "productCount": 0 }
    }
  }
  ```
- **Observed Gap:** Because [`server/src/server.js`](../../server/src/server.js) skips auto-migrations in `NODE_ENV=production` and never auto-runs `seedCatalog.js`, the live Neon database currently has **0 active products** (`catalog.productCount: 0`) and has not yet received the PR #133 + PR #132 + Launch-Prep deployment.

---

## 3. Security, Cookie, CSRF & Callback Audit

1. **Session Cookies & CSRF (`server/src/routes/auth.js`, `server/src/middleware/auth.js`):**
   - `eyekart_session` is issued with `httpOnly: true`, `secure: config.isProd`, `sameSite: 'lax'`, `path: '/'`.
   - State-changing `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`, excluding `/api/webhooks/*`) enforce `csrfCheckPassed(req)`, requiring a trusted `Origin` or `Referer` matching either `${req.protocol}://${req.headers.host}` (relying on `TRUST_PROXY=1` on Render) or an explicit entry in `CORS_ORIGIN`.
   - `env.js` fails closed at startup in `NODE_ENV=production` if `CORS_ORIGIN` is empty, contains `*`, or contains `localhost`/`127.0.0.1` (unless `ALLOW_LOCAL_CORS_IN_PROD=true`), or if `DB_SSL !== true` / TLS verification is bypassed, or if `SESSION_SECRET` / `COOKIE_SECRET` use dev defaults or `< 32` chars.
2. **CSP & Admin Isolation (`server/src/app.js`):**
   - Storefront routes receive `CONTENT_SECURITY_POLICY` (`default-src 'self'`, `'wasm-unsafe-eval'` for MediaPipe VTO WASM, `object-src 'none'`, `frame-ancestors 'self'`).
   - `/admin`, `/admin/`, `/admin/google-integrations.html`, and `/assets/admin/*` receive `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, and `ADMIN_STRICT_CSP` (`default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`).
   - `/admin/catalog.html` receives `Cache-Control: no-store`, `noindex`, and `CONTENT_SECURITY_POLICY`.
3. **OAuth & Payment Callback Isolation:**
   - **M-PESA Daraja:** `POST /api/webhooks/mpesa` is exempt from browser `Origin` CSRF checks and verified via `MPESA_WEBHOOK_SECRET` (`timingSafeEqual`) plus server-side STK query validation. Configure `MPESA_CALLBACK_URL=https://spexlens.com/api/webhooks/mpesa`.
   - **Google Business OAuth (GO 04):** `/api/admin/google/oauth/callback` requires an authenticated `ADMIN` session, binds PKCE `S256` + `state_hash` to `admin_id`, verifies `spexlens1@gmail.com`, and redacts query strings (`code`, `state`) from all server and error logs (`req.url.split('?')[0]`). Configure `GOOGLE_BUSINESS_REDIRECT_URI=https://spexlens.com/api/admin/google/oauth/callback`.
4. **Database & Email Branding Truth:**
   - `server/src/config/businessAuthority.js`, `assets/js/business-authority.js`, `server/src/config/brand.js`, and `server/src/services/notification/notificationTemplates.js` share the authoritative identity (`Spexlens`, `spexlens1@gmail.com`, `spexlens.com`, `EYE KART HEALTHCARE LIMITED`) and centralized emblem/wordmark assets.
   - `unconfirmed` placeholders (`telephoneNumbers`, `whatsAppNumber`, `openingHours`, `additionalBranches`, `optometristNames`, `courierPartners`, `mpesaPaybillNumber`, `kraPinAndEtims`) remain `null` until owner confirmation.

---

## 4. Launch Blockers & Required Owner Actions

> **Security Reminder:** Never share credentials, API keys, OTPs, or `DATABASE_URL` strings in chat or commits. Configure secrets directly in Render / Neon / Google Cloud / Safaricom portals.

### Priority 1 — Deployment, Database & Domain Cutover (Required Before Any Live Traffic)
1. **Deploy Reconciled `main` Release to `eyekart-web`:** Land this Launch-Preparation PR cleanly on `main` (PRs #132–#141 are already merged at `origin/main` `88c7b4a`), then trigger deploy on Render `eyekart-web`. Also review [`docs/launch/OPERATIONS.md`](./OPERATIONS.md) for `PRELAUNCH` vs full-commerce cutover steps.
2. **Neon Backup, Migrations (`001`–`014`) & Authoritative Catalog Seed:**
   - Take a Neon snapshot/branch backup first.
   - Run `npm run db:migrate` (applies `001`–`014`, including `014-go04-gmail-drive-launch`) and `npm run db:seed:catalog` (populates the 13 canonical frames & lens tariff; **never** run `db:seed` in live mode).
   - Confirm `GET https://spexlens.com/ready` transitions `catalog.status` from `"withheld"` (`0`) to `"ok"` (`>= 13`).
3. **Production Staff Accounts & TOTP MFA:**
   - Set `STAFF_MFA_KEY` (64 hex chars) in Render Environment.
   - Provision real `ADMIN`, `OPTOMETRIST`, `STORE_STAFF`, and `LAB_TECH` accounts in Neon and enroll TOTP MFA via `node server/scripts/provision-staff-mfa.js <email>`.
4. **Cutover Render Environment & `www` Redirect:**
   - Follow [`HOSTINGER-RENDER-DOMAIN-CUTOVER.md`](./HOSTINGER-RENDER-DOMAIN-CUTOVER.md) to set `PUBLIC_DOMAIN_CONNECTED=true`, `PUBLIC_SITE_ORIGIN=https://spexlens.com`, `PUBLIC_WEBSITE_URL=https://spexlens.com`, `CORS_ORIGIN=https://spexlens.com,https://www.spexlens.com`, and redirect `www.spexlens.com` → `https://spexlens.com`.

### Priority 2 — Commercial Payments, Tax, Storage & Clinical Intake (Required Before Accepting Real Orders)
5. **Safaricom M-PESA Daraja 2.0:** Replace demo placeholder Till `889211`; configure `MPESA_ENVIRONMENT=LIVE`, `MPESA_SHORTCODE`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_WEBHOOK_SECRET`, and `MPESA_CALLBACK_URL=https://spexlens.com/api/webhooks/mpesa`.
6. **KRA eTIMS VSCU Fiscalization:** Corporate KRA registration (`EYE KART HEALTHCARE LIMITED`) ≠ live eTIMS integration; keep `TAX_PROVIDER=TEST` flagged until live `ETIMS_VSCU` credentials and KRA PIN confirmation are integrated.
7. **Private S3 / R2 Storage & Clinical Intake Gate:** Provision private object storage (`STORAGE_PROVIDER=S3`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) and obtain licensed optometrist + Kenya DPA sign-off before setting `LIVE_CLINICAL_INTAKE_ENABLED=true`.
8. **SMS & Courier Providers:** Configure `NOTIFICATION_PROVIDER=AFRICASTALKING` and `COURIER_PROVIDER=FARGO` or `G4S` once commercial contracts are active.

### Priority 3 — GO 04 Google Hub, Business Truth & Public Indexing
9. **GO 04 Gmail & Drive Activation:** Follow [`docs/google/LAUNCH.md`](../google/LAUNCH.md) with `spexlens1@gmail.com` (`GOOGLE_BUSINESS_CLIENT_ID`, `GOOGLE_BUSINESS_CLIENT_SECRET`, `GOOGLE_BUSINESS_REDIRECT_URI=https://spexlens.com/api/admin/google/oauth/callback`, `GOOGLE_TOKEN_ENCRYPTION_KEY`), validate in `sandbox` with test recipients first, and flip `GOOGLE_MODE=live` + `GOOGLE_LIVE_APPROVED=true` only after approval.
10. **Owner Confirmations & Media Rights:** Confirm phone, WhatsApp, opening hours, branches beyond Westlands Corner Plaza, studio product photography (replacing legacy UI-mockup thumbnails), and commercial licensing for GO 02 Aurora / hero portrait assets.
11. **Search Indexing Activation (Separate Commit):** Keep `X-Robots-Tag: noindex, nofollow` and `robots.txt` (`Disallow: /`) until all blockers above are cleared and the owner explicitly approves public indexing.
