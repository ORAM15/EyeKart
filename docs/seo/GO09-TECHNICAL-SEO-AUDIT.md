# Technical SEO audit

## Production baseline

On 25 December 2026, the Render connector reported [b77b4dd](https://github.com/ORAM15/EyeKart/commit/b77b4dd22f5ca3b37cc42e6dacd4439da04872b4) live. The site is reachable. Search discovery is intentionally closed by the previous launch policy.

| Surface | Live observation | Candidate behavior after approval |
|---|---|---|
| Root | HTTP 200, no canonical, no JSON-LD, legacy eye-care metadata | One absolute canonical, unique title and description, social cards, organization graph and visible attribution |
| Headers and HTML | X-Robots-Tag noindex, nofollow on the homepage. No conflicting HTML robots directive | Remove the blocking header only on approved successful public responses. Keep private and unexpected paths excluded |
| robots.txt | All paths disallowed | Allow the public web, protect operational paths and advertise one HTTPS sitemap |
| sitemap.xml | Empty XML urlset | Eight absolute canonical URLs. No fabricated modification dates |
| Protocol and hostname | HTTP and HTTPS www redirect to HTTPS apex. Root and index.html serve the same document | Keep the redirects. Retain query and deep-link behavior. Canonicalise aliases to the apex homepage and exclude variants from indexing |
| Content and links | Homepage exists without JavaScript. Legacy links use fragments and the old footer contains unconfirmed clinic and commerce claims | Standard homepage anchors use the existing router mappings. All seven new pages use HTML links. Removed the placeholder footer and revised unsupported lens and availability claims |
| Images | Favicon and 512px icon served with noindex | Retain ICO and add explicit square PNG favicon. Expose the approved logo and editorial images to crawlers |
| Admin and APIs | Anonymous admin overview, orders and appointments returned 403 | Authorization stays mandatory. Robots directives are not access controls |
| Discovery | /about returned 404. No live company pages from GO 09 | New pages are available to readers on deployment even if the separate search switch remains closed |

The baseline homepage SHA-256 was `6a52119fb0afa8935cfeb76ceefb198a3ed1e06f69f5725bfddd7c91a185c39b`. A synthetic Googlebot user agent received the same HTML and noindex header. This is a delivery check only. Actual Googlebot access, Google's selected canonical and rendered HTML must be checked in [URL Inspection](https://search.google.com/search-console/inspect?resource_id=sc-domain%3Aspexlens.com).

## Performance and rendering

One cold, signed-out Chromium run per page in a cloud Linux environment, 390 × 844 touch emulation with software rendering, no mobile bandwidth throttle, new contexts and service workers blocked. PerformanceObserver sampled largest-contentful-paint and the largest layout shift session window through 3.8 seconds after DOMContentLoaded. The homepage film was in daylight during sampling.

| Page | TTFB | LCP sample | CLS sample |
|---|---:|---:|---:|
| Live home | 1,152 ms | 2,468 ms | 0.026 |
| Candidate home, local | 106 ms | 2,016 ms | 0.026 |
| Candidate About, local | 18 ms | 2,024 ms | 0.000 |
| Candidate Company, local | 95 ms | 1,220 ms | 0.000 |

Network conditions differ. These observations cannot establish a production improvement or a field Core Web Vitals pass. There is no measured field INP, CrUX baseline or Lighthouse score. The film is the largest initial transfer. The live page transferred about 9.7 MB over this sample interval. Preserve the approved clips, defer 3D shelf work as in GO 08, and keep corporate pages free of video, tracking and WebGL startup. The information pages use system typography and local images. Actual mobile field targets at the 75th percentile are LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1.

After release compare the same URL, viewport, cache and network profile across multiple cold and warm samples. Inspect [PageSpeed Insights](https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fspexlens.com%2F) and Search Console Core Web Vitals when sufficient field data exists. Distinguish free-host cold starts from rendering time. The introduction is never enabled or disabled based on a crawler's identity.
