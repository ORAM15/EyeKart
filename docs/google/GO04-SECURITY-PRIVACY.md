# GO 04 · Security, privacy and recovery

**Sandbox only.** No genuine customer or clinical data is authorized for Google testing. A pseudonymous reference can still be personal data when linked to the application. A consumer Gmail account is not a managed Workspace tenant. Do not assume contractual processor protections, enterprise access controls or Kenyan data residency.

## Boundaries

| Classification | Permitted use |
|---|---|
| Public catalog | Approved product names, SKUs, variant, category and price fields only. Review source text for embedded personal information. |
| Internal commercial | Private, single-owner register rows, order references, item quantities, stock and reservation changes, operational timestamps and approved summary links. Spreadsheet changes never authorize website updates. |
| Financial | KES amounts, provider category and verified status from the authoritative projection. Never export payment instruments, callback bodies or credentials. Order summaries are not Kenyan tax invoices or eTIMS receipts. |
| Scheduling and feedback | Booking reference, time, timezone and state only. No guests. Unpublished, rating-only form with stable response ID and timestamp. Do not enable email collection, uploads or free text. |
| Identity and communications | Customer Google subject and verified identity belong in the protected application database. Business OAuth is separate. Gmail uses fixed templates, constrained references and one approved test destination. No mailbox ingestion. |
| Analytics | Synthetic anonymous parameters for validation, aggregate reports only. No emails, query strings, profile identifiers, clinical or biometric attributes. Require a consent and withdrawal design before live collection. |
| Restricted | Exclude prescriptions, diagnoses, images, facial landmarks, identity documents, staff secrets, passwords, raw tokens and patient data from exports, evidence and ordinary logs. |

## Controls and operating risks

- Customer GIS challenges and Google-signed identities cannot grant staff roles. Keep password authentication and independent administrator access. Staff MFA, session lifecycle and account recovery must be independently validated before commercial use.
- The business flow requires an admin session, distinct web client, one-use state bound to the initiating administrator and PKCE S256. Starting another flow invalidates the preceding one. The ten-minute challenge and grant use AES-256-GCM with random IVs and associated context. The server checks verified Google email against the dedicated account and requested scopes. `google_business_grant` stores encrypted tokens. No user-supplied account selection can change the business owner.
- Protect the environment and database separately. Use TLS on non-loopback connections. Restrict database access, redact callback query strings, cookies, authorization headers and request bodies at the proxy, monitoring service and application. Never attach raw logs or unredacted Hub links to a public issue. Restrict admin sessions and review actions in the Hub.
- Stable IDs and app markers help recover creations. Drive files must remain private and owned by the authorized account. Review sharing manually, including inherited folder permissions, calendar visibility, form publication and report sharing. Sheets writes treat values as data. Review exported CSVs before importing into any formula-capable tool.
- Confirmed Gmail submission means provider acceptance only. A pending claim after an interruption can mean delivery. Never clear a claim to force a retry. Inspect Sent manually, compare reference, timestamp and message ID, and keep unresolved sends quarantined. Disable actions cannot recall requests already in flight.

## Revocation and incident response

1. Disable affected services and stop the worker. Preserve sanitized job IDs, audit entries and timestamps. For compromise, remove the app immediately from [Google account connections](https://myaccount.google.com/connections), terminate affected application sessions and review [account security](https://myaccount.google.com/security).
2. Use **Revoke access** in the Hub while credentials and decryption key are available. A pending revocation blocks token use. Retry revocation after provider recovery and verify removal with Google. Revocation does not erase files or recall mail. If a key is lost, revoke directly at Google and require controlled administrator recovery of the unreadable local grant.
3. Rotate compromised client secrets, encryption material and any separately affected session keys. Revoke before planned key replacement. With a fresh grant, check sharing, service state and one synthetic operation before resuming. Do not resume automatically.
4. Document incident scope, containment and affected individuals. Escalate immediately to the controller and privacy lead for notification decisions. Assess Kenyan statutory deadlines without waiting for technical remediation.

## Retention, deletion and recovery

- Review synthetic artifacts after each test cycle. Keep only what is needed to verify the current sandbox. During ingestion the Forms adapter excludes responses over 90 days old and removes older local ratings. This does **not** delete Google responses. If imports stop, a database operator must schedule or perform the same approved local cleanup. Review and remove expired source responses in Forms → Responses → Individual. Remove linked copies separately.
- For approved erasure, verify the request and legal holds, pause processing, record affected IDs privately and identify every mapping, pending job and derived copy. Correct or suppress the authoritative source first to avoid re-export. Check Sheets rows, Docs and Drive files, calendar events, Forms, exported reports, sent mail, local feedback and job payloads. Handle version history and trash separately. A deleted row may remain in revision history. For a sandbox reset, retire the entire isolated resource set and database only after explicit authorization. Do not remove idempotency records while a job could replay.
- Verify the absence of the targeted records from ordinary access, document any mandatory retention and backup expiry, and record a minimal deletion receipt. A recipient's mailbox cannot be remotely erased. Automatic remote deletion and general-purpose production erasure are not implemented.
- Back up PostgreSQL consistently with encrypted storage and limited recovery access. Include jobs, audit records, mail claims, creation intents and resource mappings. Vault grant keys separately. Restore into an isolated environment with network egress and the worker disabled. Verify schema, counts, representative order totals and ID mappings. Apply the deletion register. A stale snapshot may predate an accepted email or resource creation. Reconcile against current provider evidence before enabling any writer. Keep restored trials disconnected. A register is not a database backup.

## Kenyan release review

Review the [Data Protection Act, 2019](https://new.kenyalaw.org/akn/ke/act/2019/24) and [ODPC regulatory framework](https://www.odpc.go.ke/) with qualified Kenyan advisers, including the General and Registration Regulations. Identify controller and processor roles, assess ODPC registration and DPIA requirements, document lawful grounds and purpose limitation, and provide access, correction, objection and deletion procedures. Review section 43 breach duties, including applicable 72-hour controller and 48-hour processor windows, and sections 48–50 on transfers outside Kenya and processing location. Verify actual Google service terms, subprocessors, transfer safeguards and retention schedules before using personal data. Obtain separate healthcare, tax, consumer protection and clinical governance review where applicable. These engineering controls do not establish legal compliance.
