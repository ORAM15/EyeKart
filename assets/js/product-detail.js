/**
 * Spexlens Product Detail (F04 + GO 07 Enterprise Exact-SKU Studio)
 *
 * Manages authoritative exact-SKU resolution (GET /api/products/:sku via
 * CatalogService.getExactBySku), availability/preview/404 states, variant
 * colorway pricing, gallery + zoom, fit guide, lens/VTO/checkout handoffs,
 * verified buyer review dispatch, and related products.
 *
 * Preserves GO 01 3D viewer ownership in three-studio.js (never auto-starts 3D).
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
  function fmt(n) { return 'KSh ' + Number(n).toLocaleString('en-KE'); }

  function requestedSku() {
    var sku = null;
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      var q = new URLSearchParams(window.location.search).get('sku');
      if (q) sku = q.trim().toUpperCase();
    }
    if (!sku && global.EyeKartStore && global.EyeKartStore.getSelectedSku) {
      sku = (global.EyeKartStore.getSelectedSku() || '').trim().toUpperCase();
    }
    return sku || 'EK-902';
  }

  function requestedVariant() {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      var v = new URLSearchParams(window.location.search).get('variant');
      if (v && v.trim()) return v.trim();
    }
    return global.EyeKartStore && global.EyeKartStore.getActiveVariant ? global.EyeKartStore.getActiveVariant() : null;
  }

  function currentFrame() {
    var sku = requestedSku().replace(/[^A-Za-z0-9\-_]/g, '') || 'EK-902';
    var frame = global.CatalogService ? global.CatalogService.getBySku(sku) : null;
    return frame || (global.CatalogService ? global.CatalogService.getBySku('EK-902') : null);
  }

  function activeVariant(frame) {
    var v = requestedVariant();
    if (v && frame && frame.variants && frame.variants.some(function (x) { return x.name === v; })) return v;
    return frame && frame.variants && frame.variants[0] ? frame.variants[0].name : (v || 'Standard');
  }

  // ---- Gallery + zoom -------------------------------------------------
  function bindGallery() {
    var mainImg = document.getElementById('mainFrameImage');
    $all('.angle-thumb').forEach(function (thumb) {
      if (thumb.__ek_f04_bound) return;
      thumb.__ek_f04_bound = true;
      thumb.addEventListener('click', function () {
        var img = thumb.querySelector('img');
        if (!img || !mainImg) return;
        mainImg.src = img.getAttribute('src');
        mainImg.style.display = '';
        var unavail = document.getElementById('product-photo-unavailable');
        if (unavail) unavail.hidden = true;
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
        if (isZoomed()) setZoom(false);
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

  // ---- Variant price consistency --------------------------------------
  function variantPrice(frame, variantName) {
    if (!frame) return null;
    var v = null;
    (frame.variants || []).forEach(function (x) { if (x.name === variantName) v = x; });
    if (v && typeof v.price === 'number') return v.price;
    if (v && typeof v.priceDelta === 'number') {
      return (Math.round(Number(frame.price) * 100) + Math.round(Number(v.priceDelta) * 100)) / 100;
    }
    return frame.price;
  }

  function updateFrameOnlyPrice(frame, variantName) {
    var price = variantPrice(frame, variantName);
    if (typeof price !== 'number') return null;
    var label = fmt(price);
    $all('[data-frame-only-price]').forEach(function (node) { node.textContent = label; });
    var comparison = document.querySelector('[data-frame-compare-price]');
    if (comparison) {
      var hasCompare = typeof frame.compareAtPrice === 'number' && frame.compareAtPrice > price;
      comparison.hidden = !hasCompare;
      comparison.textContent = hasCompare ? fmt(frame.compareAtPrice) : '';
    }
    var sp = document.getElementById('ek-sticky-price');
    if (sp) sp.textContent = label;
    var hero = document.querySelector('main .font-display-lg');
    if (hero) hero.textContent = label;
    var lensCta = document.querySelector('main a[data-path="lens-customizer"] .font-label-md');
    if (lensCta) lensCta.textContent = label + ' →';
    var buyBtn = document.querySelector('#product-add-frame .font-bold, button[onclick="buyFrameOnly()"] .font-bold');
    if (buyBtn) buyBtn.textContent = label;
    return price;
  }

  function syncVariantPrices(frame, variantName) {
    if (!frame) return;
    var name = variantName || activeVariant(frame);
    updateFrameOnlyPrice(frame, name);
  }

  function syncPriceTruth(frame) {
    if (!frame) return;
    updateFrameOnlyPrice(frame, activeVariant(frame));
  }

  // ---- Colorways ------------------------------------------------------
  function bindColorways(frame, initialVariant, verified, onSelect) {
    var options = document.getElementById('product-colorways');
    var selected = document.getElementById('selectedColorName');
    var store = global.EyeKartStore;
    var currentVariant = (initialVariant && initialVariant.name) || 'Standard';

    var apply = function (variant) {
      currentVariant = (variant && variant.name) || 'Standard';
      if (selected) selected.textContent = currentVariant;
      if (verified && store) {
        store.setActiveVariant(currentVariant);
      }
      updateFrameOnlyPrice(frame, currentVariant);
      if (options) {
        $all('button', options).forEach(function (button) {
          var active = button.dataset.color === currentVariant;
          button.classList.toggle('ring-2', active);
          button.classList.toggle('ring-primary', active);
          button.setAttribute('aria-pressed', String(active));
        });
      }
      if (global.EyeKart3DStudio && typeof global.EyeKart3DStudio._resolveVariantHex === 'function' && global.EyeKart3DStudio.currentModel?.updateFinishColor) {
        global.EyeKart3DStudio.currentModel.updateFinishColor(global.EyeKart3DStudio._resolveVariantHex(currentVariant));
      }
      if (typeof onSelect === 'function') onSelect(currentVariant);
    };

    if (options && Array.isArray(frame.variants) && frame.variants.length > 0) {
      options.replaceChildren();
      frame.variants.forEach(function (variant) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'color-btn w-9 h-9 rounded-full p-0.5 shadow-sm focus-visible:ring-2 focus-visible:ring-secondary';
        button.dataset.color = variant.name;
        button.setAttribute('aria-label', variant.name);
        button.title = variant.name;
        button.style.backgroundColor = /^#[0-9a-f]{6}$/i.test(variant.colorHex || '') ? variant.colorHex : '#334155';
        button.addEventListener('click', function () { apply(variant); });
        options.appendChild(button);
      });
      apply(initialVariant || frame.variants[0]);
      return;
    }

    // Legacy fallback if #product-colorways container is absent
    $all('.color-btn').forEach(function (btn) {
      if (btn.__ek_f04_colorway_bound) return;
      btn.__ek_f04_colorway_bound = true;
      btn.addEventListener('click', function () {
        var m = (btn.getAttribute('onclick') || '').match(/setColorway\s*\(\s*['"]([^'"]+)['"]/);
        var name = m ? m[1] : (btn.getAttribute('data-color') || btn.getAttribute('title'));
        if (!name) return;
        apply({ name: name });
      });
    });
  }

  // ---- Fit guide ------------------------------------------------------
  function bindFitModal() {
    var modal = document.getElementById('fitModal');
    var lastFitFocus = null;
    if (modal && !modal.__ek_fit_enhanced) {
      modal.__ek_fit_enhanced = true;
      var closeFit = function () {
        modal.classList.add('hidden');
        modal.classList.remove('flex', 'ek-modal-entering');
        if (lastFitFocus && document.contains(lastFitFocus) && typeof lastFitFocus.focus === 'function') {
          try { lastFitFocus.focus({ preventScroll: true }); } catch (e) {}
        }
        lastFitFocus = null;
      };
      var openFit = function () {
        lastFitFocus = document.activeElement;
        modal.classList.add('ek-modal-entering');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function () { modal.classList.remove('ek-modal-entering'); });
        } else {
          modal.classList.remove('ek-modal-entering');
        }
        var closeBtn = modal.querySelector('button[onclick*="closeFitModal"], button');
        if (closeBtn && typeof closeBtn.focus === 'function') {
          try { closeBtn.focus({ preventScroll: true }); } catch (e) {}
        }
      };
      global.openFitModal = openFit;
      global.closeFitModal = closeFit;
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeFit();
      });
    }
    if (document.__ek_fit_modal_bound) return;
    document.__ek_fit_modal_bound = true;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var m = document.getElementById('fitModal');
        if (m && !m.classList.contains('hidden')) {
          if (typeof global.closeFitModal === 'function') global.closeFitModal();
          else { m.classList.add('hidden'); m.classList.remove('flex'); }
        }
        if (isZoomed()) setZoom(false);
      }
    });
  }

  // ---- Availability & Purchase Controls -------------------------------
  function bindAvailability(frame, verified, available) {
    var el = document.getElementById('ek-availability');
    if (el && frame) {
      var stock = typeof frame.stock === 'number' ? frame.stock : null;
      if (stock === null) el.textContent = 'Availability: ask at any Spexlens clinic.';
      else if (stock <= 0) el.textContent = 'Currently out of stock — ask at any Spexlens clinic about ordering.';
      else if (stock <= 5) el.textContent = 'In stock — only ' + stock + ' left.';
      else el.textContent = 'In stock — ' + stock + ' available.';
      el.setAttribute('data-ek-stock', String(stock ?? 0));
    }

    var notice = document.getElementById('product-studio-notice');
    var actions = document.getElementById('product-purchase-actions');
    var sticky = document.getElementById('ek-sticky-buy');
    var pricePanel = document.querySelector('[data-frame-price-panel]');
    var addBtn = document.getElementById('product-add-frame');
    var checkoutBtn = document.getElementById('product-review-checkout');

    var setVisible = function (node, visible) {
      if (!node) return;
      node.hidden = !visible;
      node.classList.toggle('hidden', !visible);
      node.style.display = visible ? '' : 'none';
    };

    var update = function (showPrice, canBuy, message) {
      setVisible(pricePanel, showPrice);
      setVisible(actions, canBuy);
      setVisible(sticky, canBuy);
      if (addBtn) addBtn.disabled = !canBuy;
      if (checkoutBtn) checkoutBtn.disabled = !canBuy;
      if (notice) {
        notice.textContent = message || '';
        setVisible(notice, Boolean(message));
      }
    };

    update(
      verified,
      available,
      verified
        ? (available ? '' : 'This frame is out of stock.')
        : document.documentElement.hasAttribute('data-spexlens-browse')
          ? 'Preview frame. Pricing and availability will be confirmed at launch.'
          : 'Catalog preview only. Reconnect and reload to check current pricing and stock.'
    );

    if (verified) {
      global.addEventListener('offline', function () {
        update(false, false, 'You are offline. Reconnect and reload to check current pricing and stock.');
      });
    }
  }

  // ---- Lens options + VTO + Checkout handoffs -------------------------
  function lensQuery(frame, variantName) {
    var q = 'sku=' + encodeURIComponent(frame.sku);
    var v = variantName || activeVariant(frame);
    if (v) q += '&variant=' + encodeURIComponent(v);
    return q;
  }

  function navigateTo(target, query) {
    if (global.EyeKartRouter) global.EyeKartRouter.navigate(target, query);
    else window.location.href = query ? ('?target=' + target + '&' + query) : '#';
  }

  function bindTryOn(frame, verified, getVariant) {
    var updateTryOn = function () {
      var variantName = getVariant();
      $all('[data-studio-try-on]').forEach(function (link) {
        if (!verified || !frame.assetVTO?.overlayUrl) {
          link.classList.add('hidden');
          return;
        }
        link.classList.remove('hidden');
        link.dataset.sku = frame.sku;
        link.dataset.variant = variantName;
        var query = new URLSearchParams({ sku: frame.sku, variant: variantName });
        if (global.EyeKartRouter) {
          link.href = global.EyeKartRouter.resolveTarget('virtual-try-on', query.toString());
        }
      });
    };
    updateTryOn();
    var colorways = document.getElementById('product-colorways');
    if (colorways && !colorways.__ek_tryon_bound) {
      colorways.__ek_tryon_bound = true;
      colorways.addEventListener('click', updateTryOn);
    }
  }

  function bindActionButtons(frame, available, getVariant) {
    var store = global.EyeKartStore;
    var router = global.EyeKartRouter;

    $all('[data-ek-lens-option], #product-purchase-actions a[data-path="lens-customizer"], #ek-sticky-buy a[data-path="lens-customizer"]').forEach(function (link) {
      if (link.__ek_f04_bound) return;
      link.__ek_f04_bound = true;
      link.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        navigateTo('lens-customizer', lensQuery(frame, getVariant()));
      }, true);
    });

    var vto = document.getElementById('ek-vto-launcher');
    if (vto && !vto.__ek_f04_bound) {
      vto.__ek_f04_bound = true;
      vto.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        navigateTo('virtual-try-on', lensQuery(frame, getVariant()));
      }, true);
    }

    var addFrame = function () {
      if (!available || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
      var vName = getVariant();
      var price = updateFrameOnlyPrice(frame, vName);
      if (store) {
        store.addCartItem({
          sku: frame.sku,
          name: frame.name,
          variant: vName,
          lensConfig: null,
          framePrice: price,
          totalPrice: price,
          qty: 1
        });
        if (store.showToast) {
          store.showToast('Frame only (' + frame.sku + ' • ' + vName + ') added to Optical Bag', 'shopping_bag');
        }
      }
      return true;
    };

    global.buyFrameOnly = addFrame;

    var purchase = document.getElementById('product-add-frame');
    var addBusyUntil = 0;
    if (purchase && !purchase.__ek_pd_bound) {
      purchase.__ek_pd_bound = true;
      purchase.disabled = !available;
      purchase.addEventListener('click', function () {
        var now = Date.now();
        if (now < addBusyUntil) return;
        addBusyUntil = now + 250;
        addFrame();
      });
    }

    var checkout = document.getElementById('product-review-checkout');
    var checkoutNavigating = false;
    if (checkout && !checkout.__ek_pd_bound) {
      checkout.__ek_pd_bound = true;
      checkout.disabled = !available;
      checkout.addEventListener('click', function () {
        if (checkoutNavigating || checkout.disabled) return;
        checkoutNavigating = true;
        checkout.disabled = true;
        if (addFrame() && router) {
          router.navigate('checkout');
        } else {
          checkoutNavigating = false;
          checkout.disabled = !available;
        }
      });
    }
  }

  // ---- Related products -----------------------------------------------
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
    grid.replaceChildren();
    rel.forEach(function (f) {
      var article = document.createElement('article');
      article.className = 'ek-related-card bg-optical-white rounded-xl shadow-sm overflow-hidden';
      article.setAttribute('data-ek-related', '');
      article.dataset.sku = f.sku;
      var a = document.createElement('a');
      a.href = window.location.pathname + '?sku=' + encodeURIComponent(f.sku);
      var img = document.createElement('img');
      img.src = (f.gallery && f.gallery[0]) || '';
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.className = 'ek-related-img w-full object-contain bg-surface-container-lowest';
      var body = document.createElement('span');
      body.className = 'block p-4';
      var title = document.createElement('span');
      title.className = 'block font-label-md text-label-md text-primary font-bold';
      title.textContent = f.name;
      var meta = document.createElement('span');
      meta.className = 'block font-body-sm text-body-sm text-on-surface-variant';
      meta.textContent = f.sku + ' • ' + (f.material || '');
      var price = document.createElement('span');
      price.className = 'block font-data-metric text-data-metric text-primary font-bold pt-1';
      price.textContent = fmt(f.price);
      body.append(title, meta, price);
      a.append(img, body);
      article.appendChild(a);
      grid.appendChild(article);
    });
    grid.setAttribute('data-ek-related-count', String(rel.length));
  }

  // ---- Authoritative SKU Binding --------------------------------------
  function bindFrameData(frame, activeVariantName) {
    var map = { name: frame.name, sku: frame.sku, material: frame.material };
    Object.keys(map).forEach(function (key) {
      $all('[data-frame-' + key + ']').forEach(function (node) { node.textContent = map[key] || ''; });
    });

    document.title = frame.name + ' | Spexlens';
    if (frame.sku !== 'EK-902') {
      $all('[data-ek902-preview]').forEach(function (node) { node.classList.add('hidden'); });
    }

    var photo = document.getElementById('mainFrameImage');
    var unavail = document.getElementById('product-photo-unavailable');
    var image = frame.gallery && frame.gallery[0];
    if (photo) {
      if (image) {
        photo.src = image;
        photo.alt = frame.name;
        photo.style.display = '';
        if (unavail) unavail.hidden = true;
      } else {
        photo.removeAttribute('src');
        photo.style.display = 'none';
        if (unavail) unavail.hidden = false;
      }
    }

    var dimensions = { 'Lens Width': frame.lensWidth, 'Nose Bridge': frame.bridge, 'Temple Arm': frame.temple };
    $all('.grid-cols-4 .bg-surface.p-2.rounded').forEach(function (cell) {
      var label = cell.querySelector('.font-label-sm')?.textContent?.trim();
      var value = cell.querySelector('.font-data-metric');
      if (!value || !label) return;
      if (label === 'Net Weight') value.textContent = frame.weight || '—';
      if (Object.prototype.hasOwnProperty.call(dimensions, label)) {
        value.textContent = dimensions[label] ? (dimensions[label] + ' mm') : '—';
      }
    });

    var fitModal = document.getElementById('fitModal');
    if (fitModal) {
      var fitH3 = fitModal.querySelector('h3');
      if (fitH3) fitH3.textContent = 'Frame fit guide · ' + frame.name;
      var fitText = fitModal.querySelector('.font-mono');
      if (fitText && fitText.parentElement) {
        fitText.parentElement.textContent = (frame.lensWidth && frame.bridge && frame.temple)
          ? ('Compare these dimensions with the numbers on the inside of your current frames: ' + frame.lensWidth + ' ▢ ' + frame.bridge + ' ' + frame.temple + ' mm.')
          : 'Detailed fit measurements are unavailable for this frame.';
      }
    }

    var sn = document.getElementById('ek-sticky-name');
    if (sn) sn.textContent = frame.name;
    var stickySku = document.querySelector('#ek-sticky-buy span');
    if (stickySku && /EK-|AQA-/.test(stickySku.textContent || '')) stickySku.textContent = '· ' + frame.sku;

    var supported = frame.lensCompatibility || [];
    if (supported.length > 0) {
      $all('[data-ek-lens-option]').forEach(function (a) {
        a.style.display = supported.indexOf(a.getAttribute('data-lens')) === -1 ? 'none' : '';
      });
    }

    var badge = document.querySelector('span[data-ek-atelier-badge]');
    if (badge) {
      badge.textContent = 'SPEXLENS ATELIER • ' + (frame.collection || 'NAIROBI PRECISION') + ' ' + frame.sku;
    }

    updateFrameOnlyPrice(frame, activeVariantName);
  }

  function publishVerifiedSku(sku) {
    var reviews = document.querySelector('[data-product-reviews]');
    if (reviews) {
      if (sku) reviews.dataset.sku = sku;
      else reviews.removeAttribute('data-sku');
    }
    global.dispatchEvent(new CustomEvent('eyekart:verified-product', { detail: { sku: sku } }));
  }

  var initStarted = false;
  async function init() {
    if (initStarted) return;
    initStarted = true;

    var studioState = document.getElementById('product-studio-state');
    var studioDetails = document.getElementById('product-studio-details');
    var sku = requestedSku();
    var reqVariant = requestedVariant();

    if (studioState && studioDetails && global.CatalogService && typeof global.CatalogService.getExactBySku === 'function') {
      var lookup = await global.CatalogService.getExactBySku(sku);
      var frame = lookup && lookup.frame;
      var status = lookup && lookup.status;

      if (!frame) {
        var missing = status === 'missing';
        var titleEl = document.getElementById('product-studio-state-title');
        var statusEl = document.getElementById('product-studio-status');
        if (titleEl) titleEl.textContent = missing ? 'Frame unavailable' : 'Frame details unavailable';
        if (statusEl) {
          statusEl.textContent = missing
            ? 'This frame is no longer in the catalog. Browse available frames below.'
            : 'Spexlens could not check this frame. Reconnect and reload to try again.';
        }
        bindAvailability(null, false, false);
        publishVerifiedSku(null);
        return;
      }

      var verified = status === 'verified';
      var available = verified && frame.stock > 0;
      var initialVariant = (frame.variants || []).find(function (v) { return v.name === reqVariant; }) || (frame.variants && frame.variants[0]) || { name: 'Standard' };
      var activeVariantName = initialVariant.name || 'Standard';

      if (verified && global.EyeKartStore) {
        global.EyeKartStore.setSelectedSku(frame.sku);
        global.EyeKartStore.setActiveVariant(activeVariantName);
      }
      if (global.EyeKart3DStudio) {
        global.EyeKart3DStudio._frameData = frame;
      }

      bindFrameData(frame, activeVariantName);
      bindColorways(frame, initialVariant, verified, function (nextName) {
        activeVariantName = nextName;
      });
      bindAvailability(frame, verified, available);
      bindTryOn(frame, verified || document.documentElement.hasAttribute('data-spexlens-browse'), function () { return activeVariantName; });
      bindActionButtons(frame, available, function () { return activeVariantName; });
      bindGallery();
      bindFitModal();
      renderRelated(frame);

      studioState.hidden = true;
      studioState.classList.add('hidden');
      studioState.style.display = 'none';
      studioDetails.hidden = false;
      studioDetails.classList.remove('hidden');
      studioDetails.style.display = '';
      publishVerifiedSku(verified ? frame.sku : null);
      return;
    }

    // Legacy fallback if #product-studio-state is not in DOM
    var legacyFrame = currentFrame();
    if (!legacyFrame) return;
    bindGallery();
    bindColorways(legacyFrame, null, true);
    bindFitModal();
    bindAvailability(legacyFrame, true, (legacyFrame.stock ?? 1) > 0);
    bindActionButtons(legacyFrame, (legacyFrame.stock ?? 1) > 0, function () { return activeVariant(legacyFrame); });
    renderRelated(legacyFrame);
    syncPriceTruth(legacyFrame);
    syncVariantPrices(legacyFrame);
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
