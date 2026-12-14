# GO 07 — Consolidated Owner Actions (`EYE KART HEALTHCARE LIMITED` / `Spexlens`)

**Primary Owner Contact:** `spexlens1@gmail.com`  
**Legal Entity:** `EYE KART HEALTHCARE LIMITED` (`PVT-8LU79RXX`, incorporated 5 May 2022, Kenya)  
**Purpose:** Consolidates every credential, business confirmation, database provisioning step, and legal/asset sign-off required from the business owner. **Never paste passwords, API keys, refresh tokens, or OTPs into chat or git — enter secrets exclusively in Render / Neon dashboards or run CLI tools on an authorized host.**

---

## 1. Hosting, Database & Security Secrets (Required for Hosted Staging/Live Boot)

| ID | Action | Where | Verification |
| --- | --- | --- | --- |
| **OWN-01** | Provision / confirm Neon PostgreSQL connection string (`DATABASE_URL`) and ensure `DB_SSL=true` | Render → `eyekart-web` → Environment | `GET /health` returns `200`; DB check in `/ready` returns `status: "ok"` |
| **OWN-02** | Generate and set `STAFF_MFA_KEY` (64 hexadecimal characters = 32-byte AES-256-GCM key) alongside Render-generated `SESSION_SECRET` and `COOKIE_SECRET` | Render → `eyekart-web` → Environment | Server boots cleanly in `NODE_ENV=production` without `[Security Fatal]` |
| **OWN-03** | Set `CORS_ORIGIN` to the exact active HTTPS origin(s) (e.g. `https://eyekart.onrender.com`, later adding `https://spexlens.com`) | Render → `eyekart-web` → Environment | Same-origin & allowlisted writes pass CSRF/CORS; foreign origins get `403` |
| **OWN-04** | Take pre-migration Neon backup, run `npm run db:migrate`, preview `npm run db:seed:catalog -- --dry-run`, then run `npm run db:seed:catalog` (NEVER `db:seed`) | Authorized operator shell with `DATABASE_URL` | `GET /api/products` returns `13` frames; `GET /ready` returns `200` (`checks.catalog.productCount >= 13`) |
| **OWN-05** | Create real `ADMIN` and operational staff users (`OPTOMETRIST`, `STORE_STAFF`, `LAB_TECH`) in production DB and enroll TOTP MFA for every staff account via `node server/scripts/provision-staff-mfa.js <email>` | Authorized operator shell | Staff can sign in at `/admin` with authenticator TOTP; recovery codes stored offline |

---

## 2. Catalog, Pricing & Commercial Approvals

| ID | Action | Current State | Required Owner Decision |
| --- | --- | --- | --- |
| **OWN-06** | Approve canonical 13-SKU frame catalog and KES prices (including `EK-902` = **KSh 18,500**) | Encoded in `assets/js/catalog-data.js` and `server/src/db/seedCatalog.js` (`EK-902` price-locked) | Confirm frame catalog, stock quantities, and prices prior to live sales |
| **OWN-07** | Approve optical lens pricing schedule | Migration `013-lens-prices-pr119` sets: Single Vision `0`, Digital Non-Rx Screen `KSh 1,800`, Anti-Fatigue `KSh 1,800`, Free-Form Progressive `KSh 8,500`, Index `1.61` `KSh 5,000`, bundled coatings `KSh 0` | Confirm commercial lens tariff or adjust via `/admin` → **Products → Lens prices** |

---

## 3. External Payment, Tax, Storage & Messaging Providers

| ID | Action | Current GO 07 State | Required Owner Execution |
| --- | --- | --- | --- |
| **OWN-08** | **Safaricom M-PESA Daraja 2.0** onboarding for `EYE KART HEALTHCARE LIMITED` | `MPESA_ENVIRONMENT=DISABLED` (fail-closed in `live`) | Obtain live Paybill/Till & Daraja credentials (`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_SHORTCODE`, `MPESA_CALLBACK_URL`, optional proxy `MPESA_WEBHOOK_SECRET`), replacing demo placeholder Till `889211` |
| **OWN-09** | **KRA eTIMS VSCU** fiscalization onboarding | `TAX_PROVIDER=TEST` (16% VAT-inclusive math verified; **KRA corporate registration ≠ live eTIMS integration**) | Obtain KRA PIN confirmation, eTIMS VSCU device/control unit credentials, and live fiscalization middleware before issuing live tax invoices |
| **OWN-10** | **Private S3 / Cloudflare R2 Object Storage** | `STORAGE_PROVIDER=DISABLED` (`LOCAL` forbidden in prod) | Provision private bucket (`af-south-1` or R2) and set `STORAGE_PROVIDER=S3`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (`S3_ENDPOINT` if R2) |
| **OWN-11** | **Live Clinical Intake & Privacy Sign-Off** | `LIVE_CLINICAL_INTAKE_ENABLED=false` (fail-closed `503 CLINICAL_INTAKE_DISABLED`) | Enable `LIVE_CLINICAL_INTAKE_ENABLED=true` only after `S3` storage, licensed optometrist roster, OCK license numbers, and Kenya Data Protection Act clinical consent/retention policies are approved |
| **OWN-12** | **SMS / WhatsApp / Courier Logistics Providers** | `NOTIFICATION_PROVIDER=TEST`, `COURIER_PROVIDER=TEST` | Provision Africa's Talking (`AFRICASTALKING`) SMS sender ID (`Spexlens`) and Nairobi courier SLA (`FARGO`/`G4S`) credentials |

---

## 4. Business Truth & Legal Policy Confirmations (`businessAuthority.js`)

The following items are explicitly marked `null` / `unconfirmed` in `server/src/config/businessAuthority.js` and `assets/js/business-authority.js` and must NEVER be fabricated:
- **OWN-13:** Confirm official customer support telephone number and WhatsApp Business number (legacy placeholder `+254 700 393 527` removed from 404/live assertions).
- **OWN-14:** Confirm official opening hours and physical branch list beyond **Corner Plaza Building, 4th Floor, Westlands, Nairobi, Kenya**.
- **OWN-15:** Confirm licensed optometrist names, OCK registration numbers, and clinic scheduling slots (`clinics` / `appointment_slots` in production DB).
- **OWN-16:** Confirm and publish legal policy copy (Privacy Policy, Terms & Conditions, Warranty Protocol, Data Protection Officer contact) via `/admin` → **Website content** or legal panels.

---

## 5. Brand & Commercial Asset Rights Confirmation

| ID | Asset Area | Current State | Owner Action |
| --- | --- | --- | --- |
| **OWN-17** | **Spexlens Brand Wordmark & Studio Photography** | Temporary typographic SVG wordmark (`assets/images/spexlens-wordmark.svg`); legacy UI-mockup thumbnails flagged in `businessAuthority.js` | Supply final approved Spexlens brand logo and commercial studio product photography for the 13 frames |
| **OWN-18** | **GO 02 Aurora / Glow Media Assets** | WebM/MP4/WebP coastal & optical opening assets in `assets/aurora/` (PR #130) | Confirm commercial licensing/rights ownership for all GO 02 Aurora video/poster media and hero carousel portraits (`assets/img/hero-carousel-*`) before commercial launch |

---

## 6. Deferred Ecosystem & Domain Cutover (GO 04 & GO 08)

- **OWN-19 (GO 04 / PR #123):** Follow `docs/google/GO04-OWNER-ACTIONS.md` (on `feature/go04-google-business-ecosystem`) under Google Cloud Project **"Spexlens Business Platform"** (`spexlens1@gmail.com`) to create OAuth clients & refresh tokens for GIS Sign-In, Gmail, and Google Drive, then merge PR #123 after GO 07.
- **OWN-20 (GO 08 / `spexlens.com`):** Execute DNS/TLS cutover, set `PUBLIC_DOMAIN_CONNECTED=true`, `PUBLIC_SITE_ORIGIN=https://spexlens.com`, update `CORS_ORIGIN`, and approve the separate GO 08 commit enabling `robots.txt` (`Allow: /`) and Search Console indexing.
