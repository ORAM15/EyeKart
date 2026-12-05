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
    lastReceipt: null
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
    checkoutStatus('Backend connected (demo). Get a quote to start — the quote is priced by the backend, not by this page.');
    setDisabled('ek-get-quote', false);
    setDisabled('ek-place-order', !state.quote);
    setDisabled('ek-simulate-payment', !state.order);
  }
  async function refreshQuote() {
    var a = adapter();
    if (!a) { checkoutStatus('Backend unavailable — the quote could not be loaded.'); return null; }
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
    checkoutStatus('The backend quote could not be loaded — try again. No order was placed.');
    return null;
  }
  async function placeOrder() {
    var a = adapter();
    if (!a) { checkoutStatus('Backend unavailable — no order was placed.'); return; }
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
    if (!state.order) {
      checkoutStatus('Place a backend order first — the simulation confirms that order.');
      return;
    }
    setDisabled('ek-simulate-payment', true);
    checkoutStatus('Simulating the payment… (demo only — no real prompt is sent to any phone.)');
    var orderId = state.order.id || state.order.orderId;
    var init = await a.initiateDemoPayment({ orderId: orderId });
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
      updateCheckoutAvailability();
    }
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
    refreshQuote: refreshQuote,
    placeOrder: placeOrder,
    simulatePayment: simulatePayment,
    loadReviews: loadReviews,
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
