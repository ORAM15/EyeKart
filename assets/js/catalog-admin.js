/**
 * EyeKart Catalog Admin — standalone, localStorage only.
 *
 * - Starting data is the real shop catalog (assets/js/catalog-data.js,
 *   window.EyeKartCatalog). On first load it is copied into localStorage;
 *   afterwards localStorage is the working copy.
 * - NO live database connection, NO /api calls, NO db:seed. The banner at
 *   the top of admin/catalog.html says so. Export produces JSON in the shop
 *   database shape (server/src/db/seed.js: products + product_variants)
 *   for a human to load into the database later, through the normal,
 *   owner-approved database step.
 * - Field mapping (catalog-data.js -> seed.js export):
 *     category -> category_id, price -> base_price,
 *     compareAtPrice -> compare_at_price, lensWidth -> lens_width,
 *     lensHeight -> lens_height, pantoscopicAngle -> pantoscopic_angle,
 *     baseCurve -> base_curve, frameTotalWidth -> frame_total_width,
 *     variants[].price -> price_delta (variant.price - base_price),
 *     variants[].colorHex -> color_hex, variants[].skuSuffix -> sku_suffix,
 *     gallery (array) / prescriptionCompatibility / asset3D / assetVTO
 *     are exported as JSON values (JSONB columns in schema.js).
 *   Gender in the real files is men/women/unisex (seed.js + catalog-data.js);
 *   kids is offered as an extra option for future kids frames.
 *   Category in the real files is eyeglasses/sunglasses/screen (seed.js
 *   categories table); all three are offered.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'eyekart-catalog-admin-v1';
  var DEFAULT_BRAND = 'Spexlens Nairobi Atelier';
  var LENS_OPTIONS = ['single_vision', 'progressive', 'office', 'polarized'];

  // Collection names (catalog-data.js `collection`) -> ids (seed.js collections).
  var COLLECTION_NAME_TO_ID = {
    'The Nairobi Precision Series': 'nairobi_precision',
    'Equatorial Edition': 'equatorial_edition',
    'Savannah Air': 'savannah_air',
    'Executive Club': 'executive_club',
    'Crystal Series': 'crystal_series',
    'Cat-Eye Atelier': 'cat_eye_atelier',
    'Pure Rimless': 'pure_rimless',
    'Bold Silhouette': 'bold_silhouette',
    'Nairobi Tech': 'nairobi_tech',
    'Semi-Rimless': 'semi_rimless',
    'Equatorial Sun Rx': 'equatorial_sun_rx',
    'Bespoke Horn': 'bespoke_horn'
  };
  var COLLECTION_ID_TO_NAME = {};
  Object.keys(COLLECTION_NAME_TO_ID).forEach(function (name) {
    COLLECTION_ID_TO_NAME[COLLECTION_NAME_TO_ID[name]] = name;
  });

  var products = [];
  var editingSku = null; // null = adding a new product
  var resetArmed = false;
  var resetTimer = null;

  // ---------- tiny DOM helpers ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function formatPrice(n) {
    if (window.CatalogService && typeof window.CatalogService.formatPriceKSh === 'function') {
      return window.CatalogService.formatPriceKSh(n);
    }
    return 'KSh ' + Number(n || 0).toLocaleString('en-KE');
  }
  function showNotice(msg, kind) {
    var el = $('notice');
    el.textContent = msg;
    el.className = 'notice ' + (kind || 'ok');
  }
  function clearNotice() { var el = $('notice'); el.textContent = ''; el.className = 'notice'; }

  // ---------- storage ----------
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function normalizeProduct(p) {
    var out = clone(p || {});
    out.sku = String(out.sku || '').trim();
    out.name = String(out.name || '').trim();
    var normBrand = (window.SpexlensBusinessAuthority && window.SpexlensBusinessAuthority.normalizePublicBrand)
      ? window.SpexlensBusinessAuthority.normalizePublicBrand(out.brand)
      : (typeof out.brand === 'string' && /^eyekart/i.test(out.brand.trim()) ? DEFAULT_BRAND : out.brand);
    out.brand = normBrand || DEFAULT_BRAND;
    out.category = out.category || 'eyeglasses';
    out.gender = out.gender || 'unisex';
    out.shape = out.shape || '';
    out.material = out.material || '';
    out.price = typeof out.price === 'number' ? out.price : Number(out.price) || 0;
    out.compareAtPrice = out.compareAtPrice == null || out.compareAtPrice === '' ? null : Number(out.compareAtPrice);
    out.dimensions = out.dimensions || '';
    out.weight = out.weight || '';
    out.bridge = out.bridge == null || out.bridge === '' ? null : Number(out.bridge);
    out.temple = out.temple == null || out.temple === '' ? null : Number(out.temple);
    out.lensWidth = out.lensWidth == null || out.lensWidth === '' ? null : Number(out.lensWidth);
    out.lensHeight = out.lensHeight == null || out.lensHeight === '' ? null : Number(out.lensHeight);
    out.pantoscopicAngle = out.pantoscopicAngle || '';
    out.baseCurve = out.baseCurve || '';
    out.frameTotalWidth = out.frameTotalWidth == null || out.frameTotalWidth === '' ? null : Number(out.frameTotalWidth);
    out.stock = typeof out.stock === 'number' ? out.stock : Number(out.stock) || 0;
    out.collection = out.collection || '';
    out.color = out.color || '';
    out.finish = out.finish || '';
    out.gallery = Array.isArray(out.gallery) ? out.gallery.slice() : [];
    out.lensCompatibility = Array.isArray(out.lensCompatibility) ? out.lensCompatibility.slice() : [];
    out.variants = Array.isArray(out.variants) ? out.variants.map(function (v) {
      return {
        name: v.name || '',
        colorHex: v.colorHex || v.color_hex || '#000000',
        price: typeof v.price === 'number' ? v.price : (v.price_delta != null ? out.price + Number(v.price_delta) : out.price),
        skuSuffix: v.skuSuffix || v.sku_suffix || ''
      };
    }) : [];
    out.sourceConflict = out.sourceConflict || null;
    out.sourceConflictDetails = out.sourceConflictDetails || null;
    out.prescriptionCompatibility = out.prescriptionCompatibility || {};
    out.asset3D = out.asset3D || {};
    out.assetVTO = out.assetVTO || {};
    // catalog-data.js marks shop frames ACTIVE_DEMO; the working copy tracks
    // the same idea as a plain boolean the team can toggle.
    out.is_active = out.is_active !== false;
    return out;
  }

  function seedFromShopCatalog() {
    if (!window.EyeKartCatalog || !Array.isArray(window.EyeKartCatalog) || !window.EyeKartCatalog.length) {
      throw new Error('Shop catalog file (assets/js/catalog-data.js) did not load — cannot seed the admin copy.');
    }
    products = window.EyeKartCatalog.map(normalizeProduct);
    save();
    return products.length;
  }

  function load() {
    var raw = null;
    try { raw = window.localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || !parsed.length) throw new Error('stored catalog is not a product list');
        products = parsed.map(normalizeProduct);
        return { seeded: false, count: products.length };
      } catch (e) {
        showNotice('Saved local copy was damaged (' + e.message + ') — reloaded the shop catalog instead. Your local edits were lost.', 'err');
      }
    }
    var n = seedFromShopCatalog();
    return { seeded: true, count: n };
  }

  function save() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(products)); }
    catch (e) { showNotice('Could not save in this browser (localStorage unavailable: ' + e.message + '). Changes will be lost on reload.', 'err'); }
  }

  // ---------- list rendering + filters ----------
  function currentFilters() {
    return {
      q: ($('search-input').value || '').trim().toLowerCase(),
      category: $('filter-category').value,
      gender: $('filter-gender').value,
      shape: $('filter-shape').value,
      material: $('filter-material').value
    };
  }

  function filteredProducts() {
    var f = currentFilters();
    return products.filter(function (p) {
      if (f.category !== 'all' && p.category !== f.category) return false;
      if (f.gender !== 'all' && p.gender !== f.gender) return false;
      if (f.shape !== 'all' && String(p.shape).toLowerCase() !== f.shape) return false;
      if (f.material !== 'all' && p.material !== f.material) return false;
      if (f.q) {
        var hay = [p.sku, p.name, p.shape, p.material, p.collection].join(' ').toLowerCase();
        if (hay.indexOf(f.q) === -1) return false;
      }
      return true;
    });
  }

  function populateFilterOptions() {
    var shapes = [], materials = [];
    products.forEach(function (p) {
      var s = String(p.shape || '').toLowerCase();
      if (s && shapes.indexOf(s) === -1) shapes.push(s);
      if (p.material && materials.indexOf(p.material) === -1) materials.push(p.material);
    });
    shapes.sort();
    materials.sort();
    var shapeSel = $('filter-shape');
    var shapeVal = shapeSel.value;
    shapeSel.innerHTML = '<option value="all">All shapes</option>' +
      shapes.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
    shapeSel.value = shapeVal || 'all';
    var matSel = $('filter-material');
    var matVal = matSel.value;
    matSel.innerHTML = '<option value="all">All materials</option>' +
      materials.map(function (m) { return '<option value="' + esc(m) + '">' + esc(m.length > 48 ? esc(m.slice(0, 48)) + '…' : esc(m)) + '</option>'; }).join('');
    matSel.value = matVal || 'all';
    var shapeList = $('shape-options');
    shapeList.innerHTML = shapes.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('');
  }

  function renderList() {
    populateFilterOptions();
    var list = filteredProducts();
    var box = $('product-list');
    var active = products.filter(function (p) { return p.is_active; }).length;
    $('product-count').textContent = 'Showing ' + list.length + ' of ' + products.length +
      ' products (' + active + ' active, ' + (products.length - active) + ' deactivated).';
    $('empty-state').hidden = list.length !== 0;
    box.innerHTML = list.map(function (p) {
      var status = p.is_active ? 'Active' : 'Deactivated';
      return '<article class="card' + (p.is_active ? '' : ' inactive') + '" data-sku="' + esc(p.sku) + '">' +
        '<div class="top"><span class="sku">' + esc(p.sku) + '</span>' +
        '<span class="pill ' + (p.is_active ? 'active' : 'inactive') + '">' + status + '</span></div>' +
        '<h3 class="name">' + esc(p.name) + '</h3>' +
        '<p class="meta">' + esc(p.category) + ' · ' + esc(p.gender) + ' · ' + esc(p.shape) + ' · ' + esc(p.material) + '</p>' +
        '<p class="meta">Stock: ' + esc(String(p.stock)) + ' · ' + esc(String((p.variants || []).length)) + ' variant(s)' +
        (p.compareAtPrice ? ' · was ' + esc(formatPrice(p.compareAtPrice)) : '') + '</p>' +
        '<p class="price">' + esc(formatPrice(p.price)) + '</p>' +
        '<div class="row">' +
          '<button class="btn btn-edit" type="button" data-sku="' + esc(p.sku) + '">Edit</button>' +
          '<button class="btn btn-toggle-active" type="button" data-sku="' + esc(p.sku) + '">' +
            (p.is_active ? 'Deactivate' : 'Reactivate') + '</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  // ---------- form ----------
  function variantRow(v) {
    v = v || {};
    var row = document.createElement('div');
    row.className = 'variant-row';
    row.innerHTML =
      '<div class="field"><label>Variant name *</label><input class="v-name" autocomplete="off" placeholder="e.g. Matte Obsidian Black" value="' + esc(v.name || '') + '"><span class="error v-err-name"></span></div>' +
      '<div class="field"><label>Colour hex</label><input class="v-color" autocomplete="off" placeholder="#202224" value="' + esc(v.colorHex || '') + '"><span class="error v-err-color"></span></div>' +
      '<div class="field"><label>SKU suffix *</label><input class="v-suffix" autocomplete="off" placeholder="-OBS" value="' + esc(v.skuSuffix || '') + '"><span class="error v-err-suffix"></span></div>' +
      '<div class="field"><label>Variant price (KSh)</label><input class="v-price" type="number" min="0" step="1" inputmode="numeric" placeholder="Same as base" value="' + esc(v.price == null ? '' : String(v.price)) + '"><span class="error v-err-price"></span></div>' +
      '<div class="field"><label aria-hidden="true">&nbsp;</label><button class="btn danger btn-remove-variant" type="button">Remove</button></div>';
    row.querySelector('.btn-remove-variant').addEventListener('click', function () { row.remove(); });
    return row;
  }

  function addVariantRow(v) { $('variants-list').appendChild(variantRow(v)); }

  function readVariantRows() {
    var rows = [];
    Array.prototype.forEach.call(document.querySelectorAll('#variants-list .variant-row'), function (row) {
      rows.push({
        el: row,
        name: row.querySelector('.v-name').value.trim(),
        colorHex: row.querySelector('.v-color').value.trim(),
        skuSuffix: row.querySelector('.v-suffix').value.trim(),
        priceRaw: row.querySelector('.v-price').value.trim()
      });
    });
    return rows;
  }

  function openForm(product) {
    editingSku = product ? product.sku : null;
    $('form-title').textContent = product ? 'Edit ' + product.sku : 'Add product';
    var f = $('product-form');
    f.reset();
    var p = product || {};
    $('f-sku').value = p.sku || '';
    $('f-name').value = p.name || '';
    $('f-brand').value = p.brand || DEFAULT_BRAND;
    $('f-category').value = p.category || 'eyeglasses';
    $('f-gender').value = p.gender || 'unisex';
    $('f-shape').value = p.shape || '';
    $('f-material').value = p.material || '';
    $('f-color').value = p.color || '';
    $('f-finish').value = p.finish || '';
    $('f-price').value = p.price == null ? '' : String(p.price);
    $('f-compare-at').value = p.compareAtPrice == null ? '' : String(p.compareAtPrice);
    $('f-dimensions').value = p.dimensions || '';
    $('f-weight').value = p.weight || '';
    $('f-bridge').value = p.bridge == null ? '' : String(p.bridge);
    $('f-temple').value = p.temple == null ? '' : String(p.temple);
    $('f-lens-width').value = p.lensWidth == null ? '' : String(p.lensWidth);
    $('f-lens-height').value = p.lensHeight == null ? '' : String(p.lensHeight);
    $('f-pantoscopic').value = p.pantoscopicAngle || '';
    $('f-base-curve').value = p.baseCurve || '';
    $('f-frame-width').value = p.frameTotalWidth == null ? '' : String(p.frameTotalWidth);
    $('f-stock').value = p.stock == null ? '' : String(p.stock);
    $('f-collection').value = p.collection || '';
    $('f-gallery').value = (p.gallery || []).join('\n');
    var lens = p.lensCompatibility || (product ? [] : ['single_vision', 'progressive']);
    Array.prototype.forEach.call(document.querySelectorAll('input[name="lens"]'), function (cb) {
      cb.checked = lens.indexOf(cb.value) !== -1;
    });
    $('variants-list').innerHTML = '';
    var variants = (p.variants && p.variants.length) ? p.variants : [{}];
    variants.forEach(function (v) { addVariantRow(v); });
    clearFormErrors();
    $('product-form-panel').hidden = false;
    $('product-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('f-sku').focus();
  }

  function closeForm() {
    $('product-form-panel').hidden = true;
    editingSku = null;
    clearFormErrors();
  }

  function clearFormErrors() {
    $('form-errors').innerHTML = '';
    Array.prototype.forEach.call(document.querySelectorAll('#product-form .error'), function (el) { el.textContent = ''; });
    Array.prototype.forEach.call(document.querySelectorAll('#product-form [aria-invalid="true"]'), function (el) { el.removeAttribute('aria-invalid'); });
  }

  function setFieldError(key, message, inputEl) {
    var errEl = $('err-' + key);
    if (errEl) errEl.textContent = message || '';
    if (inputEl) {
      if (message) inputEl.setAttribute('aria-invalid', 'true');
      else inputEl.removeAttribute('aria-invalid');
    }
  }

  function readForm() {
    var lens = [];
    Array.prototype.forEach.call(document.querySelectorAll('input[name="lens"]:checked'), function (cb) { lens.push(cb.value); });
    return {
      sku: $('f-sku').value.trim(),
      name: $('f-name').value.trim(),
      brand: $('f-brand').value.trim() || DEFAULT_BRAND,
      category: $('f-category').value,
      gender: $('f-gender').value,
      shape: $('f-shape').value.trim(),
      material: $('f-material').value.trim(),
      color: $('f-color').value.trim(),
      finish: $('f-finish').value.trim(),
      priceRaw: $('f-price').value.trim(),
      compareAtRaw: $('f-compare-at').value.trim(),
      dimensions: $('f-dimensions').value.trim(),
      weight: $('f-weight').value.trim(),
      bridgeRaw: $('f-bridge').value.trim(),
      templeRaw: $('f-temple').value.trim(),
      lensWidthRaw: $('f-lens-width').value.trim(),
      lensHeightRaw: $('f-lens-height').value.trim(),
      pantoscopicAngle: $('f-pantoscopic').value.trim(),
      baseCurve: $('f-base-curve').value.trim(),
      frameWidthRaw: $('f-frame-width').value.trim(),
      stockRaw: $('f-stock').value.trim(),
      collection: $('f-collection').value.trim(),
      galleryRaw: $('f-gallery').value,
      lensCompatibility: lens,
      variantRows: readVariantRows()
    };
  }

  // Returns { ok, errors:[{key,msg}], value } — never saves on error.
  function validateForm(d) {
    var errors = [];
    function fail(key, msg, inputEl) { errors.push({ key: key, msg: msg }); setFieldError(key, msg, inputEl); }
    ['sku', 'name', 'brand', 'category', 'gender', 'shape', 'material', 'price', 'compare-at', 'dimensions', 'weight', 'bridge', 'temple', 'lens-width', 'lens-height', 'pantoscopic', 'base-curve', 'frame-width', 'stock', 'collection', 'color', 'finish', 'gallery', 'variants']
      .forEach(function (k) { setFieldError(k, '', $( 'f-' + k) || null); });

    if (!d.sku) fail('sku', 'SKU is required (e.g. EK-902).', $('f-sku'));
    else {
      var clash = products.some(function (p) {
        return p.sku.toLowerCase() === d.sku.toLowerCase() && p.sku !== editingSku;
      });
      if (clash) fail('sku', 'SKU "' + d.sku + '" already exists — SKUs must be unique.', $('f-sku'));
    }
    if (!d.name) fail('name', 'Name is required.', $('f-name'));
    if (!d.shape) fail('shape', 'Shape is required (e.g. round).', $('f-shape'));
    if (!d.material) fail('material', 'Material is required.', $('f-material'));
    if (['eyeglasses', 'sunglasses', 'screen'].indexOf(d.category) === -1) fail('category', 'Category must be eyeglasses, sunglasses or screen.', $('f-category'));
    if (['men', 'women', 'unisex', 'kids'].indexOf(d.gender) === -1) fail('gender', 'Gender must be men, women, unisex or kids.', $('f-gender'));

    var price = Number(d.priceRaw);
    if (d.priceRaw === '') fail('price', 'Base price is required.', $('f-price'));
    else if (!isFinite(price) || price <= 0) fail('price', 'Base price must be a positive number (KSh).', $('f-price'));

    var compareAt = null;
    if (d.compareAtRaw !== '') {
      compareAt = Number(d.compareAtRaw);
      if (!isFinite(compareAt) || compareAt <= 0) fail('compare-at', 'Compare-at price must be a positive number, or left empty.', $('f-compare-at'));
    }

    var stock = Number(d.stockRaw);
    if (d.stockRaw === '') fail('stock', 'Stock is required.', $('f-stock'));
    else if (!isFinite(stock) || Math.floor(stock) !== stock || stock < 0) fail('stock', 'Stock must be a whole number, 0 or more — it cannot be negative.', $('f-stock'));

    function optInt(raw, key, label) {
      if (raw === '') return null;
      var n = Number(raw);
      if (!isFinite(n) || Math.floor(n) !== n || n < 0) { fail(key, label + ' must be a whole number, 0 or more, or left empty.', $('f-' + key)); return null; }
      return n;
    }
    var bridge = optInt(d.bridgeRaw, 'bridge', 'Bridge');
    var temple = optInt(d.templeRaw, 'temple', 'Temple');
    var lensWidth = optInt(d.lensWidthRaw, 'lens-width', 'Lens width');
    var lensHeight = optInt(d.lensHeightRaw, 'lens-height', 'Lens height');
    var frameWidth = optInt(d.frameWidthRaw, 'frame-width', 'Frame total width');

    var gallery = [];
    var galleryBad = [];
    d.galleryRaw.split('\n').forEach(function (line, i) {
      var u = line.trim();
      if (!u) return;
      if (!/^(https?:\/\/|\/|assets\/)/i.test(u)) galleryBad.push(i + 1);
      else gallery.push(u);
    });
    if (galleryBad.length) fail('gallery', 'Gallery line(s) ' + galleryBad.join(', ') + ' do not look like image URLs — start with https://, / or assets/.', $('f-gallery'));

    // Variants: at least one; each needs a name + SKU suffix; price >= 0.
    var variantErrors = [];
    if (!d.variantRows.length) variantErrors.push('Add at least one variant — every product needs at least one variant.');
    var suffixes = {};
    d.variantRows.forEach(function (row, i) {
      var n = i + 1;
      var rowErrs = [];
      if (!row.name) rowErrs.push('name is required');
      if (!row.skuSuffix) rowErrs.push('SKU suffix is required');
      else if (suffixes[row.skuSuffix.toLowerCase()]) rowErrs.push('SKU suffix "' + row.skuSuffix + '" is used twice');
      else suffixes[row.skuSuffix.toLowerCase()] = true;
      if (row.colorHex && !/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(row.colorHex)) rowErrs.push('colour must be a hex code like #202224');
      var vp = null;
      if (row.priceRaw !== '') {
        vp = Number(row.priceRaw);
        if (!isFinite(vp) || vp < 0) rowErrs.push('price cannot be negative');
      }
      row.price = vp; // null = same as base price
      if (rowErrs.length) {
        variantErrors.push('Variant ' + n + ': ' + rowErrs.join('; ') + '.');
        var nameErr = row.el.querySelector('.v-err-name');
        if (nameErr) nameErr.textContent = rowErrs.join('; ');
      }
    });
    if (variantErrors.length) {
      $('err-variants').textContent = variantErrors.join(' ');
      errors.push({ key: 'variants', msg: variantErrors.join(' ') });
    }

    if (errors.length) {
      $('form-errors').innerHTML = '<strong>Please fix ' + errors.length + ' problem(s) — nothing was saved:</strong><ul>' +
        errors.map(function (e) { return '<li>' + esc(e.msg) + '</li>'; }).join('') + '</ul>';
      var firstBad = document.querySelector('#product-form [aria-invalid="true"]');
      if (firstBad) firstBad.focus();
      return { ok: false, errors: errors };
    }

    var existing = editingSku ? products.find(function (p) { return p.sku === editingSku; }) : null;
    var value = normalizeProduct({
      sku: d.sku,
      name: d.name,
      brand: d.brand,
      category: d.category,
      gender: d.gender,
      shape: d.shape,
      material: d.material,
      color: d.color,
      finish: d.finish,
      price: price,
      compareAtPrice: compareAt,
      dimensions: d.dimensions,
      weight: d.weight,
      bridge: bridge,
      temple: temple,
      lensWidth: lensWidth,
      lensHeight: lensHeight,
      pantoscopicAngle: d.pantoscopicAngle,
      baseCurve: d.baseCurve,
      frameTotalWidth: frameWidth,
      stock: stock,
      collection: d.collection,
      gallery: gallery,
      lensCompatibility: d.lensCompatibility,
      variants: d.variantRows.map(function (row) {
        return { name: row.name, colorHex: row.colorHex || '#000000', price: row.price == null ? price : row.price, skuSuffix: row.skuSuffix };
      }),
      sourceConflict: existing ? existing.sourceConflict : null,
      sourceConflictDetails: existing ? existing.sourceConflictDetails : null,
      prescriptionCompatibility: existing ? existing.prescriptionCompatibility : {},
      asset3D: existing ? existing.asset3D : {},
      assetVTO: existing ? existing.assetVTO : {},
      is_active: existing ? existing.is_active : true
    });
    return { ok: true, value: value };
  }

  function saveForm(event) {
    if (event) event.preventDefault();
    clearFormErrors();
    var d = readForm();
    var result = validateForm(d);
    if (!result.ok) return false;
    if (editingSku) {
      var idx = products.findIndex(function (p) { return p.sku === editingSku; });
      if (idx === -1) { showNotice('Could not find ' + editingSku + ' to update — nothing was saved.', 'err'); return false; }
      products[idx] = result.value;
      showNotice('Saved ' + result.value.sku + ' — ' + result.value.name + ' (' + formatPrice(result.value.price) + ').', 'ok');
    } else {
      products.push(result.value);
      showNotice('Added ' + result.value.sku + ' — ' + result.value.name + ' (' + formatPrice(result.value.price) + ').', 'ok');
    }
    save();
    closeForm();
    renderList();
    return true;
  }

  // ---------- export ----------
  function collectionIdFor(name) {
    if (!name) return null;
    if (COLLECTION_NAME_TO_ID[name]) return COLLECTION_NAME_TO_ID[name];
    if (COLLECTION_ID_TO_NAME[name]) return name; // already an id
    return null;
  }
  function parseJsonValue(v, fallback) {
    if (v == null) return fallback;
    if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return fallback; } }
    return v;
  }

  function buildExport() {
    var outProducts = products.map(function (p) {
      return {
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        category_id: p.category,
        collection_id: collectionIdFor(p.collection),
        gender: p.gender,
        shape: p.shape,
        material: p.material,
        base_price: p.price,
        compare_at_price: p.compareAtPrice == null ? null : p.compareAtPrice,
        dimensions: p.dimensions || '',
        weight: p.weight || '',
        bridge: p.bridge == null ? null : p.bridge,
        temple: p.temple == null ? null : p.temple,
        lens_width: p.lensWidth == null ? null : p.lensWidth,
        lens_height: p.lensHeight == null ? null : p.lensHeight,
        pantoscopic_angle: p.pantoscopicAngle || '',
        base_curve: p.baseCurve || '',
        frame_total_width: p.frameTotalWidth == null ? null : p.frameTotalWidth,
        stock: p.stock,
        source_conflict: p.sourceConflict == null ? null : p.sourceConflict,
        source_conflict_details: p.sourceConflictDetails == null ? null : p.sourceConflictDetails,
        gallery: p.gallery || [],
        prescription_compatibility: p.prescriptionCompatibility || {},
        asset_3d: p.asset3D || {},
        asset_vto: p.assetVTO || {},
        is_active: p.is_active !== false
      };
    });
    var outVariants = [];
    products.forEach(function (p) {
      (p.variants || []).forEach(function (v) {
        outVariants.push({
          sku: p.sku,
          name: v.name,
          color_hex: v.colorHex,
          sku_suffix: v.skuSuffix,
          price_delta: (typeof v.price === 'number' ? v.price : p.price) - p.price,
          is_active: v.is_active !== false
        });
      });
    });
    return {
      exported_at: new Date().toISOString(),
      exported_by: 'Spexlens catalog admin (localStorage only — not connected to live database)',
      note: 'Products + product_variants in the shop database shape (server/src/db/seed.js). Load into the live database only through the owner-approved database step.',
      products: outProducts,
      product_variants: outVariants
    };
  }

  function exportCatalog() {
    var data = buildExport();
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'eyekart-catalog-export.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
    showNotice('Exported ' + data.products.length + ' products and ' + data.product_variants.length + ' variants as eyekart-catalog-export.json.', 'ok');
    return data;
  }

  // ---------- import ----------
  // Accepts: {products:[...snake_case...], product_variants:[...]},
  // a bare array of products (snake_case or catalog-data.js camelCase),
  // or {products:[...camelCase with variants...]}.
  // Returns { ok, count } or { ok:false, error }. Never touches data on error.
  function importCatalog(text) {
    var parsed;
    try { parsed = JSON.parse(text); }
    catch (e) { return { ok: false, error: 'That is not valid JSON: ' + e.message }; }
    var rawProducts = null;
    var rawVariants = null;
    if (Array.isArray(parsed)) rawProducts = parsed;
    else if (parsed && Array.isArray(parsed.products)) { rawProducts = parsed.products; rawVariants = parsed.product_variants || null; }
    else return { ok: false, error: 'Import needs a JSON array of products, or an object with a "products" array (the export format).' };
    if (!rawProducts.length) return { ok: false, error: 'Import has no products — nothing was changed.' };

    var bySku = {};
    if (Array.isArray(rawVariants)) {
      rawVariants.forEach(function (v) {
        if (!v || !v.sku) return;
        (bySku[v.sku] = bySku[v.sku] || []).push(v);
      });
    }
    var seen = {};
    var next = [];
    for (var i = 0; i < rawProducts.length; i++) {
      var rp = rawProducts[i];
      var n = i + 1;
      if (!rp || typeof rp !== 'object') return { ok: false, error: 'Product ' + n + ' is not an object — nothing was changed.' };
      var sku = String(rp.sku || '').trim();
      if (!sku) return { ok: false, error: 'Product ' + n + ' has no SKU — nothing was changed.' };
      if (seen[sku.toLowerCase()]) return { ok: false, error: 'Duplicate SKU "' + sku + '" in the import (product ' + n + ') — nothing was changed.' };
      seen[sku.toLowerCase()] = true;
      var basePrice = rp.base_price != null ? rp.base_price : rp.price;
      if (basePrice == null || !isFinite(Number(basePrice)) || Number(basePrice) <= 0) {
        return { ok: false, error: 'Product ' + sku + ' has no valid positive price (base_price/price) — nothing was changed.' };
      }
      if (!rp.name) return { ok: false, error: 'Product ' + sku + ' has no name — nothing was changed.' };
      var stock = rp.stock == null ? 0 : Number(rp.stock);
      if (!isFinite(stock) || stock < 0) return { ok: false, error: 'Product ' + sku + ' has a negative stock — nothing was changed.' };

      var variants = [];
      if (Array.isArray(rp.variants)) {
        variants = rp.variants.map(function (v) {
          return {
            name: v.name || '',
            colorHex: v.colorHex || v.color_hex || '#000000',
            price: v.price != null ? Number(v.price) : (v.price_delta != null ? Number(basePrice) + Number(v.price_delta) : Number(basePrice)),
            skuSuffix: v.skuSuffix || v.sku_suffix || '',
            is_active: v.is_active !== false
          };
        });
      } else if (bySku[sku]) {
        variants = bySku[sku].map(function (v) {
          return {
            name: v.name || '',
            colorHex: v.colorHex || v.color_hex || '#000000',
            price: Number(basePrice) + Number(v.price_delta || 0),
            skuSuffix: v.skuSuffix || v.sku_suffix || '',
            is_active: v.is_active !== false
          };
        });
      }
      if (!variants.length) return { ok: false, error: 'Product ' + sku + ' has no variants — every product needs at least one variant. Nothing was changed.' };
      var badVariant = variants.some(function (v) { return !v.name || !v.skuSuffix; });
      if (badVariant) return { ok: false, error: 'Product ' + sku + ' has a variant missing a name or SKU suffix — nothing was changed.' };

      var gallery = parseJsonValue(rp.gallery, []);
      if (!Array.isArray(gallery)) gallery = [];
      var collection = rp.collection || (rp.collection_id ? (COLLECTION_ID_TO_NAME[rp.collection_id] || rp.collection_id) : '');
      var lensCompat = rp.lensCompatibility || rp.lens_compatibility || [];
      if (typeof lensCompat === 'string') { try { lensCompat = JSON.parse(lensCompat); } catch (e) { lensCompat = []; } }
      if (!Array.isArray(lensCompat)) lensCompat = [];
      next.push(normalizeProduct({
        sku: sku,
        name: rp.name,
        brand: rp.brand || DEFAULT_BRAND,
        category: rp.category || rp.category_id || 'eyeglasses',
        collection: collection,
        gender: rp.gender || 'unisex',
        shape: rp.shape || '',
        material: rp.material || '',
        color: rp.color || '',
        finish: rp.finish || '',
        price: Number(basePrice),
        compareAtPrice: rp.compare_at_price != null ? rp.compare_at_price : (rp.compareAtPrice != null ? rp.compareAtPrice : null),
        dimensions: rp.dimensions || '',
        weight: rp.weight || '',
        bridge: rp.bridge,
        temple: rp.temple,
        lensWidth: rp.lens_width != null ? rp.lens_width : rp.lensWidth,
        lensHeight: rp.lens_height != null ? rp.lens_height : rp.lensHeight,
        pantoscopicAngle: rp.pantoscopic_angle != null ? rp.pantoscopic_angle : rp.pantoscopicAngle,
        baseCurve: rp.base_curve != null ? rp.base_curve : rp.baseCurve,
        frameTotalWidth: rp.frame_total_width != null ? rp.frame_total_width : rp.frameTotalWidth,
        stock: stock,
        gallery: gallery,
        lensCompatibility: lensCompat.filter(function (x) { return LENS_OPTIONS.indexOf(x) !== -1; }),
        variants: variants,
        sourceConflict: rp.source_conflict != null ? rp.source_conflict : (rp.sourceConflict != null ? rp.sourceConflict : null),
        sourceConflictDetails: rp.source_conflict_details != null ? rp.source_conflict_details : (rp.sourceConflictDetails != null ? rp.sourceConflictDetails : null),
        prescriptionCompatibility: parseJsonValue(rp.prescription_compatibility != null ? rp.prescription_compatibility : rp.prescriptionCompatibility, {}),
        asset3D: parseJsonValue(rp.asset_3d != null ? rp.asset_3d : rp.asset3D, {}),
        assetVTO: parseJsonValue(rp.asset_vto != null ? rp.asset_vto : rp.assetVTO, {}),
        is_active: rp.is_active !== false
      }));
    }
    products = next;
    save();
    renderList();
    return { ok: true, count: next.length };
  }

  function applyImport() {
    var text = $('import-text').value;
    var errEl = $('import-error');
    errEl.textContent = '';
    if (!text.trim()) { errEl.textContent = 'Paste catalog JSON first.'; return; }
    var result = importCatalog(text);
    if (!result.ok) {
      errEl.textContent = result.error;
      showNotice('Import failed: ' + result.error, 'err');
      return;
    }
    $('import-panel').hidden = true;
    $('btn-import-toggle').setAttribute('aria-expanded', 'false');
    showNotice('Imported ' + result.count + ' products into this browser copy. The live shop is unchanged — export and load this into the database only through the owner-approved step.', 'ok');
  }

  // ---------- reset ----------
  function resetToShopCatalog() {
    if (!resetArmed) {
      resetArmed = true;
      $('btn-reset').textContent = 'Click again to confirm reset';
      showNotice('Reset will throw away ALL local edits and reload the 13 shop frames. Click “Reset to shop catalog” again to confirm.', 'err');
      resetTimer = setTimeout(function () {
        resetArmed = false;
        $('btn-reset').textContent = 'Reset to shop catalog';
      }, 8000);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    $('btn-reset').textContent = 'Reset to shop catalog';
    try {
      var n = seedFromShopCatalog();
      closeForm();
      renderList();
      showNotice('Reset done — reloaded ' + n + ' products from the shop catalog. Local edits were discarded.', 'ok');
    } catch (e) {
      showNotice('Reset failed: ' + e.message, 'err');
    }
  }

  // ---------- events ----------
  function toggleActive(sku) {
    var p = products.find(function (x) { return x.sku === sku; });
    if (!p) return;
    p.is_active = !p.is_active;
    save();
    renderList();
    showNotice(p.sku + ' is now ' + (p.is_active ? 'Active' : 'Deactivated') + ' (browser copy only).', 'ok');
  }

  function init() {
    var loaded;
    try { loaded = load(); }
    catch (e) {
      showNotice('Could not load the shop catalog: ' + e.message, 'err');
      $('product-count').textContent = 'Catalog failed to load.';
      return;
    }
    renderList();
    if (loaded.seeded) {
      showNotice('Loaded ' + loaded.count + ' products from the shop catalog into this browser copy. Edits here never touch the live shop.', 'ok');
    }

    ['search-input', 'filter-category', 'filter-gender', 'filter-shape', 'filter-material'].forEach(function (id) {
      $(id).addEventListener('input', renderList);
      $(id).addEventListener('change', renderList);
    });
    $('btn-add').addEventListener('click', function () { clearNotice(); openForm(null); });
    $('btn-cancel').addEventListener('click', closeForm);
    $('btn-add-variant').addEventListener('click', function () { addVariantRow({}); });
    $('product-form').addEventListener('submit', saveForm);
    $('product-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      var sku = btn.getAttribute('data-sku');
      if (btn.classList.contains('btn-edit')) {
        var p = products.find(function (x) { return x.sku === sku; });
        if (p) { clearNotice(); openForm(p); }
      } else if (btn.classList.contains('btn-toggle-active')) {
        toggleActive(sku);
      }
    });
    $('btn-export').addEventListener('click', exportCatalog);
    $('btn-import-toggle').addEventListener('click', function () {
      var panel = $('import-panel');
      panel.hidden = !panel.hidden;
      $('btn-import-toggle').setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) $('import-text').focus();
    });
    $('btn-import-cancel').addEventListener('click', function () {
      $('import-panel').hidden = true;
      $('btn-import-toggle').setAttribute('aria-expanded', 'false');
      $('import-error').textContent = '';
    });
    $('btn-import-apply').addEventListener('click', applyImport);
    $('btn-reset').addEventListener('click', resetToShopCatalog);
  }

  // Test hooks (read-only except import/reset, which the probes drive via UI anyway).
  window.__catalogAdmin = {
    getProducts: function () { return clone(products); },
    getStorageKey: function () { return STORAGE_KEY; },
    buildExport: buildExport,
    importCatalog: importCatalog,
    resetToShopCatalog: resetToShopCatalog
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
