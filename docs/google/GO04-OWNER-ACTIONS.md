# GO 04 — Required Owner Actions (consolidated)

These are the **only** actions Oram needs to take for GO 04. Nothing here asks for a
password, OTP, recovery code, or an unrestricted access token. Where a secret is created
(client secret, refresh token, GA4 API secret), it is pasted **directly into Render
environment variables** by the owner — never into chat, email, or git.

**Account for everything below:** `spexlens1@gmail.com` (already created/secured by Oram).
**Google Cloud project:** create it once as **"Spexlens Business Platform"** and use it for
every item below. **Billing: none of this needs a billing account or any payment.**
Do **not** connect `spexlens1@gmail.com` to ChatGPT. Do **not** enrol the project in the
Scaled Tier (see GO04-COSTS.md).

---

## A. Google Cloud project + APIs (do first — everything else hangs off it)

| # | Action | Exact place | Reason | Billing? | Verify by |
|---|---|---|---|---|---|
| G-CLOUD-1 | Create a Google Cloud project named **Spexlens Business Platform** | https://console.cloud.google.com/projectcreate — signed in as spexlens1@gmail.com | All APIs, OAuth clients and quotas live under one project | No | Project appears in the Cloud Console project picker |
| G-CLOUD-2 | Enable these APIs in that project (only these): **Google Identity Services is not an API to enable** — enable **Gmail API**, **Google Drive API**, **Google Sheets API**, **Google Calendar API**, **Google Docs API**, **Analytics Data API** (only if GA4 reporting is wanted later), **Google Search Console API** (only to prepare; stays unused until GO 08) | https://console.cloud.google.com/apis/library — search each API → Enable | The app cannot call an API that is not enabled for the project | No | Each API shows as "Enabled" under APIs & Services → Enabled APIs |
| G-CLOUD-3 | Configure the OAuth consent screen: User type **External**, app name **Spexlens**, user support email + developer contact **spexlens1@gmail.com** | https://console.cloud.google.com/apis/credentials/consent | Google requires this before any OAuth client works | No | Consent screen shows "External" + Spexlens |
| G-CLOUD-4 | Add **only spexlens1@gmail.com** as a Test user while the app is in Testing publishing status | Same consent-screen page → Test users | Unverified apps can only be used by test users; keeps everything private until verification | No | Test-user list contains spexlens1@gmail.com |

## B. Google Sign-In (GIS)

| # | Action | Exact place | Reason | Billing? | Verify by |
|---|---|---|---|---|---|
| G-SIGNIN-1 | Create an OAuth client: type **Web application**, name **Spexlens Web Sign-In** | https://console.cloud.google.com/apis/credentials → Create Credentials → OAuth client ID | GIS needs a client id bound to the site | No | Client id issued (ends `.apps.googleusercontent.com`) |
| G-SIGNIN-2 | In that client, add the site origin(s) under **Authorized JavaScript origins** (e.g. the Render URL, and later the production domain — **do not add spexlens.com until the domain is actually attached**) | Same client page | Google rejects sign-in from origins not on this list | No | Origin saved on the client |
| G-SIGNIN-3 | Set `GOOGLE_CLIENT_ID=<the client id>` and `GOOGLE_SIGN_IN_ENABLED=true` in **Render → eyekart-web → Environment**, redeploy | Render dashboard (owner only) | Server verifies tokens against this client id; frontend loads the GIS button | No | `GET /api/google/client-config` returns `googleSignInEnabled: true`; a real Google sign-in creates a CUSTOMER session |

> After G-SIGNIN-3, approve the **login-page wiring** of `assets/js/google-signin.js`
> (currently not included in any page) as a small follow-up change.

## C. Gmail (transactional email)

| # | Action | Exact place | Reason | Billing? | Verify by |
|---|---|---|---|---|---|
| G-MAIL-1 | Create a second OAuth client (or reuse the sign-in client): type **Web application** / **Desktop app**, name **Spexlens Gmail Sender**; add scope **`https://www.googleapis.com/auth/gmail.send`** (sensitive scope — narrowest that can send) | https://console.cloud.google.com/apis/credentials | The server needs its own OAuth grant to send as spexlens1@gmail.com | No | Client created; `gmail.send` listed on the consent screen scopes |
| G-MAIL-2 | Run the one-time consent flow as spexlens1@gmail.com (Google OAuth Playground or a small local script — **owner runs it on his own machine**), copy the **refresh token** (and client secret) into **Render env vars** `GOOGLE_GMAIL_CLIENT_ID` / `GOOGLE_GMAIL_CLIENT_SECRET` / `GOOGLE_GMAIL_REFRESH_TOKEN`. Never paste them in chat. | https://developers.google.com/oauthplayground (settings → use own OAuth credentials) | The server exchanges the refresh token for short-lived access tokens; no password is ever stored | No | Render env vars set; `/api/admin/google/integrations` shows Gmail `AUTHORIZATION_REQUIRED` (not `CONFIGURATION_INCOMPLETE`) |
| G-MAIL-3 | **Activation decision (owner):** set `GOOGLE_GMAIL_TEST_RECIPIENTS=<owner test mailbox>`, `GOOGLE_GMAIL_ENABLED=true`, `NOTIFICATION_PROVIDER=GMAIL` in Render; send a test order/appointment notification to the test mailbox only. Approve live activation (set `GOOGLE_GMAIL_ALLOWLIST_ONLY=false`) **only** when real customer mail is wanted. | Render env vars | Delivery is allowlist-only until the owner says otherwise; a wrong flip would mail real customers | No | Test mail arrives from `Spexlens <spexlens1@gmail.com>`; outbox row shows `SENT` with a Gmail message id; admin page shows Gmail `CONNECTED` |

> **Verification note:** `gmail.send` is a sensitive scope. While the app is in Testing
> status it works for the test user (spexlens1@gmail.com) only. Before Gmail is used for
> real customers, Google's OAuth **app verification** is required (a Google review flow,
> free, takes days — do it when launch approaches, not now). If the app later stores
> restricted-scope Gmail data on its servers, Google may require a security assessment —
> GO 04 does not: it only **sends**.

## D. Drive / Sheets / Calendar / Docs (one shared OAuth grant)

| # | Action | Exact place | Reason | Billing? | Verify by |
|---|---|---|---|---|---|
| G-DRIVE-1 | Create an OAuth client **Spexlens Drive Access** with scopes `https://www.googleapis.com/auth/drive.file` and `https://www.googleapis.com/auth/calendar.events` | https://console.cloud.google.com/apis/credentials | One grant covers Drive, Sheets, Calendar, Docs (least privilege — `drive.file` sees only files the app creates/opens, not the whole Drive) | No | Client created with those scopes |
| G-DRIVE-2 | Run the one-time consent flow as spexlens1@gmail.com, copy the refresh token + client secret into Render env vars `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET` / `GOOGLE_DRIVE_REFRESH_TOKEN`; set `GOOGLE_DRIVE_ENABLED=true` | OAuth Playground + Render env vars | Server-side token exchange; no password stored | No | Admin page shows Drive `AUTHORIZATION_REQUIRED`, then `CONNECTED` after the first successful call |
| G-DRIVE-3 | In Google Drive (as spexlens1@gmail.com), create the folder `Spexlens/` with the 10 subfolders in `server/src/services/google/driveExportService.js` (Business & Legal, Product Catalog, Product Images & 3D Assets, Branding & Marketing, Orders & Invoices, Inventory & Suppliers, Finance & Reports, Website & Development, Operational Documentation, Business Backups). Keep everything **private** (no "Anyone with the link"). | https://drive.google.com | Organized business-document home; no public sharing by default | No (15 GB free storage shared across Gmail/Drive/Photos) | Folders visible in Drive |
| G-SHEETS-1 | Create the target spreadsheet(s) in Drive (e.g. `Spexlens Catalog Export`), share each with **spexlens1@gmail.com as Editor** if created elsewhere, set `GOOGLE_SHEETS_SPREADSHEET_ID=<id>` + `GOOGLE_SHEETS_ENABLED=true` in Render | Drive + Render env vars | One-way exports need a destination; PostgreSQL stays authoritative | No | First export writes rows; admin page shows Sheets `CONNECTED` |
| G-CAL-1 | Create/use a staff calendar, share it with **spexlens1@gmail.com ("Make changes to events")**, set `GOOGLE_CALENDAR_ID=<calendar id>` + `GOOGLE_CALENDAR_ENABLED=true` in Render. **Do not add guest invitations** — events are internal reminders only until the invitation workflow is authorized. | https://calendar.google.com | Appointment mirror for staff; DB stays authoritative | No | First appointment sync creates a minimal private event; admin page shows Calendar `CONNECTED` |
| G-DOCS-1 | No separate owner action — Docs uses the G-DRIVE-1/2 grant. Set `GOOGLE_DOCS_ENABLED=true` in Render when doc generation is wanted. | Render env vars | Docs is optional; the site never depends on it | No | A generated doc appears in Drive |

## E. Analytics 4 (do NOT activate yet)

| # | Action | Exact place | Reason | Billing? | Verify by |
|---|---|---|---|---|---|
| G-GA4-1 | **Owner decision (later, before launch):** create a GA4 property for Spexlens, note the Measurement ID (`G-…`) and create an API secret | https://analytics.google.com | Server-side Measurement Protocol needs both | No (GA4 standard is free) | Property exists; measurement id noted privately |
| G-GA4-2 | Only after the privacy configuration is agreed (consent handling, dev/prod separation — see GO04-SECURITY-PRIVACY.md): set `GA4_MEASUREMENT_ID`, `GA4_API_SECRET`, `GA4_ENABLED=true` in Render | Render env vars | Production tracking must never start silently or with demo data | No | Server events accepted (HTTP 204); admin page shows Analytics `CONNECTED` |

## F. Search Console — no action in GO 04

No verification, no DNS change, no indexing submission. Search Console stays prepared-only
until GO 08 is authorized. (For the record, when GO 08 comes: verification would be via the
Search Console property for the future domain, after the domain is attached.)

## G. Workspace organization — no action in GO 04 (decision for later)

`spexlens1@gmail.com` is a consumer Google account; it does **not** automatically create a
Google Workspace organization, and GO 04 does not create one. If the business later wants
a Workspace organization (custom domain mail, admin controls, shared drives), that is a
separate, **paid** decision (Workspace Business Starter is a per-user monthly subscription)
for the owner — not part of this free-first integration.

## H. Revocation (if anything goes wrong)

1. Google account → https://myaccount.google.com/permissions → remove Spexlens access.
2. Render env vars → clear the matching `GOOGLE_*` / `GA4_*` values and redeploy.
3. The app fails closed (`AUTHORIZATION_REQUIRED` / `PROVIDER_DISABLED`); nothing is sent
   and no fake "connected" state appears.
