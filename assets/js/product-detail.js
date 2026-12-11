/**
 * EyeKart Product Detail (F04) — gallery + zoom, fit guide, lens options,
 * availability, related products, and SKU/variant preservation into the
 * VTO / cart / lens flows.
 *
 * This module loads NO 3D, camera or CV code. The 360° viewer stays owned
 * by three-studio.js and only starts on an explicit user action (the
 * Start 360° viewer button); this module never starts it.
 *
 * Behaviour:
 * - Gallery: angle thumbnails swap the main photo (except the Blueprint
 *   thumb, which opens the blueprint overlay instead). Zoom toggles a
 *   CSS scale on the main photo only — no layout shift (transform only).
 * - Fit guide: Escape closes the modal.
 * - Availability: stock count from catalog-data.js (single source of
 *   truth); "Only N left" at 5 or fewer.
 * - Lens options: each option navigates to the lens configurator with the
 *   current SKU + variant in the query (via the router when present).
 * - AR Try-On launcher: navigates to the VTO studio with SKU + variant.
 * - Related products: deterministic — same collection first, then same
 *   shape, then catalog order; max 4; never the frame on screen.
 * - Non-EK-902 SKUs (?sku= from a related card): the static page is the
 *   EK-902 Stitch page, so the dynamic fields (title, price, photo,
 *   dimensions, colorways, sticky bar, breadcrumb, lens/VTO links) are
 *   re-pointed at the requested frame. EK-902's own static labels are
 *   the catalog price (KSh 18,500) — QA B2 resolved the old 18,500 vs
 *   14,800 conflict in favour of catalog-data.js (single source of
 *   truth); syncPriceTruth() below re-asserts it at runtime for every
 *   SKU, and the compare-at / save badge only exist for frames that
 *   actually have a compareAtPrice (EK-902 has none).
 */
(function (global) {
  'use strict';

  var LENS_LABELS = {
    single_vision: 'Single Vision',
    progressive: 'Progressive / Varifocal',
    office: 'Office / Occupational',
    polarized: 'Polarized Sun'
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function currentFrame() {
    var sku = 'EK-902';
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      var q = new URLSearchParams(window.location.search).get('sku');
      if (q) sku = q.replace(/[^A-Za-z0-9\-_]/g, '').trim() || 'EK-902';
    }
    if (global.EyeKartStore) sku = global.EyeKartStore.getSelectedSku() || sku;
    var frame = global.CatalogService ? global.CatalogService.getBySku(sku) : null;
    return frame || (global.CatalogService ? global.CatalogService.getBySku('EK-902') : null);
  }

  function activeVariant(frame) {
    var v = global.EyeKartStore ? global.EyeKartStore.getActiveVariant() : null;
    if (v && frame && frame.variants && frame.variants.some(function (x) { return x.name === v; })) return v;
    return frame && frame.variants && frame.variants[0] ? frame.variants[0].name : v;
  }

  function fmt(n) { return 'KSh ' + Number(n).toLocaleString('en-KE'); }

  // ---- Gallery + zoom -------------------------------------------------
  function bindGallery() {
    var mainImg = document.getElementById('mainFrameImage');
    $all('.angle-thumb').forEach(function (thumb) {
      if (thumb.__ek_f04_bound) return;
      thumb.__ek_f04_bound = true;
      thumb.addEventListener('click', function () {
        var img = thumb.querySelector('img');
        if (!img || !mainImg) return; // Blueprint thumb has no photo
        mainImg.src = img.getAttribute('src');
        var alt = img.getAttribute('data-alt') || img.getAttribute('alt');
        if (alt) mainImg.setAttribute('alt', alt);
        if (mainImg.classList.contains('ek-zoomed')) setZoom(false);
      });
    });

    var zoomBtn = document.getElementById('ek-zoom-btn');
    if (zoomBtn && !zoomBtn.__ek_f04_bound) {
      zoomBtn.__ek_f04_bound = true;
      zoomBtn.addEventListener('click', function () {
        setZoom(!isZoomed());
      });
    }
    if (mainImg && !mainImg.__ek_f04_bound) {
      mainImg.__ek_f04_bound = true;
      mainImg.addEventListener('click', function () {
        if (isZoomed()) setZoom(false); // click the zoomed photo to exit
      });
    }
  }
  function isZoomed() {
    var img = document.getElementById('mainFrameImage');
    return !!img && img.classList.contains('ek-zoomed');
  }
  function setZoom(on) {
    var img = document.getElementById('mainFrameImage');
    var btn = document.getElementById('ek-zoom-btn');
    if (!img) return;
    img.classList.toggle('ek-zoomed', !!on);
    img.style.cursor = on ? 'zoom-out' : 'zoom-in';
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? 'Zoom out of product photo' : 'Zoom in on product photo');
    }
  }

  // ---- Colourways -------------------------------------------------------
  // The inline setColorway() updates the name label in a real browser;
  // this listener keeps the label + store in sync even if that inline
  // handler is unavailable. It sets the same values, so it is idempotent
  // when both run.
  function bindColorways(frame) {
    $all('.color-btn').forEach(function (btn) {
      if (btn.__ek_f04_colorway_bound) return;
      btn.__ek_f04_colorway_bound = true;
      btn.addEventListener('click', function () {
        var m = (btn.getAttribute('onclick') || '').match(/setColorway\s*\(\s*['"]([^'"]+)['"]/);
        var name = m ? m[1] : (btn.getAttribute('data-color') || btn.getAttribute('title'));
        if (!name) return;
        var nameEl = document.getElementById('selectedColorName');
        if (nameEl) nameEl.textContent = name;
        if (global.EyeKartStore) global.EyeKartStore.setActiveVariant(name);
        // GAL-1 (QA7a): a colourway pick re-prices every price surface,
        // not just the sticky bar. The name is read from the clicked
        // button (not the store) because the inline setColorway handler
        // may not have run yet when this listener fires.
        syncVariantPrices(frame || currentFrame(), name);
      });
    });
  }

  // ---- Variant price consistency (GAL-1, QA7a) ------------------------
  // The price of the active variant: an explicit per-variant price in
  // catalog-data.js wins, else base + priceDelta (backend shape), else
  // the frame base price. All 13 SKUs price every variant at the base
  // price today, so this is a no-op on live data — it is exercised with
  // a stubbed variant price in the jsdom suite.
  function variantPrice(frame, variantName) {
    if (!frame) return null;
    var v = null;
    (frame.variants || []).forEach(function (x) { if (x.name === variantName) v = x; });
    if (v && typeof v.price === 'number') return v.price;
    if (v && typeof v.priceDelta === 'number') return frame.price + v.priceDelta;
    return frame.price;
  }
  // Re-price every price-bearing surface on the product page to the
  // active variant's price. A surface is re-priced ONLY if it already
  // shows this frame's base price or was synced by an earlier call
  // (data-ek-price-synced). Since QA B2 every label shows the catalog
  // price (syncPriceTruth below), the guard lets a variant pick move
  // all of them together — the old frozen 14,800 / 11,500 labels are
  // gone, so there is no conflict left to preserve. The sticky bar
  // (KSh 18,500) is the one surface that already showed the catalog
  // price before B2, so it syncs exactly as it did then.
  function syncVariantPrices(frame, variantName) {
    if (!frame) return;
    var name = variantName || activeVariant(frame);
    var price = variantPrice(frame, name);
    if (typeof price !== 'number') return;
    var label = fmt(price);
    var baseLabel = fmt(frame.price);
    function setPrice(el, text) {
      if (!el) return;
      var cur = el.textContent || '';
      if (el.getAttribute('data-ek-price-synced') === '1' || cur.indexOf(baseLabel) !== -1) {
        el.textContent = text;
        el.setAttribute('data-ek-price-synced', '1');
      }
    }
    setPrice(document.getElementById('ek-sticky-price'), label);
    setPrice(document.querySelector('main a[data-path="lens-customizer"] .font-label-md'), label + ' →');
    setPrice(document.querySelector('button[onclick="buyFrameOnly()"] .font-bold'), label);
    setPrice(document.querySelector('button[data-ek-action="pay-pending"] span:last-child'),
      'Express M-PESA Checkout (' + label + ')');
  }

  // ---- Price truth (QA B2) --------------------------------------------
  // Single source of truth: catalog-data.js. Every price surface on
  // the product page is (re-)asserted from the active frame on load:
  // hero price, lens CTA, buy button, M-PESA button, sticky bar.
  // The compare-at span + save badge are created ONLY when the frame
  // has a compareAtPrice — EK-902 has none, so the page shows no
  // struck-through price and no "Save KSh …" badge for it (the old
  // static 17,500 / 2,700 were the other half of the B2 conflict).
  // Any leftovers from an older render are removed, so a SKU switch
  // can never leak another frame's compare-at onto this page.
  // Variant picks re-price via syncVariantPrices, whose guard only
  // touches surfaces showing the base price or already synced here.
  function syncPriceTruth(frame) {
    if (!frame) return;
    var priceLabel = fmt(frame.price);
    var hero = document.querySelector('main .font-display-lg');
    if (hero) hero.textContent = priceLabel;
    var compareEl = document.getElementById('ek-compare-at');
    var saveEl = document.getElementById('ek-save-badge');
    if (frame.compareAtPrice) {
      if (!compareEl && hero && hero.parentElement) {
        compareEl = document.createElement('span');
        compareEl.id = 'ek-compare-at';
        compareEl.className = 'font-body-sm text-body-sm text-outline line-through';
        hero.parentElement.appendChild(compareEl);
      }
      if (compareEl) compareEl.textContent = fmt(frame.compareAtPrice);
      if (!saveEl && hero && hero.closest) {
        var block = hero.closest('.bg-surface-container-low');
        if (block) {
          saveEl = document.createElement('span');
          saveEl.id = 'ek-save-badge';
          saveEl.className = 'px-2.5 py-1 bg-mpesa-green/15 text-mpesa-green font-label-sm text-label-sm font-bold rounded';
          block.appendChild(saveEl);
        }
      }
      if (saveEl) saveEl.textContent = 'Save ' + fmt(frame.compareAtPrice - frame.price);
    } else {
      if (compareEl && compareEl.parentElement) compareEl.parentElement.removeChild(compareEl);
      if (saveEl && saveEl.parentElement) saveEl.parentElement.removeChild(saveEl);
    }
    var lensCta = document.querySelector('main a[data-path="lens-customizer"] .font-label-md');
    if (lensCta) lensCta.textContent = priceLabel + ' →';
    var buyBtn = document.querySelector('button[onclick="buyFrameOnly()"] .font-bold');
    if (buyBtn) buyBtn.textContent = priceLabel;
    var mpesaBtn = document.querySelector('button[data-ek-action="pay-pending"] span:last-child');
    if (mpesaBtn) mpesaBtn.textContent = 'Express M-PESA Checkout (' + priceLabel + ')';
    var sp = document.getElementById('ek-sticky-price');
    if (sp) sp.textContent = priceLabel;
  }

  // ---- Fit guide ------------------------------------------------------
  function bindFitModal() {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var modal = document.getElementById('fitModal');
        if (modal && !modal.classList.contains('hidden')) {
          if (typeof global.closeFitModal === 'function') global.closeFitModal();
          else { modal.classList.add('hidden'); modal.classList.remove('flex'); }
        }
        if (isZoomed()) setZoom(false);
      }
    });
  }

  // ---- Availability (catalog-data.js stock) ----------------------------
  function bindAvailability(frame) {
    var el = document.getElementById('ek-availability');
    if (!el || !frame) return;
    var stock = typeof frame.stock === 'number' ? frame.stock : null;
    if (stock === null) { el.textContent = 'Availability: ask at any Spexlens clinic.'; return; }
    if (stock <= 0) el.textContent = 'Currently out of stock — ask at any Spexlens clinic about ordering.';
    else if (stock <= 5) el.textContent = 'In stock — only ' + stock + ' left.';
    else el.textContent = 'In stock — ' + stock + ' available.';
    el.setAttribute('data-ek-stock', String(stock));
  }

  // ---- Lens options + VTO handoff (SKU/variant preserved) -------------
  function lensQuery(frame) {
    var q = 'sku=' + encodeURIComponent(frame.sku);
    var v = activeVariant(frame);
    if (v) q += '&variant=' + encodeURIComponent(v);
    return q;
  }
  function navigateTo(target, query) {
    if (global.EyeKartRouter) global.EyeKartRouter.navigate(target, query);
    else window.location.href = query ? ('?target=' + target + '&' + query) : '#';
  }
  function bindHandoffs(frame) {
    $all('[data-ek-lens-option]').forEach(function (a) {
      if (a.__ek_f04_bound) return;
      a.__ek_f04_bound = true;
      a.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        navigateTo('lens-customizer', lensQuery(frame));
      }, true);
    });
    var vto = document.getElementById('ek-vto-launcher');
    if (vto && !vto.__ek_f04_bound) {
      vto.__ek_f04_bound = true;
      vto.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        navigateTo('virtual-try-on', lensQuery(frame));
      }, true);
    }
  }

  // ---- Related products (deterministic) --------------------------------
  function relatedFrames(frame) {
    if (!global.CatalogService || !global.CatalogService.getAll) return [];
    var all = global.CatalogService.getAll();
    var sameCollection = all.filter(function (f) { return f.sku !== frame.sku && f.collection === frame.collection; });
    var sameShape = all.filter(function (f) { return f.sku !== frame.sku && f.shape === frame.shape && f.collection !== frame.collection; });
    var rest = all.filter(function (f) { return f.sku !== frame.sku && f.collection !== frame.collection && f.shape !== frame.shape; });
    return sameCollection.concat(sameShape, rest).slice(0, 4);
  }
  function renderRelated(frame) {
    var grid = document.getElementById('ek-related-grid');
    if (!grid || !frame) return;
    var rel = relatedFrames(frame);
    grid.innerHTML = rel.map(function (f) {
      var photo = (f.gallery && f.gallery[0]) || '';
      var href = window.location.pathname + '?sku=' + encodeURIComponent(f.sku);
      return '<article class="ek-related-card bg-optical-white rounded-xl shadow-sm overflow-hidden" data-ek-related data-sku="' + f.sku + '">' +
        '<a href="' + href + '">' +
        '<img src="' + photo + '" alt="" loading="lazy" class="ek-related-img w-full object-contain bg-surface-container-lowest">' +
        '<span class="block p-4"><span class="block font-label-md text-label-md text-primary font-bold">' + f.name + '</span>' +
        '<span class="block font-body-sm text-body-sm text-on-surface-variant">' + f.sku + ' • ' + (f.material || '') + '</span>' +
        '<span class="block font-data-metric text-data-metric text-primary font-bold pt-1">' + fmt(f.price) + '</span></span>' +
        '</a></article>';
    }).join('');
    grid.setAttribute('data-ek-related-count', String(rel.length));
  }

  // ---- Non-EK-902 SKU switch ------------------------------------------
  // The static page is the EK-902 Stitch page. three-studio.js already
  // re-points title/price/photo/dimensions/blueprint/fit-modal for other
  // SKUs; this covers the fields it does not touch. EK-902 is untouched.
  function applySku(frame) {
    if (!frame || frame.sku === 'EK-902') return;
    var variant = activeVariant(frame);
    // Price-bearing CTAs (three-studio only rewrites the main price span).
    // First point them at this frame's base price — the static page is
    // the EK-902 page, so they still show EK-902's catalog price — then
    // sync them to the active variant's price (GAL-1, QA7a).
    // syncPriceTruth() (called after this) writes the same values.
    var lensCta = document.querySelector('main a[data-path="lens-customizer"] .font-label-md');
    if (lensCta) lensCta.textContent = fmt(frame.price) + ' →';
    var buyBtn = document.querySelector('button[onclick="buyFrameOnly()"] .font-bold');
    if (buyBtn) buyBtn.textContent = fmt(frame.price);
    var mpesaBtn = document.querySelector('button[data-ek-action="pay-pending"] span:last-child');
    if (mpesaBtn) mpesaBtn.textContent = 'Express M-PESA Checkout (' + fmt(frame.price) + ')';
    syncVariantPrices(frame, variant);
    // Sticky buy bar.
    var sn = document.getElementById('ek-sticky-name');
    if (sn) sn.textContent = frame.name;
    var sp = document.getElementById('ek-sticky-price');
    if (sp) sp.textContent = fmt(frame.price);
    var stickySku = document.querySelector('#ek-sticky-buy span');
    if (stickySku && /EK-/.test(stickySku.textContent)) stickySku.textContent = '· ' + frame.sku;
    // Breadcrumb current page.
    var crumb = document.querySelector('main nav span.text-primary.font-bold');
    if (crumb) crumb.textContent = frame.sku + ' ' + frame.name;
    // Lens-option links: hide types this frame does not support.
    var supported = frame.lensCompatibility || [];
    $all('[data-ek-lens-option]').forEach(function (a) {
      a.style.display = supported.indexOf(a.getAttribute('data-lens')) === -1 ? 'none' : '';
    });
    // Colorways: rebuild the four static buttons from the real variants.
    var btns = $all('.color-btn');
    (frame.variants || []).forEach(function (v, i) {
      var btn = btns[i];
      if (!btn) return;
      btn.setAttribute('onclick', "setColorway('" + v.name.replace(/'/g, "\\'") + "', this)");
      btn.setAttribute('data-color', v.name);
      btn.setAttribute('aria-label', 'Colourway ' + v.name);
      var dot = btn.querySelector('span');
      if (dot) {
        dot.style.background = v.colorHex || '#888888';
        dot.className = 'block w-full h-full rounded-full';
      }
    });
    for (var j = (frame.variants || []).length; j < btns.length; j++) btns[j].style.display = 'none';
    var nameEl = document.getElementById('selectedColorName');
    if (nameEl && variant) nameEl.textContent = variant;
    // Dimensions line in the fit modal title is handled by three-studio;
    // keep the page title honest too.
    document.title = 'Spexlens — ' + frame.sku + ' ' + frame.name;
  }

  function init() {
    var frame = currentFrame();
    if (!frame) return;
    bindGallery();
    bindColorways(frame);
    bindFitModal();
    bindAvailability(frame);
    bindHandoffs(frame);
    renderRelated(frame);
    applySku(frame);
    // QA B2: assert every price surface from the catalog on load, then
    // let the variant sync re-price them if the active variant differs.
    syncPriceTruth(frame);
    syncVariantPrices(frame);
  }

  global.EyeKartProductDetail = {
    init: init,
    relatedFrames: relatedFrames,
    currentFrame: currentFrame,
    activeVariant: activeVariant,
    variantPrice: variantPrice,
    syncVariantPrices: syncVariantPrices,
    syncPriceTruth: syncPriceTruth,
    setZoom: setZoom,
    isZoomed: isZoomed,
    LENS_LABELS: LENS_LABELS
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
