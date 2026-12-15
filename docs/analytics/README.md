# Spexlens storefront analytics

**Off by default.** The published GTM-NZH7X84Z script inspected for this change targets the owner-confirmed GA4 web stream G-HBTS0V59SP. The container is mutable. Recheck the destination and event counts whenever it changes.

## Activation after approval

1. Review the privacy notice, retention settings and container version. Disable automatic form interactions, user-provided data collection and automatic page views in Google settings where applicable. Keep advertising, Google Signals and enhanced conversions off. Do not install a second Google tag, page-view trigger or no-script pixel.
2. Confirm both public hosts use this release and the same service still serves https://eyekart-web.onrender.com/api/analytics/frame without redirecting it to the storefront. Direct navigation returns 403 by design. The frame requires an iframe request, restricted CSP ancestors and a parent handshake. Test in-browser after activation. If the Render hostname is disabled, keep measurement off pending a reviewed separate origin.
3. Only on an approved live production release outside prelaunch, set `SPEXLENS_GA4_STREAM=G-HBTS0V59SP` and restart through the approved release process. Leave payment, clinical and Google business integrations unchanged. The gate requires production, live mode and an eligible public host and session. Staff, unresolved sessions and private pages are excluded.
4. In a clean browser confirm no GTM or GA requests before consent or after declining. Allow analytics, check the frame in Network and confirm a single page_view on a public product page. Check GA4 Realtime for the intended stream. Use Tag Assistant where supported, as the tag is isolated from the top document. Verify withdrawal via Cookie settings. Remove the stream variable and restart to disable for new loads.

## Privacy and event contract

The choice lasts 180 days per origin. Withdrawal closes the frame, stops observation and clears the saved client ID and local purchase markers. It cannot retract previously sent events. Only after opt-in does the sandbox load the asynchronous GTM script. Consent defaults to denied and only analytics storage is granted. No Google script runs in the shopping document. See Google's [data layer](https://developers.google.com/tag-platform/tag-manager/datalayer), [consent](https://developers.google.com/tag-platform/security/guides/consent) and [CSP](https://developers.google.com/tag-platform/security/guides/csp) guidance.

| Events | Data and timing |
|---|---|
| page_view | One per eligible document. Generic page group, fixed title, coarse source bucket. No raw referrer, query, fragment or campaign text. Suppressed on configuration, checkout and tracking pages. |
| view_item_list, view_item, add_to_cart | Allowlisted EK-### item IDs and quantities. Impressions and detail views deduplicated per document. |
| aurora_start, aurora_skip, aurora_complete, try_on_start, try_on_stop | State only. No replay of pre-consent actions. No camera stream, landmarks or images. |
| begin_checkout | Successful quote shown. No form values. |
| purchase | Authenticated order tracking with recent verified live M-Pesa settlement, matching owner, currency and amount. Opaque keyed transaction ID, KES value, SKUs and quantities only. |

Google can receive normal network and browser metadata and a random browser identifier after consent. Conversion reporting requires the tracking view within 24 hours, consent and a working browser connection. Local deduplication records dispatch, not delivery. Blockers or cross-site storage restrictions can reduce counts. PostgreSQL remains authoritative. No customer identity, prescription, receipt, order ID or clinical payload is passed to GTM.

## Browser comparison

Chromium using the same homepage with the loader omitted and enabled, intro skipped for comparison. The test intercepts external requests and simulates unavailable backend APIs, so any offline state is a fixture condition.

| Width | Before | After |
|---|---|---|
| 1440 | [Desktop](before-1440.jpg) | [Consent panel](after-1440.jpg) |
| 390 | [Mobile](before-390.jpg) | [Consent panel](after-390.jpg) |

## Verification on 47f0cb1

- `NODE_ENV=test node --test tests/analytics/*.test.cjs` passed three policy and purchase tests. The separate conversion-db.cjs test passed with a disposable local PostgreSQL google_hub_test database, including simulated, mismatched, stale and cancelled cases.
- With Playwright and QA_CHROMIUM set, run `node tests/analytics/signals.cjs` and `GTM_FIXTURE=/path/to/reviewed-gtm.js node tests/analytics/browser.cjs`. Both passed. The latter replayed the actual published script, intercepted outbound traffic and verified one load, one page view, expected shopping and try-on events, non-personalized requests, no canary data and withdrawal. Never commit the external fixture.
- Local consent preview checked at 320, 390 and 1440 pixels. All 23 Aurora, hero and VTO regression tests passed. [Implementation CI](https://github.com/ORAM15/EyeKart/actions/runs/49647862694) passed both jobs.
- Tag Assistant was unavailable in the cloud browser. No live GA4 receipt, commercial purchase, physical device or production deployment is claimed.
