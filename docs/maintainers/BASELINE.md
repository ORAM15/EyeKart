# Documentation evidence and maintenance baseline

Reviewed: **25 December 2026**  
Repository: [ORAM15/EyeKart](https://github.com/ORAM15/EyeKart)  
Baseline: [b77b4dd22f5ca3b37cc42e6dacd4439da04872b4](https://github.com/ORAM15/EyeKart/commit/b77b4dd22f5ca3b37cc42e6dacd4439da04872b4)

This is a source-based documentation review, not a new production release, penetration test, complete asset audit, or independent recertification. Main at review contains the recovery and slow-load fixes. The related corporate/search work [PR #139](https://github.com/ORAM15/EyeKart/pull/139) was open and excluded from the baseline. Do not merge or deploy this documentation against a changed application state without checking the status statements.

## Claim-to-evidence map

| Claim | Source |
| --- | --- |
| EyeKart Healthcare Limited / Spexlens relationship | Owner brief, reviewed corporate identity, [GO 07 architecture](../enterprise/GO07-ARCHITECTURE.md). The supplied incorporation records establish the legal company, not software copyright or current premises. |
| Runtime and dependency stack | [Root manifest](../../package.json), [server manifest](../../server/package.json), [island manifest](../../threeui-island/package.json), associated lockfiles |
| Same-origin Fastify / PostgreSQL | [Server entry](../../server/src/server.js), [application](../../server/src/app.js), [GO 07 architecture](../enterprise/GO07-ARCHITECTURE.md) |
| Real VTO / 3D, not clinical accuracy | [GO 03 documentation](../enterprise/GO03.md), [renderer tests](../../tests/qa/vto-renderer.test.cjs) |
| Aurora and public browsing recovery | [GO 02 verification](../go02/VERIFICATION-REPORT.md), [PR #137](https://github.com/ORAM15/EyeKart/pull/137), [PR #138](https://github.com/ORAM15/EyeKart/pull/138), public-browsing policy |
| Catalog, quote, orders, inventory, staff access | [GO 07 test evidence](../enterprise/GO07-TEST-REPORT.md), [integration test](../../server/test/go07-integration.test.js), [PR #134](https://github.com/ORAM15/EyeKart/pull/134) |
| Google delivery and tracking are implemented but gated | [Google guide](../google/LAUNCH.md), [PR #132](https://github.com/ORAM15/EyeKart/pull/132), [PR #135](https://github.com/ORAM15/EyeKart/pull/135), [PR #136](https://github.com/ORAM15/EyeKart/pull/136) |
| Production reference / workflow | [Render reference](../../render.yaml), [operations runbook](../launch/OPERATIONS.md), [CI workflow](../../.github/workflows/ci.yml) |
| Baseline CI passed | [Actions run 51535235441](https://github.com/ORAM15/EyeKart/actions/runs/51535235441), completed successfully for baseline main |
| Licensing status | [Third-party attribution](../../THIRD_PARTY_NOTICES.md), root and island package metadata, reviewed upstream notices |

## Status interpretation

- **Implemented:** code exists in the reviewed baseline.
- **Verified:** a cited automated check or identified historical test exercise exists; the environment and limitations matter.
- **Public preview:** released browsing and try-on without commercial transactions. Preview product/pricing information does not establish approved prices or stock.
- **Disabled/gated:** service is not activated for real transactions; a provider adapter or test does not establish provider authorization.
- **Pending:** publication or owner work is not part of the reviewed deployment.

Production status is based on the prior documented release and repository configuration, not a new provider-console inspection. Reconfirm the currently deployed SHA, effective environment settings and live behavior before changing release claims. Actual device coverage, external provider acceptance, licensing rights, and commercial activation remain separate work.

## Audit boundaries and next review

The documentation review inspected source files, manifests, all three lockfiles, selected historical PRs, runbooks and CI through authorized repository access. It did not execute the application, scan all repository objects/history or inspect production data. Before any broader redistribution of a mixed distribution, complete a secure local full-history secret scan, business-data review and dependency/asset notice verification; maintain evidence of separate asset authorizations. Do not commit confidential audit findings or raw scanner output.

Maintainer review should confirm this documentation and private vulnerability reporting availability/contact process. After the 25 December review, the maintainer confirmed rights-holder authorization for the eligible original software MIT grant; see [license scope](../../LICENSE-SCOPE.md). This does not constitute a complete ownership/asset audit. Runtime changes, deployment, repository visibility and GO 09 remain separate decisions.
