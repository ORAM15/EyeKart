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
 *  - "Try @ Home": promotes EyeKart's EXISTING in-home offer (footer:
 *    "Select 4 frames for complimentary Nairobi In-Home Fitting") and
 *    the 28-point eye exam booking. No Lenskart numbers (7 frames,
 *    150+ frames) are copied — those are theirs, not EyeKart's.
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
  // frame, and reduced motion shows the composed pose only. Cards that
  // are plain <div>s (Try @ Home) get the ‹ › step buttons instead.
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
      return '<a class="ek-tile" data-path="eyeglasses-collection" href="#" style="background:#FDFBF6;border:1px solid #C9BFA6;border-radius:12px;padding:18px 16px;display:block;">' +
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
      return '<a class="ek-tile" data-path="eyeglasses-collection" href="#" style="background:#FDFBF6;border:1px solid #C9BFA6;border-radius:12px;padding:18px 16px;display:block;">' +
        stageHtml(famFirst[fam], 120) +
        '<span class="ek-tile-title" style="font-family:Georgia,serif;font-size:22px;font-weight:700;">' + esc(fam) + '</span>' +
        '<span class="ek-tile-sub" style="display:block;color:#666;margin-top:4px;">' + mats[fam].count + ' frame' + (mats[fam].count === 1 ? '' : 's') + '</span>' +
        '<span class="ek-tile-note" style="display:block;color:#6E6250;font-size:13px;margin-top:6px;">' + esc(mats[fam].example) + '</span></a>';
    }).join('');

    // The Try @ Home fitting card carries a live 3D frame (EK-902, the
    // hero frame) that turns slowly — the fitting, shown.
    var heroProd = null;
    for (var hi = 0; hi < products.length; hi++) {
      if (products[hi].sku === 'EK-902') { heroProd = products[hi]; break; }
    }
    if (!heroProd) heroProd = products[0];
    var tryAtHome =
      '<section id="ek-try-at-home" class="w-full py-16" style="scroll-margin-top:140px;background:#0b1c30;color:#fff;"><div class="max-w-7xl mx-auto px-gutter">' +
      '<p class="ek-eyebrow" style="color:#9fb3c8;">Try @ Home</p>' +
      '<h2 class="ek-display" style="font-size:clamp(32px,5vw,54px);font-weight:700;margin:8px 0;">We come to you.</h2>' +
      '<p style="color:#cbd5e1;max-width:640px;">The eye test and the fitting, at your home or office in Nairobi — no clinic trip required.</p>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-top:24px;">' +
      '<div style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:22px;"><h3 style="font-family:Georgia,serif;font-size:22px;">Free Eye Test</h3>' +
      '<p style="color:#cbd5e1;margin-top:8px;">Book the 28-point optical exam at home, performed by EyeKart clinicians.</p>' +
      '<a data-path="book-eye-test" href="#" style="display:inline-block;margin-top:14px;background:#fff;color:#0b1c30;font-weight:700;padding:10px 18px;border-radius:8px;">Book Appointment →</a></div>' +
      '<div style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:22px;"><h3 style="font-family:Georgia,serif;font-size:22px;">Try Before You Buy</h3>' +
      stageHtml(heroProd, 150, true) +
      '<p style="color:#cbd5e1;margin-top:12px;">Select 4 frames for complimentary Nairobi in-home fitting, and choose with them on your own face.</p>' +
      '<a data-path="eyeglasses-collection" href="#" style="display:inline-block;margin-top:14px;background:#fff;color:#0b1c30;font-weight:700;padding:10px 18px;border-radius:8px;">Choose Your 4 Frames →</a></div>' +
      '</div></div></section>';

    var wrap = document.createElement('div');
    wrap.innerHTML =
      sectionHtml('Find Your Shape', 'Find your shape.', 'Not sure where to start? Narrow by the silhouette that suits your face — every count below is a real frame in the catalog.', shapeTiles) +
      sectionHtml('Material Stories', 'Material stories.', 'What a frame is made of decides how it feels all day. These are the material families EyeKart actually stocks.', matTiles) +
      tryAtHome;
    hero.parentNode.insertBefore(wrap, hero.nextSibling);
    // Carousel arrows glide the row smoothly instead of jumping.
    wrap.querySelectorAll('.ek-car-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var row = btn.closest('section').querySelector('.ek-carousel');
        if (row) row.scrollBy({ left: parseInt(btn.getAttribute('data-dir'), 10) * 320, behavior: 'smooth' });
      });
    });

    // Header nav entry for the new section (plain anchor: the SPA router
    // only intercepts [data-path] links, so this scrolls normally).
    var navRow = document.querySelector('header nav + div, header .flex.items-center.gap-5');
    if (navRow && !document.getElementById('ek-try-at-home-link')) {
      var a = document.createElement('a');
      a.id = 'ek-try-at-home-link';
      a.href = '#ek-try-at-home';
      a.className = 'flex items-center gap-1.5 font-label-md text-label-md text-secondary hover:text-cyan-accent transition-colors';
      a.innerHTML = '<span class="material-symbols-outlined text-[18px]">home</span><span>Try @ Home</span>';
      navRow.insertBefore(a, navRow.firstChild);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
