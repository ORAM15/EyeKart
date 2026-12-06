# EyeKart engineering ledger

Start with the [shared release ledger](MASTER-LEDGER.md) for assignments, priorities and acceptance criteria.

Core checkpoint `0eb3b46` is published on [`enterprise/core` (PR #39)](https://github.com/ORAM15/EyeKart/pull/39). The owner demo and storefront reconciliation are on [`enterprise/integration` (PR #40)](https://github.com/ORAM15/EyeKart/pull/40), reconciled with main `3ced417` including PRs #38 and #46. The latest PR checks are the source for current remote CI status.

| Tasks | Owner | State | Scope and evidence |
| --- | --- | --- | --- |
| A01–A02 | Codex | Verified in demo | Existing Fastify, PostgreSQL, Stitch and ThreeUI architecture retained. `/health`, `/ready`, `/api/products` and `/admin` verified locally. |
| B01 | Codex / owner | Demo restore verified | Synthetic prior-schema `pg_dump`, SHA-256 and isolated `pg_restore` succeeded. Managed restore and recovery objectives require provider access. |
| B02–B03 | Codex | Verified locally | Serialized checksummed migrations, repeatable seed, readiness and production TLS checks. Live mode rejects seeded data and simulator access. |
| C01–C05 | Codex | Demo controls verified | Role-scoped sessions and clinical records, administrative CSP, staff TOTP, MFA recovery codes, isolated password reset and session revocation. Independent release privacy and security review remains open. |
| D01–D05 | Codex | Catalog demo verified | Owner-editable frames, variants and lens rates, DB search and facets, sellable stock and audited inventory adjustments. Stock is allocated at SKU level. POS reconciliation requires an approved integration. |
| E01–E05, E07 | Codex / Muse | Commerce demo verified | Server cart, authoritative quotes, transactional reserves, isolated simulated settlement, dispatch and order tracking. Includes capped promotions and moderated purchase reviews. |
| G01–G09 | Codex | Operations demo verified | Responsive owner and clinical consoles backed by SQL, covering inventory, orders, appointments, staff, examination reports, prescription review, published website copy and promotions. |
| I01–I02, I05 | Codex | Demo providers verified | Leased notification outbox, persisted fulfillment and authenticated tracking. Provider activation requires approved credentials and operations policy. |
| K01–K05 | Codex / QA | CI and local evidence published | See [QA evidence](QA.md) and the [independent defect register](QA_REGISTER.md) for individual revisions, local browser results and open checks. |
| F, H | Muse / Codex | In integration review | Muse [PR #42](https://github.com/ORAM15/EyeKart/pull/42) reconciled with authenticated storefront views. See [Wave 2 evidence](STOREFRONT-WAVE2.md) and [storefront task ledger](TASKS.md). |
| C06, B04–B06, K06 | Owner / Codex | Release dependencies | Approved deployment, verified live providers, [clinical data and privacy review](CLINICAL-DATA-REVIEW.md), managed restore and physical VTO device validation remain external release gates. |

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

- Set `TEST_DB_PORT` and `TEST_DB_PASSWORD` for a disposable `eyekart_test` database. `npm test` recreates the EyeKart tables in that database. See [QA evidence](QA.md) for the current regression count and CI links.
- Follow [Windows setup](WINDOWS-DEMO.md) for a local owner demo with synthetic data. The [QA evidence](QA.md) includes actual Chromium screenshots of the owner console, checkout and tracking.
- Use [API contracts](CONTRACTS.md) to coordinate shared request and response formats. Review changes through PR #40 before approving a release.

Storefront baseline and prior evidence are preserved in [STOREFRONT-BASELINE.md](STOREFRONT-BASELINE.md). PR #38 is included in the integration branch.

Muse Wave 2 details are in [STOREFRONT-WAVE2.md](STOREFRONT-WAVE2.md).
