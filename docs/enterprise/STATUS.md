# EyeKart engineering ledger

Base `7809ab5d2287a9ef505cd6e09a0d399204aacce2` from GitHub `main`. Worktree `/workspace/EyeKart-core`, branch `enterprise/core`. Release status **LOCAL DEMO VERIFIED · COMMERCIAL RELEASE NOT READY**.

| Tasks | Owner | State | Scope and evidence |
| --- | --- | --- | --- |
| A01–A02 | Codex | VERIFIED | Verified latest GitHub main and inspected the existing Fastify, PostgreSQL, Stitch and ThreeUI architecture. No repository AGENTS.md or open PR found. Local `/`, `/health`, `/ready`, `/api/products` and `/admin` served successfully. |
| B01 | Codex / owner | PARTIAL | Synthetic prior-schema `pg_dump`, SHA-256 and isolated `pg_restore` succeeded. The marker survived all eight forward migrations. Render/Neon private access and historical restoration evidence unavailable. |
| B02–B03 | Codex | VERIFIED locally | Fresh and upgraded PostgreSQL 16. Checksummed migrations serialized in a transaction. Live rejects seeded DB at startup and does not select demo payments. Strict TLS enforced in production config. |
| C01–C05 | Codex | PARTIAL | Cookie-authenticated role and state tests, bounded passwords, scoped clinical reads, least-privilege staff deactivation, administrative CSP, and dependency auditing. Staff MFA, reset/recovery, broader scanner coverage, and complete release authorization review remain. |
| D01–D05 | Codex | PARTIAL | Synthetic product/variant catalog and KES prices, simple DB filter/search, admin create/edit/publish/archive, audited adjustment and checkout reservation checks. Per-variant stock and live POS reconciliation remain. |
| E01–E05, E07 | Codex | VERIFIED core paths | Owned carts use existing services, DB quotes persist, checkout retries replay, same-frame quantities reserve together, demo payment allocates once, order queue and simulated delivery controls are connected, capped codes redeem transactionally, and sample reviews use completed orders and owner moderation. Current web checkout still needs Muse integration. |
| G01–G09 | Codex | VERIFIED core paths | Responsive operations shell, catalog/variants/stock, orders, scoped appointments, staff deactivate/reactivate, versioned demo examination reports and prescription review, website copy, promotions and SQL dashboard. Staff invitation/MFA, clinical file retention, live accounting, and richer CMS and reporting remain. |
| I01–I02, I05 | Codex | VERIFIED demo slices | Existing notification outbox now uses bounded leases and a manual owner drain. Simulated recovery test completed once. Existing fulfillment transitions drive persisted delivery and tracking. Live gateway, email, tax and external delivery are unverified. |
| K01–K05 | Codex | PARTIAL | Integration suite and CI configuration updated. Chromium verification at 360, 390, 768, 1024 and 1440 px. Existing ThreeUI build unchanged. Detailed evidence below. GitHub CI execution, full browser matrix, SLOs and independent security review are pending. |
| F, H | Muse | BLOCKED for integration | Codex left storefront sources and VTO assets to Muse. GitHub main unchanged during this work and no completed Muse branch or PR was supplied. |
| C06, B04–B06, K06 | Owner / Codex | BLOCKED for launch | Domain and deployment approvals, verified live storage/provider accounts, privacy review, restore/RPO evidence and physical VTO device verification. |

## Run the local demo

Use PostgreSQL 16 in an isolated database named `eyekart_demo`. For example, start a local PostgreSQL container mapped to loopback with `POSTGRES_DB=eyekart_demo` and a local development password. Set `EYEKART_MODE=demo`, `DB_HOST=127.0.0.1`, `DB_PORT`, `DB_NAME=eyekart_demo`, `DB_USER` and `DB_PASSWORD`. Use the example configuration as a reference.

1. `npm ci --ignore-scripts --prefix server`
2. `npm run db:migrate`
3. `npm run db:seed`
4. `npm start`
5. Open `/admin`.

The seed creates demo data only in the explicit demo configuration and preserves operator edits on subsequent runs. Use a fresh database to reset the demo. The synthetic fixtures include 13 frames with variants, 26 orders and simulated payment attempts, 6 booked appointments, examination and prescription examples, and a capped promotion, and three review examples. Appointments are initially relative to seed time. Use **Open slot** in Admin to extend availability.

| Account | Demo sign-in only |
| --- | --- |
| Administrator | `dev-admin@eyekart.test` / `EyeKartDevAdmin2026!` |
| Assigned optometrist | `dev-optom@eyekart.test` / `EyeKartDevOptom2026!` |
| Customer | `dev-customer@eyekart.test` / `EyeKartDevCustomer2026!` |

## Evidence and next dependencies

- Set `TEST_DB_PORT` and `TEST_DB_PASSWORD` for a disposable `eyekart_test` database. `npm test` recreates the EyeKart tables in that separate database. The 16-test suite passed on Node 22 and 24 with zero failures or skips. It verifies role scope, metrics, catalog publishing, variant pricing, checkout reservations and retries, promotion cap concurrency, CMS publication, clinical report revisions, nonoverlapping slots, guest-cart persistence, delivery transitions, review moderation and outbox recovery.
- Chromium tested sign-in, sidebar, live SQL charts, new draft, stock adjustment, publishing, public catalog lookup, archiving, dark theme, clinical report saving and clinical role restrictions. Tests used synthetic local records. Axe reported zero violations under the selected WCAG 2.x rules on sign-in, overview, the catalog dialog and clinical workspace.
- Built the existing ThreeUI package with `npx --no-install vite build`. The committed JS/CSS bundle matched the rebuild.
- Dependency audit found no high or critical findings in the checked lockfiles. The backend still has two moderate findings in transitive glob/minimatch dependencies from @fastify/static. The ThreeUI audit reported zero findings.
- Synced branch base and verified no open GitHub PR. Shared path ownership and additive API contracts are in `CONTRACTS.md`.
- No paid services, external notifications, live payments, production database writes or deployment actions. All code changes remain in the isolated local branch for owner review.

Storefront baseline and prior evidence are preserved in [STOREFRONT-BASELINE.md](STOREFRONT-BASELINE.md). PR #38 is included in the integration branch.

Muse Wave 2 details are in [STOREFRONT-WAVE2.md](STOREFRONT-WAVE2.md).
