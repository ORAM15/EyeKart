# GO 07 — Production & Staging Deployment Runbook

**Platform:** Spexlens Optical Commerce & Operations (`EYE KART HEALTHCARE LIMITED`)  
**Hosting:** Render Web Service (`render.yaml`, Node 22 / CommonJS)  
**Database:** Neon Managed PostgreSQL (`DATABASE_URL` pooled connection, Frankfurt region)

---

## 1. Infrastructure Specifications

| Component | Configuration | Notes |
| --- | --- | --- |
| **Compute (Render)** | Service `eyekart-web`, `env: node`, `plan: free`, `region: frankfurt`, `autoDeploy: false` | Same-origin Fastify server serves `/`, `/Stitch/*`, `/assets/*`, `/admin`, `/api/*`, `/health`, `/ready` |
| **Container Alternative** | `Dockerfile` (`node:22-alpine`, unprivileged `node` user, port `3001`) | Runs `cd server && npm ci --omit=dev --ignore-scripts`, `HEALTHCHECK /health` |
| **Database (Neon)** | Neon PostgreSQL (Frankfurt, free tier) | TLS strictly required (`DB_SSL=true`); Neon presents a publicly verifiable CA, so `DB_SSL_INSECURE_SKIP_VERIFY` must remain unset |
| **Build Command** | `cd server && npm ci --omit=dev` | Optional storefront CSS rebuild (dev): `npm run build:storefront` |
| **Start Command** | `node server/src/server.js` | Health probe path: `/health`; readiness probe path: `/ready` (checks DB, storage, config, outbox, and active catalog > 0) |

---

## 2. Environment Variable Classification

### A. Required in Hosted Production (`NODE_ENV=production`, `EYEKART_MODE=live`)

| Variable | Value / Requirement | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables HSTS, `Secure` cookies, production secret/TLS/CORS fail-fast gates |
| `EYEKART_MODE` | `live` | Disables demo simulator, demo exam reports, and demo fixture seeding |
| `PORT` / `HOST` | `10000` / `0.0.0.0` | Set in `render.yaml` |
| `TRUST_PROXY` | `1` (or `true`) | Required behind Render's TLS proxy so `req.ip` and `req.protocol` (`https`) resolve accurately for rate limits & CSRF origin checks |
| `DATABASE_URL` | `postgresql://...` (`sync: false`) | Set only in Render dashboard; SSL params stripped in `env.js` so `DB_SSL=true` stays authoritative |
| `DB_SSL` | `true` | Mandatory in production; server refuses boot if TLS is disabled or `rejectUnauthorized !== true` |
| `SESSION_SECRET` | `generateValue: true` (>= 32 chars) | Never use dev default |
| `COOKIE_SECRET` | `generateValue: true` (>= 32 chars) | Never use dev default |
| `STAFF_MFA_KEY` | 64 hex chars (`sync: false`) | Required in `live`/production to encrypt/decrypt staff TOTP secrets (`AES-256-GCM`) |
| `CORS_ORIGIN` | Exact `https://...` origin(s) (`sync: false`) | Comma-separated allowlist (e.g. `https://eyekart.onrender.com`). Wildcard `*` and `localhost` are rejected at boot in production |
| `PUBLIC_BRAND_NAME` | `Spexlens` | GO 05 brand authority |
| `PUBLIC_DOMAIN` | `spexlens.com` | Target production domain |
| `PUBLIC_DOMAIN_CONNECTED` | `"false"` (until GO 08) | Set to `"true"` only after DNS/TLS cutover |
| `PUBLIC_CONTACT_EMAIL` | `spexlens1@gmail.com` | Public contact/support address |

### B. Optional / Feature-Gated Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `STORAGE_PROVIDER` | `DISABLED` (staging preview) or `S3` (clinical live) | `LOCAL` is strictly forbidden in `live` or `production`. `S3` requires `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (and `S3_ENDPOINT` for Cloudflare R2) |
| `LIVE_CLINICAL_INTAKE_ENABLED` | `false` | Must remain `false` until private `S3` storage and clinical/privacy compliance are signed off |
| `DB_SSL_CA` / `DB_SSL_CA_PATH` | Unset | Custom CA certificate if migrating off Neon to a private CA Postgres |
| `PUBLIC_SITE_ORIGIN` | Unset | HTTPS origin without trailing slash used by `/sitemap.xml` once domain is connected |
| `PUBLIC_WEBSITE_URL` | Unset | Explicit public URL override |
| `SMTP_FROM` / `SMTP_SENDER_NAME` / `SMS_SENDER_ID` | `spexlens1@gmail.com` / `Spexlens` | Outbound branding headers |
| `AUTH_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_WINDOW_MS` | `5` / `60000` in prod | Auth endpoint throttling |

### C. Disabled / Deferred in GO 07

| Variable | GO 07 Setting | Reason |
| --- | --- | --- |
| `MPESA_ENVIRONMENT` | `DISABLED` | Live Daraja (`LIVE` or `SANDBOX`) requires Safaricom credentials (`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_SHORTCODE`, `MPESA_CALLBACK_URL`, optional `MPESA_WEBHOOK_SECRET`) |
| `NOTIFICATION_PROVIDER` | `TEST` | Live SMS requires `AFRICASTALKING` credentials |
| `COURIER_PROVIDER` / `TAX_PROVIDER` | `TEST` | Live logistics (`FARGO`/`G4S`) and KRA `ETIMS_VSCU` require commercial middleware |
| `GOOGLE_*_ENABLED`, `GA4_ENABLED` | `false` | Reserved for GO 04 merge (PR #123); see [GO07-GO04-HANDOFF.md](./GO07-GO04-HANDOFF.md) |
| `DEMO_RESET_MAILBOX` | Unset in prod | Demo-only local `.test` reset/invitation mailbox; never active in `production` or `live` |

---

## 3. Database Migration, Catalog Import, Backup & Rollback Runbook

### 3.1 Pre-Migration Backup (Mandatory on Existing Neon DB)
Before running migrations or imports against a shared/staging/production database:
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "spexlens_pre_go07_$(date +%Y%m%d_%H%M%S).dump"
```
Also verify a Neon point-in-time branch/snapshot in the Neon Console.

### 3.2 Idempotent Schema Migration (`001`–`013`)
```bash
npm run db:migrate
# Executes: node server/src/db/schema.js
```
- Acquires `pg_advisory_xact_lock(154577529, 1)` inside a single transaction so concurrent deploys serialize safely.
- Tracks applied versions (`001-bootstrap` through `013-lens-prices-pr119`) with SHA-256 checksums in `eyekart_schema_migrations`.
- Re-runs are idempotent no-ops; any checksum mismatch aborts loudly without partial writes.

### 3.3 Catalog-Only Import (NEVER Run `db:seed` in Staging/Production!)
> **WARNING:** Never run `npm run db:seed` (`server/src/db/seed.js`) against staging or production! `seed.js` inserts dev accounts with public demo passwords and synthetic clinic schedules.

Use **only** the catalog-only importer (`server/src/db/seedCatalog.js`):
1. Dry-run verification (no DB writes):
   ```bash
   npm run db:seed:catalog -- --dry-run
   ```
   Verify all 13 SKUs, 32 variants, and the `EK-902` = `KSh 18,500` approved-price lock pass validation.
2. Apply idempotent catalog import:
   ```bash
   npm run db:seed:catalog
   ```
   (Or via authenticated `ADMIN` UI in `/admin` → **Products → Catalog import** when running in authorized operations mode.)
3. Verify readiness:
   - `GET /api/products` returns `total: 13`.
   - `GET /ready` returns HTTP `200` (`checks.catalog.productCount >= 13`).

### 3.4 Expand-Compatible Rollback Procedure
GO 07 migrations (`001`–`013`) are additive/expand-compatible (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, and `lens_prices` seed updates):
1. **Application Rollback (Zero-Data-Loss):** Redeploy the prior commit in Render (`autoDeploy: false` prevents unexpected auto-rolls). Older application builds ignore new additive columns/tables.
2. **Lens Pricing Revert (if commercial rates change):** Update rates cleanly via `PATCH /api/admin/lens-prices` or `/admin` → **Products → Lens prices** (audited in `audit_logs`).
3. **Full DB Restore (Catastrophic Recovery):** Restore the pre-migration `pg_dump` snapshot into a fresh Neon branch and repoint `DATABASE_URL`:
   ```bash
   pg_restore --dbname="$NEW_DATABASE_URL" --no-owner --no-acl spexlens_pre_go07_YYYYMMDD_HHMMSS.dump
   ```

---

## 4. Free-Tier Operational Constraints (Render & Neon)

- **Render Free Tier Cold-Start:** Services spin down after ~15 minutes of inactivity; the first request after idle takes **30–60 seconds** while Fastify boots and warms the PostgreSQL pool (`DB_CONNECTION_TIMEOUT_MS=5000`). Uptime monitors or customer previews should expect an initial warm-up delay.
- **Ephemeral Disk:** Render's container filesystem is ephemeral and wiped on every deploy/restart. `STORAGE_PROVIDER=LOCAL` is blocked at boot in `live`/`production`. Prescription/document uploads require S3/Cloudflare R2 (`STORAGE_PROVIDER=S3`).
- **Rate Limiting Scope:** `MemoryRateLimitStore` (`server/src/middleware/rateLimit.js`) is single-process in-memory; sufficient for single-instance free/starter Render web service, requires Redis store before multi-instance horizontal scaling.
- **Neon Free Tier:** Enforce `DB_POOL_MAX=20` (or lower, e.g., `10`, on small compute) and `DB_IDLE_TIMEOUT_MS=30000`. Monitor Neon compute-hour and storage quotas before commercial launch.

---

## 5. GO 08 Domain, HTTPS & Indexing Activation Sequence (`spexlens.com`)

**Pre-launch invariant:** GO 07 ships with `X-Robots-Tag: noindex, nofollow` on all responses and `GET /robots.txt` returning `User-agent: *\nDisallow: /\n` unconditionally.

Execute **GO 08** only after owner commercial sign-off and all [GO07-OWNER-ACTIONS.md](./GO07-OWNER-ACTIONS.md) blockers are closed:
1. **DNS & TLS Cutover:** Point `spexlens.com` (and `www.spexlens.com` redirect) to Render custom domain; verify Render-managed Let's Encrypt TLS certificate is active.
2. **Environment Activation (Render Dashboard):**
   - Set `PUBLIC_DOMAIN_CONNECTED=true`
   - Set `PUBLIC_SITE_ORIGIN=https://spexlens.com`
   - Set `CORS_ORIGIN=https://spexlens.com` (and remove temporary staging origins once retired)
   - Set `MPESA_CALLBACK_URL=https://spexlens.com/api/webhooks/mpesa`
   - Update Google OAuth Authorized JavaScript Origins (when PR #123 is active) to include `https://spexlens.com`.
3. **Crawler & Sitemap Activation (Separate GO 08 Commit):**
   - Enable indexable `robots.txt` (`Allow: /`, `Disallow: /api/`, `Disallow: /admin`, plus `Sitemap: https://spexlens.com/sitemap.xml`) and restrict `X-Robots-Tag: noindex, nofollow` to `/api/*`, `/admin*`, and protected transactional/account/clinical pages (keeping the 13 public pages in `sitemap.xml` indexable).
4. **Post-Cutover Verification:**
   - Verify `https://spexlens.com/ready` returns `200`.
   - Verify `https://spexlens.com/sitemap.xml` rewrites `<loc>/` to `<loc>https://spexlens.com/`.
   - Verify CSRF/CORS rejects foreign origins and accepts `https://spexlens.com` credentialed writes.
   - Submit `https://spexlens.com/sitemap.xml` in Google Search Console (`spexlens1@gmail.com`).
