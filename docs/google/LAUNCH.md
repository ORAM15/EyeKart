# Spexlens | Gmail and private Drive

Review branch `feature/go04-gmail-drive-launch` from main `ea86455`. For integrated deployment use the launch candidate with GO 07 migration 014 and staff MFA. Do not stack #123 or #131. PostgreSQL owns every order, payment, notification decision and document reference. Google is an outbound destination. Customer authentication is unchanged.

## Try the Hub without Google

Use Node 22 or 24 and a dedicated local PostgreSQL 17 instance. From repository root, with a local role allowed to create schemas, create an empty database called eyekart_demo_google and run

```sh
npm ci --prefix server --ignore-scripts
export GO04_PREVIEW_DATABASE_URL=postgres://postgres@127.0.0.1:5432/eyekart_demo_google
node server/scripts/google-preview.js
```

Use local PostgreSQL authentication appropriate to your machine. Open http://127.0.0.1:3014/admin/google-integrations.html and use the email, password and one unused MFA recovery code of the private temporary file named by the launcher. Each start creates an isolated synthetic schema. Inspect the failed quota job, retry, preview Drive setup and request order history. The worker stays paused and no Google account is connected. Stop with Ctrl+C. Remove the temporary credential file after use and retire disposable schemas only in this test database.

## One owner handoff for Google

1. Sign in as **spexlens1@gmail.com** in [Google Cloud](https://console.cloud.google.com/projectselector2/home/dashboard). Select the dedicated Spexlens Business Platform project. Do not enable billing. Enable [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and [Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com) APIs only.
2. Set up [branding](https://console.cloud.google.com/auth/branding) with verified business details. Use External / Testing and add just the business mailbox as test user. Under [Data Access](https://console.cloud.google.com/auth/scopes) request openid, email, https://www.googleapis.com/auth/gmail.send and https://www.googleapis.com/auth/drive.file only. No inbox reading or blanket Drive grant.
3. Create a [Web application OAuth client](https://console.cloud.google.com/auth/clients) separate from customer login. Register exactly `http://127.0.0.1:3014/api/admin/google/oauth/callback` for local testing. After launch approval use a separate production client with the confirmed HTTPS origin plus the identical path, e.g. `https://spexlens.com/api/admin/google/oauth/callback` if that is the final origin. Exclude callback query strings from proxy logs.
4. Use the server secret store for GOOGLE_BUSINESS_CLIENT_ID, GOOGLE_BUSINESS_CLIENT_SECRET, GOOGLE_BUSINESS_REDIRECT_URI and GOOGLE_TOKEN_ENCRYPTION_KEY (32 random bytes encoded as padded base64, e.g. openssl rand -base64 32). Securely back up the key separately. Never paste secrets into chat, GitHub or the browser UI.
5. Use the normal app and an existing trusted ADMIN for consent. The offline preview deliberately ignores credentials. Set the sandbox environment below. Visit /admin/google-integrations.html, connect Gmail and Drive together and approve only the above scopes as the business mailbox. Confirm the displayed identity. Testing refresh tokens can expire after seven days. Complete applicable Google publishing and verification requirements before depending on ongoing access.
6. Approve the sandbox folder and one consenting test recipient before enabling writes. Even sandbox OAuth connects to real Google services. Verify folders are Restricted, a synthetic order updates one file, and one labelled test reaches the intended inbox. Record evidence without customer data. Leave live delivery disabled pending separate approval.

## Operator setup and recovery

Default GOOGLE_MODE=disabled. For authorization use NODE_ENV=development, GOOGLE_MODE=sandbox, a dedicated synthetic DATABASE_URL, unique COOKIE_SECRET, CORS_ORIGIN=http://127.0.0.1:3014, MPESA_ENVIRONMENT=DISABLED and both GOOGLE_WORKER_ENABLED and GOOGLE_GMAIL_ENABLED false. Export variables in the server environment. Do not use the broad integration database or seed a production database.

```sh
node server/src/db/schema.js
node -e "require('./server/src/app').buildApp().listen({host:'127.0.0.1',port:3014}).catch(()=>process.exit(1))"
```

Run migration before traffic. The first enabled migration pins the database to its environment. A bound database continues capturing events while processing is paused. Inspect pending jobs before resuming. Enable Drive in the Hub, review the proposed folders, then after authorization set GOOGLE_WORKER_ENABLED=true, restart and confirm a fresh setup plan within five minutes. Check provisioning before backfill. Order history queues Drive only. Never share the root, folders or files. Access or parent drift requires operator review.

Set GOOGLE_GMAIL_TEST_RECIPIENTS to exactly one consenting address, GOOGLE_GMAIL_DAILY_LIMIT=1 for the initial test (rolling 24 hours, configurable 1–100) and GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS to any comma-separated exclusions. Enable Gmail in the Hub and GOOGLE_GMAIL_ENABLED=true only after approval. Restart after environment changes. Generate a fresh synthetic order. Gmail acceptance does not prove inbox delivery. Check Sent and the destination inbox separately.

For cutover use fresh, isolated production data, keys and OAuth client, TLS, NODE_ENV=production, GOOGLE_MODE=live and GOOGLE_LIVE_APPROVED=true only with explicit approval and all demo flags off. Review the queue and limits first. Existing Google quotas still apply. Never promote sandbox grants or restore a demo database over live.

Pause the affected service on unexpected behavior. Stop workers before restoring backups. For suspected grant exposure revoke access in the Hub and Google account, rotate compromised secrets and reconnect. Review audit history and reconcile provider state before resuming. Retry safe failures after correcting quotas or authorization. Expired leases can be reclaimed. For uncertain mail submission check Sent against the order and event before any manual resolution. Never clear an unresolved claim to force replay. For Drive verify ownership and contents before retry. Restore PostgreSQL with workers disabled and backfill Drive only after reconciliation.

## GO 07 integration contract for Antigravity

- Preserve orders.id UUID, order_number, user_id, monetary totals, KES currency, timestamps and status, plus order_items SKU, qty and total_price. Commit items with the order. Keep payment_attempts and fulfillments tied by order_id. Coordinate any column or enum changes with the SQL in server/src/db/googleEvents.sql.
- The order transaction captures changes locally. Payment capture is deferred to transaction end. No Google calls in checkout. The worker reads current PostgreSQL state via google_projection('orders', id::text). Drive stores private UTF-8 order summaries and internal verified payment records. No buyer address, clinical details, raw callback, tax invoice or arbitrary uploads.
- Live payment proof requires MPESA_DARAJA, LIVE metadata, matching KES amount, successful order and attempt, callback timestamp, checkout request ID and receipt matching transaction reference. Do not weaken the predicate for new payment providers.
- Gmail events are order_created, order_cancelled, payment_verified, dispatched and delivered. Use the existing transaction, never a second send from a webhook or route. The legacy notification service defers covered order email templates to this outbox in enabled modes. Unrelated channels remain independent. Live recipient is the active account email. No guest fallback to submitted addresses. Stale mail over 24 hours is skipped.
- Changes to these contracts must pass the SQL and delivery suite before integration. Partner acceptance is pending.

## Evidence

Local Node 24 / PostgreSQL 17.6, implementation 6e94148, 21 tests passed with no skips. Create a dedicated empty google_hub_test database on loopback and run

```sh
NODE_ENV=test GO04_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/google_hub_test node --test --test-concurrency=1 tests/go04/*.test.cjs
```

Chromium tested signed-out denial, login, [overview](evidence/hub.png), [job list](evidence/queue.png), [retry](evidence/recovery.png), [Drive preview](evidence/plan.png), order backfill and logout. All four tabs fit 320, [390](evidence/mobile-jobs.png), 768 and 1440 CSS pixels. Google HTTP exchanges used test doubles. Real grant, mail delivery and remote file permissions remain unverified.
