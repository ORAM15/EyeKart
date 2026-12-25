# GO 09 verification • 25 December 2026

**Ready for owner review. Publication pending.** [PR #139](https://github.com/ORAM15/EyeKart/pull/139) on `feat/go09-corporate-search` builds on the deployed [b77b4dd](https://github.com/ORAM15/EyeKart/commit/b77b4dd22f5ca3b37cc42e6dacd4439da04872b4). Application and test revision [71052b7](https://github.com/ORAM15/EyeKart/commit/71052b797c4c0d62ea5cc771004422d2c44a652d) passed [both GitHub jobs](https://github.com/ORAM15/EyeKart/actions/runs/51775067660). The evidence commit adds documentation, screenshots and an offline reporting tool. See [current checks](https://github.com/ORAM15/EyeKart/pull/139/checks) for the final revision.

## Production versus candidate

- Production responded with 200 at /, /health and /ready. The deployed homepage carries noindex, robots.txt blocks all crawlers and the sitemap has no URLs. The observed admin overview, orders and appointment APIs returned 403 to anonymous requests. No production systems were changed.
- The candidate prepares eight URLs for discovery. The homepage and seven information pages return meaningful HTML without JavaScript. Search stays off by default. Activating the narrow search policy does not enable transactions, clinical intake, tracking or external delivery. No data migration is needed.
- The owner supplied the corporate facts. Private documentary comparison, Google property access, Search Console coverage, Maps ownership and live Google validation are pending. The Google Rich Results Test requested sign-in. We have no verified index count, impressions, query positions, clicks or listing status. No verification tokens, documents, address, contact numbers or third-party profiles were added.

## Test evidence

| Check | Result | Scope |
|---|---|---|
| Fastify | 6 passed, 0 skipped locally | Search on and off, canonical host, private routes, metadata, internal links and prelaunch browsing |
| Schema.org vocabulary | 8 graphs, 11 classes and 20 properties checked | Official vocabulary, references and declared domains and ranges. Google feature eligibility remains unconfirmed |
| Chromium | 49 layouts, 14 axe scans, no reported violations or request errors | Seven pages at 320, 360, 390, 768, 1024, 1440 and 1920 px. Both themes scanned at 1440 px. Images loaded, no horizontal overflow or third-party requests on these pages |
| Navigation | Passed | Keyboard FAQ and script-free Home → About → Company. At 390 and 1440 px, footer → Company → skip link → Virtual Try-On guide → studio with camera off → Back. No page exceptions |
| Aurora, hero, VTO | 32 passed, 0 skipped locally | Full introduction, skip, autoplay and failed media, 7 film viewports, carousel, fit, renderer, worker and simulated camera lifecycle |
| Consent and event handling | 4 unit checks passed, intercepted browser run passed | One tag, two page views, one session and visitor. Source, screen, item, cart and try-on events. Decline persisted and withdrawal stopped collection. No GA4 receipt claimed |
| Offline reporting | 2 tests passed | Synthetic ZIP fixtures, totals, branded segments and rejection of invalid input. No customer or production export |
| Application CI | verify and google-sandbox passed | 100 passed across job suites. Four optional browser cases skipped in CI ran locally. Server dependency audit reported zero vulnerabilities |

Tests used Node 24, Linux Chromium with software graphics and simulated touch. No physical device certification, full accessibility conformance, field performance or Googlebot visit is implied. See the [technical audit](GO09-TECHNICAL-SEO-AUDIT.md) for the live measurements and limits.

## Reproduction

Use the repository's test dependencies and a local test environment. Do not point test runners at the live database. For browser checks supply Playwright, axe-core and a Chromium executable through the QA environment. The Aurora and VTO checks use a running local Fastify prelaunch browse server via QA_ORIGIN. Supply a local copy of the [official vocabulary](https://schema.org/version/latest/schemaorg-current-https.jsonld).

```sh
node --test --test-concurrency=1 server/test/identity.test.js server/test/prelaunch.test.js server/test/publicBrowse.test.js
node tests/seo/vocabulary.cjs /path/to/schemaorg-current-https.jsonld
node tests/seo/browser.cjs
node --test --test-concurrency=1 tests/qa/hero-alignment.test.cjs tests/qa/hero-carousel.test.cjs tests/qa/go02-aurora.test.cjs tests/qa/vto-fit.test.cjs tests/qa/vto-go03.test.cjs tests/qa/vto-renderer.test.cjs tests/qa/vto-worker.test.cjs
python3 -B tools/seo/test_search_report.py
node tests/seo/live.cjs
```

The last command checks the closed pre-activation state with read-only requests. Only after approved public activation, use `node tests/seo/live.cjs --published`.

## Candidate browser captures

These are local browser screenshots. No external account or production access is shown.

| Desktop | Mobile |
|---|---|
| [About Spexlens](evidence/about-1440.jpg) | [EyeKart Healthcare Limited](evidence/company-390.jpg) |
| [Company, light appearance](evidence/company-light.jpg) | [Contact](evidence/contact-390.jpg) |
| [Homepage footer](evidence/footer1440.jpg) | [Homepage footer](evidence/footer390.jpg) |
| | [Virtual Try-On](evidence/virtual-try-on-390.jpg) and [FAQ](evidence/faq-390.jpg) |

## Release references

- [Owner checkpoint and rollback](GO09-OWNER-ACTIONS.md)
- [Corporate identity](GO09-CORPORATE-IDENTITY.md) and [public fact sheet](GO09-CORPORATE-FACT-SHEET.md)
- [Structured data](GO09-STRUCTURED-DATA.md) and [Search Console workflow](GO09-SEARCH-CONSOLE.md)
- [Google Business Profile](GO09-GOOGLE-BUSINESS-PROFILE.md) and [external presence](GO09-EXTERNAL-PRESENCE.md)
- [First 90 days and measurement](GO09-30-60-90-DAY-STRATEGY.md)
