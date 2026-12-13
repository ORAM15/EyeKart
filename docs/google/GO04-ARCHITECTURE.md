# GO 04 — Google Business Ecosystem: Architecture

**Branch:** `feature/go04-google-business-ecosystem` (based on `origin/main` 6ab9af7)
**Owner:** Oram · **Business account:** `spexlens1@gmail.com` · **Cloud project (display name):** `Spexlens Business Platform`
**Status vocabulary (used everywhere — code, API, admin UI, docs):**
`NOT_CONFIGURED` · `CONFIGURATION_INCOMPLETE` · `AUTHORIZATION_REQUIRED` · `CONNECTED` · `CONNECTION_FAILED` · `DISABLED`

> **Honesty rule.** A service is reported `CONNECTED` only after a real provider call has
> succeeded and recorded it. Configuration alone is never "connected", and an adapter that
> merely compiles is never "operational". Every state in the admin UI comes from
> `server/src/config/google.js` + `server/src/services/google/integrationStatusService.js`.

## 1. Dependency on GO 05 (Spexlens rebranding)

GO 04 builds on the brand identity GO 05 establishes. GO 05's branch
(`feature/go05-spexlens-rebranding`) had **not landed** when GO 04 was built, so GO 04
defines its Google-facing brand references in one tiny, env-overridable seam —
`server/src/config/brand.js` (public brand `Spexlens`, legal entity
`EYE KART HEALTHCARE LIMITED`, business email `spexlens1@gmail.com`, timezone
`Africa/Nairobi`, premises Corner Plaza Building, 4th Floor, Westlands, Nairobi).
**When GO 05 merges, `brand.js` must be replaced by (or re-export) GO 05's centralized
brand config and its defaults deleted.** GO 04 duplicates no other GO 05 branding work.
**Review note: review GO 04 after GO 05, or rebase GO 04 onto GO 05 if GO 05 merges first.**

## 2. What is implemented (code in this PR)

| Area | Implementation | File(s) |
|---|---|---|
| Google Sign-In (GIS) | Server-side ID-token verification (RS256 vs Google JWKS, issuer + audience + expiry + verified-email + single-use nonce), account-linking decision rules, sign-in / link / unlink / revoke-all-sessions endpoints, HttpOnly session cookie (existing DB sessions) | `server/src/services/google/googleAuthService.js`, `server/src/routes/google.js`, `assets/js/google-signin.js` (client module, **not wired into any page yet** — see §4) |
| Gmail | Gmail API provider on the existing notification-provider contract; MIME builder (branded From/Reply-To), OAuth refresh-token exchange, test-recipient allowlist, 429/401/5xx classification; wired into the transactional outbox **only** when `NOTIFICATION_PROVIDER=GMAIL` | `server/src/services/google/gmailProvider.js`, `server/src/services/notification/notificationService.js` |
| Sheets | One-way export builders (catalog / orders / inventory / performance) with frozen column allowlists, sensitive-field stripping, 500-row batching, idempotency hash; `values.append` client (injectable transport) | `server/src/services/google/sheetsExportService.js` |
| Drive | Fixed `Spexlens/` folder structure (10 areas), allowlisted export kinds, MIME allowlist, forbidden-content guard, private-by-default metadata | `server/src/services/google/driveExportService.js` |
| Calendar | Minimal-event mapper (booking ref + times + `Africa/Nairobi` + private, no attendees, no patient/clinical fields); `events.insert` client | `server/src/services/google/calendarSyncService.js` |
| Docs | Template renderer (supplier letter, operational report, procedure) with field allowlist + clinical/secret refusal | `server/src/services/google/docsAnalyticsService.js` |
| Analytics (GA4) | Server-side Measurement Protocol event builder: 10 allowlisted events, forbidden-parameter drop (never silent-sanitize), disabled by default | `server/src/services/google/docsAnalyticsService.js` |
| Admin status | Real-state API (`GET /api/admin/google/integrations[/:service]`, ADMIN-only, no secrets) + admin page `admin/google-integrations.html` | `server/src/services/google/integrationStatusService.js`, `server/src/routes/google.js` |
| Config / schema | Env-driven Google config + state model; `config.google` block in `env.js`; `.env.example` section; `users.google_sub` (unique) / `google_email` / `google_linked_at`; `google_integration_status` table | `server/src/config/google.js`, `server/src/config/brand.js`, `server/src/config/env.js`, `server/src/db/schema.js` |
| CSP | `accounts.google.com` allowlisted for GIS only (script/connect/frame). No Analytics origins added. | `server/src/app.js` |

## 3. What is prepared but awaiting owner authorization (NOT operational)

| Service | State in this PR | What "operational" requires |
|---|---|---|
| Google Sign-In | Implemented, **disabled** (`GOOGLE_SIGN_IN_ENABLED=false`, no client id) | Owner actions G-SIGNIN-1…3 (OAuth client + origins), then a real verified token |
| Gmail | Implemented, **disabled**, allowlist-only | Owner actions G-MAIL-1…3 (API enable, OAuth grant `gmail.send`, activation approval) + a `messages.send` returning a message id |
| Drive / Sheets / Calendar / Docs | Adapters + mappers implemented, **disabled**, no grant | Owner actions G-DRIVE-*, G-SHEETS-*, G-CAL-*, G-DOCS-* (OAuth grant, folder/spreadsheet/calendar ids) + a successful API call each |
| GA4 | Builder implemented, **disabled** | Owner approval + privacy config (G-GA4-*); no prod tracking before then |
| Search Console | **Prepared only, inert** | GO 08 authorization. No verification, DNS change, or indexing in GO 04 |

## 4. Deliberately NOT done in GO 04

- **No frontend GIS wiring.** The Stitch login panels were not edited. `assets/js/google-signin.js`
  is a ready module; wiring it into the login page is a separate, visible change for the
  owner to approve once the OAuth client exists. The server endpoints are live and tested.
- **No Google Workspace organization.** `spexlens1@gmail.com` is a consumer Google account.
  A Gmail account does **not** automatically create an enterprise Workspace organization, and
  GO 04 does **not** activate (or pay for) Workspace. If the business later needs one, that is
  a separate owner decision (see GO04-OWNER-ACTIONS.md, G-ORG-1).
- **No live Google calls from the app.** Every provider returns `PROVIDER_DISABLED` /
  `AUTHORIZATION_REQUIRED` until configured + authorized. No mocked "connected" indicator exists.
- **No Drive-as-database, no Drive clinical store, no Sheets-to-live-price import.**
  PostgreSQL stays authoritative; Drive never holds prescriptions, secrets, or biometrics.
- **No Calendar invitations.** Events are internal reminders with no attendees until the
  invitation workflow + owner authorization exist.
- **No prod analytics, no Search Console verification, no DNS/indexing changes.**
  Prelaunch `noindex` (admin pages) and `robots.txt` are untouched.

## 5. Data flows

```
Customer ── GIS button ──► POST /api/auth/google {idToken, nonce}
                              │ verify vs Google JWKS (iss/aud/exp/email_verified/nonce)
                              │ decideGoogleLink (login | link_and_login | create CUSTOMER | conflict)
                              └─► DB session (HttpOnly cookie) ──► client merges guest bag via /api/cart/merge

Order/appointment event ──► notificationService.enqueueOutbox (idempotency key, PENDING)
                              └─► processOutbox ──► GmailProvider (only if NOTIFICATION_PROVIDER=GMAIL
                                                   AND configured AND recipient allowlisted)
                                                   └─► Gmail API messages.send ──► SENT only on message id

Admin ──► GET /api/admin/google/integrations ──► config verdict + google_integration_status probes
                                                 (no secrets in the response, ever)

Exports (admin-triggered, future UI) ──► builders (allowlist + strip) ──► batch (≤500 rows)
                                          └─► Sheets/Drive/Calendar clients (OAuth access token,
                                              server-side only) ──► Google APIs
```

## 6. Key design decisions

1. **Zero new npm dependencies.** Token verification uses Node `crypto` + `fetch`; Gmail/Sheets/
   Calendar use `fetch` against Google REST APIs. No new supply chain, no new audit surface.
2. **Extend, don't duplicate.** Gmail plugs into the existing notification provider contract,
   outbox, idempotency keys, retry machine and audit trail. Nothing parallel was built.
3. **Fail closed everywhere.** Unconfigured → 503 / `PROVIDER_DISABLED` / `DISABLED`. A failed
   provider call is `FAILED` with a classified category — never a silent success.
4. **Least privilege.** Requested scopes are the narrowest for each job (`openid email profile`
   for sign-in; `gmail.send` only for mail; `drive.file` for Drive/Sheets/Docs;
   `calendar.events` for Calendar). No broad `drive` / `gmail.readonly` / admin scopes.
5. **Core site never depends on Google.** Checkout, booking and account access work fully when
   every Google service is down or disabled. Google is an enhancement layer, not a dependency.
