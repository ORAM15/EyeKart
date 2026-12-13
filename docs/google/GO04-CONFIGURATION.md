# Run and operate GO 04

## Interactive preview without Google credentials

Use Node 22+, npm and PostgreSQL 17. Use a separate disposable local database and a role allowed to create schemas. No production dump, Google account, payment credentials or shared seed are needed. Example from the repository root in Windows PowerShell with local PostgreSQL authentication already configured:

```powershell
npm ci --prefix server --ignore-scripts
createdb -h 127.0.0.1 -U postgres google_preview
$env:GO04_PREVIEW_DATABASE_URL = 'postgres://postgres@127.0.0.1:5432/google_preview'
node server/scripts/google-preview.js
```

Use your own local database role and secure credential store. Skip createdb if the disposable database already exists. The launcher only accepts a loopback database named google_preview, binds to 127.0.0.1 on port 3014 (override with GO04_PREVIEW_PORT), and prints the path of a temporary login file. Open it locally and keep it private. Visit [the Hub](http://127.0.0.1:3014/admin/google-integrations.html), sign in and follow the browser checks in the [test report](GO04-TEST-REPORT.md). Ctrl+C closes the app and removes that login file. Remove any remaining private file after abnormal shutdown. Each start uses a fresh schema. Retire only your disposable schemas after review.

The launcher disables providers. It stages a **simulated HTTP 429** with the real worker and leaves the queue paused. A retry returns a job to pending. The demonstration never labels that job delivered. The shared Cloud preview is also synthetic, has an external owner-only access gate and can expire independently of this branch.

## Authorized sandbox

Use a separate synthetic-only database, never the live database or a clone containing real customer data. The preview launcher intentionally ignores credentials. For authorized tests use the regular API with a provisioned website ADMIN and the owner's isolated environment. Avoid automatic development seeding over an existing catalog. From the repository root use the normal migration and direct app entry point to bypass the development seed:

```sh
node server/src/db/schema.js
node -e "require('./server/src/app').buildApp().listen({port:3014,host:'127.0.0.1'}).catch(()=>process.exit(1))"
```

Set NODE_ENV=development, DATABASE_URL, COOKIE_SECRET, exact CORS_ORIGIN and MPESA_ENVIRONMENT=DISABLED. Keep cloud storage, live providers and production secrets out. Configure TLS for remote databases. Run only one sandbox worker initially. See [owner sequence](GO04-OWNER-ACTIONS.md) for registration, consent, scopes and links.

| Variables | Use |
|---|---|
| GOOGLE_MODE, GOOGLE_WORKER_ENABLED | Default disabled. Only sandbox plus true in nonproduction enables dispatch. Every service also has a database switch. |
| GOOGLE_SIGN_IN_ENABLED, GOOGLE_CLIENT_ID, GOOGLE_SIGN_IN_ALLOWED_ORIGINS | Separate customer GIS web client, explicit origin allowlist separated by commas. Only the web client ID is public. |
| GOOGLE_BUSINESS_CLIENT_ID, GOOGLE_BUSINESS_CLIENT_SECRET, GOOGLE_BUSINESS_REDIRECT_URI | Business web client, server secret, exact registered callback. |
| GOOGLE_TOKEN_ENCRYPTION_KEY | Independent padded Base64 32-byte key, backed up separately. |
| GOOGLE_GMAIL_ENABLED, GOOGLE_GMAIL_TEST_RECIPIENTS, GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS | Default off. Only first approved test destination, suppression takes precedence. Use one consenting mailbox. |
| GOOGLE_GMAIL_DAILY_LIMIT | 1–100 rolling 24-hour test submissions. Code default 20, sample configuration 1. |
| GOOGLE_SANDBOX_GA4_PROPERTY | Numeric ID of the sandbox Standard property for read-only seven-day reports. |
| GA4_ENABLED, GA4_MEASUREMENT_ID, GA4_API_SECRET | Optional debug validator only. No production collection endpoint. |

## API and troubleshooting

Use same-origin HTTPS outside local development. Client sessions use an HttpOnly cookie. Customer endpoints include GET /api/google/client-config and /api/auth/google/{status,nonce}, POST /api/auth/google and POST /api/auth/google/{link,password,unlink,revoke}. Use the GIS credential and browser-bound challenge from the customer UI. Password sign-in remains available. Business OAuth returns to GET /api/admin/google/oauth/callback with the initiating admin session.

GET /api/admin/google/hub requires ADMIN. It returns account, service statuses, queue, counts, resource links, reports, quota, audit history and a session CSRF value. POST to that path plus the action below with JSON, trusted origin and x-google-csrf from the latest snapshot. Never log tokens or OAuth URLs.

| Action | Input and result |
|---|---|
| authorize, revoke | services array for consent, empty object for revocation. Revocation pauses all services. |
| enable, disable | service slug. Check access and scope before enabling. Existing files remain. |
| plan, provision | Plan returns a list and one-use nonce. With no targets selected this is a preview of all supported resources. Provision requires authorized enabled targets, active worker and unchanged plan nonce within five minutes. Confirm only with owner approval. |
| run | Process one eligible job, which may differ from the newest one. |
| retry, reconcile | id as a decimal string. Retry failed/dead work after fixing the cause. Reconcile uncertain creations by provider lookup. Gmail without a stored message ID stays quarantined. |
| backfill | register from orders, order_items, payments, appointments, inventory, product_variants or inventory_movements. One-way Sheets jobs. The count is rows inspected. Use small reviewed sandbox datasets. |
| quota, ingest, report, summaries | Queue Drive usage check, Forms rating ingestion, aggregate Analytics Data read or a private Docs export of current daily, monthly and inventory reports. |

On an outage keep the website operating, pause affected services, inspect pending and failed counts, fix credentials or capacity, then review each affected job. A 429 means slow down and check quotas. After a crash, allow the lease to expire. Check Google manually for uncertain creations or mail. Never delete a claim to permit an automatic resend. Reauthorize after a revoked or expired grant. Restoring a database can rewind job state. Keep the worker disabled during restoration and reconcile provider-side IDs before reactivation.
