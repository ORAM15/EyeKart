# GO 04 — Configuration Guide

All variables live in `.env.example` (GO 04 section) and are set for real in **Render
environment variables** (server service) — never committed, never in frontend JS.
Every Google service defaults to **disabled**. Enable one service at a time, only after
its owner actions (GO04-OWNER-ACTIONS.md) are complete.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `GOOGLE_CLOUD_PROJECT_NAME` | `Spexlens Business Platform` | Display name of the Google Cloud project |
| `GOOGLE_CLOUD_PROJECT_ID` | _(empty)_ | Cloud project id (from the Cloud Console URL) |
| `BRAND_PUBLIC_NAME` / `BRAND_LEGAL_NAME` / `BRAND_BUSINESS_EMAIL` / `BRAND_FUTURE_DOMAIN` / `BUSINESS_TIMEZONE` / `BUSINESS_LOCATION` | Spexlens / EYE KART HEALTHCARE LIMITED / spexlens1@gmail.com / spexlens.com / Africa/Nairobi / Corner Plaza… | Brand seam — **owned by GO 05 after it lands**; these are interim defaults |
| `GOOGLE_SIGN_IN_ENABLED` | `false` | Master switch for GIS sign-in |
| `GOOGLE_CLIENT_ID` | _(empty)_ | GIS OAuth client id (**public identifier** — safe in frontend JS by design) |
| `GOOGLE_SIGN_IN_ALLOWED_ORIGINS` | _(empty)_ | Informational list of authorized JS origins |
| `NOTIFICATION_PROVIDER` | `TEST` | Set to `GMAIL` to route EMAIL through the Gmail provider (otherwise unchanged) |
| `GOOGLE_GMAIL_ENABLED` | `false` | Master switch for Gmail delivery |
| `GOOGLE_GMAIL_CLIENT_ID` | _(empty, falls back to `GOOGLE_CLIENT_ID`)_ | OAuth client id for Gmail |
| `GOOGLE_GMAIL_CLIENT_SECRET` | _(empty)_ | **Server-side only.** Never in git / frontend |
| `GOOGLE_GMAIL_REFRESH_TOKEN` | _(empty)_ | **Server-side only.** Obtained once via the owner consent flow |
| `GOOGLE_GMAIL_SENDER_EMAIL` / `GOOGLE_GMAIL_REPLY_TO` | `spexlens1@gmail.com` | Branded sender / reply-to |
| `GOOGLE_GMAIL_TEST_RECIPIENTS` | _(empty)_ | Comma-separated allowlist (e.g. owner's test mailbox). Delivery is refused to anyone else while `GOOGLE_GMAIL_ALLOWLIST_ONLY=true` |
| `GOOGLE_GMAIL_ALLOWLIST_ONLY` | `true` | Keep `true` until live activation is approved |
| `GOOGLE_DRIVE_ENABLED` | `false` | Master switch for Drive/Sheets/Calendar/Docs OAuth grant |
| `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET` / `GOOGLE_DRIVE_REFRESH_TOKEN` | _(empty)_ | **Server-side only.** One OAuth grant shared by Drive, Sheets, Calendar, Docs |
| `GOOGLE_DRIVE_ROOT_FOLDER_ID` | _(empty)_ | `Spexlens/` root folder id (optional; folders are created by the owner) |
| `GOOGLE_SHEETS_ENABLED` | `false` | Master switch for Sheets exports |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | _(empty)_ | Target spreadsheet id (per export; share it with spexlens1@gmail.com as Editor) |
| `GOOGLE_CALENDAR_ENABLED` | `false` | Master switch for Calendar sync |
| `GOOGLE_CALENDAR_ID` | _(empty)_ | Target calendar id (share it with spexlens1@gmail.com, "Make changes to events") |
| `GOOGLE_CALENDAR_TIMEZONE` | `Africa/Nairobi` | Event timezone |
| `GOOGLE_DOCS_ENABLED` | `false` | Master switch for Docs generation |
| `GA4_ENABLED` | `false` | Master switch for GA4 Measurement Protocol sends |
| `GA4_MEASUREMENT_ID` | _(empty)_ | `G-…` measurement id |
| `GA4_API_SECRET` | _(empty)_ | **Server-side only** |
| `GOOGLE_SEARCH_CONSOLE_ENABLED` | `false` | **Keep `false` until GO 08.** Prepared only |

## Reading the status (admin only)

- Page: `/admin/google-integrations.html` (ADMIN role; shows real states, guidance, last success/error; never secrets).
- API: `GET /api/admin/google/integrations` and `GET /api/admin/google/integrations/:service`.
- A service shows `CONNECTED` only after a real provider call succeeded. `AUTHORIZATION_REQUIRED`
  means "configured but no live grant proven yet" — that is the expected state after entering
  credentials and before the first successful call.

## Disable switches (kill switches)

Set any `*_ENABLED=false` (or remove the variable) and redeploy: the service stops cleanly —
sign-in endpoints return 503 `GOOGLE_NOT_CONFIGURED`, Gmail falls back to `PROVIDER_DISABLED`
in the outbox (notifications stay `PENDING`/`FAILED` with a classified reason, never fake-sent),
exports refuse with `AUTHORIZATION_REQUIRED`. No code change is needed to disable anything.

## What is NOT configurable here

- The Google Cloud project itself, OAuth consent screen, and API enablement are **owner
  actions in the Cloud Console** (GO04-OWNER-ACTIONS.md) — they cannot be done from env vars.
- Refresh tokens are minted once by the owner consent flow and pasted into Render env vars.
  There is no endpoint that mints or displays them.
- Revocation is done in the Google account
  (https://myaccount.google.com/permissions) and by clearing the Render env vars; the app
  then fails closed with `AUTHORIZATION_REQUIRED`.
