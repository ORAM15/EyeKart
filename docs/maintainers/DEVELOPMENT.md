# Local development and verification

[Back to the project README](../../README.md) · [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md)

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
2. Inspect [`.env.example`](../../.env.example) and create an ignored root `.env` containing **only local settings**. Never paste a live environment file into the repository.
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

Further provider variables and operator-only settings are documented in the environment example and [Google delivery guide](../google/LAUNCH.md). Secrets belong in private environment configuration, never in documentation.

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

Review [CI](../../.github/workflows/ci.yml) for the exact PostgreSQL, staff invitation and isolated Google test setup. Some browser cases require separately installed Playwright and a local QA origin; skipped browser tests are not equivalent to successful physical-device verification. The build should reproduce committed CSS and island output without unexpected changes.

