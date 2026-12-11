/* EyeKart Lenskart-oriented discovery sections (homepage only).
 *
 * Patterns borrowed from lenskart.com, adapted to EyeKart's real data:
 *  - "Find your shape": shape tiles derived from catalog-data.js shapes
 *    (counts are real; tiles link to the catalog page).
 *  - "Material stories": material families derived by keyword from the
 *    catalog's own material strings. No thickness figures are claimed:
 *    Lenskart publishes thicknesses (e.g. Titanium TI - 0.6 MM) for its
 *    own materials; EyeKart's catalog carries no such measurements, so
 *    none are shown here.
 *  - "Try @ Home": REMOVED by F06 (Wave 2, 2026-12-03). It promoted an
 *    in-home eye test and in-home frame fitting the owner has not
 *    confirmed as real operations ("Book the 28-point optical exam at
 *    home" / "Select 4 frames for complimentary Nairobi in-home
 *    fitting"). Until the owner confirms real home-visit operations the
 *    section and its header nav link stay hidden — see
 *    docs/enterprise/TASKS.md F06. The account Home Try-On Trial Box
 *    (a saved-on-device shortlist) is unchanged except for an honest
 *    "not currently available" note (assets/js/account-engine.js).
 */
(function (global) {
  var SHAPE_NAMES = {
    'round': 'Round', 'octagonal': 'Octagonal', 'aviator': 'Aviator',
    'browline': 'Browline', 'square': 'Square', 'cat-eye': 'Cat Eye',
    'rimless': 'Rimless', 'rectangle': 'Rectangle',
    'semi-rimless': 'Semi-Rimless', 'wayfarer': 'Wayfarer',
    'geometric': 'Geometric', 'clubmaster': 'Clubmaster'
  };

  function familyOf(material) {
    var m = (material || '').toLowerCase();
    if (m.indexOf('titanium') !== -1) return 'Titanium';
    if (m.indexOf('acetate') !== -1 || m.indexOf('mazzucchelli') !== -1) return 'Acetate';
    if (m.indexOf('horn') !== -1) return 'Horn';
    if (m.indexOf('nylon') !== -1) return 'Nylon';
    if (m.indexOf('polymer') !== -1 || m.indexOf('tr90') !== -1) return 'Memory Polymer';
    if (m.indexOf('steel') !== -1 || m.indexOf('stainless') !== -1) return 'Stainless Steel';
    return 'Atelier Blends';
  }

  // B4: home-tile route keys (eyekart-router.js RouteMap). Each tile
  // navigates to the catalog with its own filter applied — the old
  // data-path="eyeglasses-collection" on every tile meant ?cat=eyeglasses
  // with no shape/material at all.
  var MATERIAL_ROUTES = {
    'Titanium': 'material-titanium',
    'Acetate': 'material-acetate',
    'Horn': 'material-horn',
    'Memory Polymer': 'material-tr90',
    'Atelier Blends': 'material-atelier'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  }

  // Catalog default finishes (same map as the Atelier Shelf: the
  // catalog's first variant is NOT always the default — EK-902's first
  // variant is pale champagne, its default is Matte Obsidian Black).
  // Any other product uses its own first variant colour.
  var DEFAULT_TINTS = {
    'EK-902': '#202224', 'EK-804': '#E5C158',
    'EK-102': '#6E3900', 'EK-915': '#D4AF37'
  };

  function tintFor(p) {
    if (!p) return null;
    if (DEFAULT_TINTS[p.sku]) return DEFAULT_TINTS[p.sku];
    if (Array.isArray(p.variants) && p.variants[0] && p.variants[0].colorHex) return p.variants[0].colorHex;
    return null;
  }

  function modelOf(p) {
    return (p && p.asset3D && p.asset3D.modelUrl) || null;
  }

  // A live 3D stage for a tile or card. The stage is hydrated by
  // eyekart-section-3d.js (one shared renderer, turntable pose). Tiles
  // are links, so no turn buttons live inside them — hovering turns the
  // frame, and reduced motion shows the composed pose only.
  function stageHtml(p, heightPx, withTurn) {
    var url = modelOf(p);
    if (!url) return '';
    var tint = tintFor(p);
    var turn = withTurn ?
      '<button type="button" data-ek-3d-turn="-1" aria-label="Turn frame left" style="position:absolute;bottom:8px;left:8px;z-index:2;width:28px;height:28px;border-radius:9999px;background:rgba(11,18,32,0.72);color:#fff;border:1px solid rgba(255,255,255,0.25);font-weight:700;cursor:pointer;">‹</button>' +
      '<button type="button" data-ek-3d-turn="1" aria-label="Turn frame right" style="position:absolute;bottom:8px;right:8px;z-index:2;width:28px;height:28px;border-radius:9999px;background:rgba(11,18,32,0.72);color:#fff;border:1px solid rgba(255,255,255,0.25);font-weight:700;cursor:pointer;">›</button>' : '';
    return '<div class="ek-tile-stage" data-ek-3d data-ek-3d-mode="turntable" data-model="' + esc(url) + '"' +
      (tint ? ' data-tint="' + esc(tint) + '"' : '') +
      ' style="position:relative;height:' + (heightPx || 120) + 'px;overflow:hidden;border-radius:10px;">' +
      '<canvas data-ek-3d-canvas aria-label="3D view of ' + esc(p.name || p.sku || 'frame') + '" style="position:absolute;inset:0;width:100%;height:100%;display:block;"></canvas>' +
      '<div data-ek-3d-fallback class="hidden" style="position:absolute;inset:0;align-items:center;justify-content:center;color:#888;font-size:13px;">3D preview unavailable</div>' +
      turn + '</div>';
  }

  function sectionHtml(eyebrow, title, sub, inner) {
    // Gliding snap carousel with arrow buttons (Lenskart shape-row
    // pattern), replacing the static grid: rows should slide, not jump.
    return '<section class="w-full py-16 ek-warm"><div class="max-w-7xl mx-auto px-gutter">' +
      '<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;">' +
      '<div><p class="ek-eyebrow">' + eyebrow + '</p>' +
      '<h2 class="ek-display" style="font-size:clamp(32px,5vw,54px);font-weight:700;margin:8px 0;">' + title + '</h2>' +
      '<p style="color:#555;max-width:640px;">' + sub + '</p></div>' +
      '<div style="display:flex;gap:8px;"><button type="button" class="ek-car-btn" data-dir="-1" aria-label="Scroll row left">‹</button>' +
      '<button type="button" class="ek-car-btn" data-dir="1" aria-label="Scroll row right">›</button></div></div>' +
      '<div class="ek-carousel" style="margin-top:24px;">' + inner + '</div>' +
      '</div></section>';
  }

  function init() {
    var svc = global.CatalogService;
    if (!svc || !svc.getAll) return;
    var hero = document.querySelector('main section');
    if (!hero || document.getElementById('ek-shape-section')) return;
    var products = svc.getAll().filter(function (p) { return p && p.sku; });
    if (!products.length) return;

    // Shapes with real counts. Each tile shows a live 3D frame of the
    // first catalog product in that shape, turning slowly — except the
    // square tile: the first square (EK-308) displays its first variant
    // Crystal Lucent #F4F3F0, effectively white on a light tile, so the
    // frame is invisible. The square tile instead shows EK-420 (Olive
    // Green #2C3E2D), a real square frame from the catalog. Display
    // choice only — catalog data, counts and prices are unchanged.
    var shapes = {};
    var shapeFirst = {};
    products.forEach(function (p) {
      if (p.shape) {
        shapes[p.shape] = (shapes[p.shape] || 0) + 1;
        if (!shapeFirst[p.shape]) shapeFirst[p.shape] = p;
      }
    });
    var SQUARE_REP_SKU = 'EK-420';
    var shapeTiles = Object.keys(shapes).sort().map(function (shape) {
      var label = SHAPE_NAMES[shape] || shape;
      var rep = shapeFirst[shape];
      if (shape === 'square') {
        for (var k = 0; k < products.length; k++) {
          if (products[k].sku === SQUARE_REP_SKU) { rep = products[k]; break; }
        }
      }
      return '<a class="ek-tile" data-path="shape-' + esc(shape) + '" href="#" style="background:#FDFBF6;border:1px solid #C9BFA6;border-radius:12px;padding:18px 16px;display:block;">' +
        stageHtml(rep, 120) +
        '<span class="ek-tile-title" style="font-family:Georgia,serif;font-size:22px;font-weight:700;">' + esc(label) + '</span>' +
        '<span class="ek-tile-sub" style="display:block;color:#666;margin-top:4px;">' + shapes[shape] + ' frame' + (shapes[shape] === 1 ? '' : 's') + ' · Explore →</span></a>';
    }).join('');

    // Material families with a real example line each. Each tile shows a
    // live 3D frame in that material family's finish.
    var mats = {};
    var famFirst = {};
    products.forEach(function (p) {
      var fam = familyOf(p.material);
      if (!mats[fam]) { mats[fam] = { count: 0, example: p.material || '' }; famFirst[fam] = p; }
      mats[fam].count += 1;
    });
    var matTiles = Object.keys(mats).sort().map(function (fam) {
      return '<a class="ek-tile" data-path="' + (MATERIAL_ROUTES[fam] || 'catalog') + '" href="#" style="background:#FDFBF6;border:1px solid #C9BFA6;border-radius:12px;padding:18px 16px;display:block;">' +
        stageHtml(famFirst[fam], 120) +
        '<span class="ek-tile-title" style="font-family:Georgia,serif;font-size:22px;font-weight:700;">' + esc(fam) + '</span>' +
        '<span class="ek-tile-sub" style="display:block;color:#666;margin-top:4px;">' + mats[fam].count + ' frame' + (mats[fam].count === 1 ? '' : 's') + '</span>' +
        '<span class="ek-tile-note" style="display:block;color:#6E6250;font-size:13px;margin-top:6px;">' + esc(mats[fam].example) + '</span></a>';
    }).join('');

    var wrap = document.createElement('div');
    wrap.innerHTML =
      sectionHtml('Find Your Shape', 'Find your shape.', 'Not sure where to start? Narrow by the silhouette that suits your face — every count below is a real frame in the catalog.', shapeTiles) +
      sectionHtml('Material Stories', 'Material stories.', 'What a frame is made of decides how it feels all day. These are the material families Spexlens actually stocks.', matTiles);
    // F06: no Try @ Home section — see the file header. Home-visit
    // operations are not confirmed, so the section stays hidden.
    hero.parentNode.insertBefore(wrap, hero.nextSibling);
    // Carousel arrows glide the row smoothly instead of jumping.
    wrap.querySelectorAll('.ek-car-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var row = btn.closest('section').querySelector('.ek-carousel');
        if (row) row.scrollBy({ left: parseInt(btn.getAttribute('data-dir'), 10) * 320, behavior: 'smooth' });
      });
    });
    // B4: these tiles are injected after the runtime's bindLinks() ran on
    // DOMContentLoaded (this script loads after eyekart-runtime.js, and
    // both listen for the same event), so the router never bound them —
    // a tap fell through to the bare href="#" and only added "#" to the
    // URL. Re-bind now that the tiles exist; bindLinks() is idempotent
    // (already-bound elements carry __eyekart_bound).
    if (global.EyeKartRouter && global.EyeKartRouter.bindLinks) global.EyeKartRouter.bindLinks();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
