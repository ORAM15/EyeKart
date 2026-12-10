# Launch Sprint — Storage Settings for a Real Staging Import

> **No credential values in this file, ever.** This doc names the settings
> and who supplies each value. Values go into service settings (Render
> dashboard → service → Environment), never into chat, email, files or
> commits. If a value is missing, the staging import stops and names the
> missing setting — it never guesses, never falls back to a dev default,
> and never writes a credential into a file.

## What "staging" means here

A staging run is: the EyeKart server pointed at a **separate staging
database** (a Neon branch/project used only for staging — never the
production Neon project), with `NODE_ENV=production` so the server's
own production validation runs. The catalog-only import
(`npm run db:seed:catalog`, see `server/src/db/seedCatalog.js`) is run
against that staging database only.

## Settings required for a real staging import

| Env var | Must be set to | Who supplies it |
|---|---|---|
| `DATABASE_URL` | The staging Neon Postgres connection string (the full `postgres://…` URI). This is the **one credential** the import cannot run without. | **Owner (Oram)** — copy it from the Neon dashboard into the Render service's Environment settings. Never paste it in chat. |
| `DB_SSL` | `true` (Neon requires an encrypted connection; production boot fails without it) | Owner, same place as above |
| `STORAGE_PROVIDER` | `DISABLED` for a catalog-only staging run (see below), or `S3` if uploads are being tested too | Owner / deployer, in Render Environment settings |
| `S3_BUCKET` | Bucket name, only when `STORAGE_PROVIDER=S3` | Owner, in Render Environment settings |
| `S3_REGION` | Bucket region (e.g. `af-south-1`), only when `STORAGE_PROVIDER=S3` | Owner, in Render Environment settings |
| `S3_ACCESS_KEY_ID` | S3/R2 access key, only when `STORAGE_PROVIDER=S3` | **Owner (Oram)** — from the storage provider console, into Render Environment settings. Never in chat. |
| `S3_SECRET_ACCESS_KEY` | S3/R2 secret key, only when `STORAGE_PROVIDER=S3` | **Owner (Oram)** — same as above. Never in chat. |
| `S3_ENDPOINT` | Custom endpoint, only for S3-compatible storage such as Cloudflare R2 (leave unset for real AWS S3) | Owner, in Render Environment settings |
| `SESSION_SECRET` | A random secret, at least 32 characters (production boot fails without it, and fails if it is the dev default) | Owner — generate once, store in Render Environment settings |
| `COOKIE_SECRET` | A random secret, at least 32 characters (same rules as `SESSION_SECRET`) | Owner — same as above |
| `CORS_ORIGIN` | The real staging site origin(s), comma-separated (production boot fails on `*` or localhost) | Deployer, in Render Environment settings |
| `MPESA_ENVIRONMENT` | `DISABLED` (demo mode — no real M-PESA calls during staging) | Deployer, in Render Environment settings |
| `NODE_ENV` | `production` on the staging service, so production validation runs | Deployer, in Render Environment settings |

`DATABASE_URL` alternatives: instead of the single URI, the server also
accepts `DB_HOST` + `DB_PORT` + `DB_USER` + `DB_PASSWORD` + `DB_NAME`
(see `server/src/config/env.js`). Same rule: the password comes from the
owner via service settings only.

## STORAGE_PROVIDER — what each value means

From `server/src/services/storage/index.js` and
`server/src/config/env.js`:

- `LOCAL` — files on the server's own disk. **Forbidden in production**
  (the server refuses to boot with it). Dev only.
- `S3` — real object storage (AWS S3 or S3-compatible such as R2).
  Production boot fails unless `S3_BUCKET`, `S3_REGION`,
  `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` are all set.
- `DISABLED` — explicit opt-in to run **without** object storage. The
  storefront (catalog, 3D studio, VTO, pages) works; every upload
  operation fails loudly with `STORAGE_PROVIDER_DISABLED` instead of
  pretending it worked. This is the approved setting for a catalog-only
  staging run: the import does not need object storage at all.

## Readiness gate — /api/ready

`/api/ready` must stay `ready: false` until **both** of these are true:

1. **The catalog is non-empty** — `SELECT COUNT(*) FROM products WHERE is_active = TRUE` is greater than 0 (the import loads 13 SKUs). An empty catalog means the storefront has nothing to sell; readiness must never flip while it is empty.
2. **Storage is configured** — the storage check in
   `server/src/routes/health.js` passes: in production, the provider
   must be `S3` with all four S3 values present, or explicitly
   `DISABLED` (uploads fail loudly, which is a known and accepted
   staging state — it is not "configured storage", it is "explicitly
   no storage", and the gate treats it as pass only because the
   catalog-only staging run needs no uploads).

The database, configuration and outbox checks in `health.js` must pass
too (they already exist there).

### Known gap — read this before trusting /api/ready

`server/src/routes/health.js` today checks database, storage,
configuration and outbox — **it does not check the catalog count**.
So today `/api/ready` can report `ready: true` with an empty catalog.
Until a catalog-count check is added to `health.js`, do **not** treat a
green `/api/ready` as proof the catalog is loaded. Verify the catalog
separately (`GET /api/products` returns 13 products, or
`SELECT COUNT(*) FROM products` returns 13) before calling staging
ready. Adding the catalog check to `health.js` is a follow-up task for
the launch sprint — it is intentionally not in this catalog-only change.

## Staging import runbook (once the settings above are in place)

1. Owner sets `DATABASE_URL` (+ `DB_SSL=true`) and the other settings
   in the Render staging service's Environment settings.
2. Deployer runs the migration once: `npm run db:migrate`
   (`node server/src/db/schema.js`).
3. Deployer previews the plan: `npm run db:seed:catalog -- --dry-run`
   and checks the 13 SKUs / 32 variants in the output.
4. Deployer runs the real import: `npm run db:seed:catalog`.
   Expected summary: 13 products inserted, 32 variants inserted,
   15 taxonomy rows inserted on first run; 0 inserted / same counts
   updated on a rerun.
5. Deployer verifies: `GET /api/products` returns 13 products and
   `/api/ready` follows the gate above.
6. **Never** run `npm run db:seed` (`server/src/db/seed.js`) against
   staging or production — it creates 6 dev accounts with public
   passwords plus demo clinics and appointment slots.

## Blocked without the owner

The staging import cannot run from this VM at all: there is no Postgres
here and no staging `DATABASE_URL` exists in this environment. The only
missing piece is the owner's staging `DATABASE_URL` (plus `DB_SSL=true`),
supplied via Render service settings. Everything else — the import
script, its validation, its dry-run and its verification — is done and
on the branch.
