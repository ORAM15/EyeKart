# GO 07 Database Migration Plan & Production Neon Runbook

**Migration Runner:** `server/src/db/schema.js` (`runMigrations()`)  
**Locking Mechanism:** PostgreSQL transaction-scoped advisory lock `pg_advisory_xact_lock(154577529, 1)`  
**Tracking Table:** `eyekart_schema_migrations (version TEXT PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at TIMESTAMPTZ NOT NULL)`

---

## 1. Versioned Migration Inventory (`001` – `013`)

| Version | Source | Purpose | Expand-Compatible? |
| --- | --- | --- | --- |
| `001-bootstrap` | `schema.js` | Legacy column upgrades (`ALTER TABLE IF EXISTS ... ADD COLUMN IF NOT EXISTS`), base 26 tables (`IF NOT EXISTS`), scoped `uq_appointments_idemp`, constraints | Yes |
| `002-runtime` | `schema.js` | Seed canonical `roles` (`CUSTOMER`, `STAFF`, `STORE_STAFF`, `LAB_TECH`, `OPTOMETRIST`, `ADMIN`) + create `eyekart_demo_dataset` marker table | Yes |
| `003-checkout-quotes` | `schema.js` | Create `checkout_quotes` table & expiry index for persistent server quote snapshots | Yes |
| `004-user-profile` | `schema.js` | Idempotent `users.default_shipping_address` and `users.preferences` | Yes |
| `005-demo-exam-reports` | `schema.js` | Create `demo_exam_reports` (used in `demo` mode only) | Yes |
| `006-owner-content-promotions` | `schema.js` | Create `site_content_versions`, `promotions`, and add `orders.promotion_code` + `orders.discount_amount DEFAULT 0` | Yes |
| `007-outbox-leases` | `schema.js` | Add `notification_outbox.lease_until` + `lease_token` and outbox/practitioner indexes | Yes |
| `008-product-reviews` | `schema.js` | Create `product_reviews` table & feed index | Yes |
| `009-staff-mfa` | `migrations/staffMfa.js` | Add `sessions.staff_mfa_verified DEFAULT FALSE`, `staff_mfa_credentials`, `staff_mfa_recovery_codes` | Yes |
| `010-fulfillment-defaults` | `migrations/fulfillmentDefaults.js` | Replace legacy demo carrier/rider defaults with `'Manual delivery'` / `NULL` and scrub legacy demo strings | Yes (cleans demo defaults only) |
| `011-lens-prices` | `migrations/lensPrices.js` | Create `lens_prices` table and populate baseline minor-cent rows | Yes |
| `012-password-reset` | `migrations/passwordReset.js` | Create `password_reset_tokens` table | Yes |
| `013-lens-prices-pr119` | `migrations/lensPricesPR119.js` | Remove dead `'Digital Free-Form Progressive'` (12,500), upsert owner-approved PR #119 prices (`Free-Form Progressive` 8,500, `'1.61'` 5,000, panel aliases, bundled default coatings 0) | Yes (idempotent upsert) |

> **Checksum Invariant:** Never edit an already-applied migration's SQL string after it has been applied to any shared/production database; `runMigrations()` verifies SHA-256 checksums and aborts on drift. Always append a new migration version (as done with `013-lens-prices-pr119`).

---

## 2. Local PostgreSQL 18 Verification Evidence

Verified on local PostgreSQL 18.4 (`127.0.0.1:5432`, `-U postgres`) using three isolated databases while leaving `eyekart` and `eyekart_dev` untouched:

1. **Fresh Install + Concurrent Locking + Idempotency (`eyekart_go07_test`):**
   - `Promise.all([runMigrations(), runMigrations()])` -> `[13, 0]` (only one transaction applied `001`–`013`; second waited on `pg_advisory_xact_lock` and returned `[]`).
   - Subsequent `runMigrations()` -> `applied: []`.
   - `seedCatalog.js --dry-run` -> `plannedStatements: 60`, `statements: 0` (no DB write).
   - `seedCatalog.js` run 1 -> `13` products, `32` variants, `15` taxonomy inserted; run 2 -> `0` inserted, `13/32/15` updated.
   - `seed.js` run 1 -> `alreadySeeded: false`; run 2 -> `alreadySeeded: true`.
   - Authoritative pricing verified: `EK-902` plano default = `20300` KES, Rx control = `24800` KES, `Free-Form Progressive` + `1.61` = `32000` KES, dead `Digital Free-Form Progressive` rejected.
2. **Pre-Enterprise `origin/main` Upgrade + Backup/Restore (`eyekart_go07_upgrade_test`):**
   - Initialized with `origin/main:server/src/db/schema.js` + pre-existing `users`, `products` (`EK-902`), `orders` (`ORD-LEGACY-001`), and `fulfillments` (`EK-TRK-99999` with legacy demo defaults).
   - Ran GO 07 `runMigrations()` -> applied all 13 migrations (`001`–`013`); rerun applied `[]`.
   - Verified `legacy-owner@spexlens.com`, `EK-902` (`18500.00`), and `ORD-LEGACY-001` preserved; legacy fulfillment scrubbed to `carrier = 'Manual delivery'`, `rider_name = NULL`; `lens_prices` contains `1.61` (`500000`) and `Free-Form Progressive` (`850000`).
   - Executed `pg_dump` -> `DROP DATABASE` -> `CREATE DATABASE` -> `psql -v ON_ERROR_STOP=1`: verified `eyekart_schema_migrations = 13` and all restored records intact.
3. **Preview Database (`eyekart_go07_preview`):**
   - Migrated (`001`–`013`) and seeded (`seed.js`, versions `1`–`4`): `13` active products, `32` variants, `20` `lens_prices` rows.

---

## 3. Production Neon Expand-Compatible Deployment Runbook

> **Rule:** Never run `seed.js` against production Neon (`EYEKART_MODE=live` forbids it). Never point local tests at Neon.

### Step 1: Pre-Migration Backup (Mandatory)
1. Capture a Neon branch snapshot in the Neon console AND take a logical backup:
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "spexlens_pre_go07_$(date +%Y%m%d_%H%M%S).dump"
   ```
2. Verify row counts on critical existing tables (`users`, `products`, `orders`, `payment_attempts`).

### Step 2: Expand-Phase Migration Execution
Run migrations explicitly before switching Render traffic to the new release (migrations `001`–`013` are strictly additive / expand-compatible; existing `origin/main` code can continue reading old columns during rollout):
```bash
NODE_ENV=production EYEKART_MODE=live DB_SSL=true node server/src/db/schema.js
```
Expected result:
- `eyekart_schema_migrations` records `001-bootstrap` through `013-lens-prices-pr119`.
- Re-running `node server/src/db/schema.js` applies `0` migrations (idempotent).

### Step 3: Catalog-Only Sync (Optional / Explicit Confirmation Required)
If canonical catalog rows (`products` / `product_variants`) need syncing in production:
1. Preview first (zero DB connection):
   ```bash
   node server/src/db/seedCatalog.js --dry-run
   ```
2. Apply only with explicit operator confirmation:
   ```bash
   NODE_ENV=production EYEKART_MODE=live DB_SSL=true node server/src/db/seedCatalog.js --confirm-live
   ```
3. Confirm `EK-902` price remains `18500.00` and `GET /api/ready` returns `200` (`checks.catalog.status === "ok"`).

### Step 4: Rollback Procedure (Without Dropping Customer Data)
Because `001`–`013` only add tables/nullable or defaulted columns and never drop existing columns:
1. **Application Rollback (Zero-Data-Loss):** Redeploy the prior Render image/commit. Existing queries ignore additive tables (`checkout_quotes`, `staff_mfa_credentials`, `lens_prices`, `product_reviews`, `site_content_versions`, `promotions`) and nullable columns (`promotion_code`, `discount_amount`, `lease_until`, `lease_token`, `staff_mfa_verified`).
2. **Full Point-in-Time Restore (If Required):** Restore the pre-migration Neon branch snapshot or `pg_restore` from Step 1 into a clean Neon branch and swap `DATABASE_URL` in Render.
