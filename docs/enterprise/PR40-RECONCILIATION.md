# PR #40 reconciliation — backend checkpoint (NOT release-ready)

Pinned main: `b7e1380bf4c731e976bdc179db465fd07059bfa6`  
Enterprise source: `3bb2b4760f9a41fdd8d991dc2d79bc05df23c442`  
Common ancestor: `3ced41706e3b19458bd07ecccd7ce7b38ba91964`

This branch is an isolated, owner-authorized integration workspace, not a production deployment or a completed merge of PR #40.

## Checkpoint
- Imported exact enterprise-only server modules, migrations, lockfile, admin workspace, backend contracts and selected supporting configuration.
- Reconciled server/src/app.js: preserve enterprise routes, strict origin configuration, private clinical prototype restrictions, real 404 handling and mode isolation, while retaining main's unconditional prelaunch crawler block and service-worker no-cache header. Added noindex and admin cache controls.
- Reconciled sw.js: retain main's audited public precache, exclude API/admin/health/protected paths, revalidate JS online, preserve offline fallback, respect private/no-store responses, bump cache version.
- Added regression tests for root routes, live-mode prelaunch policy and service-worker behavior. Tests are not claimed passing merely because committed.

## Still unresolved
The remaining shared frontend and documentation paths must be reconciled against both exact refs; do not overwrite newer main UX with wholesale enterprise files. Bind the existing frontend API adapter to the enterprise contract, including readiness, quote expiry, authenticated checkout, account, booking and clinical flows. Reconcile catalog pricing with the parallel quote sprint; keep VTO and the opening experience isolated. Review the unimported enterprise-only frontend modules, compiled Tailwind assets, root build configuration and CI before incorporating them. Do not activate external providers, live clinical storage, indexing, or domain/DNS changes. No merge or deployment without separate owner approval.

## Verification required
Run `npm --prefix server ci --ignore-scripts` and `npm --prefix server test` only with an isolated PostgreSQL test database, never the production database. Verify the existing staff-invitation suite separately with an isolated test DB. Run the new service-worker test with `node --test server/test/service-worker.test.js`. Complete the browser and database integration suite, security checks, performance measurements and owner-accessible HTTPS preview after frontend reconciliation. Recompare the approved pinned base with actual current main before opening a final merge candidate. The original PR and its evidence remain unchanged.
