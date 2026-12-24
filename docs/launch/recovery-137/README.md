# Spexlens storefront recovery

[Public site](https://spexlens.com/) · [Recovery PR](https://github.com/ORAM15/EyeKart/pull/137) · [Slow-load follow-up](https://github.com/ORAM15/EyeKart/pull/138)

These are signed-out production captures from Chromium on 24 December 2026 UTC. The phone column uses touch and mobile viewport emulation. The camera was off in the VTO screenshots.

| Stage | Desktop · 1440 × 900 | Mobile · 390 × 844 |
|---|---|---|
| Before | [![Static opening notice](before-1440.jpg)](before-1440.jpg) | [![Static opening notice on a narrow screen](before-390.jpg)](before-390.jpg) |
| After · daylight | [![Coastal film and eyewear](opening-1440.jpg)](opening-1440.jpg) | [![Coastal film and Skip Intro](opening-390.jpg)](opening-390.jpg) |
| After · storefront | [![Storefront after the full film](storefront-1440.jpg)](storefront-1440.jpg) | [![Storefront after Skip Intro](storefront-390.jpg)](storefront-390.jpg) |
| Catalog | [Desktop collection](catalog-1440.jpg) | [Mobile collection](catalog-390.jpg) |
| Product | [Desktop frame details](product-1440.jpg) | [Mobile frame details](product-390.jpg) |
| Virtual try-on | [Desktop studio](vto-1440.jpg) | [Mobile studio](vto-390.jpg) |

[Nocturnal Aurora](aurora-1440.jpg) · [Mobile menu](menu-390.jpg)

## Diagnosis and release

At `f12ebcc10426fc31bdeb20e26646f122208dd248`, the public prelaunch guard delivered a static notice with a still image. The browser received no scripts or videos and a direct request for the controller returned 404. Health and readiness were already successful. The Aurora film and controller were present in the repository. The deployed route prevented them from running.

[First recovery](https://github.com/ORAM15/EyeKart/commit/8344e70d19d11f784c94a9ee5174b9880f0b1ef1) restored browsing behind the prelaunch gate. The original three clips, Aurora UI, carousel, and VTO engine match the approved GO 02 baseline. The controller advances through idle scenes, with a separate early skip listener, an eight-second initialization guard and a 36-second overall deadline. The prelaunch worker retires old EyeKart caches.

One desktop reload on the first recovery build exceeded 24 seconds. A repeat took about 17 seconds while the browser began loading offscreen models. The follow-up defers the preview homepage's 3D setup until a shelf approaches the viewport. It also renders the preview notice and key links in HTML to avoid briefly showing the old commercial ribbon while scripts load.

## Final production checks

Render reported [b77b4dd22f5ca3b37cc42e6dacd4439da04872b4](https://github.com/ORAM15/EyeKart/commit/b77b4dd22f5ca3b37cc42e6dacd4439da04872b4) live at 07:24:39 UTC on the existing service. The HTTPS homepage content matched the locally verified response byte for byte.

| Check | Observed |
|---|---|
| Desktop | Daylight → eyewear selection → optical transition → night Aurora → Explore Spexlens → storefront. Refresh bypassed the film and left the page scrollable. |
| Mobile | Tapped Skip Intro, refreshed without replay, opened the drawer and dismissed it with Escape. |
| Both sessions | Navigated to 13 preview frames, selected EK-804, opened VTO, switched to EK-102, started a simulated camera, observed a worker inference, stopped all camera tracks and went back to the product. No uncaught page errors, same-origin HTTP errors or Google analytics requests were observed. |
| Reload | 1.59 s desktop and 1.75 s mobile from reload through the session bypass check. No GLB requests at the top. Single cloud browser runs with software rendering. These are not field performance measurements. |
| Failure recovery | In three isolated live browser contexts with API traffic blocked, aborting the Aurora UI script, denying media playback and leaving the film untouched all resulted in an unlocked, scrollable storefront. |
| Delayed assets | With JavaScript disabled, the notice remained visible and the catalog link navigated. With scripts enabled, the shelf requested seven models after scrolling and the browser confirmed a nonempty frame canvas. |
| Readiness | Both `/health` and `/ready` returned 200 on spexlens.com and the Render hostname. Database, configuration and outbox checks passed. The live catalog remained withheld. |
| Origin and privacy | HTTP and www redirects lead to the HTTPS apex. CSP, HSTS and noindex were present. Robots disallows crawling and the sitemap contains no public URLs. Analytics eligibility returned false. |
| Access controls | The admin login included MFA. Anonymous requests to the admin overview, orders, cart, appointments, prescriptions, live catalog and analytics frame returned 403. No administrator credentials or real transactions were used. |

### Original film integrity

All three production files supported HTTP 206 byte ranges. Full downloads matched the Git blobs from [the approved release](https://github.com/ORAM15/EyeKart/commit/ea86455f5bb81c4295d85ed64f3d74be551f3254) by SHA-256.

| Filename | SHA-256 |
|---|---|
| 01-daylight-loop.mp4 | `d388773cc9124feb75a28979e86cfbac55b5695eb04521ff90607d33f4d98df6` |
| 02-optical-transition.mp4 | `0208bdd1b8af7ef4fd55cf95277ea5617c298c6d7eb73c30823f926a37ce9bcf` |
| 03-aurora-loop.mp4 | `d9b81131465150ef038f986667390f1f7f199147344509f5c713e671d8713721` |

### Regression coverage

- [Recovery CI](https://github.com/ORAM15/EyeKart/actions/runs/51533495406) and [final main CI](https://github.com/ORAM15/EyeKart/actions/runs/51535235441) passed. The final run recorded 97 passes across the five test groups, four browser opt-ins skipped by CI and zero reported server runtime audit vulnerabilities.
- Local browser-enabled runs of go02-aurora, vto-go03, vto-renderer and vto-worker passed 22/22, including all four CI opt-ins. The runs covered seven viewport sizes, reduced motion, blocked media, absent UI, denied playback, idle completion, WebGL context loss and camera cleanup. Physical phone camera accuracy was not assessed.
- No production database, backup, DNS, payment, clinical, Google delivery or analytics configuration changes were made. The only service setting added for the recovery was `PRELAUNCH_BROWSE=true` alongside the existing prelaunch restrictions. Prices are illustrative. This release permits browsing and try-on only.
