/* EyeKart service worker (F07a) — PWA foundations.
 *
 * Caches ONLY public assets and catalog snapshots. It NEVER caches:
 *  - /api/* requests (server state, auth, payments)
 *  - protected pages: account, checkout, order confirmation, courier
 *    dispatch, clinical report, insurance, claim letter, tax invoice
 *    (these carry user/clinical/transaction state and are robots=noindex)
 * Caches are versioned; old versions are deleted on activate.
 * Offline: page navigations fall back to the cached homepage (read-only
 * browsing). Checkout stays online-only — the checkout flow itself
 * refuses to start while offline (see mpesa-service.js).
 * Logout: post { type: 'PURGE' } to this worker to delete all EyeKart
 * caches (wired in eyekart-theme.js as window.EyeKartPWA.purgeCaches()).
 */
const VERSION = 'v6';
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

// Static assets + catalog snapshot precached on install (public only).
const PRECACHE_STATIC = [
  '/assets/css/eyekart-tailwind.css',
  '/assets/fonts/material-symbols/outlined.woff2',
  '/assets/css/eyekart-dark.css',
  '/assets/css/eyekart-design-system.css',
  '/assets/js/catalog-data.js',
  '/assets/js/eyekart-store.js',
  '/assets/js/eyekart-router.js',
  '/assets/js/eyekart-runtime.js',
  '/assets/js/eyekart-theme.js',
  '/assets/js/eyekart-accessibility.js',
  '/assets/js/eyekart-actions.js',
  '/assets/images/eyekart-logo.svg',
  '/assets/img/hero-model.jpg',
  '/assets/manifest.webmanifest',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-512.png'
];
// Public pages precached so the core journey works offline.
const PRECACHE_PAGES = [
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_optical_catalog_faceted_filters/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_3d_product_detail_studio/code.html',
  '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_live_camera_virtual_try_on_vto_studio/code.html'
];

function isProtected(pathname) {
  if (/^\/admin(?:\/|$)/.test(pathname) || pathname.startsWith('/assets/admin/')) return true;
  return PROTECTED_SEGMENTS.some(function (seg) { return pathname.indexOf(seg) !== -1; });
}

function isPublicPage(pathname) {
  return PUBLIC_PAGE_PATHS.indexOf(pathname) !== -1;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    Promise.all([
      caches.open(STATIC_CACHE).then(function (cache) { return cache.addAll(PRECACHE_STATIC); }),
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
        if (res && res.ok && isPublicPage(url.pathname)) {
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
  if (url.pathname.endsWith('.js')) {
    event.respondWith(fetch(req).then(async response => {
      if (response.ok) {
        const cache = await caches.open(STATIC_CACHE);
        await cache.put(req, response.clone());
      }
      return response;
    }).catch(async () => (await caches.match(req)) || Response.error()));
    return;
  }
  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      });
    })
  );
});
