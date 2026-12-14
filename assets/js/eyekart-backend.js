/**
 * EyeKart backend consumers (QA6).
 *
 * Loaded dynamically by the API adapter (see the tail of
 * assets/js/eyekart-api-adapter.js), after the adapter itself — the
 * store already loads the adapter the same way, so this chain runs on
 * every page with no static script tag (the QA3 offline precache list
 * is untouched; the SW runtime-caches this file under /assets/ after
 * the first online fetch).
 *
 * Online-only: every consumer degrades to an honest "backend
 * unavailable" state and the local-only flows stay untouched. No
 * backend call is ever made while offline — the adapter calls the
 * QA1/QA2 guards first (see eyekart-api-adapter.js _guarded()).
 *
 * Consumers:
 *   (1) global mode indicator (GET /api/ready + X-EyeKart-Mode),
 *   (2) site content (GET /api/site-content, text nodes only),
 *   (3) product reviews (GET/POST /api/products/:sku/reviews),
 *   (4) backend checkout (quote -> order -> Simulate payment).
 *       B6: the backend chain is login-gated (requireAuth), so the
 *       panel asks a signed-out shopper to sign in through the real
 *       backend auth (POST /api/auth/login, register via
 *       /api/auth/register) before any backend call is fired.
 *   (5) QA7 authoritative backend catalog (GET /api/products +
 *   GET /api/products/:sku): when the backend is reachable the
 *   catalog cards and the product page take prices, stock and
 *   variants from the backend; when it is unreachable they keep the
 *   local catalog-data.js values untouched (the fallback is the
 *   DEFAULT — no backend is deployed yet). The source in use is
 *   shown by the QA6 mode indicator (demo/live = backend,
 *   "Backend unavailable" = local); no second indicator is
 *   invented. The page also carries data-ek-catalog-source /
 *   data-ek-product-source on <body> ("backend" | "local" |
 *   "backend-404") so tests can assert which source rendered.
 *   Prices are NEVER changed by this module: it only writes the
 *   backend's own price into the price surfaces that already show
 *   the catalog price. The product page's hero price is the catalog
 *   price (QA B2 resolved the old 14,800 vs 18,500 conflict in
 *   favour of the catalog) and is owned by product-detail.js
 *   syncPriceTruth(); only the sticky-bar price is updated from
 *   the backend here, so there is a single writer per surface.
 *
 * All CMS/review text is rendered with textContent (text nodes only,
 * CONTRACTS.md). No M-PESA PIN entry exists anywhere in this module:
 * the demo simulator succeeds only via the backend endpoint.
 */
(function (global) {
  'use strict';
  if (global.EyeKartBackend) return; // already loaded (defensive re-inject)

  var SITE_KEYS = ['storefront-notice', 'appointment-note', 'footer-note'];
  var state = {
    initStarted: false,
    ready: false,
    mode: null, // 'demo' | 'live' | null (unreachable)
    sku: null,
    quote: null,
    order: null,
    idempotencyKey: null,
    lastReceipt: null,
    // B6 sign-in gate: the backend checkout chain is login-gated
    // (requireAuth on /api/checkout/quote, /api/orders and
    // /api/payments/demo/*), so the panel must know the real login
    // state (GET /api/me via the adapter) before it enables anything.
    // This is the backend session — NEVER the account page's
    // localStorage 'eyekart-demo-session' flag, which is a local demo
    // toggle and proves nothing about the backend.
    signedIn: false,
    user: null,
    signinMode: 'login', // 'login' | 'register' (the panel form's mode)
    // QA7 — which catalog source rendered on this page:
    // 'backend' (GET /api/products* answered), 'local'
    // (catalog-data.js fallback — the default), or 'backend-404'
    // (the backend answered 404 for the requested SKU).
    catalogSource: null,
    productSource: null,
    product: null, // backend product object for the current SKU
    productVariants: {} // variant name -> { priceDelta, colorHex, skuSuffix }
  };

  function adapter() { return global.EyeKartApiAdapter || null; }
  function doc() { return global.document || null; }
  function $(id) { var d = doc(); return d ? d.getElementById(id) : null; }
  function setText(el, s) { if (el) el.textContent = s == null ? '' : String(s); }
  function showEl(el, on) { if (el) el.hidden = !on; }
  function formatKSh(n) {
    var v = Number(n);
    if (!Number.isFinite(v)) return 'KSh 0';
    return 'KSh ' + v.toLocaleString('en-KE');
  }
  function formatTime(ms) {
    try { return new Date(ms).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    catch (e) { return ''; }
  }
  function currentSku() {
    try {
      var q = new URLSearchParams(global.location.search).get('sku');
      if (q) return q.toUpperCase();
    } catch (e) { /* fall through to the default below */ }
    return 'EK-902';
  }
  function cartItems() {
    var store = global.EyeKartStore;
    var items = (store && store.state && store.state.cart && store.state.cart.items) || [];
    return items.map(function (it) {
      return { sku: it.sku, variant: it.variant || 'Standard', qty: it.qty || 1, lensConfig: it.lensConfig || null };
    }).filter(function (it) { return !!it.sku; });
  }

  // ---- (1) Global mode indicator ----
  // Fixed bottom-left pill (same dark palette as the contract handoff:
  // #05070d / #0b1220 / #8fa3ff). Fixed positioning means it never
  // shifts page layout (no CLS cost). It is rendered before any demo
  // checkout or clinical action because this module boots on page
  // load, on every page. When the backend cannot be reached it says
  // so plainly instead of guessing a mode.
  function ensureModeIndicator() {
    var d = doc();
    if (!d || !d.body) return null;
    var el = $('ek-mode-indicator');
    if (el) return el;
    el = d.createElement('div');
    el.id = 'ek-mode-indicator';
    el.className = 'ek-mode-indicator';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    setText(el, 'Checking backend…');
    d.body.appendChild(el);
    return el;
  }
  function renderModeIndicator() {
    var el = ensureModeIndicator();
    if (!el) return;
    el.classList.remove('ek-mode-demo', 'ek-mode-live', 'ek-mode-unavailable');
    if (!state.ready) {
      el.classList.add('ek-mode-unavailable');
      setText(el, 'Backend unavailable — on-device demo only.');
    } else if (state.mode === 'live') {
      el.classList.add('ek-mode-live');
      setText(el, 'Live mode');
    } else {
      el.classList.add('ek-mode-demo');
      setText(el, 'Demo mode — demo checkout, no real payment.');
    }
  }

  // ---- (2) Site content ----
  // The footer-note slot is created by this module (appended to the
  // first <footer> on the page) so no page needs a footer edit; the
  // storefront-notice and appointment-note slots are static markup on
  // the homepage and booking page. An omitted key is unpublished: its
  // slot stays empty and hidden — nothing is rendered for it.
  function ensureFooterSlot() {
    var d = doc();
    if (!d) return;
    if (d.querySelector('[data-ek-site-content="footer-note"]')) return;
    var footer = d.querySelector('footer');
    if (!footer) return;
    var p = d.createElement('p');
    p.setAttribute('data-ek-site-content', 'footer-note');
    p.className = 'ek-site-note';
    p.hidden = true;
    footer.appendChild(p);
  }
  function renderSiteContent(map) {
    var d = doc();
    if (!d) return;
    map = map || {};
    SITE_KEYS.forEach(function (key) {
      var els = d.querySelectorAll('[data-ek-site-content="' + key + '"]');
      Array.prototype.forEach.call(els, function (el) {
        if (Object.prototype.hasOwnProperty.call(map, key) && map[key]) {
          setText(el, map[key]);
          showEl(el, true);
        } else {
          setText(el, '');
          showEl(el, false);
        }
      });
    });
  }

  // ---- (3) Product reviews ----
  function renderReviews(mode, reviews) {
    var d = doc();
    if (!d) return;
    var modeEl = $('ek-reviews-mode');
    if (modeEl) setText(modeEl, mode === 'live' ? 'Live reviews' : 'Demo reviews — demonstration feedback, replaced with real buyer reviews after handover.');
    var list = $('ek-reviews-list');
    if (!list) return;
    while (list.firstChild) list.removeChild(list.firstChild);
    if (!reviews || reviews.length === 0) {
      var empty = d.createElement('li');
      setText(empty, 'No verified buyer reviews yet for this frame.');
      list.appendChild(empty);
      return;
    }
    reviews.forEach(function (r) {
      var li = d.createElement('li');
      li.className = 'ek-review-item';
      var stars = d.createElement('span');
      setText(stars, '★'.repeat(Math.max(1, Math.min(5, Number(r.stars) || 0))) + '☆'.repeat(5 - Math.max(1, Math.min(5, Number(r.stars) || 0))));
      var body = d.createElement('p');
      setText(body, r.body || '');
      li.appendChild(stars);
      li.appendChild(body);
      list.appendChild(li);
    });
  }
  function reviewStatus(msg) { setText($('ek-review-status'), msg); }
  async function loadReviews() {
    var a = adapter();
    if (!a) return;
    try {
      var res = await a.getProductReviews(state.sku);
      if (res.ok && res.data) {
        renderReviews(res.data.mode || res.mode || null, res.data.reviews || []);
      } else {
        reviewStatus('Reviews are unavailable right now — the backend did not respond.');
      }
    } catch (e) {
      reviewStatus('Reviews are unavailable right now — the backend did not respond.');
    }
  }
  async function submitReview(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var a = adapter();
    if (!a) { reviewStatus('Reviews are unavailable right now — the backend did not respond.'); return; }
    var starsEl = $('ek-review-stars');
    var bodyEl = $('ek-review-body');
    var btn = $('ek-review-submit');
    var stars = starsEl ? Number(starsEl.value) : 0;
    var body = bodyEl ? bodyEl.value : '';
    if (!body || !body.trim()) { reviewStatus('Write a few words about the frame first.'); return; }
    if (btn) btn.disabled = true;
    reviewStatus('Sending your review…');
    try {
      var res = await a.submitProductReview(state.sku, stars, body);
      if (res.ok && res.data && res.data.review) {
        // New feedback is pending moderation (CONTRACTS.md) — show it
        // as such, never as published.
        var pending = res.data.review.status === 'PENDING';
        reviewStatus(pending
          ? 'Thank you — your review was received and is pending moderation. It will appear here once approved.'
          : 'Thank you — your review was received.');
        if (bodyEl) bodyEl.value = '';
        loadReviews();
      } else if (res.status === 403) {
        reviewStatus('Only verified buyers can review this frame — it needs a completed paid order first.');
      } else if (res.status === 401) {
        reviewStatus('Sign in to leave a review.');
      } else {
        reviewStatus('Your review could not be sent — the backend did not respond. Nothing was saved.');
      }
    } catch (e) {
      reviewStatus('Your review could not be sent — the backend did not respond. Nothing was saved.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }
  function bindReviewForm() {
    var form = $('ek-review-form');
    if (!form || form.__ekBackendBound) return;
    form.__ekBackendBound = true;
    form.addEventListener('submit', submitReview);
  }

  // ---- (5) QA7 authoritative backend catalog ----
  // The catalog page's cards are static HTML (F03) with the price in
  // `.font-data-metric.text-data-metric.font-bold`, the stock line
  // injected by the runtime as `[data-ek-stock]` (F03 wording), and
  // the colour dots as `span[data-ek-variant]`. The product page's
  // catalog-price surfaces are `#ek-sticky-price` (already the
  // catalog price), `#ek-availability` (stock line) and the
  // `.color-btn` colourway buttons. The backend refresh updates
  // exactly those surfaces from the backend response — nothing else.
  // The local F03 filters/search stay the search UX: this refresh
  // always fetches the FULL list (limit 100, no search/category) so
  // every card gets authoritative data; the adapter's search /
  // category / offset params are exercised by the adapter + mock
  // suites, not by this refresh.
  function catalogCards() {
    var d = doc();
    if (!d) return [];
    var grid = d.getElementById('catalogGrid');
    var root = grid || d;
    return Array.prototype.slice.call(root.querySelectorAll('[data-sku]'));
  }
  function setCatalogSource(src) {
    state.catalogSource = src;
    var d = doc();
    if (d && d.body) d.body.setAttribute('data-ek-catalog-source', src);
  }
  function setProductSource(src) {
    state.productSource = src;
    var d = doc();
    if (d && d.body) d.body.setAttribute('data-ek-product-source', src);
  }
  // F03 stock-line wording, shared by the catalog + product updates
  // so the backend render reads exactly like the local one.
  function stockText(stock) {
    if (stock <= 0) return 'Out of stock';
    if (stock <= 5) return 'Only ' + stock + ' left';
    return 'In stock · ' + stock + ' available';
  }
  function applyCardStock(card, stock) {
    var line = card.querySelector('[data-ek-stock]');
    if (!line) {
      // The runtime injects this line at DOMContentLoaded; if it has
      // not run yet (or the page was rendered without it), create the
      // same element in the same place instead of skipping the update.
      var dims = card.querySelector('div.mt-2.font-data-metric');
      if (!dims || !dims.parentNode || !doc()) return;
      line = doc().createElement('div');
      line.className = 'font-label-sm text-label-sm mt-1';
      dims.parentNode.insertBefore(line, dims.nextSibling);
    }
    line.setAttribute('data-ek-stock', String(stock));
    line.textContent = stockText(stock);
    line.classList.remove('text-alert-clinical', 'text-mpesa-green');
    line.classList.add(stock <= 5 ? 'text-alert-clinical' : 'text-mpesa-green');
  }
  function applyCardFromBackend(card, p) {
    // Price: the card's price span only (the "EK-902 • KIBERA" span
    // is .font-data-metric.text-xs and does not match this selector).
    var priceEl = card.querySelector('.font-data-metric.text-data-metric.font-bold');
    if (priceEl) setText(priceEl, formatKSh(p.price));
    if (typeof p.stock === 'number') applyCardStock(card, p.stock);
    // Swatches: match backend variants to the static dots by name;
    // a dot with no backend variant is left alone, never removed.
    var dots = card.querySelectorAll('span[data-ek-variant]');
    (p.variants || []).forEach(function (v) {
      for (var i = 0; i < dots.length; i++) {
        if (dots[i].getAttribute('data-ek-variant') === v.name) {
          dots[i].setAttribute('title', v.name);
          if (v.colorHex) dots[i].style.background = v.colorHex;
        }
      }
    });
  }
  function applyCatalogFromBackend(products) {
    var bySku = {};
    (products || []).forEach(function (p) { if (p && p.sku) bySku[String(p.sku).toUpperCase()] = p; });
    catalogCards().forEach(function (card) {
      var p = bySku[String(card.getAttribute('data-sku') || '').toUpperCase()];
      if (p) applyCardFromBackend(card, p);
    });
  }
  async function loadCatalogFromBackend() {
    if (catalogCards().length === 0) return; // not the catalog page
    var a = adapter();
    if (!a || !state.ready) { setCatalogSource('local'); return; }
    try {
      var res = await a.getProducts({ limit: 100 });
      if (res && res.ok && res.data && Array.isArray(res.data.data)) {
        applyCatalogFromBackend(res.data.data);
        setCatalogSource('backend');
      } else {
        setCatalogSource('local');
      }
    } catch (e) {
      setCatalogSource('local');
    }
  }
  function applyProductFromBackend(p) {
    if (p && typeof p.brand === 'string' && global.SpexlensBusinessAuthority && global.SpexlensBusinessAuthority.normalizePublicBrand) {
      p = Object.assign({}, p, { brand: global.SpexlensBusinessAuthority.normalizePublicBrand(p.brand) });
    }
    state.product = p;
    state.productVariants = {};
    (p.variants || []).forEach(function (v) {
      if (v && v.name) state.productVariants[v.name] = {
        priceDelta: typeof v.priceDelta === 'number' ? v.priceDelta : 0,
        colorHex: v.colorHex || null,
        skuSuffix: v.skuSuffix || null
      };
    });
    // Stock line — same wording as product-detail.js bindAvailability.
    var av = $('ek-availability');
    if (av && typeof p.stock === 'number') {
      if (p.stock <= 0) setText(av, 'Currently out of stock — ask at any Spexlens clinic about ordering.');
      else if (p.stock <= 5) setText(av, 'In stock — only ' + p.stock + ' left.');
      else setText(av, 'In stock — ' + p.stock + ' available.');
      av.setAttribute('data-ek-stock', String(p.stock));
    }
    // Sticky-bar price — the catalog-price surface. The hero price
    // span (.font-display-lg) is deliberately NOT touched here: it
    // is owned by product-detail.js syncPriceTruth() (QA B2 — the
    // catalog price, no conflict left to resolve).
    var sp = $('ek-sticky-price');
    if (sp) setText(sp, formatKSh(p.price));
    // Colourways: re-point the static buttons at the backend variants
    // (same fields product-detail.js applySku rebuilds for non-EK-902
    // SKUs: onclick name, data-color, aria-label, dot colour).
    var btns = doc() ? Array.prototype.slice.call(doc().querySelectorAll('.color-btn')) : [];
    (p.variants || []).forEach(function (v, i) {
      var btn = btns[i];
      if (!btn || !v.name) return;
      btn.setAttribute('onclick', "setColorway('" + v.name.replace(/'/g, "\\'") + "', this)");
      btn.setAttribute('data-color', v.name);
      btn.setAttribute('aria-label', 'Colourway ' + v.name);
      var dot = btn.querySelector('span');
      if (dot && v.colorHex) dot.style.background = v.colorHex;
    });
    bindVariantPrice();
  }
  // Variant price deltas (GAL-1, QA7a): when the shopper picks a
  // colourway whose backend variant carries a priceDelta, EVERY
  // price-bearing surface shows base + delta — sticky bar, lens CTA,
  // buy button and M-PESA button — and picking a zero-delta variant
  // restores the base price on all of them. (In the mock every delta
  // is 0 — catalog-data.js prices every variant at the base price —
  // so this never moves a price in mock flows; it is exercised with a
  // stubbed adapter response in the jsdom suite.) A surface is
  // re-priced only if it already shows this frame's base price or was
  // synced by an earlier pick. Since QA B2 the EK-902 labels show the
  // catalog price, so the guard lets a variant pick move them like
  // any other surface (the old frozen 14,800 / 11,500 labels are gone).
  function bindVariantPrice() {
    var d = doc();
    if (!d || d.__ekQa7VariantBound) return;
    d.__ekQa7VariantBound = true;
    var btns = Array.prototype.slice.call(d.querySelectorAll('.color-btn'));
    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.getAttribute('data-color');
        var v = name && state.productVariants[name];
        if (!v || !state.product) return;
        var price = formatKSh(Number(state.product.price) + (v.priceDelta || 0));
        var base = formatKSh(state.product.price);
        function setPrice(el, text) {
          if (!el) return;
          var cur = el.textContent || '';
          if (el.getAttribute('data-ek-price-synced') === '1' || cur.indexOf(base) !== -1) {
            setText(el, text);
            el.setAttribute('data-ek-price-synced', '1');
          }
        }
        setPrice($('ek-sticky-price'), price);
        setPrice(d.querySelector('main a[data-path="lens-customizer"] .font-label-md'), price + ' →');
        setPrice(d.querySelector('button[onclick="buyFrameOnly()"] .font-bold'), price);
        setPrice(d.querySelector('button[data-ek-action="pay-pending"] span:last-child'),
          'Express M-PESA Checkout (' + price + ')');
      });
    });
  }
  function showProductNotFound(sku) {
    var d = doc();
    if (!d) return;
    if (!$('ek-product-not-found') && d.querySelector('main')) {
      var banner = d.createElement('div');
      banner.id = 'ek-product-not-found';
      banner.setAttribute('role', 'alert');
      // Tailwind utilities already used on this page (no new
      // design-system rule — the F01 enumeration stays unchanged).
      banner.className = 'mx-4 mt-4 p-4 bg-surface-cream/50 rounded-xl border border-outline-variant/30 font-body-sm text-body-sm text-on-surface';
      setText(banner, 'This frame (' + sku + ') is not in the current catalog — it may have been archived. ' +
        'Ask at any Spexlens clinic about ordering it.');
      var main = d.querySelector('main');
      main.insertBefore(banner, main.firstChild);
    }
    var av = $('ek-availability');
    if (av) setText(av, 'Not available — this frame is not in the current catalog.');
  }
  async function loadProductFromBackend() {
    if (!$('ek-availability') || $('product-studio-details')) return; // handled by product-detail.js when studio container is present
    var a = adapter();
    if (!a || !state.ready) { setProductSource('local'); return; }
    try {
      var res = await a.getProductBySku(state.sku);
      if (res && res.ok && res.data && res.data.data) {
        applyProductFromBackend(res.data.data);
        setProductSource('backend');
      } else if (res && res.status === 404) {
        // The backend answered: this SKU is archived / unknown. An
        // honest not-found state — not a crash, and NOT a silent
        // fallback to the EK-902 static page.
        showProductNotFound(state.sku);
        setProductSource('backend-404');
      } else {
        setProductSource('local');
      }
    } catch (e) {
      setProductSource('local');
    }
  }

  // ---- (4) Backend checkout ----
  // cart -> POST /api/checkout/quote (optional promotionCode) ->
  // POST /api/orders (Idempotency-Key) -> POST
  // /api/payments/demo/initiate + /confirm ("Simulate payment").
  // The local-only path ("Save pending order") stays untouched as the
  // fallback when the backend is unreachable — and this panel says so.
  function checkoutStatus(msg) { setText($('ek-backend-checkout-status'), msg); }
  function setDisabled(id, disabled) { var el = $(id); if (el) el.disabled = !!disabled; }
  function quoteLine(d, label, value) {
    var row = d.createElement('div');
    var k = d.createElement('span');
    setText(k, label);
    var v = d.createElement('strong');
    setText(v, value);
    row.appendChild(k);
    row.appendChild(v);
    return row;
  }
  function renderQuote(quote) {
    var d = doc();
    var box = $('ek-quote-summary');
    if (!d || !box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!quote) {
      var none = d.createElement('p');
      setText(none, 'No backend quote yet — add a frame to your bag, then get a quote.');
      box.appendChild(none);
      return;
    }
    box.appendChild(quoteLine(d, 'Subtotal (after discount): ', formatKSh(quote.subtotal)));
    if (quote.discountAmount) box.appendChild(quoteLine(d, 'Discount: ', '−' + formatKSh(quote.discountAmount)));
    box.appendChild(quoteLine(d, (quote.deliveryLabel || 'Delivery') + ': ', formatKSh(quote.deliveryFee)));
    box.appendChild(quoteLine(d, 'VAT (included, 16%): ', formatKSh(quote.vat)));
    box.appendChild(quoteLine(d, 'Total: ', formatKSh(quote.total) + ' ' + (quote.currency || 'KES')));
    box.appendChild(quoteLine(d, 'Quote expires: ', formatTime(quote.expiresAt)));
  }
  function checkoutAvailable() {
    // The demo simulator only exists in demo mode (CONTRACTS.md:
    // initiate/confirm are 403 outside it), so the backend panel
    // runs only when the backend is reachable in demo mode.
    return state.ready && state.mode === 'demo';
  }
  // B6 — read the REAL login state (GET /api/me via the adapter; the
  // session travels in the HttpOnly eyekart_session cookie). Returns
  // true when a backend session exists. Called at boot before the
  // buttons are enabled, and again after a panel sign-in, so the gate
  // never trusts a stale value.
  async function checkSignIn() {
    var a = adapter();
    if (!a) { state.signedIn = false; state.user = null; return false; }
    try {
      var user = await a.getCurrentUser();
      state.signedIn = !!user;
      state.user = user || null;
    } catch (e) {
      state.signedIn = false;
      state.user = null;
    }
    return state.signedIn;
  }
  // B6 — the gate itself. A signed-out shopper must never fire a
  // backend call from this panel: the buttons are disabled AND every
  // entry point (quote / order / simulate) re-checks, so a
  // programmatic call is stopped the same way a tap is.
  function requireSignedIn() {
    if (state.signedIn) return true;
    checkoutStatus('Sign in to check out — online checkout needs your Spexlens account.');
    showEl($('ek-backend-signin'), true);
    return false;
  }
  // B6 — the session can expire (or the cookie be cleared) between
  // the gate check and the call: a 401 means "signed out again", so
  // close the gate and say so instead of showing a generic failure.
  function authExpired(res) {
    if (!res || res.status !== 401) return false;
    state.signedIn = false;
    state.user = null;
    state.quote = null;
    state.order = null;
    updateCheckoutAvailability();
    checkoutStatus('Your sign-in expired — sign in again to check out.');
    return true;
  }
  function signinError(msg) {
    var el = $('ek-signin-error');
    if (!el) return;
    setText(el, msg || '');
    showEl(el, !!msg);
  }
  function setSigninMode(mode) {
    state.signinMode = mode === 'register' ? 'register' : 'login';
    showEl($('ek-signin-name-row'), state.signinMode === 'register');
    var submit = $('ek-signin-submit');
    if (submit) setText(submit, state.signinMode === 'register' ? 'Create account & sign in' : 'Sign in');
    var toggle = $('ek-signin-mode');
    if (toggle) setText(toggle, state.signinMode === 'register' ? 'Back to sign in' : 'Create an account');
    var pw = $('ek-signin-password');
    if (pw) pw.setAttribute('autocomplete', state.signinMode === 'register' ? 'new-password' : 'current-password');
    signinError('');
  }
  // B6 — the panel sign-in form. Goes through the REAL backend auth
  // (POST /api/auth/login, or POST /api/auth/register in register
  // mode) via the adapter — the session is the HttpOnly cookie the
  // server sets, nothing is stored client-side, and the bag (local
  // store / localStorage) is never touched, so it survives sign-in.
  async function submitSignin(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var a = adapter();
    if (!a) { signinError('Backend unavailable — sign-in needs a connection.'); return; }
    var emailEl = $('ek-signin-email');
    var pwEl = $('ek-signin-password');
    var nameEl = $('ek-signin-name');
    var email = emailEl ? emailEl.value.trim() : '';
    var password = pwEl ? pwEl.value : '';
    if (!email || !password) { signinError('Enter your email and password.'); return; }
    var btn = $('ek-signin-submit');
    if (btn) btn.disabled = true;
    signinError('');
    try {
      var res;
      if (state.signinMode === 'register') {
        var name = nameEl ? nameEl.value.trim() : '';
        if (name.length < 2) { signinError('Enter your full name (at least 2 characters).'); return; }
        res = await a.register(email, password, name, null);
      } else {
        res = await a.login(email, password);
      }
      if (res.ok && res.data && res.data.user) {
        state.signedIn = true;
        state.user = res.data.user;
        if (pwEl) pwEl.value = '';
        showEl($('ek-backend-signin'), false);
        updateCheckoutAvailability();
        checkoutStatus('Signed in as ' + (res.data.user.email || email) + ' — get a quote to start.');
        return;
      }
      var code = res.data && res.data.code;
      if (res.status === 401) signinError('Invalid email or password — check them and try again.');
      else if (code === 'EMAIL_ALREADY_EXISTS') signinError('An account with this email already exists — use Sign in instead.');
      else if (code === 'PHONE_ALREADY_EXISTS') signinError('An account with this phone number already exists — use Sign in instead.');
      else if (code === 'WEAK_PASSWORD') signinError('Password must be at least 8 characters.');
      else if (code === 'INVALID_EMAIL') signinError('Enter a valid email address.');
      else if (code === 'INVALID_NAME') signinError('Enter your full name (at least 2 characters).');
      else if (res.error === 'OFFLINE' || res.error === 'BACKEND_UNAVAILABLE') signinError('Backend unavailable — sign-in needs a connection. Nothing was changed.');
      else signinError((res.data && res.data.error) || 'Sign-in did not work — try again.');
    } catch (e) {
      signinError('Sign-in did not work — try again.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }
  function bindSignin() {
    var form = $('ek-signin-form');
    if (!form || form.__ekBackendBound) return;
    form.__ekBackendBound = true;
    form.addEventListener('submit', submitSignin);
    var toggle = $('ek-signin-mode');
    if (toggle) toggle.addEventListener('click', function () { setSigninMode(state.signinMode === 'register' ? 'login' : 'register'); });
  }
  function updateCheckoutAvailability() {
    if (!$('ek-backend-checkout')) return;
    if (!state.ready) {
      checkoutStatus('Backend unavailable — this panel cannot place a backend order. Use “Save pending order” below: it saves your order on this device only (demo), not with the clinic.');
      setDisabled('ek-get-quote', true);
      setDisabled('ek-place-order', true);
      setDisabled('ek-simulate-payment', true);
      return;
    }
    if (state.mode !== 'demo') {
      checkoutStatus('Live mode — demo payment simulation is disabled in live mode. Use “Save pending order” below, or pay at the clinic.');
      setDisabled('ek-get-quote', true);
      setDisabled('ek-place-order', true);
      setDisabled('ek-simulate-payment', true);
      return;
    }
    if (!state.signedIn) {
      checkoutStatus('Sign in to check out — online checkout needs your Spexlens account.');
      setDisabled('ek-get-quote', true);
      setDisabled('ek-place-order', true);
      setDisabled('ek-simulate-payment', true);
      showEl($('ek-backend-signin'), true);
      return;
    }
    showEl($('ek-backend-signin'), false);
    checkoutStatus('Backend connected (demo). Get a quote to start — the quote is priced by the backend, not by this page.');
    setDisabled('ek-get-quote', false);
    setDisabled('ek-place-order', !state.quote);
    setDisabled('ek-simulate-payment', !state.order);
  }
  async function refreshQuote() {
    var a = adapter();
    if (!a) { checkoutStatus('Backend unavailable — the quote could not be loaded.'); return null; }
    if (!requireSignedIn()) return null;
    var items = cartItems();
    if (items.length === 0) {
      checkoutStatus('Your bag is empty — add a frame before getting a quote.');
      return null;
    }
    var promoEl = $('ek-promo-code');
    var code = promoEl ? promoEl.value.trim() : '';
    var params = { items: items };
    if (code) params.promotionCode = code;
    checkoutStatus('Getting your backend quote…');
    var res = await a.getCheckoutQuote(params);
    if (authExpired(res)) return null;
    if (res.ok && res.data && res.data.quote) {
      state.quote = res.data.quote;
      renderQuote(state.quote);
      checkoutStatus('Quote ready — check the total, then place your order.');
      setDisabled('ek-place-order', false);
      return state.quote;
    }
    if (res.status === 409 && res.data && res.data.code === 'PROMOTION_UNAVAILABLE' && code) {
      // Honest refresh: the code is not available, so re-quote without it.
      checkoutStatus('That promotion code is not available — getting a fresh quote without a discount…');
      var retry = await a.getCheckoutQuote({ items: items });
      if (retry.ok && retry.data && retry.data.quote) {
        state.quote = retry.data.quote;
        renderQuote(state.quote);
        checkoutStatus('Quote ready without a discount — that code is not available.');
        setDisabled('ek-place-order', false);
        return state.quote;
      }
    }
    if (res.error === 'OFFLINE') {
      checkoutStatus("You're offline — checkout needs a connection. No order was created.");
      return null;
    }
    if (res.status === 400 && res.data && res.data.code === 'INVALID_CHECKOUT_ITEMS') {
      // B1: the backend catalog is empty (or does not list this frame),
      // so no quote can be priced. Honest and specific — retrying
      // cannot fix an unseeded catalog, so say what is actually wrong.
      checkoutStatus('The backend catalog does not list this frame yet, so no quote can be priced — the catalog still needs its demo data. No order was placed.');
      return null;
    }
    checkoutStatus('The backend quote could not be loaded — try again. No order was placed.');
    return null;
  }
  async function placeOrder() {
    var a = adapter();
    if (!a) { checkoutStatus('Backend unavailable — no order was placed.'); return; }
    if (!requireSignedIn()) return;
    if (!state.quote) {
      checkoutStatus('Get a backend quote first — the order is created from the quote.');
      return;
    }
    var addrEl = $('ek-delivery-address');
    var address = addrEl ? addrEl.value.trim() : '';
    if (!address || address.length < 5) {
      checkoutStatus('Enter a delivery address (at least 5 characters) — the backend order needs one.');
      return;
    }
    setDisabled('ek-place-order', true);
    checkoutStatus('Placing your backend order…');
    var res = await a.createOrder({ quoteId: state.quote.id, deliveryAddress: address });
    if (authExpired(res)) return;
    if (res.ok && res.data && res.data.order) {
      state.order = res.data.order;
      state.idempotencyKey = res.idempotencyKey || null;
      checkoutStatus('Order placed with the backend — order ' + (state.order.order_number || state.order.orderNumber || state.order.id) + '. Now simulate the payment.');
      setDisabled('ek-simulate-payment', false);
      return;
    }
    // 409 QUOTE_EXPIRED / QUOTE_UNAVAILABLE / PROMOTION_UNAVAILABLE:
    // refresh the quote and say so honestly, then retry once.
    var isConflict = false;
    try { isConflict = global.EyeKartApiAdapterClass && global.EyeKartApiAdapterClass.isQuoteConflict(res); } catch (e) { isConflict = false; }
    if (isConflict) {
      checkoutStatus('Your quote expired — getting a fresh quote…');
      var fresh = await refreshQuote();
      if (fresh) {
        checkoutStatus('Fresh quote ready — placing your order again…');
        var retry = await a.createOrder({ quoteId: fresh.id, deliveryAddress: address });
        if (retry.ok && retry.data && retry.data.order) {
          state.order = retry.data.order;
          state.idempotencyKey = retry.idempotencyKey || null;
          checkoutStatus('Order placed with the backend — order ' + (state.order.order_number || state.order.orderNumber || state.order.id) + '. Now simulate the payment.');
          setDisabled('ek-simulate-payment', false);
          return;
        }
      }
      checkoutStatus('The fresh quote could not be used — no order was placed. Try again.');
      setDisabled('ek-place-order', false);
      return;
    }
    if (res.error === 'OFFLINE') {
      checkoutStatus("You're offline — checkout needs a connection. No order was created.");
      setDisabled('ek-place-order', false);
      return;
    }
    checkoutStatus('The order could not be placed — the backend did not respond. No order was placed.');
    setDisabled('ek-place-order', false);
  }
  async function simulatePayment() {
    var a = adapter();
    if (!a) { checkoutStatus('Backend unavailable — the payment was not simulated.'); return; }
    if (!requireSignedIn()) return;
    if (!state.order) {
      checkoutStatus('Place a backend order first — the simulation confirms that order.');
      return;
    }
    setDisabled('ek-simulate-payment', true);
    checkoutStatus('Simulating the payment… (demo only — no real prompt is sent to any phone.)');
    var orderId = state.order.id || state.order.orderId;
    var init = await a.initiateDemoPayment({ orderId: orderId });
    if (authExpired(init)) return;
    if (!init.ok || !init.data) {
      checkoutStatus(init.error === 'OFFLINE'
        ? "You're offline — checkout needs a connection. No payment was simulated."
        : 'The demo payment could not be started — the backend did not respond. No payment was taken.');
      setDisabled('ek-simulate-payment', false);
      return;
    }
    var attempt = init.data.attempt || {};
    var attemptId = attempt.id || attempt.attemptId || init.data.checkoutRequestId || null;
    var confirm = await a.confirmDemoPayment({ attemptId: attemptId, checkoutRequestId: init.data.checkoutRequestId || undefined, outcome: 'SUCCESS' });
    if (authExpired(confirm)) return;
    if (confirm.ok && confirm.data) {
      state.lastReceipt = confirm.data.receiptNumber || null;
      var stageLabel = null;
      try { stageLabel = global.EyeKartApiAdapterClass && global.EyeKartApiAdapterClass.fulfillmentStageLabel('PENDING'); } catch (e) { stageLabel = null; }
      var confBox = $('ek-backend-confirmation');
      if (confBox) {
        while (confBox.firstChild) confBox.removeChild(confBox.firstChild);
        var d = doc();
        var h = d.createElement('p');
        setText(h, 'Payment simulated — order confirmed (demo).');
        var r = d.createElement('p');
        setText(r, 'Order ' + (state.order.order_number || state.order.orderNumber || state.order.id) +
          (state.lastReceipt ? ' • Receipt ' + state.lastReceipt : '') +
          ' • No real payment was taken.');
        confBox.appendChild(h);
        confBox.appendChild(r);
        if (stageLabel) {
          var s = d.createElement('p');
          setText(s, stageLabel);
          confBox.appendChild(s);
        }
        showEl(confBox, true);
      }
      checkoutStatus('Payment simulated — order confirmed (demo). No real payment was taken.');
      return;
    }
    checkoutStatus(confirm.error === 'OFFLINE'
      ? "You're offline — checkout needs a connection. No payment was simulated."
      : 'The demo payment could not be confirmed — the backend did not respond. No payment was taken.');
    setDisabled('ek-simulate-payment', false);
  }
  function bindCheckout() {
    var panel = $('ek-backend-checkout');
    if (!panel || panel.__ekBackendBound) return;
    panel.__ekBackendBound = true;
    var getQuoteBtn = $('ek-get-quote');
    if (getQuoteBtn) getQuoteBtn.addEventListener('click', function () { refreshQuote(); });
    var placeBtn = $('ek-place-order');
    if (placeBtn) placeBtn.addEventListener('click', function () { placeOrder(); });
    var simBtn = $('ek-simulate-payment');
    if (simBtn) simBtn.addEventListener('click', function () { simulatePayment(); });
    bindSignin();
    renderQuote(null);
  }

  // ---- Boot ----
  async function boot() {
    var a = adapter();
    if (a) {
      try {
        var res = await a.getReady();
        if (res.ok) {
          state.ready = true;
          state.mode = res.mode || (res.data && res.data.mode) || 'demo';
        }
      } catch (e) { state.ready = false; }
      renderModeIndicator();
      try {
        var sc = await a.getSiteContent();
        if (sc.ok && sc.siteContent) renderSiteContent(sc.siteContent);
      } catch (e) { /* site content stays hidden when unavailable */ }
    } else {
      renderModeIndicator();
    }
    if ($('ek-reviews-list')) {
      bindReviewForm();
      loadReviews();
    }
    if ($('ek-backend-checkout')) {
      bindCheckout();
      // B6: the gate needs the real login state (GET /api/me) before
      // the buttons are enabled — a guest must never see an enabled
      // quote button, even briefly. (The guards in refreshQuote /
      // placeOrder / simulatePayment still stop a call fired before
      // this check lands.)
      await checkSignIn();
      updateCheckoutAvailability();
    }
    // QA7 — catalog + product pages take prices/stock/variants from
    // the backend when it is reachable; both loaders no-op on other
    // pages and fall back to catalog-data.js when it is not.
    loadCatalogFromBackend();
    loadProductFromBackend();
  }
  function init() {
    if (state.initStarted) return;
    state.initStarted = true;
    state.sku = currentSku();
    ensureModeIndicator();
    ensureFooterSlot();
    // The adapter normally already exists (it loads this file), but
    // wait briefly for it when scripts raced — then boot in the honest
    // fallback state if it never arrives.
    var tries = 0;
    var tick = function () {
      if (adapter() || ++tries > 40) { boot(); return; }
      setTimeout(tick, 50);
    };
    tick();
  }

  global.EyeKartBackend = {
    init: init,
    state: state,
    checkSignIn: checkSignIn,
    refreshQuote: refreshQuote,
    placeOrder: placeOrder,
    simulatePayment: simulatePayment,
    loadReviews: loadReviews,
    loadCatalogFromBackend: loadCatalogFromBackend,
    loadProductFromBackend: loadProductFromBackend,
    renderSiteContent: renderSiteContent,
    renderModeIndicator: renderModeIndicator,
    checkoutAvailable: checkoutAvailable
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // Node.js CommonJS compatibility for test suites
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { EyeKartBackend: global.EyeKartBackend };
  }
})(typeof window !== 'undefined' ? window : global);
