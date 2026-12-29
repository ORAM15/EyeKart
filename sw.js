/* EyeKart service worker (F07a foundations, QA3 cache audit) — PWA.
 *
 * Caches ONLY public assets. It NEVER caches:
 *  - /api/* requests (server state, auth, payments)
 *  - protected pages: account, checkout, order confirmation, courier
 *    dispatch, clinical report, insurance, claim letter, tax invoice
 *    (these carry user/clinical/transaction state and are robots=noindex)
 * Caches are versioned; old versions are deleted on activate.
 * Offline: page navigations fall back to the cached page, then homepage
 * (read-only browsing). Checkout stays online-only — the checkout flow
 * itself refuses to start while offline (see mpesa-service.js).
 * Logout: post { type: 'PURGE' } to this worker to delete all EyeKart
 * caches (wired in eyekart-theme.js as window.EyeKartPWA.purgeCaches()).
 *
 * QA3 AUDIT (2026-12-03): supported offline pages are the 4 precached in
 * PRECACHE_PAGES (homepage, catalog, product detail, VTO studio). The
 * other 9 public pages are runtime-cached only after an online visit and
 * fall back to the cached homepage when offline. The install precache now
 * covers EVERY local URL those 4 pages request on load, measured with a
 * real browser (Playwright probe qa3-probe-{home,catalog,product,vto}.json:
 * online request logs, cross-checked against the pages' static src/href
 * refs and the JS files they load): 57 assets + 4 pages = 61 URLs.
 * F07a precached only 13 assets — the other 44 were served offline only
 * by luck of runtime caching (assets fetched after the worker activated)
 * and would 404 on a cold offline load in a real browser. NOTE on the
 * VM harness: Playwright context.setOffline(true) does NOT stop this
 * worker's own fetch() from reaching the network (proved: a never-cached
 * asset returned 200 and a nonexistent one 404 while "offline"), so an
 * offline reload passing in this VM does NOT prove the precache is
 * complete — the proof is the Cache Storage contents vs the audited list
 * (see test-enterprise-qa3.js). GO 03 caches the inference bundle and model
 * on their first use so ordinary storefront visits skip that download.
 */
const VERSION = 'v10';
const STATIC_CACHE = 'eyekart-static-' + VERSION;
const PAGES_CACHE = 'eyekart-pages-' + VERSION;
const ALL_CACHES = [STATIC_CACHE, PAGES_CACHE];

// Public pages that may be cached (the 13 indexable pages + the 404 page).
const PUBLIC_PAGE_PATHS = [
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_optical_catalog_faceted_filters/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_3d_product_detail_studio/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_catalog_collection_live_try_on_studio_active_mode/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_optical_catalog_quick_view_dimension_blueprint/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_live_camera_virtual_try_on_vto_studio/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_vto_calibration_pd_biometric_scanner/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_split_screen_comparison_vto_frame_a_vs_frame_b/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_mobile_split_screen_vto_comparison/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_precision_lens_configurator/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_clinic_appointment_28_point_eye_exam_booking/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_integrated_spatial_optical_master_experience/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_page_not_found/code.html'
];
const HOMEPAGE = PUBLIC_PAGE_PATHS[0];

// Protected page directories — never cached, never served from cache.
const PROTECTED_SEGMENTS = [
  'eyekart_customer_account_orders_prescriptions_management',
  'eyekart_desktop_m_pesa_express_checkout',
  'eyekart_mobile_m_pesa_stk_push_checkout',
  'eyekart_order_confirmation_live_nairobi_courier_tracking',
  'eyekart_m_pesa_payment_verified_live_courier_dispatch',
  'eyekart_clinical_examination_report_precision_diopter_summary',
  'eyekart_corporate_optical_insurance_claim_pre_authorization',
  'eyekart_claim_approved_electronic_pre_auth_letter_modal',
  'eyekart_kra_etr_tax_invoice_clinical_ophthalmic_certificate'
];

// Static assets precached on install (public only). QA3: the full audited
// load-time set for the 4 supported offline pages — 38 entries (~0.9 MB):
// every CSS + JS the pages reference, the logo/hero images, the manifest +
// icons, and /favicon.ico (linked on every page; the fetch handler only
// caches /assets/, so the root favicon would otherwise never be cached).
const PRECACHE_STATIC = [
  // CSS (all stylesheets the core pages load).
  '/assets/css/eyekart-tailwind.css',
  '/assets/fonts/material-symbols/outlined.woff2',
  '/assets/css/eyekart-dark.css',
  '/assets/css/eyekart-design-system.css',
  '/assets/css/eyekart-editorial.css',
  '/assets/css/eyekart-flow.css',
  '/assets/css/eyekart-hero-carousel.css',
  '/assets/css/eyekart-premium.css',
  '/assets/css/spexlens-aurora.css',
  // JS — every script the 4 pages load on start (static tags + the dynamic
  // import of eyekart-api-adapter.js). No page-specific engine is omitted:
  // account/booking/mpesa/lens engines load on the homepage too.
  '/assets/js/business-authority.js',
  '/assets/js/catalog-data.js',
  '/assets/js/eyekart-store.js',
  '/assets/js/eyekart-router.js',
  '/assets/js/eyekart-runtime.js',
  '/assets/js/eyekart-theme.js',
  '/assets/js/eyekart-accessibility.js',
  '/assets/js/eyekart-site-content.js',
  '/assets/js/eyekart-actions.js',
  '/assets/js/eyekart-dom-map.js',
  '/assets/js/eyekart-api-adapter.js',
  '/assets/js/account-engine.js',
  '/assets/js/booking-engine.js',
  '/assets/js/lens-configurator-engine.js',
  '/assets/js/mpesa-service.js',
  '/assets/js/server-product-reviews.js',
  '/assets/js/vto-engine.js',
  '/assets/js/eyekart-vto-fit.js',
  '/assets/js/eyekart-vto-renderer.js',
  '/assets/js/eyekart-vto-worker-client.js',
  '/assets/js/eyekart-vto-worker.js',
  '/assets/css/eyekart-vto.css',
  '/assets/js/three-studio.js',
  '/assets/js/product-detail.js',
  '/assets/js/eyekart-collection-tryon.js',
  '/assets/js/eyekart-clinic-map.js',
  '/assets/js/eyekart-feature-shelf.js',
  '/assets/js/eyekart-hero-carousel.js',
  '/assets/js/eyekart-lenskart-sections.js',
  '/assets/js/eyekart-motion-3d.js',
  '/assets/js/eyekart-photo-hero.js',
  '/assets/js/eyekart-section-3d.js',
  '/assets/js/eyekart-three-shared.js',
  '/assets/js/eyekart-envmap.js',
  '/assets/js/spexlens-aurora/aurora-controller.js',
  '/assets/js/spexlens-aurora/aurora-ui.js',
  // Aurora posters (never MP4s), brand images, manifest, icons, favicon.
  '/assets/aurora/web/01-daylight-coast.webp',
  '/assets/aurora/web/02-eyewear-discovery.webp',
  '/assets/aurora/web/03-aurora-coast.webp',
  '/assets/images/spexlens-emblem-black.svg',
  '/assets/images/spexlens-emblem-white.svg',
  '/assets/images/spexlens-wordmark.svg',
  '/assets/images/spexlens-wordmark-white.svg',
  '/assets/images/spexlens-emblem-64.png',
  '/assets/images/spexlens-emblem-192.png',
  '/assets/images/spexlens-emblem-512.png',
  '/assets/images/spexlens-og-share.png',
  '/assets/images/eyekart-logo.svg',
  '/assets/images/spexlens-black.svg',
  '/assets/images/spexlens-white.svg',
  '/assets/img/hero-model.jpg',
  '/assets/manifest.webmanifest',
  '/assets/icons/apple-touch-icon.png',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-512.png',
  '/favicon.ico'
];
// 3D models + viewer libraries the homepage requests on load (QA3): the
// shelf/section engines preload all 13 SKU models + three.js/GLTFLoader.
// 15 entries (~1.9 MB). NOT included: OrbitControls.js + cinematic-3d.js —
// those load only when the user presses "Start 360° viewer" (F04), so the
// product page renders offline without them; the viewer itself needs the
// network offline — recorded as a follow-up in TASKS.md (QA3 row).
const PRECACHE_MODELS = [
  '/assets/vendor/three.min.js',
  '/assets/vendor/GLTFLoader.js',
  '/assets/models/ek001.glb',
  '/assets/models/ek007.glb',
  '/assets/models/ek102.glb',
  '/assets/models/ek204.glb',
  '/assets/models/ek308.glb',
  '/assets/models/ek420.glb',
  '/assets/models/ek505.glb',
  '/assets/models/ek522.glb',
  '/assets/models/ek612.glb',
  '/assets/models/ek714.glb',
  '/assets/models/ek804.glb',
  '/assets/models/ek902.glb',
  '/assets/models/ek915.glb'
];
// Model, bundle and WASM are cached through the ordinary asset fetch path
// after a try-on gesture. Installing the worker does not download face inference.
// Public pages precached so the core journey works offline.
const PRECACHE_PAGES = [
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_optical_catalog_faceted_filters/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_3d_product_detail_studio/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_live_camera_virtual_try_on_vto_studio/code.html'
];

function isProtected(pathname) {
  try { pathname = decodeURIComponent(pathname); } catch (_) { return true; }
  if (/^\/(?:api|admin|health|ready)(?:\/|$)/.test(pathname) ||
      /^\/(?:Stitch\/)?assets\/admin(?:\/|$)/.test(pathname)) return true;
  return PROTECTED_SEGMENTS.some(function (seg) { return pathname.indexOf(seg) !== -1; });
}

function isCacheable(response) {
  const policy = response?.headers?.get?.('cache-control') || '';
  return Boolean(response?.ok) && !/\b(?:no-store|private)\b/i.test(policy);
}

function isPublicPage(pathname) {
  return PUBLIC_PAGE_PATHS.indexOf(pathname) !== -1;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    Promise.all([
      // Core + 3D models are strict: a failed fetch fails install and the
      // previous worker (v1) keeps serving — never half-activate.
      caches.open(STATIC_CACHE).then(function (cache) {
        return Promise.all([
          cache.addAll(PRECACHE_STATIC),
          cache.addAll(PRECACHE_MODELS)
        ]);
      }),
      caches.open(PAGES_CACHE).then(function (cache) { return cache.addAll(PRECACHE_PAGES); })
    ]).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf('eyekart-') === 0 && ALL_CACHES.indexOf(key) === -1) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'PURGE') {
    event.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf('eyekart-') === 0; }).map(function (k) { return caches.delete(k); }));
      })
    );
  }
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // third-party: leave alone
  if (url.pathname.indexOf('/api/') === 0) return; // API: network only, never cached
  if (isProtected(url.pathname)) return; // protected page: network only

  if (req.mode === 'navigate') {
    // Page navigation: network first, then the cached page, then homepage.
    event.respondWith(
      fetch(req).then(function (res) {
        if (isCacheable(res) && isPublicPage(url.pathname)) {
          const copy = res.clone();
          caches.open(PAGES_CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (cached) {
          if (cached) return cached;
          return caches.match(HOMEPAGE);
        });
      })
    );
    return;
  }

  // Subresource (CSS/JS/image/font/manifest): cache-first, then network.
  // Only /assets/ and the public pages are cached here; everything else
  // falls through to the network untouched.
  if (url.pathname.indexOf('/assets/') !== 0) return;
  // Keep JavaScript current online while retaining the audited offline shell.
  if (url.pathname.endsWith('.js')) {
    event.respondWith(fetch(req, { cache: 'no-cache' }).then(async function (res) {
      if (res.ok) {
        try {
          const cache = await caches.open(STATIC_CACHE);
          if (isCacheable(res)) await cache.put(req, res.clone());
          else await cache.delete(req);
        } catch (_) { /* Cache failure must not invalidate a network response. */ }
      }
      return res;
    }).catch(async () => (await caches.match(req)) || Response.error()));
    return;
  }
  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (isCacheable(res)) {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      });
    })
  );
});
