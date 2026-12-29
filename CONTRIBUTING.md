# Contributing to Spexlens / EyeKart

Thank you for reviewing the project. It is maintained by Oram Rajput (@ORAM15) for EyeKart Healthcare Limited. The eligible original software is licensed under [MIT](LICENSE), with [separate scope and asset exclusions](LICENSE-SCOPE.md). This is a company-associated repository with a controlled release process. A contribution or fork does not confer rights to excluded company assets or production access.

## Before you start

- Read the [README](README.md), [architecture](docs/enterprise/GO07-ARCHITECTURE.md) and [security policy](SECURITY.md).
- Discuss substantial features, changes in scope and licensing questions with the maintainer first. For security reports use the private process, not an issue.
- Work only with synthetic local data. Do not attach patient information, order records, production logs, credentials, legal documents or unlicensed assets.
- Only submit material you have the rights to provide. By submitting original software intended for inclusion, you confirm that you have permission to contribute it under the project's MIT grant. Flag third-party code, media, generated assets and their terms; do not silently import licenses or assume excluded assets share the project's MIT license. Agree any additional permission with the maintainer before acceptance.

## Development workflow

1. Update a clean local checkout of main and create a focused branch, e.g. `docs/...`, `fix/...` or `feat/...`. Do not stack unrelated work or overwrite someone else's branch.
2. Follow [local development](docs/maintainers/DEVELOPMENT.md). A new contributor needs Node.js 22, npm and a dedicated local PostgreSQL database. Use separate demo/test databases. The integration test suites may drop tables.
3. Make small, reviewable changes. Preserve the current Spexlens visual identity, VTO and Aurora flows, localization and the existing prelaunch gates unless explicitly assigned.
4. Run applicable tests listed below. Document why any check was skipped, and provide reproducible evidence from local or CI environments.
5. Open a PR against main with a concise description and risk assessment. Wait for maintainer review and CI. Merging and deploying are separate approvals; do not deploy from contributor branches.

## Quality gates

- Documentation: check links, factual claims and consistency with actual configuration. Do not disclose sensitive data.
- Frontend: run relevant `tests/qa` and `tests/analytics` suites, and inspect desktop/mobile interactions, accessibility, and fallback states. State the browser/device used.
- Backend: run `npm test` against isolated local PostgreSQL; add tests for new contracts, authorization and failure paths.
- Build: run `npm run build:storefront` and the ThreeUI island build when changing the corresponding sources. Compare generated output.
- Google automation: use the `google-sandbox` CI job and dedicated synthetic fixtures; actual Google writes need separate approval.
- Check the [workflow](.github/workflows/ci.yml). Do not change release gates to make checks pass, and never disable TLS verification or test against production.

## PR checklist

- [ ] Changes are focused and linked to the problem.
- [ ] Tests, results and any skips are described accurately.
- [ ] No real secrets, user data, private keys, tax identifiers or proprietary materials were added.
- [ ] New dependency and asset rights are documented.
- [ ] UI changes include desktop/mobile evidence with synthetic data.
- [ ] Runtime, migration and deployment impacts are explicit; changes affecting live operations have owner approval before execution.

Be respectful and follow the [conduct policy](CODE_OF_CONDUCT.md). The maintainer may request revisions, decline changes outside project scope or defer a PR until ownership and safety questions are resolved.
