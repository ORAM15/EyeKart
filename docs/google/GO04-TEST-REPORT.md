# GO 04 — Test Report

**Date:** 2026-12-10 · **Branch:** `feature/go04-google-business-ecosystem` (base `origin/main` 6ab9af7)
**Command:** `node --test tests/go04/*.test.cjs` — **42 tests, 42 passed, 0 failed** (Node v24.22.1)

## What was tested (mocked providers — no network, no database)

| Suite | Tests | Covers |
|---|---|---|
| `tests/go04/google-auth.test.cjs` | 14 | Valid token verifies; wrong audience/issuer/expiry rejected; tampered payload fails signature; unverified email rejected; nonce match + single-use anti-replay; token without expected nonce rejected; fail-closed when unconfigured; linking decisions: login / link-and-login / create CUSTOMER / sub-conflict / email-conflict / deactivated |
| `tests/go04/gmail-provider.test.cjs` | 6 | Disabled by default with **zero network calls**; allowlist refusal with zero network calls; SENT only on Gmail message id; 200-without-id is NOT sent; 429 → RATE_LIMITED, 401 → PROVIDER_REJECTED; clinical content refused pre-network |
| `tests/go04/exports-calendar-docs.test.cjs` | 12 | Catalog/orders/inventory column allowlists + sensitive-field stripping; 500-row batching (1,200 rows → 3 batches); idempotency hash; Sheets client refuses while unauthorized; Drive 10-folder structure, kind/MIME/content guards, private-by-default; Calendar minimal event + patient-field rejection; Docs template allowlist + clinical refusal |
| `tests/go04/analytics-status.test.cjs` | 10 | GA4 allowlisted events build clean payloads; forbidden params (email, prescription, facial landmarks, token) drop the event; unknown events refused; GA4 never touches the network while disabled; all services DISABLED/NOT_CONFIGURED on empty env; Gmail CONFIGURATION_INCOMPLETE → AUTHORIZATION_REQUIRED → CONNECTED only after a recorded successful call; CONNECTION_FAILED on last error; Search Console stays DISABLED even when flagged; status output contains no secret values |

## What was verified live (no DB, no network to Google)

App boot check (`buildApp` + `app.inject`, NODE_ENV=test, no Postgres running):

| Check | Result |
|---|---|
| `GET /api/google/client-config` | **200** — `{success:true, brandName:"Spexlens", googleSignInEnabled:false, clientId:null}` (correct disabled default, no secret) |
| `POST /api/auth/google` (unconfigured) | **503** `GOOGLE_NOT_CONFIGURED` — fails closed, audit-logged |
| `GET /api/auth/google/nonce` (unconfigured) | **503** `GOOGLE_NOT_CONFIGURED` |
| `POST /api/auth/google/link|unlink|revoke` (unauthenticated) | **401** `UNAUTHENTICATED` |
| `GET /api/admin/google/integrations` (unauthenticated) | **401** `UNAUTHENTICATED` |
| `GET /api/admin/google/integrations/gmail` (unauthenticated) | **401** `UNAUTHENTICATED` |
| Route tree | All 7 Google routes present in `app.printRoutes()` |

## What was NOT tested (honest gaps)

- **No genuine Google provider connectivity test.** No OAuth client, refresh token, or
  Google Cloud project exists yet, and this environment must not mint owner credentials.
  Gmail send, Sheets append, Calendar insert, and Drive calls are proven **only against
  mocked transports**. The first genuine call is owner action G-MAIL-3 / G-DRIVE-2 etc.,
  and the admin page will flip to `CONNECTED` only then.
- **No end-to-end GIS sign-in against Google.** Token verification is proven against a
  locally generated RSA keypair + injected JWKS (same code path as the live JWKS fetch).
  A real Google-issued token has not been verified yet — that is the G-SIGNIN-3 check.
- **No database-backed test.** The schema additions (`users.google_sub` unique index,
  `google_integration_status` table) are idempotent DDL following the existing migration
  pattern, but `db:migrate` was **not** run here (no Postgres in this environment, and
  `db:seed` is forbidden by the task). Run migrations on staging and confirm the columns
  + table exist before exercising the Google auth endpoints against a real DB.
- **No browser test of the GIS button.** `assets/js/google-signin.js` is not wired into any
  page yet (deliberate — see GO04-ARCHITECTURE.md §4); no Playwright run was possible or
  meaningful until the OAuth client exists.
- **No live Render preview.** Render deploys `main`; this branch has no preview deployment.
  Verification is the unit suite + the local Fastify inject checks above. The admin page
  (`admin/google-integrations.html`) is static HTML + fetch and was syntax-checked by
  review, not served.

## Demo / live isolation

- All Google services default to **disabled**; the test suite mutates `process.env` only
  inside its own processes and restores it afterwards.
- No synthetic or demo data is sent to any Google service (no service is reachable in
  tests — transports are mocked and assert zero calls while disabled).
- No real customer emails were sent or attempted. The only "send" in tests is a mocked
  `fetch` returning a canned Gmail message id.
