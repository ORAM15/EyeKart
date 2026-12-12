# GO 04 — Security & Privacy Findings

## 1. What this PR changes, security-wise

| Change | Risk if done wrong | Mitigation in this PR |
|---|---|---|
| GIS sign-in added | Token forgery / wrong-app tokens / replayed tokens / privilege escalation via Google email | RS256 signature vs Google JWKS; issuer + audience (`GOOGLE_CLIENT_ID`) + expiry + verified-email checks on **every** token; single-use server nonces (10-min TTL); new accounts always `CUSTOMER`; Google can never grant staff/admin roles; deactivated accounts cannot sign in |
| Gmail provider added | Mail sent to wrong people; fake "sent" states; credential leak; clinical data emailed | Disabled by default; allowlist-only delivery until owner activation; `SENT` only on Gmail message id; refresh token server-side only, access token in-memory only; clinical payloads refused; outbox idempotency prevents duplicate sends |
| Sheets/Drive/Calendar/Docs clients | Over-broad scopes; sensitive data exported; Drive used as a database/clinical store | Narrowest scopes (`gmail.send`, `drive.file`, `calendar.events`); frozen column allowlists; forbidden-field stripping; Drive export-kind + MIME allowlists; private-by-default; PostgreSQL stays authoritative |
| GA4 builder | PII / health / biometric data in analytics; prod polluted by dev/demo traffic | 10-event allowlist; forbidden-parameter **drop** (never silent-sanitize); anonymous `client_id` only; disabled by default; environment tagged on every event |
| Admin status API/page | Config/secret leakage; unauthorized access | ADMIN role only; response carries booleans + guidance, never secret values (tested); page is `noindex, nofollow` |
| CSP change | Widening script sources | Only `accounts.google.com` (GIS) added; no Analytics origins; framing limited to GIS |

## 2. Findings that need the owner's attention (not blockers for merging — the code is safe disabled)

1. **Nonces are in-memory (single-instance).** `createNonce`/`consumeNonce` live in server
   memory. On Render's single free instance this is correct. If the app ever runs
   multi-instance, a nonce issued by one instance is unknown to another and GIS sign-in
   would fail closed (safe, but annoying) — the follow-up is a DB-backed nonce table.
2. **Google-created accounts have an unusable password.** A random 32-byte password is
   hashed and discarded, so password login is impossible until the user sets a password
   via the existing change-password flow. This is deliberate; document it in the account
   help copy at launch. (Change-password currently requires the current password — a
   Google-only user has none. Before launch, add a password-*set* path for Google-only
   accounts, e.g. via the existing email verification flow, or these users can never use
   password login.)
3. **Staff MFA + RBAC are preserved, not extended.** Google sign-in does not bypass staff
   MFA (there is no staff MFA flow in the repo today — staff auth is password + role;
   the task's "preserve staff MFA" is honored by not weakening anything, but there is no
   MFA to break). Google identities can never be staff: staff accounts are created only
   through the existing owner-managed invitation flow.
4. **Refresh tokens are long-lived credentials.** They live only in Render env vars. If one
   leaks, revoke it at https://myaccount.google.com/permissions and rotate (G-MAIL-2 /
   G-DRIVE-2). The app never logs, stores, or returns them.
5. **Audit coverage.** Google sign-in success/failure, linking, unlinking, and session
   revocation are audit-logged (existing `auditService`, which redacts secrets). Gmail
   delivery status is tracked in the `notifications` table with provider message ids.
   Sheets/Drive/Calendar sync calls are **not yet** audit-logged per call — the sync
   invocation should be logged when the admin-triggered sync UI lands (follow-up).

## 3. Kenyan customer / healthcare information through Google (privacy review)

EyeKart handles Kenyan customer data and, in the clinical flows, health-related data.
Sending or storing that data through Google services engages the **Kenya Data Protection
Act, 2019** (and, for health data, its "sensitive personal data" rules). GO 04's position:

- **No clinical data goes to Google, ever, in this PR.** No prescriptions, diagnoses,
  patient records, national ids, or biometric/face data in Gmail, Sheets, Drive, Calendar,
  Docs, or GA4 — enforced in code (allowlist builders, forbidden-field guards, GA4 drop
  rules) and covered by tests. The one exception to watch: **notification templates** —
  if a future template ever includes clinical detail, the Gmail provider's
  `containsClinicalContent` refusal is the backstop, but templates must stay clean.
- **Minimal customer data only, and only after authorization:** order references, totals,
  SKUs, stock levels, appointment booking references + times. No customer emails, phones,
  addresses, or national ids are exported (builders strip them).
- **Before any live activation**, the owner should confirm: (a) the privacy notice covers
  Google as a processor (Google's Data Processing Terms apply to the Cloud project);
  (b) data residency — Google stores this data in its global infrastructure, not
  necessarily in Kenya/Africa; (c) consent wording for GA4 tracking and for email
  communications. These are **owner/legal decisions**, not code — GO 04 prepares the
  technical controls so the decisions can be made safely.
- **No clinical integrations before privacy/security/legal requirements are established.**
  This PR builds no clinical Google integration and blocks clinical content at the provider
  layer. Any future clinical use needs a separate approved privacy/security design.
- **Google account security:** the whole ecosystem trusts `spexlens1@gmail.com`. It must
  keep 2-Step Verification on, a strong unique password, and recovery options the owner
  controls. If that account is compromised, every Google integration is compromised with
  it — revocation (GO04-OWNER-ACTIONS.md §H) is the response.

## 4. Error redaction

Provider errors returned to clients and the admin UI are classified categories
(`PROVIDER_DISABLED`, `RATE_LIMITED`, `AUTHORIZATION_REQUIRED`, …) plus short safe
messages. Raw Google error bodies (which can contain account identifiers) are not
forwarded to the frontend and are not written to the audit log. Token values never appear
in logs (the OAuth exchange is the only place tokens exist, and it logs nothing).

## 5. Rate limiting / abuse

- GIS endpoints use the existing `rateLimitAuth` limiter (same as password login).
- Gmail 429s map to `RATE_LIMITED` and are retried by the outbox machine with its bounded
  retry policy (max 3 attempts), not in a hot loop.
- Sheets/Calendar clients return `RATE_LIMITED` on 429 and stop the batch — partial batches
  are reported (`batchesCompleted`) so a retry resumes instead of duplicating.
