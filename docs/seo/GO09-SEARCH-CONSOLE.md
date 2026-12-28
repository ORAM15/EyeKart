# Search Console and visibility monitoring

## Status and ownership

The Domain property's existence and permissions are unknown. No authenticated Search Console tool was connected. The shared browser failed before account selection. The public DNS lookup did not show a Google site verification TXT record. That does not rule out a verified property or other verification methods. No TXT values were recorded here.

1. Use the business-controlled Google account in [Search Console](https://search.google.com/search-console). Inspect its property selector, including existing URL-prefix properties. Reuse `sc-domain:spexlens.com` when available. Keep existing owners and prefix properties.
2. If a different authorized account owns the property, request access. If there is no Domain property, add `spexlens.com` as a Domain, without a scheme, path or www prefix. Follow [Google's verification instructions](https://support.google.com/webmasters/answer/9008080).
3. If prompted, copy the exact new TXT supplied by Google to the authoritative DNS provider. Confirm Hostinger is authoritative before using [hPanel](https://hpanel.hostinger.com/). Add one TXT at the apex, host `@`, default TTL. Keep all other TXT, MX, A, AAAA, CNAME, CAA, DKIM, SPF and DMARC entries. Do not change nameservers or replace any verification records. Wait for propagation, click Verify and retain the record. Keep the token out of Git and messages.
4. Capture the current [Performance](https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Aspexlens.com) and [Page indexing](https://search.google.com/search-console/index?resource_id=sc-domain%3Aspexlens.com) reports privately. Missing permissions and unavailable history must be recorded as unknown.

## After approved deployment

Run `node tests/seo/live.cjs --published`. If it fails, resolve the release or access issue first. Verify all eight URLs are 200 on the apex, noindex is absent, approved images are reachable and the sitemap contains only the canonical pages. Review [Rich Results Test](https://search.google.com/test/rich-results) on the actual domain.

- Open [Sitemaps](https://search.google.com/search-console/sitemaps?resource_id=sc-domain%3Aspexlens.com) and submit https://spexlens.com/sitemap.xml once. Record its status, last read and discovered URL count. A successful submission does not confirm index coverage.
- In [URL Inspection](https://search.google.com/search-console/inspect?resource_id=sc-domain%3Aspexlens.com), start with the homepage, /company, /about and /virtual-try-on. Inspect /contact, /faq, /privacy and /terms as well. Compare the indexed view and Test Live URL. Verify crawl permission, HTTP status, rendered text, rendered screenshot, resources and the declared canonical. Check the Google-selected canonical when available.
- Request indexing for eligible, changed primary pages within the interface quota. Use the sitemap for broad discovery. Do not repeat requests or use the restricted Indexing API for these pages. See [Google's recrawl guidance](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl).
- Report the exact inspection date, URL, result, exclusion reason, last crawl and chosen canonical privately. The Page indexing report is the broad coverage source. A site search or manually supplied user agent cannot confirm the count.

## Measurement without extra tags

| Question | Source and method |
|---|---|
| How often do we appear? | Performance → Search results, Web. Compare clicks, impressions and CTR for 28 complete days with the preceding 28. Split Kenya, other countries, device and landing page |
| Are people finding the brand? | Filter queries with `(?i)(eye[ -]?kart|spex[ -]?lens)`. Inspect company and brand separately. Treat unrelated same-name searches as ambiguous |
| Are the correct pages in Google? | Page indexing by submitted sitemap, followed by URL Inspection. Keep separate counts for submitted, discovered and indexed |
| Does a visit lead to exploration? | After separate analytics approval, GA4 Traffic acquisition for Organic Search, Country, landing page, engagement and event counts including try_on_start |

The optional local summary accepts a Search Console Performance export, English CSV ZIP format. Keep the ZIP outside Git and run `python3 -B tools/seo/search_report.py /private/path/export.zip`. The script reads Chart, Countries and Queries in memory, prints only totals, Kenya and query groups, and writes no files. Null means unavailable. CTR is clicks divided by impressions. Queries can be anonymized or truncated, so totals come from the chart. Groups are directional, and ambiguous matches need review. Do not infer an indexed-page count from clicks.

## Analytics remains separate

The published container GTM-NZH7X84Z referenced G-HBTS0V59SP during the review. No container publication, consent bypass or new tags. The search switch has no effect on the analytics gate. Keep `SPEXLENS_GA4_STREAM` unset during prelaunch. The current implementation requires production, live mode, prelaunch off, the approved host, an eligible session, a matching stream and opt-in before delivery. Never end prelaunch to enable analytics alone.

When the separate commercial and analytics reviews permit it, confirm the intended stream, no ads or extra automatic page views, consent UI and the isolated frame. Configure the existing stream, test refusal, acceptance, cross-tab withdrawal and one page view, then confirm activity in [GA4 Realtime](https://analytics.google.com/analytics/web/#/realtime/overview). Select the property whose web stream shows G-HBTS0V59SP. A measurement ID is not a numeric property ID. No property-specific link can be verified without access. Report acquisition and engagement for the existing consent-enabled storefront only. The new information pages have no additional tracking scripts. Search Console covers their organic search visibility.
