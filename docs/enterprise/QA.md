# Enterprise QA register

Core checkpoint `0eb3b46` on `enterprise/core` ([PR #39](https://github.com/ORAM15/EyeKart/pull/39)).
Integration `enterprise/integration` ([PR #40](https://github.com/ORAM15/EyeKart/pull/40)) includes Muse PR #38 at `eddb1b2`.
Evidence below is local unless linked to CI.

| ID | Owner | Status | Evidence / next verification |
|---|---|---|---|
| QA-01 | Codex | Verified locally | Fresh concurrent PostgreSQL migrations, synthetic seed, readiness in integration suite. |
| QA-02 | Codex | Verified locally | Reservation regression combines same-SKU quantities and allocation. |
| QA-03 | Codex | Verified locally | `67bafb3` order-before-payment-attempt locks in callback and expiry. Checkout parallel replay passes. Concurrent expiry regression verifies terminal order and released stock. The reverse-SKU regression reproduced a deadlock and passes after `8342330` uses PostgreSQL no-key-update locks for stock rows. |
| QA-04 | Codex | Verified locally | Production TLS and live configuration tests reject simulator fallback. |
| QA-05 | Codex / Muse | Verified locally | `be5a75a` checkout submits authenticated server quote, order and simulator requests. Chromium verified authoritative KES quote, persisted order and simulation on port 3000. Offline submission left history unchanged, and reconnection allowed checkout. |
| QA-06 | Codex / Muse | Verified locally | `a97f800`, `7e85729`: Chromium uploaded a synthetic document and verified its pending review, plus a PostgreSQL test checked concurrent retries reuse the same review. |
| QA-07 | Codex / Muse | Partial | Checkout, managed catalog and online storefront cards use authoritative DB prices. Chromium also verified an owner price edit reaches the product studio purchase button and cart. Static marketing copy and offline snapshots still need audit. |
| QA-08 | Codex | Verified locally | Repeat seed preserves edits. Regression suite uses isolated disposable DB. |
| QA-09 | Codex / Muse | Verified locally | `a5ad758`: authenticated account history and slot booking were independently verified through Chromium against integration. |
| QA-10 | Codex | Verified locally | Production insecure TLS rejected by startup regression. |
| QA-11 | Codex | Verified locally | Public catalog reports available quantity after reservations. |
| QA-12 | Codex / Muse | Partial | Backend creates neutral live fulfillment descriptions and migration 010 removes legacy placeholder defaults. `35be113` reads authenticated tracking records at both storefront tracking routes. The Chromium result contained no invented telemetry. |
| QA-13 | Codex | Verified locally | `dc56499` text search, filters, pagination and contextual facets. See [catalog search contract](CATALOG-SEARCH.md). |
| QA-14 | Codex | Verified locally | Tested admin creation, publish, pricing and variant operations. Prior Chromium checks remain recorded in STATUS. |
| QA-15 | Codex / Muse | Verified in Chromium with a simulated camera | VTO and PD views requested no camera or MediaPipe assets on load. Start opened one stream and loaded the model using default same-origin CORS on port 3005. Stop released all tracks. Physical devices remain a separate check. |
| QA-16 | Codex / Muse | Verified on six mobile views | Chromium verified keyboard skip links and zero serious or critical axe findings at 390 px using the Fastify-served module. Full manual WCAG review remains open. |
| QA-17 | Codex / Muse | Partial | Compiled CSS, self-hosted WOFF2, on-request opening film and deferred 3D reduce startup work. Single-run mobile evidence is below. Product and VTO LCP still need verification against the integrated release candidate. |
| QA-18 | Codex | Verified locally | `67bafb3` upgrades the Fastify static plugin and audited server lockfile reports zero vulnerabilities. |
| QA-19 | Codex | In review | `b28656a` passes 19 local tests. Observe GitHub Actions on the exact submitted revision. |
| C01-MFA | Codex | Verified locally | `b28656a` live staff gate, encrypted TOTP credentials, replay prevention, recovery codes and session revocation. Provision via `node server/scripts/provision-staff-mfa.js <staff-email>` in a private interactive terminal. In live mode supply a dedicated 32-byte hex `STAFF_MFA_KEY`. |

## Preview

The configured Codex HTTP portal maps port 3000. Fastify binds `0.0.0.0:3000`, and `/ready` showed demo PostgreSQL ready. An unauthenticated hosted request returned 401, confirming the routing request reached the portal authentication gate. On 5 December the process was relaunched after the cloud workspace restart and `/admin` returned 200 internally. The hosted URL again returned 401 to an unauthenticated request. Authenticated rendering in the owner’s session remains unverified. See [Windows demo setup](WINDOWS-DEMO.md).

## Browser captures

Screenshots from Chromium against the isolated integration demo database. All visible business records are synthetic.

- [Owner console, desktop](evidence/admin-desktop.png)
- [Owner console, mobile](evidence/admin-mobile.png)
- [Storefront checkout quote](evidence/checkout-review.png)
- [Authenticated storefront tracking](evidence/tracking.png)

Twenty Fastify/PostgreSQL tests passed locally after migration 010, including concurrent payment expiry. GitHub Actions passed the preceding published revision with nineteen tests. Follow the checks on PR #40 for the new head.

At `a5ad758`, [GitHub CI passed](https://github.com/ORAM15/EyeKart/actions/runs/47058067707/job/144086353771). The subsequent integrated prescription regression suite passed 22 tests locally.

At `f63bf2a`, [GitHub Actions passed the stricter moderate-severity dependency gate](https://github.com/ORAM15/EyeKart/actions/runs/47058458063/job/144087662734). Chromium verified that the catalog card, product studio and lens configurator loaded database prices. The local integration suite subsequently passed 23 tests, including the live-mode prototype boundary.

The demo runtime retries due notification outbox jobs every 30 seconds while the app is running. It uses the existing PostgreSQL lease and simulated providers. The service worker bypasses API writes, operations pages and admin assets. Cached storefront assets from PR #38 are replaced by the revised cache version.

[CI passed at `2b16a88`](https://github.com/ORAM15/EyeKart/actions/runs/47058740545/job/144088586177), including all 23 regressions, the bundle check and the dependency gate. The next browser slice verified that a newly published owner-created frame appears in the storefront and can be found through the database search with its stored KSh price. The browser fixture was archived after the test.

QA-07 lens extension. Migration 011 makes lens type, index and coating charges owner-editable through Products → Lens prices. Chromium verified that a real admin form edit reached the configurator and the checkout quote. The edited demo rate was restored afterward. The 24-test PostgreSQL suite also verified authorization, live price calculation and duplicate-coating handling.

Muse navigation from [PR #42](https://github.com/ORAM15/EyeKart/pull/42) was reconciled with the existing authenticated commerce and clinical views. The [independent QA register](QA_REGISTER.md) and browser harnesses came from [PR #41](https://github.com/ORAM15/EyeKart/pull/41). Chromium verified the branded fallback returns HTTP 404, uses the approved email contact, and reflects the edited price on the product studio purchase button. All 25 Fastify/PostgreSQL tests passed against the isolated wave database. [CI passed at `e6d7c6e`](https://github.com/ORAM15/EyeKart/actions/runs/47063832014/job/144105639712).

The camera lifecycle and accessibility source revisions are `a42dd5b` and `4ca8367` on the integration history. The independent QA register from `6318a37` records its own earlier test revisions. The browser commands in [tests/qa/README.md](../../tests/qa/README.md) cover the combined runtime.

The storefront now serves generated Tailwind CSS from Fastify on all 23 panels. The browser no longer needs the Tailwind CDN compiler. `npm run build:storefront` regenerates the stylesheet and CI checks the committed artifact. The worker precaches the generated CSS. Chromium passed all three Wave 2 navigation checks and all six mobile axe checks after the switch. The earlier mobile homepage sample recorded LCP 3.25 s, CLS 0, TBT 5.63 s and 3.14 MB transfer; it preceded the stylesheet change.

C01 demo password recovery (`8b85119`). The isolated PostgreSQL suite passed all 28 tests, including neutral responses, expiry, concurrent redemption, session revocation, preserved staff MFA, and disabled live delivery. Chromium verified that both staff and customer sign-in show recovery with a configured demo mailbox and that a synthetic customer can recover the account and sign in with the replacement password. The [API contract](CONTRACTS.md#demo-account-recovery) and [Windows setup](WINDOWS-DEMO.md#optional-synthetic-password-recovery) describe the private mailbox.

Muse checkout and account integration remain on the authenticated backend. Integration includes main `3ced417` from [PR #46](https://github.com/ORAM15/EyeKart/pull/46). It adopts the narrower icon font from [PR #55](https://github.com/ORAM15/EyeKart/pull/55), shelf deferral and deliberate PD scan start from [PR #56](https://github.com/ORAM15/EyeKart/pull/56), and bounded model loading and snapshot feedback from [PR #60](https://github.com/ORAM15/EyeKart/pull/60). The updated Chromium camera suite verified that opening the PD mode requests no camera until Start iris scan. The isolated offline stylesheet check passed after clearing the Chromium HTTP cache. The broader Chromium run separately passed price agreement, offline-aware discovery, full checkout through dispatch, and clinical finalization through the print control.

G08 (`daf9a6d`). The owner’s website content editor now controls the homepage notice, booking note and shared footer copy in those two templates. Chromium verified content fetched from `/api/site-content`, rendered quotes as text, disappeared offline, returned on reconnect and disappeared after unpublishing. The review area on verified products reads published SQL records and submits through the authenticated review API. Its browser regression verified a seeded published review and the sign-in requirement.

QA-07 (`820dcac`). Chromium verified that a direct SKU resolves through the exact database endpoint when missing from the initial catalog page, that an archived SKU cannot be purchased and that an unreachable endpoint displays a clearly identified preview without price or purchase controls.

QA-17 mobile lab observations. The first pass after the compiled stylesheet recorded homepage LCP 2.58 s, catalog 2.57 s, product 4.42 s, checkout 1.97 s and VTO 4.53 s. Chromium downloaded duplicate Material Symbols declarations and selected a transfer larger than 4 MB on multiple mobile pages. Self-hosting one 465 KB WOFF2 removed those requests. A subsequent single run recorded homepage LCP 2.57 s at 2.51 MB total, catalog LCP 2.42 s at 2.31 MB total, and VTO LCP 4.52 s at 1.45 MB total. These are local lab observations. Homepage and VTO still missed the 2.50 s target. Product was changing during that pass and requires a clean rerun.

The exact lens integration at `ccb8e7e` used the same item and price as the product studio, including an owner-edited variant rate. Chromium verified canonical bag pricing and refused unavailable or offline purchases. The prior third-party prescription handoff was removed. Synthetic upload and persisted clinical review still passed. The navigation trial passed all three cases with Arrow Down to enter the menu and Escape to return focus. The [mobile storefront capture](evidence/storefront-mobile.png) and refreshed [owner console capture](evidence/admin-desktop.png) were taken in Chromium on 5 December.

The clinical gate at `6925537` and owner invitations at `fea4d63` passed 30 Fastify/PostgreSQL tests plus four separate invitation tests. The suite checked private delivery failure rollback, permitted roles, MFA preservation and live intake refusal covering prescriptions, cart data, orders and uploads. Chromium passed the owner invite → private code → scoped store-staff sign-in journey, plus five exact product and lens cases. The lens panel reflects server intake availability and still offers non-prescription lenses when clinical input is disabled.
