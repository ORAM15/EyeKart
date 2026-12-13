# GO 04 · Spexlens Google Business Hub

**Development sandbox, pending owner authorization.** PostgreSQL owns every business decision. No Google resource, email or verified Google connection is claimed.

## Baseline and ownership

The integration branch `feature/go04-google-business-ecosystem-complete` starts at main `ea86455f5bb81c4295d85ed64f3d74be551f3254` including GO 02. [PR 123](https://github.com/ORAM15/EyeKart/pull/123) head `1523ba18b564591a97f98348560a73a8972b56b4` was recovered as `22ca27d`. The original remains open for review. GO 05 businessAuthority controls identity. The compatibility adapter in config/brand.js reads that configuration. No changes to VTO, the hero, models, payment verification, DNS or deployment.

The PR 119 launch branch and earlier enterprise reconciliation contracts were inspected without merging. A remote explicitly named GO 07 was unavailable. Confirm that target branch before integrating changes to pricing, booking or checkout contracts. The current cart and quote clients are outside this change. Hooks fire only where the server actually writes source tables. Local-only customer actions cannot cause a Google operation.

## Commit and delivery

1. The existing order, order line, payment attempt, fulfillment, product, variant, booking or feedback write invokes a projection in [googleEvents.sql](../../server/src/db/googleEvents.sql). Rollback removes the projected jobs too. No HTTP calls inside the business transaction. Changes to stock and reserved quantities produce movement rows. The payment constraint trigger examines final state at commit.
2. [googleOutbox.sql](../../server/src/db/googleOutbox.sql) stores destination, kind, source key, limited JSON snapshot, monotonic job ID, status and lease. Repeated identical latest snapshots coalesce. A subsequent return to a prior state remains a distinct transition. Explicit historical exports only queue Sheets. They never send old mail.
3. [worker.js](../../server/src/services/google/worker.js) takes one eligible job by ID with SKIP LOCKED, prioritizing Drive setup. An earlier unconfirmed job blocks the same destination and entity. Disabled services wait. Sync requires completed provisioning except mail, which has separate gates. Services reread canonical data for current mirrors. The worker leases for ten minutes, retries transient errors with jitter and exponential delay up to six attempts, and quarantines uncertain results. Every completed attempt records a history entry. A crash after a remote write cannot be made atomic with PostgreSQL.
4. [operations.js](../../server/src/services/google/operations.js) serializes writes per service using a session advisory lock. Discover existing marked resources before creation. Persist an intent before the request and the private ID and URL after acknowledgement. Never recreate an unresolved intent. [mailOperations.js](../../server/src/services/google/mailOperations.js) claims the job before sending, records a Gmail message ID on acceptance and blocks automatic replay on unknown outcomes. Never clear unresolved claims to unblock later mail.
5. The Hub shows counts for the entire database and filters the most recent 200 jobs. It shows up to 200 authorized resource links and 50 audit events. Only provider-confirmed operations in the current authorization period contribute to connected status. Last successful operation is historical and cannot guarantee current provider health.

## Storage map and schema

The private Drive root **Spexlens · Sandbox** contains numbered folders for administration, orders, catalog and inventory, finance, appointments and operations, suppliers, support, marketing, analytics, templates, approved exports, policies and testing. Orders has summaries, confirmations, returns and refunds, and fulfilment reports. Exact keys and folder checks are in [resourceStore.js](../../server/src/services/google/resourceStore.js). The workbook lives under administration. The plan lists eleven templates, including quotation, procurement, supplier, procedure and support documents. The automated workflow writes order summaries and acknowledgments, plus an internal receipt only after a fresh successful payment projection. The administrator can export current daily and monthly totals and inventory counts as private Docs. Repeated exports reuse the period key and document revision guard. The other templates are controlled starting points until their source processes exist. Generated documents are system managed and may be overwritten on refresh. The optional rating form is a separate unpublished Drive resource.

Every tab starts with record_id. See [registers.js](../../server/src/services/google/registers.js) for exact column order, KES formatting, header validation, filters, frozen rows, warnings and RAW writes. The worker matches keys even after sorting, rejects duplicates and clears obsolete values on a deleted source while retaining its key. No spreadsheet edits are imported.

| Tab | Canonical key | Information |
|---|---|---|
| orders | order UUID | Reference, status, payment classification, KES amounts, timestamps, fulfillment and summary link |
| order_items | item UUID | Order reference, SKU, variant, quantity, frame, lenses and line total |
| inventory | SKU | Catalog fields, stock, reservations, available units, price, active flag |
| product_variants | variant UUID | SKU, label, suffix, price difference |
| inventory_movements | movement UUID | SKU, physical and reserved deltas and resulting quantities |
| payments | attempt UUID | Order reference, provider category, amount, currency, classification, update time |
| appointments | booking UUID | Booking reference, state, times and timezone only |
| feedback | random mirror UUID | Numeric rating and timestamp only, no Forms response ID |

The account-specific OAuth grant is encrypted independently from customer GIS identities. The reporting view uses Nairobi order dates and counts each order at most once for verified sales. Only matching KES live M-Pesa evidence, order payment success, receipt, reference and callback qualify. A sandbox completion stays distinct. Reported sales are not net revenue. No costs or refund amounts are inferred. Calendar event keys derive from stable booking IDs. No guests or invitation messages. Calendar is never a booking authority.

## Operations

- [Configuration, API contract and recovery](GO04-CONFIGURATION.md)
- [Owner steps, scopes, official pages, Looker Studio and GO 08 boundary](GO04-OWNER-ACTIONS.md)
- [Security, retention, deletion and backups](GO04-SECURITY-PRIVACY.md)
- [Quotas, hosting constraints and Workspace migration](GO04-COSTS.md)
- [Verification and readiness register](GO04-TEST-REPORT.md)
