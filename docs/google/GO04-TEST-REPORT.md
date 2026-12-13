# GO 04 · Verification and release register

Run on 13 December 2026 with Node 24.22.3, PostgreSQL 17.6 on loopback and Linux Chromium. Branch `feature/go04-google-business-ecosystem-complete`, baseline `ea86455`, initial implementation `4c0bc6f` with subsequent document and lease hardening. Current head and CI are authoritative on the replacement PR. No Google credentials, production data or external resource writes were used.

## Reproduce

Install dependencies as described in [configuration](GO04-CONFIGURATION.md). Create a disposable loopback database named google_hub_test. Example using a locally authenticated PostgreSQL role:

```powershell
createdb -h 127.0.0.1 -U postgres google_hub_test
$env:NODE_ENV = 'test'
$env:GO04_TEST_DATABASE_URL = 'postgres://postgres@127.0.0.1:5432/google_hub_test'
node --test --test-concurrency=1 tests/go04/*.test.cjs
```

Without GO04_TEST_DATABASE_URL, database-dependent suites can skip. Do not interpret a skipped suite as verification. CI provisions PostgreSQL 17 for the Google sandbox job.

## Evidence

**61 passed, 0 failed, 0 skipped** with isolated PostgreSQL and synthetic fixtures. Google HTTP, GIS keys, Gmail, OAuth exchange, storage and quota responses were simulated. No live sign-in, API, storage balance, resource ownership, email receipt or Google-hosted journey was verified.

| ID | Local result | Scope |
|---|---|---|
| G04-01 | Passed | Fresh and repeat migration, session resolution, cookie-bound customer nonce, wrong identity, audience, issuer, signature, expiry, privileged-account rejection, explicit linking, password setup, unlink and revocation |
| G04-02 | Passed | Admin denial, CSRF, encrypted consent state, account pinning, refresh serialization, replay, revocation, one-use plan confirmation |
| G04-03 | Passed | Authenticated Fastify quote → order → idempotent replay → cancellation with reserve and release, rollback, committed projections, order items, reserve deltas, low stock, classification of demo, sandbox and verified payment evidence, fulfillment, cancellation, booking changes and backfill privacy |
| G04-04 | Passed | Concurrent workers, transient quota response, delay, manual retry, crashed lease, ambiguous Gmail outcome, suppression, quota and duplicate prevention |
| G04-05 | Passed with mocked HTTP | Private Drive, Sheets keys and formula safety, Docs templates, private report export, receipt exclusion for demo and receipt generation for a synthetic verified fixture, Calendar movement and cancellation, feedback ingestion, duplicate response handling, anonymous rating projection |
| G04-06 | Passed with mocked HTTP | Seven-day Analytics Data counts, rejected private dimensions and consent-gated Measurement Protocol validation only |
| G04-07 | Local Chromium | Real admin session, 320/390/768/1440 CSS pixels, five Hub panels, no document overflow, retry, plan/cancel, historical export and sign-out. No physical devices. |

Run the [offline preview](GO04-CONFIGURATION.md). Verify that the signed-out Hub API returns 401. Sign in and inspect [services](evidence/hub.png) and [reports](evidence/reports.png). Find the synthetic Sheets quota failure in [Sync jobs](evidence/queue.png) or [mobile](evidence/mobile-jobs.png). Retry once and verify [pending recovery](evidence/recovery.png) while the worker remains paused. Review the [resource plan](evidence/plan.png), cancel, queue the order export, inspect activity and sign out. [Customer account](evidence/customer.png) shows the real unconfigured state. Homepage, account and both checkout URLs returned HTTP 200. These page checks do not establish a completed purchase. The account capture used the existing Tailwind CDN script cached locally. Public fonts and external identity providers were not needed.

## Open gates

- **Owner and operator** — [complete the consolidated authorization sequence](GO04-OWNER-ACTIONS.md). Review the dry run explicitly before resource creation. Genuine OAuth, resource reuse, storage readings, authorized test delivery, actual order-to-Google evidence and recording depend on this. No Google resources created.
- **Commerce and GO 07** — verify target integration branch, checkout persistence across all storefront journeys, approved discount breakdown, refund source, valuation costs and real business policy. A cancellation is not a refund. No automated refund accounting or production receipt delivery. No accounting or tax certification.
- **Operations** — supplier, issue, support and procurement source workflows, expanded correspondence, PDFs, periodic Docs, reminders and availability calendars remain incomplete. Automated Docs cover acknowledgments, summaries, verified internal receipts and selected business reports. Other templates still require source processes. Fixed mail templates do not imply all event producers exist. Only the rating form has a provider workflow. Public form links remain gated. No live customer email.
- **Analytics** — data API reads and validation are prepared. No live storefront collection, consent lifecycle, deduplicated purchase/refund tracking or Looker report creation. Do not infer conversion or traffic from sample orders.
- **Reliability and privacy** — profile large backfills and ID-column scans, enforce operational retention, review least privilege, test restoration and disaster recovery, verify staff MFA and legal processing terms, and review multi-instance customer nonce storage. A single in-process nonce cache is appropriate only for single-instance testing. Service switches cannot recall an in-flight request.
- **Release** — no production activation, merge, deployment, billing, domain change, publishing or indexing. GO 08 owns Search Console and DNS.
