<p align="center">
  <img src="assets/images/spexlens-wordmark.svg" alt="Spexlens" width="260">
</p>

<h1 align="center">Spexlens | EyeKart</h1>

<p align="center"><strong>Digital eyewear discovery and optical commerce for Kenya</strong></p>

<p align="center">
  <a href="https://spexlens.com/">Website</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#local-development">Development</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

[![CI](https://github.com/ORAM15/EyeKart/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ORAM15/EyeKart/actions/workflows/ci.yml)

## Overview

Spexlens is the consumer-facing eyewear platform developed for **EyeKart Healthcare Limited**, a Kenyan private limited company incorporated on 5 May 2022. The repository retains the original EyeKart engineering name. The project aims to make comparing eyewear, visualizing frames and understanding lens options easier, while giving the business a reliable operational system for catalog and inventory management.

The application combines a responsive storefront, web-based 3D product exploration and camera-based virtual try-on with a same-origin Fastify backend and a PostgreSQL commerce model. It deliberately separates the public browsing experience from authorization to accept real purchases or handle sensitive clinical information.

**Release status:** controlled public browsing, not a fully activated commercial or clinical service. Sample prices and products are illustrative. The public website is at [spexlens.com](https://spexlens.com/). See the [release runbook](docs/launch/OPERATIONS.md) and [baseline evidence](docs/maintainers/BASELINE.md). Status reflects the reviewed main baseline as of 25 December 2026, not a continuous production health check.

## Capabilities

| Area | Engineering scope | Reviewed release status |
| --- | --- | --- |
| Storefront | Responsive catalog, product exploration, editorial carousel and optional Aurora introduction | Public browsing preview; sample content |
| 3D and virtual try-on | GLB frame viewer, camera and photo-based fitting, face landmarks, WebGL rendering, worker path and fallback | Public visual preview; not a clinical measurement or prescription tool |
| Lens configuration | Lens options, server-side pricing and persisted checkout quotes | Implemented and tested with isolated data; public ordering closed |
| Commerce | Cart, inventory reservations, order lifecycle, payment abstraction, fulfillment | Implemented; simulated/local verification only, live purchasing disabled |
| Administration | Catalog, stock, orders, reviews, content, staff roles and audit workflow | Implemented; authorized staff access only |
| Identity | Database-backed sessions, role-based access, staff MFA and revocation | Implemented and tested; not a claim of independent certification |
| Integrations | M-PESA provider boundary, transactional Gmail and private Drive delivery, storage and notification adapters | Production providers disabled or gated pending authorization and operational verification |
| Analytics | Consent-controlled GTM/GA4, commerce events and deduplication | Merged and tested; production measurement disabled in reviewed release |
| Search | Separate corporate identity and indexing release proposal | [PR #139](https://github.com/ORAM15/EyeKart/pull/139), not included in this reviewed main baseline |

No customer adoption, fulfilled order volumes, medical accuracy, regulatory certification, uptime guarantee or real payment settlement is claimed.

## Architecture

```mermaid
flowchart TD
  Browser["Browser / storefront and staff console"]
  VTO["On-device VTO: MediaPipe + Three.js"]
  Static["Stitch panels, CSS, JS and 3D assets"]
  API["Fastify / same-origin REST API"]
  Auth["Sessions, RBAC and staff MFA"]
  Commerce["Catalog, pricing, inventory and orders"]
  Jobs["Durable notification and Google delivery"]
  DB[("PostgreSQL")]
  Providers["External provider adapters"]
  Browser --> Static
  Browser --> VTO
  Browser --> API
  API --> Auth
  API --> Commerce
  Auth --> DB
  Commerce --> DB
  Jobs --> DB
  Commerce -. "payment boundary" .-> Providers
  Jobs -. "when authorized" .-> Providers
```

PostgreSQL is the authoritative record for commerce. External services are optional destinations or provider boundaries, not replacements for the order database. The VTO pipeline processes camera or selected-photo landmarks in the browser; it is a visualization feature. The [enterprise architecture](docs/enterprise/GO07-ARCHITECTURE.md), [VTO engineering notes](docs/enterprise/GO03.md), and [Aurora verification](docs/go02/VERIFICATION-REPORT.md) explain the implementation and its limits.

### Stack

| Layer | Technology |
| --- | --- |
| Storefront | HTML, CSS, JavaScript, Tailwind CSS 3.4; committed static panels and service worker |
| 3D / AR | Three.js (vendored runtime and separate island dependency), GLB, MediaPipe Tasks Vision / WASM |
| 3D island | React 18, TypeScript, Vite 6, ThreeUI |
| Backend | Node.js 22, CommonJS, Fastify 5, node-postgres |
| Database | PostgreSQL; CI exercises versions 16 and 17 |
| Testing | Node.js test runner, PostgreSQL integration tests, optional Playwright browser suites |
| Hosting | Render web service, Neon PostgreSQL; custom domain managed separately |

### Repository map

| Path | Responsibility |
| --- | --- |
| [Stitch/](Stitch/) | Storefront HTML panels and visual flows |
| [assets/](assets/) | Shared frontend modules, styles, visuals, 3D models, vendor assets, admin console |
| [threeui-island/](threeui-island/) | Source and build dependencies for isolated React/ThreeUI experience |
| [server/src/](server/src/) | HTTP app, services, routes, configuration and database |
| [server/test/](server/test/) and [server/qa/](server/qa/) | Backend integration and staff workflow tests |
| [tests/](tests/) | Storefront regression, Google integration and analytics tests |
| [docs/](docs/) | Engineering records, decisions, release and operations guides |
| [render.yaml](render.yaml) | Reference for the existing deployment, not instructions to create a new service |

## Local development

Prerequisites: Git, Node.js 22 with npm, and a **dedicated local PostgreSQL** installation (16 or 17 matches CI). A recent Chromium-based browser is useful for VTO; a camera is optional. Run commands from the repository root on a trusted development computer.

> Never use a production database, production credentials, customer data, prescriptions or real payment providers for local work. Some integration tests drop tables and create test databases.

```bash
git clone https://github.com/ORAM15/EyeKart.git
cd EyeKart
npm ci --ignore-scripts
npm ci --prefix server --ignore-scripts
```

1. Create a new empty local database named `eyekart_demo_docs`, with a local role permitted to create the application's schema. Use your local PostgreSQL tools and authentication.
2. Inspect [`.env.example`](.env.example) and create an ignored root `.env` containing **only local settings**. Never paste a live environment file into the repository.
3. Set development mode (`NODE_ENV=development`, `EYEKART_MODE=demo`, `PRELAUNCH=false`), the loopback host, local port (e.g. 3001), and `DB_SSL=false` only for the local database. Use `DATABASE_URL` or the discrete DB variables for that new database; leave any other database URI unset. Configure independent local session/cookie secrets and a matching loopback `CORS_ORIGIN`. Set `MPESA_ENVIRONMENT=DISABLED`, `STORAGE_PROVIDER=DISABLED` (or isolated development-only LOCAL), `GOOGLE_MODE=disabled`, disabled Google flags, disabled live clinical intake, and TEST providers for notifications, courier and tax. Keep analytics off. Do not reuse production keys.
4. Initialize and start the isolated demo:

```bash
npm run db:migrate
npm run db:seed
npm start
```

Visit `http://127.0.0.1:3001/` if using that port. Check `/health` and `/ready`; the latter reflects configured dependencies. The synthetic demo seeder is intentionally restricted to local demo databases. If configuration validation fails, correct the local settings rather than weakening safeguards.

### Environment reference (names only)

| Purpose | Variables |
| --- | --- |
| Runtime | `NODE_ENV`, `EYEKART_MODE`, `HOST`, `PORT`, `TRUST_PROXY`, `PRELAUNCH`, `PRELAUNCH_BROWSE` |
| Database | `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`; `DB_SSL`, `DB_SSL_CA`, `DB_SSL_CA_PATH` |
| Sessions | `SESSION_SECRET`, `COOKIE_SECRET`, `STAFF_MFA_KEY`, `CORS_ORIGIN` |
| Test database | `TEST_DATABASE_URL` or `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_NAME`, `TEST_DB_USER`, `TEST_DB_PASSWORD` |
| Providers | `MPESA_ENVIRONMENT`, `STORAGE_PROVIDER`, `LIVE_CLINICAL_INTAKE_ENABLED`, `NOTIFICATION_PROVIDER`, `COURIER_PROVIDER`, `TAX_PROVIDER` |
| Google | `GOOGLE_MODE`, `GOOGLE_WORKER_ENABLED`, `GOOGLE_LIVE_APPROVED`, `GOOGLE_GMAIL_ENABLED` |
| Public identity | `PUBLIC_BRAND_NAME`, `PUBLIC_DOMAIN`, `PUBLIC_SITE_ORIGIN`, `PUBLIC_CONTACT_EMAIL` |

Further provider variables and operator-only settings are documented in the environment example and [Google delivery guide](docs/google/LAUNCH.md). Secrets belong in private environment configuration, never in documentation.

### Tests and builds

Use a separate disposable local PostgreSQL instance/role for tests. Configure `TEST_DB_*` to an empty local `eyekart_test` database; the GO 07 suite creates additional local test databases. Clear conflicting environment variables, especially TEST_DATABASE_URL if using discrete settings. Never point tests at a real customer database.

```bash
npm test
node --test tests/qa/vto-fit.test.cjs tests/qa/vto-renderer.test.cjs tests/qa/vto-worker.test.cjs tests/qa/hero-alignment.test.cjs tests/qa/hero-carousel.test.cjs tests/qa/go02-aurora.test.cjs
NODE_ENV=test node --test tests/analytics/*.test.cjs
npm run build:storefront
npm ci --prefix threeui-island --ignore-scripts
(cd threeui-island && npx vite build)
```

Review [CI](.github/workflows/ci.yml) for the exact PostgreSQL, staff invitation and isolated Google test setup. Some browser cases require separately installed Playwright and a local QA origin; skipped browser tests are not equivalent to successful physical-device verification. The build should reproduce committed CSS and island output without unexpected changes.

## Deployment and maintenance

The existing Render service serves the storefront and API together, using the committed frontend output and a Node.js runtime. PostgreSQL is hosted by Neon. `/health` is a liveness endpoint and `/ready` is a readiness endpoint. [The launch operations runbook](docs/launch/OPERATIONS.md) is the governing release procedure, not older experimental deployment notes.

Production changes require separately authorized deployment, database migration, provider and publication decisions. Never run the demo seeder in production, attach a test database to the live service, or use a production secret in CI. The reference [render.yaml](render.yaml) keeps automatic deployment disabled; always verify actual service settings before merging or deploying.

Useful references:

- [Architecture](docs/enterprise/GO07-ARCHITECTURE.md) and [GO 07 test evidence](docs/enterprise/GO07-TEST-REPORT.md)
- [Virtual Try-On](docs/enterprise/GO03.md) and [Aurora asset inventory](docs/go02/ASSET-INVENTORY.md)
- [Google Gmail and private Drive](docs/google/LAUNCH.md)
- [Release operations](docs/launch/OPERATIONS.md)
- [Evidence and claim boundaries](docs/maintainers/BASELINE.md)
- [Contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), [conduct](CODE_OF_CONDUCT.md), [third-party attribution](THIRD_PARTY_NOTICES.md)

## Maintainer and license status

**Oram Rajput** ([@ORAM15](https://github.com/ORAM15)) is the repository owner and primary maintainer, responsible for coordinating the engineering roadmap, review and release process. This is a company-associated project, not a claim that GitHub ownership establishes intellectual-property ownership.

The repository is publicly viewable, but the project's own code has **no verified repository-wide open-source license grant**. The root and ThreeUI island package metadata currently say ISC; those fields alone do not settle rights or scope. No root LICENSE was found in the reviewed revision. The existing third-party license terms remain applicable to their respective materials. A proposed MIT release requires explicit copyright-holder authorization and review of company rights, dependencies, models, images, generated media and other assets. See [third-party attribution and licensing boundaries](THIRD_PARTY_NOTICES.md).

Contributions and reuse must respect existing rights and the maintainer review process.
