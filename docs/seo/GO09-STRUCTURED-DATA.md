# Entity graph and test procedure

One shared graph generator in `server/src/identity.js` drives the canonical, social tags, breadcrumbs and structured data. All identifiers use HTTPS and the apex origin. No visitor, query-string, account or database value enters the graph.

| Identifier | Entity | Purpose |
|---|---|---|
| https://spexlens.com/#organization | Organization | Public and legal names, founding date, Nairobi location, public email, contact point and brand relationship |
| https://spexlens.com/#brand | Brand | Spexlens, the official homepage and the approved 512 × 512 brand mark |
| https://spexlens.com/#website | WebSite | Spexlens in en-KE, published by the organization, about the brand |
| Canonical URL plus #page | WebPage, AboutPage or ContactPage | Connects the page to its site and publisher. The company page describes the organization |
| Child canonical URL plus #breadcrumb | BreadcrumbList | Two visible levels, homepage then current page |

The brand logo is not represented as a separate corporate seal. The owner-supplied incorporation date is used for foundingDate pending documentary review. No third-party identity, store location, rating, product offer or medical certification is inferred. Add sameAs only when the exact public profile and operator are confirmed. Keep FAQ content readable without asserting eligibility for Google's restricted FAQ treatment.

## Checks

1. Run `node --test server/test/identity.test.js` to verify the server responses, discovery allowlist, links, page metadata, private-route exclusions and graph identities.
2. Download the [Schema.org vocabulary](https://schema.org/version/latest/schemaorg-current-https.jsonld) outside the repository. Run `node tests/seo/vocabulary.cjs /path/to/schemaorg-current-https.jsonld`. This checks the types and properties used here, declared domains and ranges, and reference resolution. It is a focused validation script.
3. Use the [Schema.org validator](https://validator.schema.org/) for general markup and [Google Rich Results Test](https://search.google.com/test/rich-results) for Google-supported features. The anonymous Google code test requested sign-in. Test the deployed root, /company and /contact after approval. Resolve actual errors and assess warnings against available, verified information. Do not add unsupported data to remove a warning.
4. Compare Google's rendered HTML and canonical with the live source. Use Search Console URL Inspection rather than a search query to determine index status.

See [Google's organization guidance](https://developers.google.com/search/docs/appearance/structured-data/organization) and [breadcrumb guidance](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb). A valid graph gives search engines evidence of relationships. It does not guarantee a knowledge panel, inclusion in AI results or a rich result.
