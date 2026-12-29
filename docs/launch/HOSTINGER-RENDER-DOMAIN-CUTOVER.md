# Hostinger DNS & Render Custom Domain Cutover Guide (`spexlens.com`)

**Legal Entity:** `EYE KART HEALTHCARE LIMITED` (`PVT-8LU79RXX`, Kenya)  
**Trading Name / Contact:** `Spexlens` / `spexlens1@gmail.com`  
**Render Service:** `eyekart-web` (`https://eyekart-web.onrender.com`, Frankfurt region, Node runtime)  
**Database:** External Neon PostgreSQL (Frankfurt, TLS verified via `DB_SSL=true`)  
**Security Rule:** Enter secrets, tokens, and dashboard changes directly in the Hostinger, Render, Google Cloud, and Safaricom portals. **Never paste passwords, OTPs, API keys, or connection strings into chat or git.**

---

## 1. Verified Hostname & DNS Discovery (Live Checks)

Observed public DNS and HTTPS checks on **2026-12-29**:

| Target | DNS Resolution | HTTPS `/health` | HTTPS `/ready` | Notes |
| --- | --- | --- | --- | --- |
| `eyekart-web.onrender.com` | `gcp-us-west1-1.origin.onrender.com.cdn.cloudflare.net` (`216.24.57.16`, `216.24.57.18`) | **200 OK** (`x-render-origin-server: Render`, `x-eyekart-mode: live`) | **200 OK** (`ready: true`, `mode: "live"`) | Authoritative Render service hostname defined in [`render.yaml`](../../render.yaml). |
| `eyekart.onrender.com` | Render edge (`216.24.57.16`, `216.24.57.18`) | **404 Not Found** | — | Not an active service (`render.yaml` comment updated from `eyekart.onrender.com` to `eyekart-web.onrender.com`). |
| `spexlens.com` | `A -> 216.24.57.1`; `NS -> atlas.dns-parking.com`, `hyperion.dns-parking.com`; `TXT -> "v=spf1 -all"`; `MX -> 0 (root)` | **200 OK** (`x-render-origin-server: Render`) | **200 OK** (`ready: true`, `mode: "live"`, `catalog.productCount: 0`) | Apex `A` record has already transitioned from Hostinger parking (`2.57.91.91`) to Render (`216.24.57.1`), with `TXT`/`MX` preserved. |
| `www.spexlens.com` | `CNAME -> eyekart-web.onrender.com` (`216.24.57.16`, `216.24.57.18`) | **200 OK** (`x-render-origin-server: Render`) | **200 OK** | Live TLS certificate and Render routing active. |

---

## 2. Exact Hostinger DNS Zone Records (Keep `TXT` & `MX` Intact)

In **Hostinger hPanel → Domains → `spexlens.com` → DNS / Nameservers**:

1. **Nameservers (leave unchanged):**
   - `atlas.dns-parking.com`
   - `hyperion.dns-parking.com`
2. **Required Web Routing Records:**
   | Type | Name / Host | Target / Value | TTL | Action |
   | --- | --- | --- | --- | --- |
   | `A` | `@` | `216.24.57.1` | `300` (or `3600`) | Point apex `spexlens.com` to Render's load balancer (remove any old `2.57.91.91` parking `A`/`AAAA` records if present). |
   | `CNAME` | `www` | `eyekart-web.onrender.com` | `300` (or `3600`) | Route `www.spexlens.com` to Render service hostname. *(If an apex `ALIAS` record is ever preferred by Render over `A 216.24.57.1`, follow Render's Custom Domain verification panel; do not combine `A` and `ALIAS` on `@`.)* |
3. **Preserve Existing Mail & SPF Records (DO NOT DELETE):**
   | Type | Name | Value | Purpose |
   | --- | --- | --- | --- |
   | `TXT` | `@` | `"v=spf1 -all"` | Existing SPF policy (update only if custom-domain outbound mail is later authorized). |
   | `MX` | `@` | `0 (root)` (existing Hostinger record) | Preserve existing zone MX entry unless switching domain email hosting. |

---

## 3. Render Service Configuration, Custom Domain & Canonical Redirect

In **Render Dashboard → `eyekart-web`**:

### A. Build, Start & Health Check (`render.yaml`)
- **Build Command:** `cd server && npm ci --omit=dev --ignore-scripts`
- **Start Command:** `node server/src/server.js`
- **Health Check Path:** `/ready` (liveness `/health` also active)
- **Auto-Deploy:** `"off"` (manual/controlled releases after CI passes)
- **Prelaunch Gate (`PRELAUNCH=true`):** Controlled release flag documented in [`docs/launch/OPERATIONS.md`](./OPERATIONS.md) and enforced by [`server/src/prelaunch.js`](../../server/src/prelaunch.js) (serves `prelaunch.html` + allowlisted public browse/branding assets while blocking mutations and keeping `robots.txt` `Disallow: /`). Set `PRELAUNCH=false` only when full live commerce is approved.

> **Important Production DB Rule:** In `NODE_ENV=production`, [`server/src/server.js`](../../server/src/server.js) intentionally skips automatic schema migration (`Automatic schema migration skipped`). Before/during deployment of this release, an authorized operator must take a Neon snapshot and run:
> ```sh
> npm run db:migrate
> npm run db:seed:catalog -- --dry-run
> npm run db:seed:catalog
> ```
> **Never** run `npm run db:seed` against a live database (`seed.js` refuses live mode and exists only for isolated demo fixtures).

### B. Custom Domains & Canonical Host Redirect
1. Open **Render → `eyekart-web` → Settings → Custom Domains**.
2. Confirm both `spexlens.com` (primary) and `www.spexlens.com` show **Verified** and **TLS Certificate Issued**.
3. Configure `www.spexlens.com` as a **Redirect to `https://spexlens.com`** in Render Custom Domains.
   - **Why canonical redirect matters:** [`server/src/routes/auth.js`](../../server/src/routes/auth.js) sets the `eyekart_session` cookie with `httpOnly: true`, `secure: config.isProd`, `sameSite: 'lax'`, and no `Domain` attribute (host-only cookie). Redirecting `www.spexlens.com` → `https://spexlens.com` prevents customer session or guest cart cookies from splitting across two hostnames.

---

## 4. Environment Variables for `spexlens.com` Cutover (Render Dashboard)

Set these in **Render → `eyekart-web` → Environment** (secret values are entered manually in the dashboard only):

### A. Origin, Brand & Cookie / CSRF Alignment
| Variable | Cutover Value | Code Reference / Validation |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables `Secure` cookies, strict TLS check, HSTS (`max-age=31536000; includeSubDomains`). |
| `EYEKART_MODE` | `live` | Disables demo simulator & demo exam mockups. |
| `TRUST_PROXY` | `1` | Required behind Render's TLS proxy so `req.protocol === 'https'` for `requestOriginIsTrusted` CSRF checks in [`auth.js`](../../server/src/middleware/auth.js). |
| `PUBLIC_BRAND_NAME` | `Spexlens` | Authoritative trading name (`businessAuthority.js`). |
| `PUBLIC_DOMAIN` | `spexlens.com` | Authoritative domain (`businessAuthority.js`). |
| `PUBLIC_DOMAIN_CONNECTED` | `true` | Switches `businessAuthority.js` `customerFacing.website` to `https://spexlens.com`. |
| `PUBLIC_SITE_ORIGIN` | `https://spexlens.com` | Validated on boot in [`app.js`](../../server/src/app.js) (must be `https://` with **no trailing slash**). |
| `PUBLIC_WEBSITE_URL` | `https://spexlens.com` | Explicit canonical public URL for links/templates. |
| `PUBLIC_CONTACT_EMAIL` | `spexlens1@gmail.com` | Official contact & notification sender identity. |
| `PRELAUNCH` | `false` (once fully open; `true` during controlled preview) | Enforces [`prelaunch.js`](../../server/src/prelaunch.js) gate when `true` (`EYEKART_MODE=live`, payments/clinical/Google disabled). |
| `CORS_ORIGIN` | `https://spexlens.com,https://www.spexlens.com` | **Never** use `*` or `localhost` in production (`env.js` fails closed). Include `https://eyekart-web.onrender.com` only if temporary smoke testing on the Render URL is still required. |

### B. External Callbacks (`https://spexlens.com/...`)
| Integration | Variable(s) to Update | Exact Value |
| --- | --- | --- |
| **Safaricom M-PESA Daraja 2.0** | `MPESA_CALLBACK_URL` | `https://spexlens.com/api/webhooks/mpesa` *(CSRF-exempt server-to-server webhook in `auth.js`; protected by `MPESA_WEBHOOK_SECRET` + Daraja STK query verification).* |
| **Google Business Hub (GO 04)** | `GOOGLE_BUSINESS_REDIRECT_URI` | `https://spexlens.com/api/admin/google/oauth/callback` *(Must match the Web Application OAuth client in Google Cloud Console for `spexlens1@gmail.com`).* |

### C. Pre-Launch Indexing Gate (Separate Owner Approval)
- By default, [`server/src/app.js`](../../server/src/app.js) emits `X-Robots-Tag: noindex, nofollow` and serves `Disallow: /` at `/robots.txt` regardless of `EYEKART_MODE=live`.
- **Keep `noindex` active** until all Launch Blockers in [`PRODUCTION-READINESS-AUDIT.md`](./PRODUCTION-READINESS-AUDIT.md) are signed off. Enabling public search indexing requires a separate, explicit owner-approved commit.

---

## 5. Cutover Verification & Rollback Plan

### Verification Checklist (Post-Deploy)
1. Confirm `nslookup spexlens.com` returns `216.24.57.1` and `nslookup www.spexlens.com` resolves to `eyekart-web.onrender.com`.
2. Verify `GET https://spexlens.com/health` returns `200 OK` (`x-eyekart-mode: live`, `strict-transport-security` present).
3. Verify `GET https://spexlens.com/ready` returns `200 OK` with `"database": { "status": "ok" }` and `"catalog": { "status": "ok", "productCount": 13 }`.
4. Verify `GET https://www.spexlens.com/` redirects `301`/`308` cleanly to `https://spexlens.com/`.
5. Verify browser sign-in, quote creation, and CSRF rejection from an untrusted `Origin` (`403 CSRF_VALIDATION_FAILED`).

### Rollback Procedure
- **Application Rollback:** In **Render → `eyekart-web` → Events / Deploys**, click **Rollback** to the previous known-good deploy. Keep Neon backups taken prior to `npm run db:migrate` (`001`–`014` are additive and preserve `001`–`013` checksums).
- **Domain / Origin Rollback:** In Render Environment, set `PUBLIC_DOMAIN_CONNECTED=false`, clear `PUBLIC_SITE_ORIGIN`, and ensure `CORS_ORIGIN` includes `https://eyekart-web.onrender.com`. In Hostinger DNS, revert `A @` / `CNAME www` only if Render ingress itself is being taken offline.
