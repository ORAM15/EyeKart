/* Local signals only. The consent controller owns transport and the purchase check. */
(() => {
  'use strict';
  let stop;
  window.addEventListener('spexlens:measure', ({ detail: emit }) => {
    if (stop || typeof emit !== 'function') return;
    const listeners = new AbortController();
    const observers = [];
    const html = document.documentElement;
    const seen = new Set();
    function once(name, id = '') {
      if (seen.has(name + id)) return;
      seen.add(name + id);
      if (id) emit(name, id);
      else emit(name);
    }
    function watch(node, options, callback) {
      const observer = new MutationObserver(callback);
      observer.observe(node, options);
      observers.push(observer);
    }
    function product(sku) {
      return typeof sku === 'string' && /^EK-[0-9]{3}$/.test(sku);
    }

    stop = () => {
      listeners.abort();
      for (const observer of observers) observer.disconnect();
      delete window.spexlensCartAddition;
      stop = null;
    };
    window.addEventListener('spexlens:stop', stop, { once: true });
    window.spexlensCartAddition = (sku, qty) => {
      if (product(sku) && Number.isSafeInteger(qty) && qty > 0 && qty <= 99) {
        try { emit('add_to_cart', sku, qty); } catch { /* Never disrupt bag persistence. */ }
      }
    };

    const verified = () => {
      const sku = document.querySelector('[data-product-reviews]')?.dataset.sku;
      if (product(sku)) once('view_item', sku);
    };
    window.addEventListener('eyekart:verified-product', verified, { signal: listeners.signal });
    verified();

    // Only a visible server quote qualifies. Never inspect the address or item details.
    const review = document.getElementById('checkout-review');
    if (review) {
      const checkout = () => { if (!review.hidden) once('begin_checkout'); };
      watch(review, { attributes: true, attributeFilter: ['hidden'] }, checkout);
      checkout();
    }
    const select = document.getElementById('tracking-order');
    if (select) {
      const tracking = () => {
        const order = select.value;
        // Local request key only. The server returns an opaque transaction reference.
        if (select.dataset.loaded === 'true' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(order)) {
          once('purchase', order);
        }
      };
      watch(select, { attributes: true, attributeFilter: ['data-loaded'] }, tracking);
      tracking();
    }

    // Observe discrete UI transitions, never the renderer, camera stream or tracking data.
    const camera = document.getElementById('vtoLiveStatus');
    if (camera) {
      let active = false;
      const engagement = () => {
        const next = ['Camera on', 'Photo preview'].includes(camera.textContent);
        if (next !== active) {
          active = next;
          emit(active ? 'try_on_start' : 'try_on_stop');
        }
      };
      watch(camera, { childList: true }, engagement);
      engagement();
    }

    function film() {
      const state = html.dataset.spexlensAurora;
      if (html.dataset.ekFilm === 'playing') once('aurora_start');
      if (!seen.has('aurora_start')) return;
      if (state === 'done') once('aurora_complete');
      if (state === 'skipped') once('aurora_skip');
    }
    watch(html, { attributes: true, attributeFilter: ['data-spexlens-aurora'] }, film);
    film();

    if (!window.IntersectionObserver) return;
    const cards = 'div.group[data-sku], article[data-sku], [data-ek-shelf-card][data-sku]';
    const visible = new Set();
    function impressions() {
      if (document.hidden || html.dataset.ekFilm) return;
      for (const card of visible) {
        if (card.isConnected && product(card.dataset.sku)) once('view_item_list', card.dataset.sku);
      }
    }
    const io = new IntersectionObserver(entries => {
      for (const item of entries) {
        if (item.intersectionRatio >= 0.5) visible.add(item.target);
        else visible.delete(item.target);
      }
      impressions();
    }, { threshold: 0.5 });
    observers.push(io);
    const initial = document.querySelectorAll(cards);
    for (const card of initial) io.observe(card);
    // Catalog hydration can append database-only frames alongside the original cards.
    for (const parent of new Set(Array.from(initial, card => card.parentElement))) {
      watch(parent, { childList: true }, records => {
        for (const record of records) {
          for (const node of record.removedNodes) {
            if (node.nodeType === 1) { io.unobserve(node); visible.delete(node); }
          }
          for (const node of record.addedNodes) if (node.matches?.(cards)) io.observe(node);
        }
      });
    }
    document.addEventListener('visibilitychange', impressions, { signal: listeners.signal });
    window.addEventListener('eyekart:opening-finished', impressions, { signal: listeners.signal });
  });
})();
