/**
 * EyeKart Master Application Runtime Bootstrap
 * Non-destructive binding layer activating all approved Stitch panels.
 * Conforms to Protocol v1.1, Phase 2.0 Core Commerce State.
 */
(function (global) {
  'use strict';

  function initEyeKartRuntime() {
    console.info('[EyeKart Runtime] Initializing non-destructive runtime layer...');

    const DOMMap = global.EyeKartDOMMap || {};

    // 0. F02: breadcrumbs on inner pages (before bindLinks, so the injected
    // Home link is bound by the router like every other nav link).
    try {
      bootstrapBreadcrumbs();
    } catch (bcErr) {
      console.warn('[EyeKart Runtime] Breadcrumb warning:', bcErr);
    }

    // 0a. QA11: reveal icon glyphs once the icon font is ready. The
    // design system reserves a 1em box per icon, so the layout never
    // moves when the font arrives; this hook only controls WHEN the
    // glyphs become visible, so no partial ligature text flashes in the
    // reserved box. Backstops: window load + 3s, so icons still appear
    // if the font is blocked or document.fonts is unavailable.
    try {
      var revealIcons = function () {
        if (typeof document !== 'undefined' && document.documentElement) document.documentElement.classList.add('ek-icons-ready');
      };
      if (typeof document !== 'undefined' && document.fonts && document.fonts.load) {
        document.fonts.load('24px "Material Symbols Outlined"', 'search').then(revealIcons, revealIcons);
      }
      if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('load', revealIcons);
      setTimeout(revealIcons, 3000);
    } catch (iconErr) {
      console.warn('[EyeKart Runtime] Icon reveal warning:', iconErr);
    }

    // 0b. F02: mega-menu aria-expanded state (hover/focus/Escape).
    try {
      initNavA11y();
    } catch (navErr) {
      console.warn('[EyeKart Runtime] Nav a11y warning:', navErr);
    }

    // 0c. NAV-1: hide-on-scroll header + mobile navigation drawer.
    // Runs BEFORE the router binds links (step 1), so the drawer's cloned
    // links (which carry data-path) are bound like every other nav link.
    try {
      initNavbar();
    } catch (navBarErr) {
      console.warn('[EyeKart Runtime] Navbar warning:', navBarErr);
    }

    // 1. Initialize Universal Router & Link Bindings
    try {
      if (global.EyeKartRouter) {
        global.EyeKartRouter.bindLinks();
      }
    } catch (err) {
      console.warn('[EyeKart Runtime] Router binding error:', err);
    }

    // 2. Global Reactive Subscriptions (Cart & Wishlist Badges)
    try {
      if (global.EyeKartStore) {
        global.EyeKartStore.subscribe('cart', updateGlobalCartBadges);
        global.EyeKartStore.subscribe('wishlist', updateGlobalWishlistBadges);
      }
    } catch (storeErr) {
      console.warn('[EyeKart Runtime] Store subscription error:', storeErr);
    }

    // 3. Identify Current Active Panel
    const pathname = window.location.pathname.replace(/\\/g, '/');

    // Panel Detection & Module Bootstrapping
    try {
      if (pathname.includes('eyekart_grand_optical_homepage') || pathname.endsWith('/') || pathname.endsWith('index.html')) {
        bootstrapHomepage(DOMMap.homepage);
      } else if (pathname.includes('eyekart_optical_catalog_faceted_filters')) {
        if (global.CatalogService?.ready) {
          void global.CatalogService.ready.then(() => {
            global.EyeKartRouter?.bindLinks();
            bootstrapCatalog(DOMMap.catalog);
          });
        } else {
          bootstrapCatalog(DOMMap.catalog);
        }
      } else if (pathname.includes('eyekart_3d_product_detail_studio')) {
        if (global.EyeKart3DStudio) global.EyeKart3DStudio.init();
      } else if (pathname.includes('eyekart_optical_catalog_quick_view_dimension_blueprint')) {
        bootstrapQuickViewBlueprint();
      } else if (pathname.includes('eyekart_live_camera_virtual_try_on_vto_studio') ||
                 pathname.includes('eyekart_vto_calibration_pd_biometric_scanner') ||
                 pathname.includes('eyekart_split_screen_comparison_vto') ||
                 pathname.includes('eyekart_mobile_split_screen_vto') ||
                 pathname.includes('eyekart_catalog_collection_live_try_on_studio')) {
        if (global.EyeKartVTO) global.EyeKartVTO.init();
      } else if (pathname.includes('eyekart_precision_lens_configurator')) {
        if (global.EyeKartLensEngine) global.EyeKartLensEngine.init();
      } else if (pathname.includes('eyekart_clinic_appointment_28_point_eye_exam_booking')) {
        if (global.EyeKartBooking) global.EyeKartBooking.init();
      } else if (pathname.includes('eyekart_desktop_m_pesa_express_checkout') ||
                 pathname.includes('eyekart_mobile_m_pesa_stk_push_checkout') ||
                 pathname.includes('eyekart_m_pesa_payment_verified_live_courier_dispatch') ||
                 pathname.includes('eyekart_order_confirmation_live_nairobi_courier_tracking') ||
                 pathname.includes('eyekart_kra_etr_tax_invoice') ||
                 pathname.includes('eyekart_corporate_optical_insurance') ||
                 pathname.includes('eyekart_claim_approved_electronic_pre_auth')) {
        if (global.EyeKartMPESA) global.EyeKartMPESA.init();
      } else if (pathname.includes('eyekart_customer_account_orders')) {
        if (global.EyeKartAccount) global.EyeKartAccount.init();
      } else if (pathname.includes('eyekart_optical_comparison_matrix')) {
        bootstrapComparisonMatrix();
      } else if (pathname.includes('eyekart_clinical_examination_report_precision_diopter_summary')) {
        bootstrapClinicalReport();
      } else if (pathname.includes('eyekart_integrated_spatial_optical_master')) {
        bootstrapSpatialMaster();
      }
    } catch (panelErr) {
      console.warn('[EyeKart Runtime] Panel-specific bootstrap warning:', panelErr);
    }

    // 4. Global Search "KSh Finder" Binding
    try {
      bindGlobalSearch(DOMMap.global);
    } catch (searchErr) {
      console.warn('[EyeKart Runtime] Global search binding warning:', searchErr);
    }

    console.info('[EyeKart Runtime] Runtime bindings successfully attached.');
  }

  // --- Universal Header Cart Badge Sync ---
  function updateGlobalCartBadges(cart) {
    const count = global.EyeKartStore ? global.EyeKartStore.getCartCount() : (cart?.items?.length || 0);
    const cartLinks = document.querySelectorAll('a[data-path="cart"], a[data-path="cart-bag"]');
    cartLinks.forEach(link => {
      const badge = link.querySelector('.rounded-full, [class*="rounded-full"], [class*="bg-mpesa-green"], [class*="bg-secondary"]');
      if (badge) {
        badge.textContent = String(count);
        if (link.dataset.badgeLabel) link.setAttribute('aria-label', `${link.dataset.badgeLabel}, ${count}`);
        badge.style.display = count > 0 ? '' : 'none';
      }
    });
  }

  // --- Universal Header Wishlist Badge Sync ---
  function updateGlobalWishlistBadges(wishlist) {
    const count = global.EyeKartStore ? global.EyeKartStore.getWishlistCount() : (wishlist?.length || 0);
    const wishlistLinks = document.querySelectorAll('a[data-path="wishlist"]');
    wishlistLinks.forEach(link => {
      const badge = link.querySelector('.rounded-full, [class*="rounded-full"], [class*="bg-mpesa-green"], [class*="bg-secondary"]');
      if (badge) {
        badge.textContent = String(count);
        if (link.dataset.badgeLabel) link.setAttribute('aria-label', `${link.dataset.badgeLabel}, ${count}`);
      }
    });
  }

  // --- Homepage Bootstrap ---
  function bootstrapHomepage(dom) {
    dom = dom || {};

    // Initialize Cinematic 3D Engine
    try {
      if (global.EyeKartCinematic3D) {
        global.EyeKartCinematic3D.init();
      }
    } catch (e3dErr) {
      console.warn('[EyeKart Runtime] Cinematic 3D init warning:', e3dErr);
    }

    // Caliper Dimension HUD Toggle
    const caliperBtn = document.querySelector(dom.btnDimensionHud || '#btn-dimension-hud');
    const caliperOverlay = document.querySelector(dom.caliperOverlay || '#caliper-overlay');
    if (caliperBtn && caliperOverlay && !caliperBtn.__eyekart_bound) {
      caliperBtn.__eyekart_bound = true;
      caliperBtn.addEventListener('click', (e) => {
        e.preventDefault();
        caliperOverlay.classList.toggle('hidden');
      });
    }

    // Swatch finish buttons
    const swatches = document.querySelectorAll(dom.swatches || '.swatch-btn, [data-finish]');
    const finishLabel = document.querySelector(dom.heroFinishName || '#hero-finish-name');
    const skuLabel = document.querySelector(dom.heroModelSku || '#hero-model-sku');

    swatches.forEach(btn => {
      if (btn.__eyekart_bound) return;
      btn.__eyekart_bound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const finish = btn.getAttribute('data-finish') || 'Obsidian Black';
        const sku = btn.getAttribute('data-sku') || 'KIBERA TITANIUM — SERIE 01';
        if (finishLabel) finishLabel.textContent = finish;
        if (skuLabel) skuLabel.textContent = sku;
        if (global.EyeKartStore) {
          global.EyeKartStore.setSelectedSku('EK-902');
          global.EyeKartStore.state.activeVariant = finish;
        }
      });
    });

    // Homepage Clinic Booking Form
    const clinicForm = document.querySelector(dom.clinicBookingForm || '#clinic-booking-form');
    if (clinicForm && global.EyeKartBooking) {
      global.EyeKartBooking.init();
    }
  }

  // --- Catalog Faceted Filter Bootstrap ---
  function bootstrapCatalog(dom) {
    dom = dom || {};
    const bridgeSlider = document.querySelector(dom.bridgeSlider || 'input[type="range"]');
    const bridgeDisplay = document.querySelector(dom.bridgeDisplay || '#bridgeValueDisplay');
    const priceSlider = document.querySelectorAll('input[type="range"]')[1];
    const productCards = Array.from(document.querySelectorAll(dom.cards || '[data-sku]'));
    const gridContainer = productCards[0]?.parentElement || null;

    // Cache initial order for resetting
    const initialCardsOrder = [...productCards];

    // State of active filters
    let activeFilters = {
      query: '',
      gender: 'all',
      categories: [],
      collections: [],
      materials: [],
      shapes: [],
      width: 'all',
      bridge: 0,
      priceMax: 38000,
      progressive: false
    };

    // F03: the full-rim shape set — every shape except rimless /
    // semi-rimless. Shared by the Full Rim checkbox, the chip renderer and
    // the filter-count computation so all three agree.
    const FULL_RIM_SHAPES = ['round', 'square', 'aviator', 'cat-eye', 'browline', 'rectangle', 'octagonal'];

    // 1. Read URL query parameters (?q=..., ?cat=..., ?material=..., ?coll=...).
    // F03: extracted so back/forward (popstate) can re-read the URL the
    // same way the first load does. Multi-value facets use repeated params
    // (?cat=eyeglasses&cat=sunglasses); single values keep working (F02).
    function readUrlFilters() {
      const next = {
        query: '', gender: 'all', categories: [], collections: [],
        materials: [], shapes: [], width: 'all', bridge: 0,
        priceMax: 38000, progressive: false
      };
      let page = null;
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        const qParam = params.get('q');
        const catParam = params.getAll('cat');
        const matParam = params.getAll('material');
        const collParam = params.get('coll');
        // F02: the "Nairobi Edit" menu link (?coll=nairobi) filters to the
        // frames whose collection name contains the value — "The Nairobi
        // Precision Series" (EK-902, EK-804) and "Nairobi Tech" (EK-204).
        // Unknown collection values match nothing, like an unknown category.
        if (collParam) {
          next.collections.push(collParam.toLowerCase());
        }

        if (qParam) {
          next.query = qParam.trim();
          const searchInputs = document.querySelectorAll('input[placeholder*="Search" i]');
          searchInputs.forEach(inp => { inp.value = next.query; });
        }
        catParam.forEach(c => { if (c) next.categories.push(c.toLowerCase()); });
        matParam.forEach(m => { if (m) next.materials.push(m.toLowerCase()); });
        const genderParam = params.get('gender');
        if (genderParam && ['men', 'women', 'teens', 'unisex'].includes(genderParam.toLowerCase())) {
          next.gender = genderParam.toLowerCase();
        }
        const widthParam = params.get('width');
        if (widthParam && ['narrow', 'medium', 'wide'].includes(widthParam.toLowerCase())) {
          next.width = widthParam.toLowerCase();
        }
        const shapeParams = params.getAll('shape');
        const knownShapes = ['round', 'square', 'aviator', 'cat-eye', 'browline', 'rectangle', 'rimless', 'semi-rimless', 'octagonal'];
        shapeParams.forEach(sp => {
          if (sp && knownShapes.includes(sp.toLowerCase()) && !next.shapes.includes(sp.toLowerCase())) {
            next.shapes.push(sp.toLowerCase());
          }
        });
        if (params.get('progressive') === '1') next.progressive = true;
        const bridgeParam = parseInt(params.get('bridge') || '', 10);
        if (!isNaN(bridgeParam) && bridgeParam > 15 && bridgeParam <= 23) next.bridge = bridgeParam;
        const priceParam = parseInt(params.get('priceMax') || '', 10);
        if (!isNaN(priceParam) && priceParam >= 3500 && priceParam < 38000) next.priceMax = priceParam;
        const pageParam = parseInt(params.get('page') || '', 10);
        if (!isNaN(pageParam) && pageParam >= 1) page = pageParam;
      }
      return { filters: next, page };
    }

    // F03: write the live filter state back into the address bar so a
    // filtered view is shareable and survives back/forward (the router
    // re-reads these keys on load). replaceState, not pushState — typing
    // in search must not fill the history with one entry per keystroke.
    // Owned keys are rebuilt from state; any other query param is passed
    // through untouched.
    const URL_KEYS = ['q', 'cat', 'material', 'coll', 'gender', 'width', 'shape', 'progressive', 'page', 'bridge', 'priceMax'];
    let suppressUrlSync = true; // set while the initial URL is being applied
    function syncUrlFromFilters() {
      if (suppressUrlSync) return;
      if (typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
      try {
        const params = new URLSearchParams(window.location.search);
        URL_KEYS.forEach(k => params.delete(k));
        if (activeFilters.query) params.set('q', activeFilters.query);
        activeFilters.categories.forEach(c => params.append('cat', c));
        activeFilters.materials.forEach(m => params.append('material', m));
        activeFilters.collections.forEach(c => params.append('coll', c));
        if (activeFilters.gender && activeFilters.gender !== 'all') params.set('gender', activeFilters.gender);
        if (activeFilters.width && activeFilters.width !== 'all') params.set('width', activeFilters.width);
        activeFilters.shapes.forEach(s => params.append('shape', s));
        if (activeFilters.progressive) params.set('progressive', '1');
        if (activeFilters.bridge > 15) params.set('bridge', String(activeFilters.bridge));
        if (activeFilters.priceMax < 38000) params.set('priceMax', String(activeFilters.priceMax));
        const pg = (global.EyeKartCatalogPagination && global.EyeKartCatalogPagination.getPage) ?
          global.EyeKartCatalogPagination.getPage() : 1;
        if (pg > 1) params.set('page', String(pg));
        const qs = params.toString();
        window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
      } catch (e) { /* URL sync is best-effort; filters still apply. */ }
    }

    const initialUrl = readUrlFilters();
    Object.assign(activeFilters, initialUrl.filters);
    // F03: an explicit ?page=N deep link is recorded here and applied at
    // the END of this bootstrap, after the first filter pass. Applying it
    // here would be undone by that pass (it resets pagination to page 1),
    // and a cross-script global handoff is unreliable: this bootstrap is
    // deferred to DOMContentLoaded while the actions layer initialises
    // synchronously, so the actions layer would read the handoff before
    // it was ever written. The runtime owns the initial page; the actions
    // layer owns slicing (setPage applies).
    const initialPage = (initialUrl.page && initialUrl.page > 1) ? initialUrl.page : null;

    // F03: filter drawer (mobile). Below lg the sidebar becomes a fixed
    // overlay drawer; on lg+ it is the always-visible sticky sidebar and
    // the trigger button is hidden by CSS (eyekart-editorial.css).
    const drawerBtn = document.getElementById('catalogFilterDrawerBtn');
    const drawerSidebar = document.getElementById('catalogFilterSidebar');
    const drawerBackdrop = document.getElementById('catalogFilterBackdrop');
    let drawerLastFocus = null;
    function setFilterDrawer(open) {
      if (!drawerSidebar || !drawerBtn) return;
      document.body.classList.toggle('ek-filter-drawer-open', open);
      drawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (drawerBackdrop) drawerBackdrop.hidden = !open;
      if (open) {
        drawerLastFocus = document.activeElement;
        const first = drawerSidebar.querySelector('button, input, select, a[href]');
        if (first) {
          // F03: the drawer slides in over 280ms and is visibility:hidden
          // until the transition runs — focusing immediately is refused
          // by the browser. Focus once the transition ends, with a
          // timeout fallback (covers reduced-motion, where no
          // transitionend fires).
          let focused = false;
          const doFocus = () => { if (!focused) { focused = true; first.focus(); } };
          drawerSidebar.addEventListener('transitionend', doFocus, { once: true });
          setTimeout(doFocus, 320);
        }
      } else if (drawerLastFocus && drawerLastFocus.focus) {
        drawerLastFocus.focus();
      }
    }
    if (drawerBtn && drawerSidebar) {
      drawerBtn.addEventListener('click', () => setFilterDrawer(!document.body.classList.contains('ek-filter-drawer-open')));
      const drawerCloseBtn = document.getElementById('catalogFilterDrawerClose');
      if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', () => setFilterDrawer(false));
      if (drawerBackdrop) drawerBackdrop.addEventListener('click', () => setFilterDrawer(false));
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.body.classList.contains('ek-filter-drawer-open')) setFilterDrawer(false);
      });
    }
    global.EyeKartCatalogDrawer = {
      open: () => setFilterDrawer(true),
      close: () => setFilterDrawer(false),
      isOpen: () => document.body.classList.contains('ek-filter-drawer-open')
    };

    // F03: error state — if catalog-data.js failed to load, filters,
    // counts and stock cannot be trusted. The static cards still show,
    // but the shopper gets an honest error + retry instead of silently
    // dead filters.
    function showCatalogError() {
      if (!gridContainer || document.getElementById('catalog-error-state')) return;
      const err = document.createElement('div');
      err.id = 'catalog-error-state';
      err.className = 'col-span-full py-10 flex flex-col items-center justify-center text-center p-8 bg-surface-cream/50 rounded-xl border border-outline-variant/30 space-y-3';
      err.setAttribute('role', 'alert');
      err.innerHTML = `
        <span class="material-symbols-outlined text-[40px] text-outline">cloud_off</span>
        <h3 class="font-headline-sm text-headline-sm text-primary font-semibold">Catalog data couldn't load</h3>
        <p class="font-body-sm text-body-sm text-on-surface-variant max-w-md">Filters, counts and stock levels are unavailable right now. The frames below are still shown — check your connection and try again.</p>
        <button type="button" id="btn-catalog-retry" class="mt-2 px-5 py-2 rounded bg-primary text-optical-white font-label-md text-label-md hover:bg-graphite transition-all shadow-sm">Retry</button>
      `;
      gridContainer.insertBefore(err, gridContainer.firstChild);
      const retry = err.querySelector('#btn-catalog-retry');
      if (retry) retry.addEventListener('click', () => window.location.reload());
    }
    if (!global.CatalogService || !global.CatalogService.getAll) {
      showCatalogError();
      return;
    }

    let searchTimer;
    let searchController;
    let searchMatches = null;
    let resolvedQuery;
    function fetchSearchResults() {
      clearTimeout(searchTimer);
      searchController?.abort();
      if (!activeFilters.query || document.documentElement.hasAttribute('data-spexlens-browse')) {
        searchMatches = null;
        resolvedQuery = undefined;
        return;
      }
      const query = activeFilters.query;
      searchTimer = setTimeout(async () => {
        searchController = new AbortController();
        try {
          const params = new URLSearchParams({ search: query });
          const response = await fetch('/api/products?' + params, {
            signal: searchController.signal, credentials: 'same-origin', cache: 'no-store'
          });
          if (!response.ok) return;
          const { data } = await response.json();
          if (query !== activeFilters.query || !Array.isArray(data)) return;
          searchMatches = new Set(data.map(frame => frame.sku));
          resolvedQuery = query;
          applyCatalogFilters();
        } catch {
          // The already rendered catalog still supports local search offline.
        }
      }, 180);
    }

    // 2. Search Input Binding on Page
    const searchInputs = document.querySelectorAll('input[placeholder*="Search" i]');
    searchInputs.forEach(input => {
      if (input.__eyekart_bound_catalog) return;
      input.__eyekart_bound_catalog = true;
      input.addEventListener('input', (e) => {
        activeFilters.query = e.target.value.trim();
        applyCatalogFilters();
        fetchSearchResults();
      });
    });

    fetchSearchResults();

    // 3. Bridge Slider Filter
    if (bridgeSlider && !bridgeSlider.__eyekart_bound) {
      bridgeSlider.__eyekart_bound = true;
      bridgeSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        if (bridgeDisplay) bridgeDisplay.textContent = `${val} mm`;
        activeFilters.bridge = val;
        applyCatalogFilters();
      });
    }

    // 4. Price Slider Filter
    if (priceSlider && !priceSlider.__eyekart_bound) {
      priceSlider.__eyekart_bound = true;
      priceSlider.addEventListener('input', (e) => {
        activeFilters.priceMax = parseInt(e.target.value, 10);
        applyCatalogFilters();
      });
    }

    // 5. Sidebar Checkboxes (Category, Style, Material, Prescription)
    const filterCheckboxes = document.querySelectorAll('aside input[type="checkbox"]');
    filterCheckboxes.forEach(cb => {
      if (cb.__eyekart_bound) return;
      cb.__eyekart_bound = true;
      cb.addEventListener('change', () => {
        extractCheckboxFilters();
        applyCatalogFilters();
      });
    });

    function extractCheckboxFilters() {
      const checkedLabels = Array.from(filterCheckboxes)
        .filter(c => c.checked)
        .map(c => c.closest('label')?.textContent.toLowerCase() || '');

      // Categories
      activeFilters.categories = [];
      if (checkedLabels.some(l => l.includes('prescription'))) activeFilters.categories.push('eyeglasses');
      if (checkedLabels.some(l => l.includes('equatorial sun'))) activeFilters.categories.push('sunglasses');
      if (checkedLabels.some(l => l.includes('blue defend'))) activeFilters.categories.push('screen');

      // Materials
      activeFilters.materials = [];
      if (checkedLabels.some(l => l.includes('titanium'))) activeFilters.materials.push('titanium');
      if (checkedLabels.some(l => l.includes('acetate'))) activeFilters.materials.push('acetate');
      if (checkedLabels.some(l => l.includes('tr90') || l.includes('polymer'))) activeFilters.materials.push('tr90', 'polymer');
      if (checkedLabels.some(l => l.includes('stainless') || l.includes('alloy') || l.includes('wire'))) activeFilters.materials.push('wire', 'stainless', 'alloy');
      if (checkedLabels.some(l => l.includes('horn'))) activeFilters.materials.push('horn');

      // Styles / Shapes
      activeFilters.shapes = [];
      // F03: "Full Rim" is every shape except rimless / semi-rimless.
      // Before F03 this box matched nothing in the derivation, so checking
      // it changed nothing while its "(78)" count claimed 78 frames.
      if (checkedLabels.some(l => l.includes('full rim'))) {
        activeFilters.shapes.push(...FULL_RIM_SHAPES);
      }
      if (checkedLabels.some(l => l.includes('semi-rimless'))) activeFilters.shapes.push('semi-rimless');
      if (checkedLabels.some(l => l.includes('rimless precision'))) activeFilters.shapes.push('rimless');
      if (checkedLabels.some(l => l.includes('cat-eye'))) activeFilters.shapes.push('cat-eye');
      // Deduplicate: Full Rim + an individual shape box can push one shape twice.
      activeFilters.shapes = [...new Set(activeFilters.shapes)];

      // F03: "Progressive / Varifocal Ready" — frames whose
      // lensCompatibility lists progressive (12 of 13; EK-204 is the
      // exception). Before F03 this box also matched nothing.
      activeFilters.progressive = checkedLabels.some(l => l.includes('progressive'));
    }

    // 6. Gender Filter Pills (Men's, Women's, Teens)
    const genderBtns = Array.from(document.querySelectorAll('button')).filter(btn => 
      btn.textContent && (btn.textContent.includes("Men's") || btn.textContent.includes("Women's") || btn.textContent.includes("Teens"))
    );
    genderBtns.forEach(btn => {
      if (btn.__eyekart_bound) return;
      btn.__eyekart_bound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const text = btn.textContent.toLowerCase();
        // NOTE: "women's" contains the substring "men's", so women's must be checked first.
        if (text.includes("women's")) {
          activeFilters.gender = activeFilters.gender === 'women' ? 'all' : 'women';
        } else if (text.includes("men's")) {
          activeFilters.gender = activeFilters.gender === 'men' ? 'all' : 'men';
        } else if (text.includes("teens")) {
          activeFilters.gender = activeFilters.gender === 'teens' ? 'all' : 'teens';
        }
        genderBtns.forEach(b => b.classList.remove('bg-primary', 'text-on-primary'));
        if (activeFilters.gender !== 'all') {
          btn.classList.add('bg-primary', 'text-on-primary');
        }
        applyCatalogFilters();
      });
    });

    // (The gender button preselected via ?gender= is highlighted by
    // syncFilterControls() at the end of bootstrapCatalog.)

    // 7. Shape Filter Icon Buttons
    const shapeBtns = Array.from(document.querySelectorAll('button')).filter(btn => 
      btn.querySelector('span') && ['crop_square', 'circle', 'change_history'].some(s => btn.innerHTML.includes(s))
    );
    shapeBtns.forEach(btn => {
      if (btn.__eyekart_bound) return;
      btn.__eyekart_bound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const text = btn.textContent.toLowerCase();
        if (text.includes('round')) activeFilters.shapes = ['round'];
        else if (text.includes('square')) activeFilters.shapes = ['square'];
        else if (text.includes('aviator')) activeFilters.shapes = ['aviator'];
        else if (text.includes('cat')) activeFilters.shapes = ['cat-eye'];
        else activeFilters.shapes = [];
        applyCatalogFilters();
      });
    });

    // Bridge for the site-wide actions layer (eyekart-actions.js): in-page
    // filter pills call these instead of navigating away.
    global.EyeKartCatalog = {
      setGender: function (g) { activeFilters.gender = g; applyCatalogFilters(); },
      setWidth: function (w) { activeFilters.width = w; applyCatalogFilters(); },
      setShape: function (s) { activeFilters.shapes = s ? [s] : []; applyCatalogFilters(); },
      setMaterial: function (m) { activeFilters.materials = m ? [m] : []; applyCatalogFilters(); },
      setCategory: function (c) { activeFilters.categories = c ? [c] : []; applyCatalogFilters(); },
      setCollection: function (c) { activeFilters.collections = Array.isArray(c) ? c : (c ? [c] : []); applyCatalogFilters(); },
      setQuery: function (q) { activeFilters.query = q || ''; applyCatalogFilters(); },
      setBridge: function (b) { activeFilters.bridge = b || 0; applyCatalogFilters(); },
      setPriceMax: function (p) { activeFilters.priceMax = p || 38000; applyCatalogFilters(); },
      // F03: write the live filter + page state back into the address bar
      // (the actions layer calls this after a page-button click, so the
      // URL gains ?page=N; replaceState, never pushState).
      syncUrl: function () { syncUrlFromFilters(); },
      setProgressive: function (on) { activeFilters.progressive = !!on; applyCatalogFilters(); },
      // F03: try-on eligibility — a frame is eligible when the catalog
      // carries usable try-on geometry for it (shape + lens/bridge
      // dimensions; the live VTO draws procedurally from those — see
      // vto-engine _drawEyewear — and reads no overlay PNG or GLB).
      // Unknown SKUs are NOT eligible: CatalogService.getBySku falls back
      // to EK-902, so existence is checked against the real list.
      isTryOnEligible: function (sku) {
        if (!global.CatalogService || !global.CatalogService.getAll) return false;
        const frame = global.CatalogService.getAll().find(f => f && f.sku === sku);
        return !!(frame && frame.shape && frame.lensWidth && frame.lensHeight && frame.bridge);
      },
      resetAll: function () {
        activeFilters = { query: '', gender: 'all', categories: [], collections: [], materials: [], shapes: [], width: 'all', bridge: 0, priceMax: 38000, progressive: false };
        syncFilterControls();
        applyCatalogFilters();
      }
    };

    // The active filter chips, as data: one entry per filter that is
    // really applied. Labels match the wording the actions layer's
    // chip-close handler understands.
    function catalogChips() {
      const chips = [];
      if (activeFilters.query) chips.push({ key: 'search', label: 'Search: ' + activeFilters.query });
      if (activeFilters.gender && activeFilters.gender !== 'all') {
        const g = { men: "Men's", women: "Women's", teens: 'Teens', unisex: 'Unisex' }[activeFilters.gender];
        chips.push({ key: 'gender', label: g || activeFilters.gender });
      }
      const catLabel = { eyeglasses: 'Prescription Eyeglasses', sunglasses: 'Sunglasses', screen: 'Screen Glasses' };
      activeFilters.categories.forEach(c => chips.push({ key: 'category:' + c, label: catLabel[c] || c }));
      // F02: collection chip (only the Nairobi Edit link sets this today).
      const collLabel = { nairobi: 'Nairobi Edit' };
      activeFilters.collections.forEach(c => chips.push({ key: 'collection:' + c, label: collLabel[c] || c }));
      const matLabel = { titanium: 'Titanium', acetate: 'Acetate', tr90: 'TR90 / Polymer', polymer: 'TR90 / Polymer', wire: 'Wire / Alloy', stainless: 'Wire / Alloy', alloy: 'Wire / Alloy', horn: 'Horn', atelier: 'Atelier Blends' };
      const seenMat = {};
      activeFilters.materials.forEach(m => {
        const l = matLabel[m] || m;
        if (!seenMat[l]) { seenMat[l] = true; chips.push({ key: 'material:' + m, label: l }); }
      });
      const shapeLabel = { round: 'Round', square: 'Square', aviator: 'Aviator', 'cat-eye': 'Cat Eye', browline: 'Browline', rectangle: 'Rectangle', rimless: 'Rimless', 'semi-rimless': 'Semi-Rimless', octagonal: 'Octagonal' };
      // F03: when the Full Rim set is fully selected, show ONE "Full Rim"
      // chip instead of seven shape chips; any non-full-rim shape still
      // gets its own chip.
      if (activeFilters.shapes.length > 0) {
        if (FULL_RIM_SHAPES.every(s => activeFilters.shapes.indexOf(s) !== -1)) {
          chips.push({ key: 'shape:full-rim', label: 'Full Rim' });
          activeFilters.shapes.filter(s => FULL_RIM_SHAPES.indexOf(s) === -1)
            .forEach(s => chips.push({ key: 'shape:' + s, label: shapeLabel[s] || s }));
        } else {
          activeFilters.shapes.forEach(s => chips.push({ key: 'shape:' + s, label: shapeLabel[s] || s }));
        }
      }
      if (activeFilters.progressive) chips.push({ key: 'progressive', label: 'Progressive Ready' });
      if (activeFilters.width && activeFilters.width !== 'all') {
        const w = { narrow: 'Narrow Fit (<130mm)', medium: 'Medium Fit (130-139mm)', wide: 'Wide Fit (>140mm)' }[activeFilters.width];
        chips.push({ key: 'width', label: w || activeFilters.width });
      }
      if (activeFilters.bridge > 15) chips.push({ key: 'bridge', label: 'Bridge ' + activeFilters.bridge + ' mm' });
      if (activeFilters.priceMax < 38000) chips.push({ key: 'price', label: 'Under KSh ' + Number(activeFilters.priceMax).toLocaleString('en-KE') });
      return chips;
    }

    // Render the active-filter chips from the real filter state, and keep
    // the Reset button count in sync. Runs at the end of every
    // applyCatalogFilters() — a chip is only ever shown for a filter that
    // is actually applied, and RESET clears them all by re-rendering from
    // the emptied state.
    function syncCatalogChips() {
      const container = document.getElementById('activeFilterChips');
      if (!container) return;
      container.querySelectorAll('[data-ek-chip-dynamic]').forEach(el => el.remove());
      const chips = catalogChips();
      const label = document.getElementById('activeFilterLabel');
      if (label) label.style.display = chips.length ? '' : 'none';
      const clearBtn = Array.from(container.querySelectorAll('button')).find(b => (b.textContent || '').indexOf('Clear all criteria') !== -1);
      chips.forEach(chip => {
        const el = document.createElement('span');
        el.className = 'inline-flex items-center gap-1 px-3 py-1 rounded-full bg-surface-container text-secondary font-label-sm text-label-sm font-semibold';
        el.setAttribute('data-ek-chip-dynamic', '');
        el.textContent = chip.label + ' ';
        const btn = document.createElement('button');
        btn.className = 'material-symbols-outlined text-[14px] hover:text-alert-clinical';
        btn.setAttribute('data-ek-action', 'chip-close');
        btn.setAttribute('data-ek-chip', chip.label);
        btn.textContent = 'close';
        el.appendChild(btn);
        if (clearBtn) container.insertBefore(el, clearBtn); else container.appendChild(el);
      });
      const resetBtn = document.getElementById('resetAllFilters');
      if (resetBtn) resetBtn.textContent = 'Reset (' + chips.length + ')';
    }

    // Make the visible controls match the real filter state. The static
    // HTML ships with several sidebar boxes checked and a width pill
    // highlighted, but no filter is actually applied until the user sets
    // one (or a URL parameter does) — the controls must not claim filters
    // that are not active. Used on load and by RESET.
    function syncFilterControls() {
      const labelOf = cb => ((cb.closest('label') ? cb.closest('label').textContent : '') || '').toLowerCase();
      filterCheckboxes.forEach(cb => {
        const l = labelOf(cb);
        let checked = false;
        if (activeFilters.categories.indexOf('eyeglasses') !== -1 && l.indexOf('prescription') !== -1) checked = true;
        if (activeFilters.categories.indexOf('sunglasses') !== -1 && l.indexOf('equatorial sun') !== -1) checked = true;
        if (activeFilters.categories.indexOf('screen') !== -1 && l.indexOf('blue defend') !== -1) checked = true;
        if (activeFilters.materials.indexOf('titanium') !== -1 && l.indexOf('titanium') !== -1) checked = true;
        if (activeFilters.materials.indexOf('acetate') !== -1 && l.indexOf('acetate') !== -1) checked = true;
        if ((activeFilters.materials.indexOf('tr90') !== -1 || activeFilters.materials.indexOf('polymer') !== -1) && (l.indexOf('tr90') !== -1 || l.indexOf('polymer') !== -1)) checked = true;
        if (['wire', 'stainless', 'alloy'].some(m => activeFilters.materials.indexOf(m) !== -1) && (l.indexOf('stainless') !== -1 || l.indexOf('alloy') !== -1 || l.indexOf('wire') !== -1)) checked = true;
        if (activeFilters.materials.indexOf('horn') !== -1 && l.indexOf('horn') !== -1) checked = true;
        if (activeFilters.shapes.indexOf('semi-rimless') !== -1 && l.indexOf('semi-rimless') !== -1) checked = true;
        if (activeFilters.shapes.indexOf('rimless') !== -1 && l.indexOf('rimless precision') !== -1) checked = true;
        if (activeFilters.shapes.indexOf('cat-eye') !== -1 && l.indexOf('cat-eye') !== -1) checked = true;
        // F03: Full Rim is checked when the whole full-rim set is selected;
        // Progressive when the progressive filter is on.
        if (FULL_RIM_SHAPES.every(s => activeFilters.shapes.indexOf(s) !== -1) && l.indexOf('full rim') !== -1) checked = true;
        if (activeFilters.progressive && l.indexOf('progressive') !== -1) checked = true;
        cb.checked = checked;
      });
      // Gender buttons: highlight only the active gender.
      genderBtns.forEach(b => b.classList.remove('bg-primary', 'text-on-primary'));
      if (activeFilters.gender && activeFilters.gender !== 'all') {
        const preset = genderBtns.find(b => {
          const t = (b.textContent || '').toLowerCase();
          return activeFilters.gender === 'women' ? t.indexOf("women's") !== -1
            : activeFilters.gender === 'men' ? (t.indexOf("men's") !== -1 && t.indexOf("women's") === -1)
            : t.indexOf('teens') !== -1;
        });
        if (preset) preset.classList.add('bg-primary', 'text-on-primary');
      }
      // Width pills: highlight only the active width.
      document.querySelectorAll('[data-ek-action="width-pill"]').forEach(b => b.classList.remove('bg-primary', 'text-on-primary'));
      if (activeFilters.width && activeFilters.width !== 'all') {
        const w = document.querySelector('[data-ek-action="width-pill"][data-ek-width*="' + activeFilters.width.charAt(0).toUpperCase() + activeFilters.width.slice(1) + '"]');
        if (w) w.classList.add('bg-primary', 'text-on-primary');
      }
      // Sliders: show the real state (bridge 18 mm / price 38000 = no filter).
      if (bridgeSlider) bridgeSlider.value = activeFilters.bridge > 15 ? activeFilters.bridge : 18;
      if (bridgeDisplay) bridgeDisplay.textContent = (activeFilters.bridge > 15 ? activeFilters.bridge : 18) + ' mm';
      if (priceSlider) priceSlider.value = activeFilters.priceMax;
    }

    // Core Multi-Faceted Filter Pipeline
    function applyCatalogFilters() {
      let visibleCount = 0;

      productCards.forEach(card => {
        const sku = card.getAttribute('data-sku') || '';
        const frame = global.CatalogService ? global.CatalogService.getBySku(sku) : null;
        if (!frame) return;

        let visible = true;

        // Search Query
        if (activeFilters.query) {
          const q = activeFilters.query.toLowerCase();
          const match = frame.name.toLowerCase().includes(q) ||
                        frame.sku.toLowerCase().includes(q) ||
                        frame.shape.toLowerCase().includes(q) ||
                        frame.material.toLowerCase().includes(q) ||
                        (frame.collection && frame.collection.toLowerCase().includes(q));
          if (!(resolvedQuery === activeFilters.query && searchMatches ? searchMatches.has(sku) : match)) visible = false;
        }

        // Category Filter
        if (visible && activeFilters.categories.length > 0) {
          if (!activeFilters.categories.includes(frame.category.toLowerCase())) {
            visible = false;
          }
        }

        // Collection Filter (F02: ?coll=nairobi — the "Nairobi Edit" menu
        // link; matches the frame's collection name as a substring).
        if (visible && activeFilters.collections.length > 0) {
          const coll = (frame.collection || '').toLowerCase();
          if (!activeFilters.collections.some(c => coll.includes(c))) {
            visible = false;
          }
        }

        // Gender Filter
        if (visible && activeFilters.gender !== 'all') {
          if (frame.gender !== activeFilters.gender && frame.gender !== 'unisex') {
            visible = false;
          }
        }

        // Shape Filter
        if (visible && activeFilters.shapes.length > 0) {
          const matchShape = activeFilters.shapes.some(s => frame.shape.toLowerCase().includes(s));
          if (!matchShape) visible = false;
        }

        // Material Filter — with the aliases the catalog text needs:
        // Mazzucchelli frames ARE acetate but the word is not in their
        // material text, and the TR90 frame's text says "memory polymer"
        // without "TR90". (The sidebar checkboxes already paired
        // tr90+polymer; the URL-parameter path did not, so ?material=tr90
        // matched nothing and ?material=acetate matched only 1 of 3.)
        if (visible && activeFilters.materials.length > 0) {
          const ml = frame.material.toLowerCase();
          const matchMat = activeFilters.materials.some(m => {
            if (ml.includes(m)) return true;
            if (m === 'acetate' && ml.includes('mazzucchelli')) return true;
            if (m === 'tr90' && ml.includes('polymer')) return true;
            // B4: "Atelier Blends" is the familyOf() fallthrough in
            // eyekart-lenskart-sections.js — frames whose material text
            // names no known family (titanium / acetate / Mazzucchelli /
            // horn / nylon / polymer / TR90 / steel). Mirror that
            // fallthrough here so ?material=atelier shows exactly the
            // Atelier Blends tiles' frames (EK-612, EK-522) and nothing
            // else.
            if (m === 'atelier') return !/titanium|acetate|mazzucchelli|horn|nylon|polymer|tr90|steel|stainless/.test(ml);
            return false;
          });
          if (!matchMat) visible = false;
        }

        // Progressive / Varifocal filter (F03): only frames whose
        // lensCompatibility lists progressive. 12 of 13 qualify (EK-204,
        // the screen frame, does not).
        if (visible && activeFilters.progressive) {
          const compat = frame.lensCompatibility || [];
          if (compat.indexOf('progressive') === -1) visible = false;
        }

        // Width Filter (total frame width = 2 x eye + bridge, from dimensions "eye [] bridge - temple")
        if (visible && activeFilters.width && activeFilters.width !== 'all') {
          const dims = (frame.dimensions || '').match(/(\d+)\s*\u25a1\s*(\d+)/);
          if (dims) {
            const total = 2 * parseInt(dims[1], 10) + parseInt(dims[2], 10);
            if (activeFilters.width === 'narrow' && total >= 130) visible = false;
            if (activeFilters.width === 'medium' && (total < 130 || total > 139)) visible = false;
            if (activeFilters.width === 'wide' && total < 140) visible = false;
          }
        }

        // Bridge Filter (if slider moved)
        if (visible && activeFilters.bridge > 15) {
          if (frame.bridge !== activeFilters.bridge) {
            visible = false;
          }
        }

        // Price Filter
        if (visible && activeFilters.priceMax < 38000) {
          if (frame.price > activeFilters.priceMax) {
            visible = false;
          }
        }

        card.style.display = visible ? '' : 'none';
        if (visible) visibleCount++;
      });

      // Runtime-managed non-destructive empty state
      if (gridContainer) {
        let emptyEl = document.getElementById('catalog-empty-state');
        if (visibleCount === 0) {
          if (!emptyEl) {
            emptyEl = document.createElement('div');
            emptyEl.id = 'catalog-empty-state';
            emptyEl.className = 'col-span-full py-16 flex flex-col items-center justify-center text-center p-8 bg-surface-cream/50 rounded-xl border border-outline-variant/30 space-y-3';
            emptyEl.innerHTML = `
              <span class="material-symbols-outlined text-[48px] text-outline">search_off</span>
              <h3 class="font-headline-sm text-headline-sm text-primary font-semibold">No Frames Match Your Filter Criteria</h3>
              <p class="font-body-sm text-body-sm text-on-surface-variant max-w-md">Try widening your price range, clearing specific material/silhouette filters, or resetting all criteria.</p>
              <button type="button" id="btn-empty-reset-filters" class="mt-2 px-5 py-2 rounded bg-primary text-optical-white font-label-md text-label-md hover:bg-graphite transition-all shadow-sm">Reset All Filters</button>
            `;
            gridContainer.appendChild(emptyEl);
            const rBtn = emptyEl.querySelector('#btn-empty-reset-filters');
            if (rBtn) {
              rBtn.addEventListener('click', () => {
                const resetAllBtn = document.getElementById('resetAllFilters');
                if (resetAllBtn) resetAllBtn.click();
              });
            }
          } else {
            emptyEl.style.display = '';
          }
        } else if (emptyEl) {
          emptyEl.style.display = 'none';
        }
      }

      console.info(`[EyeKart Catalog] Filtered results: ${visibleCount} of ${productCards.length} frames visible.`);

      // Result-count header: show the REAL filtered count and the REAL
      // catalog size (productCards.length — 13) — never the stale "124"
      // in the Stitch markup.
      const countEl = document.getElementById('catalogResultCount');
      if (countEl) countEl.textContent = visibleCount + ' Precision Frames';
      const showingEl = document.getElementById('catalogShowingLine');
      if (showingEl) {
        showingEl.textContent = visibleCount === 0
          ? 'Showing 0 of 0 calibrated optical frames'
          : 'Showing 1 – ' + visibleCount + ' of ' + visibleCount + ' calibrated optical frames';
      }
      syncCatalogChips();

      // F03: a filter change resets pagination STATE (page 1, stale
      // ekPaged flags cleared) without slicing the grid — the full
      // filtered set stays visible; pagination slices only on an explicit
      // page-button click. The hook is absent during bootstrap (the
      // actions layer loads after the runtime), when no flags exist yet.
      if (global.EyeKartCatalogPagination && global.EyeKartCatalogPagination.resetPageState) {
        global.EyeKartCatalogPagination.resetPageState();
      }
      // F03: keep the address bar in sync with the live filter state.
      syncUrlFromFilters();
    }

    // 8. Sorting Dropdown Binding (In-Place Node Reordering Preserves HTML & Handlers)
    const sortSelect = document.querySelector('select');
    if (sortSelect && !sortSelect.__eyekart_bound) {
      sortSelect.__eyekart_bound = true;
      sortSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        sortCatalogGrid(val);
      });
    }

    function sortCatalogGrid(sortType) {
      if (!gridContainer) return;

      const sortedCards = [...productCards].sort((cardA, cardB) => {
        const skuA = cardA.getAttribute('data-sku');
        const skuB = cardB.getAttribute('data-sku');
        const frameA = global.CatalogService?.getBySku(skuA) || { price: 0, weight: '99g' };
        const frameB = global.CatalogService?.getBySku(skuB) || { price: 0, weight: '99g' };

        if (sortType === 'Price: Low to High') {
          return frameA.price - frameB.price;
        } else if (sortType === 'Price: High to Low') {
          return frameB.price - frameA.price;
        } else if (sortType.includes('Featherlight')) {
          const weightA = parseFloat(frameA.weight) || 99;
          const weightB = parseFloat(frameB.weight) || 99;
          return weightA - weightB;
        } else {
          // Default / Most Acclaimed: restore initial DOM order
          return initialCardsOrder.indexOf(cardA) - initialCardsOrder.indexOf(cardB);
        }
      });

      // In-place node re-attachment moves DOM elements safely without destroying innerHTML
      sortedCards.forEach(card => gridContainer.appendChild(card));
    }

    // 9. Reset All Filters Button
    const resetBtns = document.querySelectorAll((dom.resetFiltersBtn || '#resetAllFilters') + ', #activeFilterChips button');
    resetBtns.forEach(btn => {
      if (btn.id === 'resetAllFilters' || (btn.textContent && (btn.textContent.includes('Reset') || btn.textContent.includes('Clear all criteria')))) {
        if (btn.__eyekart_bound) return;
        btn.__eyekart_bound = true;
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          // RESET clears EVERYTHING — including the width filter the old
          // reset forgot (it rebuilt the state without the width key) —
          // and restores the full catalog.
          activeFilters = {
            query: '',
            gender: 'all',
            categories: [],
            collections: [],
            materials: [],
            shapes: [],
            width: 'all',
            bridge: 0,
            priceMax: 38000,
            progressive: false
          };
          searchInputs.forEach(i => { i.value = ''; });
          if (sortSelect) sortSelect.selectedIndex = 0;
          // Uncheck every sidebar box (the old reset CHECKED them all —
          // "check all" is restrictive, not "no filters": the next change
          // re-derived material/category/shape filters from the checked
          // labels), clear every pill highlight, and re-sync the sliders.
          syncFilterControls();
          sortCatalogGrid('Most Acclaimed in Nairobi');
          applyCatalogFilters();
        });
      }
    });

    // 10. Wishlist Buttons on Cards (Immediate Visual Toggle & Persistence)
    const heartButtons = document.querySelectorAll(dom.wishlistButtons || 'button[title="Save Frame"], .btn-wishlist, [data-action="wishlist"]');
    heartButtons.forEach(btn => {
      const card = btn.closest('[data-sku]');
      const sku = card ? card.getAttribute('data-sku') : null;

      // Sync initial heart state from store
      if (sku && global.EyeKartStore) {
        const isSaved = global.EyeKartStore.isInWishlist(sku);
        const icon = btn.querySelector('.material-symbols-outlined');
        if (icon) {
          icon.textContent = isSaved ? 'favorite' : 'favorite_border';
          if (isSaved) {
            icon.classList.add('text-alert-clinical');
            icon.style.fontVariationSettings = "'FILL' 1";
          } else {
            icon.classList.remove('text-alert-clinical');
            icon.style.fontVariationSettings = "'FILL' 0";
          }
        }
      }

      if (btn.__eyekart_bound) return;
      btn.__eyekart_bound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!sku || !global.EyeKartStore) return;

        const added = global.EyeKartStore.toggleWishlist(sku);
        const icon = btn.querySelector('.material-symbols-outlined');
        if (icon) {
          icon.textContent = added ? 'favorite' : 'favorite_border';
          if (added) {
            icon.classList.add('text-alert-clinical');
            icon.style.fontVariationSettings = "'FILL' 1";
          } else {
            icon.classList.remove('text-alert-clinical');
            icon.style.fontVariationSettings = "'FILL' 0";
          }
        }
      });
    });

    // 10.1. Comparison Buttons on Cards (Inject & Sync)
    productCards.forEach(card => {
      const sku = card.getAttribute('data-sku');
      if (!sku) return;

      let compareBtn = card.querySelector('.btn-compare');
      if (!compareBtn) {
        compareBtn = document.createElement('button');
        compareBtn.className = 'absolute top-3 right-12 z-10 p-2 rounded-full bg-optical-white/80 hover:bg-optical-white text-on-surface-variant hover:text-primary transition-all shadow-xs btn-compare';
        compareBtn.setAttribute('data-action', 'compare');
        compareBtn.setAttribute('title', 'Compare Frame');
        compareBtn.setAttribute('type', 'button');
        compareBtn.innerHTML = '<span class="material-symbols-outlined text-[18px]">difference</span>';
        const cardHeader = card.querySelector('.relative');
        if (cardHeader) {
          cardHeader.appendChild(compareBtn);
        }
      }

      const syncCompareState = () => {
        if (!sku || !global.EyeKartStore) return;
        const inCompare = global.EyeKartStore.isInCompare(sku);
        const icon = compareBtn.querySelector('.material-symbols-outlined');
        if (inCompare) {
          compareBtn.classList.add('bg-primary', 'text-optical-white');
          compareBtn.classList.remove('bg-optical-white/80', 'text-on-surface-variant');
          compareBtn.title = 'Remove from Spec Matrix';
          if (icon) icon.classList.add('text-cyan-accent');
        } else {
          compareBtn.classList.remove('bg-primary', 'text-optical-white');
          compareBtn.classList.add('bg-optical-white/80', 'text-on-surface-variant');
          compareBtn.title = 'Add to Technical Spec Matrix';
          if (icon) icon.classList.remove('text-cyan-accent');
        }
      };

      syncCompareState();

      if (!compareBtn.__eyekart_bound) {
        compareBtn.__eyekart_bound = true;
        compareBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!sku || !global.EyeKartStore) return;
          global.EyeKartStore.toggleCompare(sku);
          syncCompareState();
        });
      }
    });

    if (global.EyeKartStore) {
      global.EyeKartStore.subscribe('comparison', () => {
        productCards.forEach(card => {
          const sku = card.getAttribute('data-sku');
          const compareBtn = card.querySelector('.btn-compare');
          if (sku && compareBtn && global.EyeKartStore) {
            const inCompare = global.EyeKartStore.isInCompare(sku);
            const icon = compareBtn.querySelector('.material-symbols-outlined');
            if (inCompare) {
              compareBtn.classList.add('bg-primary', 'text-optical-white');
              compareBtn.classList.remove('bg-optical-white/80', 'text-on-surface-variant');
              compareBtn.title = 'Remove from Spec Matrix';
              if (icon) icon.classList.add('text-cyan-accent');
            } else {
              compareBtn.classList.remove('bg-primary', 'text-optical-white');
              compareBtn.classList.add('bg-optical-white/80', 'text-on-surface-variant');
              compareBtn.title = 'Add to Technical Spec Matrix';
              if (icon) icon.classList.remove('text-cyan-accent');
            }
          }
        });
      });
    }

    // 11. Direct Product Card Clicks & Color Swatches
    productCards.forEach(card => {
      const sku = card.getAttribute('data-sku');
      // Bind color swatch dots on card. F03: swatches carry their real
      // variant name in data-ek-variant (the title is the same name now);
      // the title-keyword match stays as a fallback for swatches on other
      // pages whose titles predate the variant data.
      const swatches = card.querySelectorAll('span.cursor-pointer, span[title]');
      swatches.forEach(swatch => {
        const variantName = swatch.getAttribute('data-ek-variant');
        const title = swatch.getAttribute('title');
        const bindable = variantName ||
          (title && (title.includes('Gold') || title.includes('Black') || title.includes('Bronze') || title.includes('Titanium') || title.includes('Tortoise') || title.includes('Silver') || title.includes('Obsidian')));
        if (bindable) {
          if (swatch.__eyekart_bound) return;
          swatch.__eyekart_bound = true;
          swatch.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (sku && global.EyeKartStore) {
              global.EyeKartStore.setSelectedSku(sku);
              global.EyeKartStore.setActiveVariant(variantName || title);
            }
            swatches.forEach(s => s.classList.remove('ring-1', 'ring-offset-1', 'ring-secondary'));
            swatch.classList.add('ring-1', 'ring-offset-1', 'ring-secondary');
          });
        }
      });

      if (card.__eyekart_bound) return;
      card.__eyekart_bound = true;
      card.addEventListener('click', (e) => {
        // If clicked on button or wishlist heart or link, let that element handle it
        if (e.target.closest('button, [data-path], a')) return;
        if (sku && global.EyeKartStore) global.EyeKartStore.setSelectedSku(sku);
        const variant = global.EyeKartStore ? global.EyeKartStore.getActiveVariant() : null;
        let query = sku ? `sku=${encodeURIComponent(sku)}` : '';
        if (variant) query += `&variant=${encodeURIComponent(variant)}`;
        if (global.EyeKartRouter) {
          global.EyeKartRouter.navigate('product-details', query);
        }
      });
    });

    // F03: real sidebar counts, computed from catalog-data.js (the single
    // source of truth) with the SAME matching rules the filters use, so a
    // count always equals the number of frames its control shows. The
    // static markup carries the same numbers for the first paint; this
    // re-computes them live so they can never drift from the data.
    // Elements carry data-ek-count="<facet>:<key>" and, for label pills,
    // data-ek-label="<Label>"; bare number spans (chassis) get just the
    // number. Gender counts are filter yields (unisex frames pass a
    // men/women/teens filter): Men 11, Women 10, Unisex 8, Teens 8.
    function countFrames(pred) {
      if (!global.CatalogService || !global.CatalogService.getAll) return 0;
      return global.CatalogService.getAll().filter(pred).length;
    }
    function syncFilterCounts() {
      const counts = {
        'category:eyeglasses': countFrames(f => f.category === 'eyeglasses'),
        'category:sunglasses': countFrames(f => f.category === 'sunglasses'),
        'category:screen': countFrames(f => f.category === 'screen'),
        'gender:men': countFrames(f => f.gender === 'men' || f.gender === 'unisex'),
        'gender:women': countFrames(f => f.gender === 'women' || f.gender === 'unisex'),
        'gender:unisex': countFrames(f => f.gender === 'unisex'),
        'gender:teens': countFrames(f => f.gender === 'teens' || f.gender === 'unisex'),
        'chassis:full-rim': countFrames(f => FULL_RIM_SHAPES.indexOf((f.shape || '').toLowerCase()) !== -1),
        'chassis:semi-rimless': countFrames(f => (f.shape || '').toLowerCase() === 'semi-rimless'),
        'chassis:rimless': countFrames(f => (f.shape || '').toLowerCase() === 'rimless'),
        'chassis:wire': countFrames(f => /wire|stainless|alloy/i.test(f.material || ''))
      };
      document.querySelectorAll('[data-ek-count]').forEach(el => {
        const key = el.getAttribute('data-ek-count');
        if (!(key in counts)) return;
        const n = counts[key];
        const label = el.getAttribute('data-ek-label');
        el.textContent = label ? label + ' (' + n + ')' : String(n);
      });
    }

    // F03: per-card stock line, from catalog-data.js (never hardcoded).
    // The static cards carried no stock figure at all. Low stock (5 or
    // fewer) reads "Only N left"; otherwise "In stock · N available".
    function syncCardStock() {
      if (!global.CatalogService) return;
      productCards.forEach(card => {
        if (card.querySelector('[data-ek-stock]')) return;
        const sku = card.getAttribute('data-sku');
        const frame = global.CatalogService.getBySku(sku);
        if (!frame || typeof frame.stock !== 'number') return;
        const dims = card.querySelector('div.mt-2.font-data-metric');
        if (!dims || !dims.parentNode) return;
        const line = document.createElement('div');
        line.className = 'font-label-sm text-label-sm mt-1';
        line.setAttribute('data-ek-stock', String(frame.stock));
        if (frame.stock <= 0) {
          line.textContent = 'Out of stock';
          line.classList.add('text-alert-clinical');
        } else if (frame.stock <= 5) {
          line.textContent = 'Only ' + frame.stock + ' left';
          line.classList.add('text-alert-clinical');
        } else {
          line.textContent = 'In stock · ' + frame.stock + ' available';
          line.classList.add('text-mpesa-green');
        }
        dims.parentNode.insertBefore(line, dims.nextSibling);
      });
    }

    // F03: photo loading states (QA11 — no layout shift while the remote
    // lh3 photo loads, and no broken-image icon when it fails). The image
    // area already reserves its height (h-44 inside a min-h-[260px]
    // header), so the skeleton only paints a shimmer over reserved space.
    function wireCardPhotos() {
      productCards.forEach(card => {
        const img = card.querySelector('.relative img');
        if (!img || img.__eyekart_photo_wired) return;
        img.__eyekart_photo_wired = true;
        const wrap = img.closest('div.w-full') || img.parentElement;
        if (!wrap) return;
        wrap.classList.add('ek-img-wrap', 'ek-img-loading');
        const done = () => wrap.classList.remove('ek-img-loading');
        const fail = () => {
          wrap.classList.remove('ek-img-loading');
          wrap.classList.add('ek-img-error');
          img.setAttribute('alt', (img.getAttribute('data-alt') || 'Frame photo') + ' (photo unavailable)');
        };
        if (img.complete) {
          if (img.naturalWidth > 0) done(); else fail();
        } else {
          img.addEventListener('load', done);
          img.addEventListener('error', fail);
        }
      });
    }

    // F03: try-on gating — hide both try-on entries on any card whose
    // frame is not try-on eligible (see isTryOnEligible on the bridge).
    // All 13 SKUs are eligible today; the gate exists so a future SKU
    // without geometry cannot offer a try-on that cannot render.
    function gateCardTryOn() {
      productCards.forEach(card => {
        const sku = card.getAttribute('data-sku');
        const eligible = global.EyeKartCatalog.isTryOnEligible(sku);
        card.setAttribute('data-ek-tryon', eligible ? 'eligible' : 'unavailable');
        if (eligible) return;
        card.querySelectorAll('.ek-tryon-btn, a[data-path="virtual-try-on"]').forEach(el => {
          el.style.display = 'none';
          el.setAttribute('aria-hidden', 'true');
          el.setAttribute('tabindex', '-1');
        });
      });
    }

    // Sync the visible controls and the header to the real filter state on
    // load (the static HTML ships with boxes checked and a width pill
    // highlighted, but no filter is actually applied until the user sets
    // one — the controls must not claim filters that are not active).
    // This also applies any filters set via URL parameters (?q=, ?gender=,
    // ?width=, ?shape=, ?cat=, ?material=).
    syncFilterControls();
    applyCatalogFilters();
    // F03: back/forward between catalog URLs re-applies the filters in
    // the address bar (the live page navigates by full loads, so this is
    // belt-and-braces for history entries created in-page).
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('popstate', () => {
        const next = readUrlFilters();
        activeFilters = Object.assign({
          query: '', gender: 'all', categories: [], collections: [],
          materials: [], shapes: [], width: 'all', bridge: 0,
          priceMax: 38000, progressive: false
        }, next.filters);
        syncFilterControls();
        applyCatalogFilters();
        if (next.page && next.page > 1 && global.EyeKartCatalogPagination) {
          global.EyeKartCatalogPagination.setPage(next.page);
        }
      });
    }
    // F03: counts, stock, photo states and try-on gating all come from
    // catalog-data.js — never from stale markup.
    syncFilterCounts();
    syncCardStock();
    wireCardPhotos();
    gateCardTryOn();
    suppressUrlSync = false;
    // F03: apply an explicit ?page=N deep link now that the first filter
    // pass has run (setPage slices the filtered pool). The actions layer
    // has loaded by now — this bootstrap runs on DOMContentLoaded, after
    // every catalog script has been evaluated — so the hook exists.
    if (initialPage && global.EyeKartCatalogPagination && global.EyeKartCatalogPagination.setPage) {
      global.EyeKartCatalogPagination.setPage(initialPage);
    }
  }

  // --- Quick View CAD Blueprint Bootstrap ---
  function bootstrapQuickViewBlueprint() {
    const viewButtons = document.querySelectorAll('.view-mode-btn');
    const angleLabel = document.getElementById('active-angle-label');
    const blueprintHud = document.getElementById('blueprint-hud');
    const toggleBp = document.getElementById('toggle-blueprint-btn');

    viewButtons.forEach(btn => {
      if (btn.__eyekart_bound) return;
      btn.__eyekart_bound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (angleLabel) angleLabel.textContent = btn.textContent.trim();
        viewButtons.forEach(b => b.classList.remove('bg-primary', 'text-on-primary'));
        btn.classList.add('bg-primary', 'text-on-primary');
      });
    });

    if (toggleBp && blueprintHud && !toggleBp.__eyekart_bound) {
      toggleBp.__eyekart_bound = true;
      toggleBp.addEventListener('click', () => {
        blueprintHud.classList.toggle('hidden');
      });
    }

    // NOTE: no binding for #buy-frame-only-btn here. The quick-view page's
    // own inline handler already adds EK-804 to the bag (and confirms with
    // the label change); a second binding here added getSelectedSku()
    // (EK-902) as well, so one click double-added. Removed 2026-12-01.
  }

  // --- Multi-SKU Comparison Matrix Bootstrap ---
  function bootstrapComparisonMatrix() {
    const btnAll = document.getElementById('btn-show-all');
    const btnDiff = document.getElementById('btn-highlight-diff');
    const rows = document.querySelectorAll('.matrix-row, tr');

    // 1. Dynamic Rendering from EyeKartStore.getComparison()
    function renderComparisonMatrix() {
      if (!global.EyeKartStore || !global.CatalogService) return;
      const comparison = global.EyeKartStore.getComparison ? global.EyeKartStore.getComparison() : (global.EyeKartStore.state.comparison || []);
      
      // Update locked count pill in Section 1
      const countBadge = document.querySelector('.bg-secondary-fixed.text-on-secondary-container');
      if (countBadge) {
        countBadge.textContent = `${comparison.length} Frame${comparison.length === 1 ? '' : 's'} Locked`;
      }

      // Loop through the 3 displayed column slots: sku-col-1, sku-col-2, sku-col-3
      for (let slot = 1; slot <= 3; slot++) {
        const colClass = `sku-col-${slot}`;
        const sku = comparison[slot - 1];
        const headerCol = document.querySelector(`.sticky .${colClass}`);

        if (sku) {
          const frame = global.CatalogService.getBySku(sku);
          if (headerCol) {
            headerCol.innerHTML = `
              <button class="absolute top-2 right-2 p-1 text-outline hover:text-error transition-colors rounded-full hover:bg-surface-cream btn-remove-compare" onclick="window.removeSku('${colClass}')" title="Remove frame">
                <span class="material-symbols-outlined text-[18px]">close</span>
              </button>
              <div>
                <div class="flex items-center gap-2 mb-2">
                  <span class="px-2 py-0.5 bg-surface-container-high text-on-surface font-label-sm text-[10px] uppercase tracking-wider font-bold rounded">${frame.sku}</span>
                  <span class="px-2 py-0.5 bg-secondary-fixed text-on-secondary-fixed-variant font-label-sm text-[10px] font-bold rounded">${frame.shape.toUpperCase()}</span>
                </div>
                <div class="relative h-28 w-full mb-3 bg-surface-ivory rounded flex items-center justify-center p-2 overflow-hidden">
                  <img class="h-full w-auto object-contain transition-transform group-hover:scale-105 duration-300" src="${frame.gallery[0]}" alt="${frame.sku} ${frame.name}" />
                  <span class="absolute bottom-1 right-2 font-label-sm text-[9px] text-outline">Weight: ${frame.weight}</span>
                </div>
                <h3 class="font-title-md text-title-md text-primary font-bold line-clamp-1 leading-snug">${frame.name}</h3>
                <p class="font-body-sm text-body-sm text-on-surface-variant line-clamp-1">${frame.material}</p>
                <div class="mt-2 flex items-baseline gap-2">
                  <span class="font-data-metric text-data-metric text-primary">KSh ${Number(frame.price).toLocaleString('en-KE')}</span>
                  <span class="font-body-sm text-body-sm text-mpesa-green font-bold">M-PESA Ready</span>
                </div>
                <div class="mt-1 flex items-center gap-1.5 font-label-sm text-[11px] text-on-surface-variant">
                  <span class="material-symbols-outlined text-mpesa-green text-[14px]">storefront</span>
                  <span>Sarit Centre Eye Lab (${frame.stock} units)</span>
                </div>
              </div>
              <div class="mt-3 pt-3 flex gap-2">
                <a href="${global.EyeKartRouter ? global.EyeKartRouter.resolveTarget('lens-customizer', 'sku=' + frame.sku) : '#'}" data-path="lens-customizer" class="flex-1 py-2 bg-primary hover:bg-graphite text-on-primary font-label-sm text-label-sm rounded transition-colors text-center">Configure Lenses</a>
                <a href="${global.EyeKartRouter ? global.EyeKartRouter.resolveTarget('product-details', 'sku=' + frame.sku) : '#'}" data-path="product-details" class="px-2.5 py-2 bg-surface-cream hover:bg-surface-container-high text-on-surface rounded transition-colors flex items-center justify-center" title="Launch 3D Studio">
                  <span class="material-symbols-outlined text-[18px]">view_in_ar</span>
                </a>
              </div>
            `;
          }

          // Populate matrix rows
          document.querySelectorAll('.matrix-row').forEach(row => {
            const cell = row.querySelector(`.${colClass}`);
            if (!cell) return;
            const rowLabel = row.querySelector('.font-label-md')?.textContent?.trim() || '';

            if (rowLabel.includes('Lens Width')) {
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-primary">${frame.lensWidth} mm</span>
                <div class="w-full bg-surface-cream rounded-full h-1.5 mt-1.5">
                  <div class="bg-secondary h-1.5 rounded-full" style="width: ${Math.min(100, Math.round(frame.lensWidth * 1.3))}%"></div>
                </div>
                <span class="font-body-sm text-body-sm text-outline">Aperture width</span>
              `;
            } else if (rowLabel.includes('Bridge Width')) {
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-primary">${frame.bridge} mm</span>
                <p class="font-body-sm text-body-sm text-on-surface mt-0.5">Anatomical nasal caliber</p>
              `;
            } else if (rowLabel.includes('Temple Length')) {
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-primary">${frame.temple} mm</span>
                <span class="font-body-sm text-body-sm text-outline block">Cranial curvature reach</span>
              `;
            } else if (rowLabel.includes('Total Frame Width')) {
              const totalWidth = frame.frameTotalWidth || (frame.lensWidth * 2 + frame.bridge + 16);
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-primary">${totalWidth} mm</span>
                <span class="px-2 py-0.5 bg-surface-cream text-on-surface font-label-sm text-[10px] rounded inline-block mt-1">Hinge-to-Hinge Span</span>
              `;
            } else if (rowLabel.includes('B-Dimension') || rowLabel.includes('Lens Height')) {
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-primary">${frame.lensHeight} mm</span>
                <span class="font-body-sm text-body-sm text-mpesa-green font-bold block">100% Varifocal Corridor</span>
              `;
            } else if (rowLabel.includes('Bare Chassis Weight')) {
              cell.innerHTML = `
                <div class="flex items-center gap-2">
                  <span class="font-data-metric text-data-metric text-primary">${frame.weight}</span>
                  <span class="material-symbols-outlined text-secondary text-[18px]">clock_loader_40</span>
                </div>
                <span class="font-body-sm text-body-sm text-on-surface-variant">${frame.material.slice(0, 32)}</span>
              `;
            } else if (rowLabel.includes('Facial Morphology')) {
              const shapes = frame.recommendedFaceShapes && frame.recommendedFaceShapes.length > 0 
                ? frame.recommendedFaceShapes 
                : ['Oval', 'Round', 'Universal'];
              cell.innerHTML = `
                <div class="flex flex-wrap gap-1">
                  ${shapes.map(s => `<span class="px-2 py-0.5 bg-surface-subtle text-on-surface font-label-sm text-[11px] rounded capitalize">${s}</span>`).join('')}
                </div>
              `;
            } else if (rowLabel.includes('Chassis Construction')) {
              cell.innerHTML = `
                <span class="font-title-md text-title-md text-primary font-bold block">${frame.material}</span>
                <p class="font-body-sm text-body-sm text-on-surface-variant mt-1">${frame.finish || 'Hand-Polished Finish'}</p>
              `;
            } else if (rowLabel.includes('Hinge Architecture')) {
              cell.innerHTML = `
                <span class="font-label-md text-label-md text-primary font-bold block">German OBE 5-Barrel Precision Flex</span>
                <p class="font-body-sm text-body-sm text-on-surface-variant">Teflon-coated pivot pins; 25k flex cycles</p>
              `;
            } else if (rowLabel.includes('Nose Support Mechanism')) {
              cell.innerHTML = `
                <span class="font-body-md text-body-md text-on-surface font-medium">Hypoallergenic Medical Silicone</span>
                <p class="font-body-sm text-body-sm text-on-surface-variant">Pressure-distributing contoured pads</p>
              `;
            } else if (rowLabel.includes('Temple Reinforcement')) {
              cell.innerHTML = `
                <span class="font-body-md text-body-md text-on-surface">${frame.material.includes('Titanium') ? 'Micro-Fluted Laser Titanium Inlay' : 'Continuous 0.8mm Titanium Filament'}</span>
              `;
            } else if (rowLabel.includes('High Myopia Tolerance')) {
              const maxSph = frame.prescriptionCompatibility?.sphMin || -10;
              cell.innerHTML = `
                <div class="flex items-center gap-2">
                  <span class="font-data-metric text-data-metric text-mpesa-green">Optimal up to ${maxSph}.00 D</span>
                </div>
                <p class="font-body-sm text-body-sm text-on-surface-variant mt-1">Conceals high-index 1.67 / 1.74 edge bulk</p>
              `;
            } else if (rowLabel.includes('Varifocal') || rowLabel.includes('Progressive')) {
              cell.innerHTML = `
                <div class="flex items-center gap-1.5 text-mpesa-green font-bold">
                  <span class="material-symbols-outlined text-[18px]">verified</span>
                  <span class="font-label-md text-label-md">100% Certified</span>
                </div>
                <p class="font-body-sm text-body-sm text-on-surface-variant mt-0.5">Accommodates digital progression corridor</p>
              `;
            } else if (rowLabel.includes('Ultra-Thin 1.74')) {
              cell.innerHTML = `
                <span class="font-body-md text-body-md text-on-surface font-bold text-mpesa-green">Fully Supported</span>
                <p class="font-body-sm text-body-sm text-outline">Standard V-bevel optical edging</p>
              `;
            } else if (rowLabel.includes('Complete Lens Package')) {
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-primary">KSh ${Number(frame.price + 3500).toLocaleString('en-KE')}</span>
                <span class="font-body-sm text-body-sm text-outline block">STK Prompt: Buy Goods 889211</span>
              `;
            } else if (rowLabel.includes('Chassis Only')) {
              cell.innerHTML = `
                <span class="font-title-md text-title-md text-on-surface">KSh ${Number(frame.price).toLocaleString('en-KE')}</span>
              `;
            } else if (rowLabel.includes('Spexlens Circle VIP') || rowLabel.includes('EyeKart Circle VIP')) {
              const vipPrice = Math.round(frame.price * 0.8);
              const savings = Math.round(frame.price * 0.2);
              cell.innerHTML = `
                <span class="font-data-metric text-data-metric text-secondary font-bold">KSh ${Number(vipPrice).toLocaleString('en-KE')}</span>
                <span class="text-xs text-mpesa-green font-bold block">Save KSh ${Number(savings).toLocaleString('en-KE')}</span>
              `;
            } else if (rowLabel.includes('Fulfillment Timetable')) {
              cell.innerHTML = `
                <div class="flex items-center gap-1 text-mpesa-green font-bold">
                  <span class="material-symbols-outlined text-[16px]">electric_moped</span>
                  <span class="font-label-md text-label-md">Same-Day Dispatch</span>
                </div>
                <p class="font-body-sm text-body-sm text-on-surface-variant">Nairobi Metropolitan Express Courier</p>
              `;
            }
          });
        } else {
          // Empty slot for this column
          if (headerCol) {
            headerCol.innerHTML = `
              <div class="h-full flex flex-col items-center justify-center p-6 text-center bg-surface-cream/40 rounded-lg">
                <span class="material-symbols-outlined text-outline text-[32px] mb-2">add_circle_outline</span>
                <span class="font-label-md text-label-md text-on-surface font-bold mb-1">Empty Slot</span>
                <span class="font-body-sm text-body-sm text-outline mb-3">Add alternative frame to compare fit &amp; metrics</span>
                <a href="${global.EyeKartRouter ? global.EyeKartRouter.resolveTarget('catalog') : '#'}" data-path="catalog" class="px-3 py-1.5 bg-primary text-on-primary font-label-sm text-label-sm rounded hover:bg-graphite transition-colors">Select Frame +</a>
              </div>
            `;
          }
          document.querySelectorAll('.matrix-row').forEach(row => {
            const cell = row.querySelector(`.${colClass}`);
            if (cell) {
              cell.innerHTML = '<span class="font-body-sm text-outline">—</span>';
            }
          });
        }
      }
    }

    // Connect window.removeSku
    window.removeSku = function(colClass) {
      const match = colClass.match(/sku-col-([1-3])/);
      if (match && global.EyeKartStore) {
        const slotIdx = parseInt(match[1], 10) - 1;
        const comp = global.EyeKartStore.getComparison ? global.EyeKartStore.getComparison() : (global.EyeKartStore.state.comparison || []);
        if (comp[slotIdx]) {
          global.EyeKartStore.removeFromCompare(comp[slotIdx]);
        }
      }
    };

    // Connect Reset button to clear comparison tray
    const resetBtn = Array.from(document.querySelectorAll('button')).find(b => b.title === 'Clear selection' || b.textContent.includes('Reset'));
    if (resetBtn && !resetBtn.__eyekart_reset_bound) {
      resetBtn.__eyekart_reset_bound = true;
      resetBtn.onclick = null; // Clear inline onclick
      resetBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (confirm('Clear current optical selection?')) {
          if (global.EyeKartStore) global.EyeKartStore.clearCompare();
        }
      });
    }

    // Connect "Add 4th Frame +" button
    const add4thBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Add 4th Frame'));
    if (add4thBtn && !add4thBtn.__eyekart_bound) {
      add4thBtn.__eyekart_bound = true;
      add4thBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (global.EyeKartRouter) global.EyeKartRouter.navigate('catalog');
      });
    }

    // Subscribe to store comparison updates
    if (global.EyeKartStore) {
      global.EyeKartStore.subscribe('comparison', renderComparisonMatrix);
    }

    // Run initial render
    renderComparisonMatrix();

    if (btnDiff && !btnDiff.__eyekart_bound) {
      btnDiff.__eyekart_bound = true;
      btnDiff.addEventListener('click', () => {
        btnDiff.classList.add('bg-primary', 'text-on-primary');
        btnDiff.classList.remove('bg-surface-cream', 'text-on-surface');
        if (btnAll) {
          btnAll.classList.remove('bg-primary', 'text-on-primary');
          btnAll.classList.add('bg-surface-cream', 'text-on-surface');
        }

        rows.forEach(row => {
          const cells = Array.from(row.querySelectorAll('.sku-col-1, .sku-col-2, .sku-col-3')).map(c => c.textContent.trim());
          if (cells.length > 1) {
            const isIdentical = cells.every(v => v === cells[0]);
            if (isIdentical) {
              row.classList.add('opacity-30');
            } else {
              row.classList.add('bg-cyan-accent/10');
            }
          }
        });
      });
    }

    if (btnAll && !btnAll.__eyekart_bound) {
      btnAll.__eyekart_bound = true;
      btnAll.addEventListener('click', () => {
        btnAll.classList.add('bg-primary', 'text-on-primary');
        btnAll.classList.remove('bg-surface-cream', 'text-on-surface');
        if (btnDiff) {
          btnDiff.classList.remove('bg-primary', 'text-on-primary');
          btnDiff.classList.add('bg-surface-cream', 'text-on-surface');
        }

        rows.forEach(row => {
          row.classList.remove('opacity-30', 'bg-cyan-accent/10');
        });
      });
    }

    const shareBtn = document.getElementById('btn-share-blueprint') || document.querySelector('[data-action="share-blueprint"]');
    if (shareBtn && !shareBtn.__eyekart_bound) {
      shareBtn.__eyekart_bound = true;
      shareBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const url = encodeURIComponent(window.location.href);
        window.open(`https://wa.me/?text=Compare%20Spexlens%20Optical%20Specs%3A%20${url}`, '_blank');
      });
    }
  }

  // --- Spatial Master Caustic Loop ---
  function bootstrapSpatialMaster() {
    const canvas = document.getElementById('ambient-caustic-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let time = 0;
    function renderCaustics() {
      time += 0.02;
      canvas.width = canvas.parentElement?.clientWidth || 800;
      canvas.height = canvas.parentElement?.clientHeight || 600;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(6, 182, 212, 0.03)';

      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        const x = canvas.width / 2 + Math.sin(time + i) * 150;
        const y = canvas.height / 2 + Math.cos(time * 0.8 + i) * 100;
        const r = 80 + Math.sin(time * 1.2 + i) * 40;
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(renderCaustics);
    }
    renderCaustics();
  }

  // --- Clinical Examination Report Bootstrap (Phase 5.1) ---
  function bootstrapClinicalReport() {
    const store = global.EyeKartStore;
    const router = global.EyeKartRouter;
    const params = (typeof window !== 'undefined' && window.location && window.location.search) 
      ? new URLSearchParams(window.location.search) 
      : new URLSearchParams();
    
    const orderId = params.get('orderId') || params.get('reviewOrder');
    let activeOrder = null;
    if (store) {
      if (orderId) {
        activeOrder = store.getOrder(orderId);
      } else {
        const pending = store.getPendingReviewOrders();
        if (pending.length > 0) activeOrder = pending[0];
      }
    }

    // 1. Interactive Diopter Transpose (+/- Cylinder) Toggle
    const toggleBtn = document.getElementById('toggle-units');
    if (toggleBtn && !toggleBtn.__eyekart_bound) {
      toggleBtn.__eyekart_bound = true;
      let isTransposed = false;

      function transposeRx(sphVal, cylVal, axisVal) {
        const sph = parseFloat(sphVal) || 0;
        const cyl = parseFloat(cylVal) || 0;
        const axis = parseInt(String(axisVal).replace(/[^0-9]/g, ''), 10) || 0;

        const newSph = (sph + cyl).toFixed(2);
        const newCyl = (-cyl).toFixed(2);
        let newAxis = (axis + 90) % 180;
        if (newAxis === 0) newAxis = 180;

        const sphStr = (parseFloat(newSph) > 0 ? '+' : '') + newSph;
        const cylStr = (parseFloat(newCyl) > 0 ? '+' : '') + newCyl;
        const axisStr = String(newAxis).padStart(3, '0') + '°';
        return { sph: sphStr, cyl: cylStr, axis: axisStr };
      }

      const tbody = document.querySelector('table tbody');
      if (tbody) {
        const rows = tbody.querySelectorAll('tr');
        if (rows.length >= 2) {
          const odCells = rows[0].querySelectorAll('td');
          const osCells = rows[1].querySelectorAll('td');
          const baseOD = { sph: odCells[1]?.textContent.trim(), cyl: odCells[2]?.textContent.trim(), axis: odCells[3]?.textContent.trim() };
          const baseOS = { sph: osCells[1]?.textContent.trim(), cyl: osCells[2]?.textContent.trim(), axis: osCells[3]?.textContent.trim() };

          toggleBtn.addEventListener('click', (e) => {
            e.preventDefault();
            isTransposed = !isTransposed;
            if (isTransposed) {
              const tOD = transposeRx(baseOD.sph, baseOD.cyl, baseOD.axis);
              const tOS = transposeRx(baseOS.sph, baseOS.cyl, baseOS.axis);
              if (odCells[1]) odCells[1].textContent = tOD.sph;
              if (odCells[2]) odCells[2].textContent = tOD.cyl;
              if (odCells[3]) odCells[3].textContent = tOD.axis;
              if (osCells[1]) osCells[1].textContent = tOS.sph;
              if (osCells[2]) osCells[2].textContent = tOS.cyl;
              if (osCells[3]) osCells[3].textContent = tOS.axis;
              toggleBtn.textContent = 'Active: Plus Cylinder Format (+)';
              toggleBtn.classList.add('bg-primary', 'text-optical-white');
              if (store) store.showToast('Diopter matrix transposed to Plus Cylinder format', 'swap_horiz');
            } else {
              if (odCells[1]) odCells[1].textContent = baseOD.sph;
              if (odCells[2]) odCells[2].textContent = baseOD.cyl;
              if (odCells[3]) odCells[3].textContent = baseOD.axis;
              if (osCells[1]) osCells[1].textContent = baseOS.sph;
              if (osCells[2]) osCells[2].textContent = baseOS.cyl;
              if (osCells[3]) osCells[3].textContent = baseOS.axis;
              toggleBtn.textContent = 'Toggle SPH / CYL Transpose (+/-)';
              toggleBtn.classList.remove('bg-primary', 'text-optical-white');
              if (store) store.showToast('Diopter matrix restored to Minus Cylinder format', 'swap_horiz');
            }
          });
        }
      }
    }

    // 2. Configure Lenses with This Rx
    const configBtn = Array.from(document.querySelectorAll('button')).find(b => 
      b.textContent && b.textContent.includes('Configure Lenses with This Rx')
    );
    if (configBtn && !configBtn.__eyekart_bound) {
      configBtn.__eyekart_bound = true;
      configBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (store) {
          store.setPrescription({
            od: { sph: '-4.25', cyl: '-0.75', axis: '095', add: '+0.75' },
            os: { sph: '-3.75', cyl: '-0.50', axis: '085', add: '+0.75' },
            pd: '63.5',
            verified: true,
            verificationStatus: 'OPTOMETRIST_VERIFIED',
            reviewedBy: 'Dr. Kevin Omondi, MCOptom • OCK #0512',
            reportId: '#OCK-EK-94820-2024'
          });
          store.showToast('Official Clinical Rx loaded into Precision Lens Configurator', 'tune');
        }
        if (router) {
          router.navigate('lens-customizer');
        }
      });
    }

    // 3. Sync to Aga Khan / MOH E-Record
    const syncBtn = Array.from(document.querySelectorAll('button')).find(b => 
      b.textContent && b.textContent.includes('Sync to Aga Khan')
    );
    if (syncBtn && !syncBtn.__eyekart_bound) {
      syncBtn.__eyekart_bound = true;
      syncBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (store) {
          store.showToast('Clinical Dossier synced to Aga Khan Hospital & MOH Registry (#MOH-NRB-7721-OP)', 'cloud_sync');
        }
      });
    }

    // 4. Select with Rx frame buttons
    document.querySelectorAll('a').forEach(link => {
      if (link.textContent && link.textContent.includes('Select with Rx') && !link.__eyekart_bound) {
        link.__eyekart_bound = true;
        link.addEventListener('click', (e) => {
          e.preventDefault();
          const card = link.closest('.p-space-md');
          const is804 = card && card.textContent.includes('EK-804');
          const targetSku = is804 ? 'EK-804' : 'EK-902';
          if (store) store.setSelectedSku(targetSku);
          if (router) router.navigate('lens-customizer', `sku=${targetSku}`);
        });
      }
    });

    // 5. Dynamic Clinical Status & Optometrist Review Actions
    if (activeOrder) {
      // Update patient info if custom
      if (activeOrder.customer && activeOrder.customer.name) {
        const pName = document.querySelector('.font-title-md.text-primary.font-semibold.block.mt-0\\.5');
        if (pName && pName.textContent.includes('Wanjiku')) {
          pName.textContent = activeOrder.customer.name;
        }
      }

      // Update Clinical Status badge
      const statusBlock = document.querySelectorAll('.grid-cols-2.sm\\:grid-cols-4 > div')[3];
      if (statusBlock) {
        const badge = statusBlock.querySelector('.font-label-md');
        if (badge) {
          const pStatus = activeOrder.prescriptionStatus || (activeOrder.status === 'PRESCRIPTION_REVIEW' ? 'PENDING_OPTOMETRIST_REVIEW' : 'APPROVED');
          if (pStatus === 'PENDING_OPTOMETRIST_REVIEW' || activeOrder.status === 'PRESCRIPTION_REVIEW') {
            badge.className = 'inline-flex items-center gap-1 font-label-md text-label-md text-amber-800 bg-amber-500/15 px-2 py-0.5 rounded font-semibold mt-1';
            badge.innerHTML = '<span class="material-symbols-outlined text-[16px]">hourglass_top</span> Pending Optometrist Review';
          } else if (pStatus === 'REJECTED' || activeOrder.status === 'PRESCRIPTION_REJECTED') {
            badge.className = 'inline-flex items-center gap-1 font-label-md text-label-md text-error bg-error/15 px-2 py-0.5 rounded font-semibold mt-1';
            badge.innerHTML = '<span class="material-symbols-outlined text-[16px]">cancel</span> Prescription Declined';
          } else if (pStatus === 'CLARIFICATION_REQUESTED' || activeOrder.status === 'CLARIFICATION_REQUESTED') {
            badge.className = 'inline-flex items-center gap-1 font-label-md text-label-md text-cyan-800 bg-cyan-700/15 px-2 py-0.5 rounded font-semibold mt-1';
            badge.innerHTML = '<span class="material-symbols-outlined text-[16px]">help_outline</span> Clarification Requested';
          } else {
            badge.className = 'inline-flex items-center gap-1 font-label-md text-label-md text-mpesa-green font-semibold mt-1';
            badge.innerHTML = '<span class="material-symbols-outlined text-[16px]">check_circle</span> Approved for Surfacing';
          }
        }
      }

      // If order is pending review, inject Optometrist Review Controls in Quick Command Actions sidebar
      if (activeOrder.prescriptionStatus === 'PENDING_OPTOMETRIST_REVIEW' || activeOrder.status === 'PRESCRIPTION_REVIEW') {
        const actionBox = document.querySelector('.lg\\:col-span-4.flex.flex-col');
        if (actionBox && !document.getElementById('optometrist-review-controls')) {
          const ctrlDiv = document.createElement('div');
          ctrlDiv.id = 'optometrist-review-controls';
          ctrlDiv.className = 'mt-3 pt-3 border-t border-border-hairline flex flex-col gap-2 bg-surface-cream/50 p-3 rounded';
          ctrlDiv.innerHTML = `
            <div class="flex items-center justify-between">
              <span class="font-label-sm text-[11px] uppercase tracking-wider text-secondary font-bold">Attending Optometrist Actions</span>
              <span class="text-[10px] text-on-surface-variant font-mono">Order #${activeOrder.orderId}</span>
            </div>
            <p class="font-body-sm text-[11px] text-on-surface-variant">Reviewing customer prescription for Free-Form German CNC lens edging clearance.</p>
            <button id="btn-optometrist-approve" class="w-full px-3 py-2 rounded bg-mpesa-green text-optical-white font-label-sm text-label-sm font-semibold flex items-center justify-center gap-1.5 hover:brightness-105 transition-all shadow-sm">
              <span class="material-symbols-outlined text-[16px]">verified</span>
              Approve Prescription for Surfacing
            </button>
            <div class="grid grid-cols-2 gap-2">
              <button id="btn-optometrist-clarify" class="px-2 py-1.5 rounded bg-optical-white text-cyan-800 border border-cyan-700/30 font-label-sm text-[11px] font-semibold flex items-center justify-center gap-1 hover:bg-cyan-50 transition-all">
                <span class="material-symbols-outlined text-[14px]">help_outline</span> Clarify
              </button>
              <button id="btn-optometrist-reject" class="px-2 py-1.5 rounded bg-optical-white text-error border border-error/30 font-label-sm text-[11px] font-semibold flex items-center justify-center gap-1 hover:bg-error/10 transition-all">
                <span class="material-symbols-outlined text-[14px]">cancel</span> Decline
              </button>
            </div>
          `;
          actionBox.appendChild(ctrlDiv);

          ctrlDiv.querySelector('#btn-optometrist-approve')?.addEventListener('click', () => {
            store.reviewPrescription(activeOrder.orderId, 'APPROVE');
            bootstrapClinicalReport();
          });
          ctrlDiv.querySelector('#btn-optometrist-clarify')?.addEventListener('click', () => {
            store.reviewPrescription(activeOrder.orderId, 'REQUEST_CLARIFICATION', { notes: 'Please verify if right eye axis is 95° or 175° and confirm monocular PD.' });
            bootstrapClinicalReport();
          });
          ctrlDiv.querySelector('#btn-optometrist-reject')?.addEventListener('click', () => {
            store.reviewPrescription(activeOrder.orderId, 'REJECT', { reason: 'Prescription diopters out of range for selected frame bevel profile.' });
            bootstrapClinicalReport();
          });
        }
      }
    }
  }

  // --- F02: Breadcrumbs on inner pages ---
  // One shared breadcrumb, injected as the first child of the first <main>
  // (in normal flow, below the fixed header). Labels are static per page;
  // the Home + section links use data-path so the router binds them.
  // Skipped: homepage (is home), 404 (dead-end page with its own way back),
  // the booking page (already has a hand-built breadcrumb), and the two
  // minimal-chrome mobile pages (checkout, split VTO).
  var BREADCRUMB_PAGES = {
    'eyekart_optical_catalog_faceted_filters': { label: 'Catalog' },
    'eyekart_3d_product_detail_studio': { section: 'Shop', sectionPath: 'catalog', label: 'Product Details' },
    'eyekart_optical_catalog_quick_view_dimension_blueprint': { section: 'Shop', sectionPath: 'catalog', label: 'Quick View' },
    'eyekart_catalog_collection_live_try_on_studio_active_mode': { section: 'Shop', sectionPath: 'catalog', label: 'Collection Try-On' },
    'eyekart_precision_lens_configurator': { section: 'Shop', sectionPath: 'catalog', label: 'Lens Configurator' },
    'eyekart_live_camera_virtual_try_on_vto_studio': { label: 'Virtual Try-On' },
    'eyekart_vto_calibration_pd_biometric_scanner': { section: 'Try-On', sectionPath: 'virtual-try-on', label: 'PD Calibration' },
    'eyekart_split_screen_comparison_vto_frame_a_vs_frame_b': { section: 'Try-On', sectionPath: 'virtual-try-on', label: 'Compare Frames' },
    'eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio': { section: 'Try-On', sectionPath: 'virtual-try-on', label: 'Frame Comparison' },
    'eyekart_customer_account_orders_prescriptions_management': { label: 'My Account' },
    'eyekart_desktop_m_pesa_express_checkout': { label: 'Checkout' },
    'eyekart_order_confirmation_live_nairobi_courier_tracking': { label: 'Order Tracking' },
    'eyekart_m_pesa_payment_verified_live_courier_dispatch': { label: 'Payment Confirmed' },
    'eyekart_clinical_examination_report_precision_diopter_summary': { section: 'Clinic', sectionPath: 'book-eye-test', label: 'Clinical Report' },
    'eyekart_corporate_optical_insurance_claim_pre_authorization': { section: 'Clinic', sectionPath: 'book-eye-test', label: 'Insurance Claim' },
    'eyekart_claim_approved_electronic_pre_auth_letter_modal': { section: 'Clinic', sectionPath: 'book-eye-test', label: 'Pre-Authorization' },
    'eyekart_kra_etr_tax_invoice_clinical_ophthalmic_certificate': { section: 'Clinic', sectionPath: 'book-eye-test', label: 'Tax Invoice' },
    'eyekart_integrated_spatial_optical_master_experience': { label: 'Spatial Experience' }
  };

  function bootstrapBreadcrumbs() {
    if (typeof document === 'undefined' || document.querySelector('[data-ek-breadcrumb]')) return;
    const pathname = (global.location && global.location.pathname) || '';
    let entry = null;
    for (const key in BREADCRUMB_PAGES) {
      if (pathname.indexOf(key) !== -1) { entry = BREADCRUMB_PAGES[key]; break; }
    }
    if (!entry) return;
    const main = document.querySelector('main');
    if (!main) return;
    const doc = document;
    const nav = doc.createElement('nav');
    nav.setAttribute('aria-label', 'Breadcrumb');
    nav.setAttribute('data-ek-breadcrumb', '');
    nav.className = 'w-full px-margin-mobile lg:px-margin py-3';
    const ol = doc.createElement('ol');
    ol.className = 'flex flex-wrap items-center gap-2 font-label-sm text-label-sm text-on-surface-variant';
    const homeLi = doc.createElement('li');
    const homeA = doc.createElement('a');
    homeA.setAttribute('data-path', 'home');
    homeA.setAttribute('href', '#');
    homeA.className = 'hover:text-primary transition-colors flex items-center gap-1';
    const homeIcon = doc.createElement('span');
    homeIcon.className = 'material-symbols-outlined text-[14px]';
    homeIcon.textContent = 'home';
    homeA.appendChild(homeIcon);
    homeA.appendChild(doc.createTextNode('Atelier'));
    homeLi.appendChild(homeA);
    ol.appendChild(homeLi);
    const sep = function () {
      const li = doc.createElement('li');
      li.setAttribute('aria-hidden', 'true');
      const s = doc.createElement('span');
      s.className = 'text-outline-variant';
      s.textContent = '/';
      li.appendChild(s);
      return li;
    };
    if (entry.section) {
      ol.appendChild(sep());
      const secLi = doc.createElement('li');
      const secA = doc.createElement('a');
      secA.setAttribute('data-path', entry.sectionPath);
      secA.setAttribute('href', '#');
      secA.className = 'hover:text-primary transition-colors';
      secA.textContent = entry.section;
      secLi.appendChild(secA);
      ol.appendChild(secLi);
    }
    ol.appendChild(sep());
    const curLi = doc.createElement('li');
    const cur = doc.createElement('span');
    cur.className = 'text-primary font-semibold';
    cur.setAttribute('aria-current', 'page');
    cur.textContent = entry.label;
    curLi.appendChild(cur);
    ol.appendChild(curLi);
    nav.appendChild(ol);
    main.insertBefore(nav, main.firstChild);
    // The fixed header's height varies by page/viewport and main's top
    // padding was sized for the original first content, not for a
    // breadcrumb — on some pages (spatial, account, VTO) the breadcrumb
    // would start underneath the header. Push the breadcrumb content
    // below the header with padding-top on the nav itself: margin-top
    // does NOT work here (as main's first child it collapses away —
    // verified in the browser: computed margin stays 0). Measure the
    // clearance from layout (not viewport rects, so it stays correct
    // after scrolling); a no-op where it already clears (catalog,
    // product). The inline padding-top replaces the py-3 top padding,
    // so the ol lands exactly headerHeight + 8px down.
    const placeBreadcrumb = function () {
      const header = document.querySelector('header');
      if (!header) return;
      nav.style.paddingTop = '';
      const docTop = nav.getBoundingClientRect().top + (window.scrollY || 0);
      const need = Math.ceil(header.offsetHeight - docTop) + 8;
      if (need > 0) nav.style.paddingTop = need + 'px';
    };
    placeBreadcrumb();
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('resize', placeBreadcrumb);
      // The Tailwind Play CDN applies its generated styles asynchronously,
      // so the header height measured at DOMContentLoaded can still be
      // the unstyled height (the mega-menu panels are visible until the
      // `hidden` utility lands). Re-measure once everything has loaded,
      // when the header has its final height.
      window.addEventListener('load', placeBreadcrumb);
    }
  }

  // --- F02: Desktop mega-menu keyboard and pointer behavior ---
  function initNavA11y() {
    const groups = [];
    document.querySelectorAll('header .group > a[aria-haspopup="true"]').forEach(trigger => {
      const panel = trigger.nextElementSibling;
      if (!panel || trigger.__eyekart_nav_bound) return;
      trigger.__eyekart_nav_bound = true;
      const group = trigger.parentElement;
      groups.push({ trigger, panel, group });
      panel.classList.add('ek-mega-panel');
      let suppressFocusOpen = false;
      let lastTouchOpenAt = 0;
      const expand = open => {
        if (open) group.classList.remove('ek-mega-dismissed');
        trigger.setAttribute('aria-expanded', String(open));
      };
      group.addEventListener('mouseenter', () => expand(true));
      group.addEventListener('mouseleave', () => {
        group.classList.remove('ek-mega-dismissed');
        if (!group.contains(document.activeElement)) expand(false);
      });
      trigger.addEventListener('focus', () => {
        if (suppressFocusOpen) { suppressFocusOpen = false; return; }
        expand(true);
      });
      group.addEventListener('focusout', event => {
        if (!group.contains(event.relatedTarget)) {
          group.classList.remove('ek-mega-dismissed');
          expand(false);
        }
      });
      trigger.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' && trigger.getAttribute('aria-expanded') !== 'true') {
          lastTouchOpenAt = Date.now();
        }
      });
      trigger.addEventListener('click', event => {
        if (lastTouchOpenAt && (Date.now() - lastTouchOpenAt) < 500) {
          lastTouchOpenAt = 0;
          if (trigger.getAttribute('aria-expanded') !== 'true') {
            event.preventDefault();
            event.stopPropagation();
            groups.forEach(g => { if (g.group !== group) g.trigger.setAttribute('aria-expanded', 'false'); });
            expand(true);
          }
        }
      }, true);
      group.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown' && event.target === trigger) {
          event.preventDefault();
          expand(true);
          panel.querySelector('a[href]')?.focus();
        } else if (event.key === 'Escape' && (trigger.getAttribute('aria-expanded') === 'true' || group.contains(document.activeElement))) {
          event.preventDefault();
          group.classList.add('ek-mega-dismissed');
          expand(false);
          suppressFocusOpen = true;
          trigger.focus({ preventScroll: true });
        }
      });
    });
    if (groups.length && !document.__eyekart_mega_outside_bound) {
      document.__eyekart_mega_outside_bound = true;
      document.addEventListener('pointerdown', event => {
        groups.forEach(({ trigger, group }) => {
          if (!group.contains(event.target)) {
            group.classList.remove('ek-mega-dismissed');
            trigger.setAttribute('aria-expanded', 'false');
          }
        });
      });
    }
  }

  // --- NAV-1: hide-on-scroll header + mobile navigation drawer ---
  // Root cause (verified in Chromium, 5 pages x 360/390/768/1440): the
  // header was a plain `fixed top-0` element with NO scroll behaviour at
  // all — no scroll listener, no hide/show class anywhere in the shared
  // JS. It stayed glued to the viewport at every scroll position,
  // permanently occupying 154px (desktop) to 202px (phone, where the
  // announcement bar wraps to 3 lines) — up to a quarter of a phone
  // screen — even deep in a long page. And there was no mobile nav at
  // all: no hamburger, no drawer on any page at 360/390, so the
  // hover-only mega-menu subcategories were unreachable by touch.
  //
  // This keeps everything in shared code (no per-page edits): the
  // behaviour applies to every page whose header is fixed AND carries
  // the category nav (20 of 23 pages). The two slim fixed headers
  // (mobile M-PESA checkout, split-VTO comparison) have no category nav
  // and stay always-visible; the 404 header is static, not fixed, and
  // is left alone. The drawer is built by cloning the desktop header
  // nav, so it can never drift out of sync with the categories.
  function initNavbar() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    var header = document.querySelector('header');
    if (!header || header.__eyekart_navbar_bound) return;
    header.__eyekart_navbar_bound = true;
    var isFixed = window.getComputedStyle(header).position === 'fixed';
    var catNav = header.querySelector('nav[data-active-classes]') || header.querySelector('nav');
    // Category nav = the nav that holds the Eyeglasses/Sunglasses links.
    // Two header families exist: the mega-menu family (data-path
    // eyeglasses-collection / sunglasses-collection, 11 pages) and the
    // flat family (data-path eyeglasses / sunglasses, plain links, 9
    // pages — its nav is `hidden md:flex`, so it vanishes entirely
    // below 768px, which is exactly why the drawer matters there).
    // Page-content navs (account tabs, checkout steps) are NOT in the
    // header, so `header nav` is the category nav wherever one exists.
    var hasCatNav = !!(catNav && catNav.querySelector('a[data-path="eyeglasses-collection"], a[data-path="eyeglasses"], a[data-path="sunglasses-collection"], a[data-path="sunglasses"]'));
    if (!isFixed || !hasCatNav) return;
    header.classList.add('ek-nav-scrollable');

    var HIDE_AFTER = 120; // px scrolled before the header may hide
    var DELTA = 8;        // ignore sub-8px scroll jitter (no flicker)
    var lastY = window.scrollY || 0;
    var ticking = false;
    var drawerOpen = false;
    var reducedMotion = false;
    try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* assume motion ok */ }

    function show() { header.classList.remove('ek-nav-hidden'); }
    function hide() { header.classList.add('ek-nav-hidden'); }
    function focusInHeader() {
      try { return header.contains(document.activeElement); } catch (e) { return false; }
    }

    function onScrollTick() {
      ticking = false;
      var y = window.scrollY || 0;
      var delta = y - lastY;
      // Accumulate small deltas so slow scrolling can still reveal the header.
      if (drawerOpen || focusInHeader() || y <= 0) {
        lastY = y;
        show();
        return;
      }
      if (Math.abs(delta) <= DELTA) return;
      lastY = y;
      if (delta > 0 && y > HIDE_AFTER) hide();
      else if (delta < 0) show();
    }
    function onScroll() {
      if (!ticking) {
        ticking = true;
        // jsdom (regression suites) has no rAF: run synchronously there.
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(onScrollTick);
        else onScrollTick();
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    // A keyboard user tabbing into the header must always see it.
    header.addEventListener('focusin', show);
    // Reduced motion: the class toggle still works, the CSS kills the
    // transition, so the header appears/disappears instantly.
    if (reducedMotion) show();

    // ----- Mobile drawer (below lg) -----
    // Hamburger: first child of the header's main row (the flex row
    // holding the logo link), 44px touch target, hidden by CSS >= lg.
    var toggle = null;
    var drawer = null;
    var backdrop = null;
    var lastFocused = null;
    try {
      var logoLink = header.querySelector('a[data-path="home"]');
      var row = null;
      if (logoLink) {
        var el = logoLink;
        while (el && el !== header) {
          if (el.tagName === 'DIV' && (el.className || '').indexOf('justify-between') !== -1) { row = el; break; }
          el = el.parentElement;
        }
      }
      if (!row) row = header.querySelector('.h-20, .h-28');
      if (row) {
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'ek-nav-toggle';
        toggle.setAttribute('aria-label', 'Open menu');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', 'ek-mobile-nav');
        toggle.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">menu</span>';
        row.insertBefore(toggle, row.firstChild);
      }
    } catch (e) { toggle = null; }
    if (!toggle) return; // hide-on-scroll above still applies

    // Build the drawer from the live desktop nav (clone, never retype):
    // top-level links, Eyeglasses/Sunglasses groups as accordions with
    // every panel link under its section heading, then the header's
    // utility links (3D Try-On, AI Frame Finder, Book Clinic Test,
    // Upload Rx) and My Portal.
    function cleanLink(a) {
      var c = a.cloneNode(true);
      if (a.getAttribute('aria-current') !== 'page') c.removeAttribute('aria-current');
      c.removeAttribute('aria-expanded');
      c.removeAttribute('aria-haspopup');
      return c;
    }
    function linkText(a) { return (a.textContent || '').replace(/\s+/g, ' ').trim(); }
    function buildDrawer() {
      drawer = document.createElement('div');
      drawer.id = 'ek-mobile-nav';
      drawer.className = 'ek-mobile-nav';
      drawer.setAttribute('role', 'dialog');
      drawer.setAttribute('aria-modal', 'true');
      drawer.setAttribute('aria-label', 'Menu');
      drawer.setAttribute('aria-hidden', 'true');
      var head = document.createElement('div');
      head.className = 'ek-mobile-nav-head';
      var brand = document.createElement('span');
      brand.className = 'spexlens-wordmark spexlens-wordmark--compact';
      var embLight = document.createElement('img');
      embLight.src = '/assets/images/spexlens-emblem-black.svg';
      embLight.alt = '';
      embLight.className = 'spexlens-wordmark__emblem spexlens-wordmark__emblem--light';
      embLight.width = 36;
      embLight.height = 24;
      embLight.decoding = 'async';
      embLight.setAttribute('aria-hidden', 'true');
      var embDark = document.createElement('img');
      embDark.src = '/assets/images/spexlens-emblem-white.svg';
      embDark.alt = '';
      embDark.className = 'spexlens-wordmark__emblem spexlens-wordmark__emblem--dark';
      embDark.width = 36;
      embDark.height = 24;
      embDark.decoding = 'async';
      embDark.setAttribute('aria-hidden', 'true');
      var brandText = document.createElement('span');
      brandText.className = 'spexlens-wordmark__text';
      var brandName = document.createElement('span');
      brandName.className = 'spexlens-wordmark__name';
      brandName.textContent = (global.SpexlensBusinessAuthority && global.SpexlensBusinessAuthority.customerFacing && global.SpexlensBusinessAuthority.customerFacing.tradingName) || 'Spexlens';
      var brandSub = document.createElement('span');
      brandSub.className = 'spexlens-wordmark__sub';
      brandSub.textContent = 'Nairobi Atelier';
      brandText.appendChild(brandName);
      brandText.appendChild(brandSub);
      brand.appendChild(embLight);
      brand.appendChild(embDark);
      brand.appendChild(brandText);
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ek-mobile-nav-close';
      closeBtn.setAttribute('aria-label', 'Close menu');
      closeBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">close</span>';
      head.appendChild(brand);
      head.appendChild(closeBtn);
      drawer.appendChild(head);
      var list = document.createElement('div');
      list.className = 'ek-mobile-nav-list';
      drawer.appendChild(list);

      var children = catNav ? Array.prototype.slice.call(catNav.children) : [];
      children.forEach(function (child) {
        var tag = child.tagName;
        if (tag === 'A') {
          var link = cleanLink(child);
          link.className = 'ek-mobile-nav-link';
          list.appendChild(link);
          return;
        }
        if (tag !== 'DIV') return;
        var trigger = child.querySelector(':scope > a[data-path]');
        var panel = child.querySelector(':scope > div');
        if (!trigger || !panel) {
          // Plain wrapper div (flat-nav family: the category links and
          // the utility links each sit in their own flex div, with no
          // mega-menu groups): every link inside is a top-level item.
          Array.prototype.slice.call(child.querySelectorAll('a[data-path]')).forEach(function (a) {
            var link = cleanLink(a);
            link.className = 'ek-mobile-nav-link';
            list.appendChild(link);
          });
          return;
        }
        var section = document.createElement('div');
        section.className = 'ek-mobile-nav-section';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ek-mobile-nav-acc';
        btn.setAttribute('aria-expanded', 'false');
        btn.textContent = linkText(trigger);
        var chev = document.createElement('span');
        chev.className = 'material-symbols-outlined ek-mobile-nav-chev';
        chev.setAttribute('aria-hidden', 'true');
        chev.textContent = 'expand_more';
        btn.appendChild(chev);
        var body = document.createElement('div');
        body.className = 'ek-mobile-nav-acc-body';
        body.hidden = true;
        // The group trigger itself is a real collection link: keep it as
        // the first item ("All Eyeglasses" reads as the trigger text).
        var all = cleanLink(trigger);
        all.className = 'ek-mobile-nav-link ek-mobile-nav-link-all';
        body.appendChild(all);
        Array.prototype.slice.call(panel.querySelectorAll('h4, a[data-path]')).forEach(function (node) {
          if (node.tagName === 'H4') {
            var h = document.createElement('div');
            h.className = 'ek-mobile-nav-subhead';
            h.textContent = linkText(node);
            body.appendChild(h);
          } else {
            var sub = cleanLink(node);
            sub.className = 'ek-mobile-nav-link ek-mobile-nav-sub';
            body.appendChild(sub);
          }
        });
        btn.addEventListener('click', function () {
          var open = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', open ? 'false' : 'true');
          body.hidden = open;
        });
        section.appendChild(btn);
        section.appendChild(body);
        list.appendChild(section);
      });

      // Utility links: header links with visible text that live outside
      // the category nav (and are not the logo / icon-only links).
      var util = document.createElement('div');
      util.className = 'ek-mobile-nav-util';
      var seen = {};
      Array.prototype.slice.call(header.querySelectorAll('a[data-path]')).forEach(function (a) {
        if (catNav.contains(a)) return;
        if (a === logoLink) return;
        if (a.querySelector('img')) return; // profile avatar link
        // Icon-only links (wishlist heart, bag) carry just the icon
        // ligature + badge count as text — no readable label, so skip.
        // (Utility links also carry an icon, but their label sits in a
        // sibling span, so they survive this test.)
        var probe = a.cloneNode(true);
        Array.prototype.slice.call(probe.querySelectorAll('.material-symbols-outlined')).forEach(function (s) { s.remove(); });
        var rest = (probe.textContent || '').replace(/[0-9]/g, '').replace(/\s+/g, ' ').trim();
        if (!rest) return;
        var t = linkText(a);
        if (!t) return;
        var key = a.getAttribute('data-path');
        if (seen[key]) return;
        seen[key] = true;
        var u = cleanLink(a);
        u.className = 'ek-mobile-nav-link ek-mobile-nav-util-link';
        util.appendChild(u);
      });
      var profilePaths = ['user-profile', 'my-account'];
      for (var pi = 0; pi < profilePaths.length; pi++) {
        var pPath = profilePaths[pi];
        if (header.querySelector('a[data-path="' + pPath + '"]') && !seen[pPath]) {
          seen[pPath] = true;
          var p = document.createElement('a');
          p.setAttribute('data-path', pPath);
          p.setAttribute('href', '#');
          p.className = 'ek-mobile-nav-link ek-mobile-nav-util-link';
          p.textContent = 'My Portal';
          util.appendChild(p);
        }
      }
      if (util.childNodes.length) {
        var sep = document.createElement('div');
        sep.className = 'ek-mobile-nav-sep';
        list.appendChild(sep);
        list.appendChild(util);
      }
      // The flat-nav family has no Home link in its category nav —
      // the drawer still needs a way home (the logo is behind it).
      if (!list.querySelector('a[data-path="home"]')) {
        var homeLink = document.createElement('a');
        homeLink.setAttribute('data-path', 'home');
        homeLink.setAttribute('href', '#');
        homeLink.className = 'ek-mobile-nav-link';
        homeLink.textContent = 'Home';
        list.insertBefore(homeLink, list.firstChild);
      }
      backdrop = document.createElement('div');
      backdrop.className = 'ek-mobile-nav-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
      document.body.appendChild(drawer);

      toggle.addEventListener('click', function () { drawerOpen ? closeDrawer() : openDrawer(); });
      closeBtn.addEventListener('click', closeDrawer);
      backdrop.addEventListener('click', closeDrawer);
      // Any link inside the drawer navigates (router-bound) — close
      // the drawer first so the new page never opens behind it.
      drawer.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('a[data-path]')) closeDrawer();
      });
      document.addEventListener('keydown', function (e) {
        if (!drawerOpen) return;
        if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); return; }
        if (e.key !== 'Tab') return;
        // Light focus trap: keep Tab cycling inside the drawer.
        // Only visible controls count (accordion bodies start hidden).
        var focusables = Array.prototype.slice.call(drawer.querySelectorAll('button, a[href]')).filter(function (el) {
          return el.offsetParent !== null && !el.disabled && !el.closest('[hidden]');
        });
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      });
      // Resizing up to desktop (where the toggle is hidden) closes it.
      window.addEventListener('resize', function () {
        if (drawerOpen && window.innerWidth >= 1024) closeDrawer();
      });
      window.addEventListener('pagehide', closeDrawer);
      window.addEventListener('pageshow', function () {
        if (!drawerOpen) lockScroll(false);
      });
    }

    function lockScroll(on) {
      try {
        document.documentElement.classList.toggle('ek-mobile-nav-scroll-lock', on);
      } catch (e) { /* non-fatal */ }
    }
    function openDrawer() {
      if (!drawer) buildDrawer();
      drawerOpen = true;
      lastFocused = document.activeElement;
      show(); // the header must stay visible behind/above the drawer
      drawer.classList.add('ek-mobile-nav--open');
      drawer.setAttribute('aria-hidden', 'false');
      backdrop.classList.add('ek-mobile-nav-backdrop--open');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'Close menu');
      lockScroll(true);
      var first = drawer.querySelector('.ek-mobile-nav-close');
      if (first) first.focus();
    }
    function closeDrawer() {
      if (!drawerOpen) return;
      drawerOpen = false;
      drawer.classList.remove('ek-mobile-nav--open');
      drawer.setAttribute('aria-hidden', 'true');
      if (backdrop) backdrop.classList.remove('ek-mobile-nav-backdrop--open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open menu');
      lockScroll(false);
      // Collapse any open accordion so the next open starts tidy.
      drawer.querySelectorAll('.ek-mobile-nav-acc[aria-expanded="true"]').forEach(function (b) {
        b.setAttribute('aria-expanded', 'false');
        var body = b.parentElement.querySelector('.ek-mobile-nav-acc-body');
        if (body) body.hidden = true;
      });
      // Restore focus safely (only if target is still attached and visible).
      if (lastFocused && lastFocused !== document.body && document.contains(lastFocused) && lastFocused.offsetParent !== null && lastFocused.focus) {
        lastFocused.focus({ preventScroll: true });
      } else if (toggle && toggle.offsetParent !== null && toggle.focus) {
        toggle.focus({ preventScroll: true });
      }
    }
    buildDrawer();
  }

  // --- Global Search Input Binding ---
  function bindGlobalSearch(dom) {
    dom = dom || {};
    const searchInputs = document.querySelectorAll(dom.searchInputs || 'input[placeholder*="Search" i]');
    searchInputs.forEach(input => {
      if (input.__eyekart_bound) return;
      input.__eyekart_bound = true;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const query = input.value.trim();
          if (query && global.EyeKartRouter) {
            global.EyeKartRouter.navigate('catalog', `q=${encodeURIComponent(query)}`);
          }
        }
      });
    });

    const finderBtns = Array.from(document.querySelectorAll(dom.kshFinderBtns || 'button')).filter(btn => 
      btn.textContent && btn.textContent.includes('KSh Finder')
    );
    finderBtns.forEach(btn => {
      if (btn.__eyekart_bound) return;
      btn.__eyekart_bound = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const parentInput = btn.parentElement?.querySelector('input');
        const query = parentInput ? parentInput.value.trim() : '';
        if (global.EyeKartRouter) {
          global.EyeKartRouter.navigate('catalog', query ? `q=${encodeURIComponent(query)}` : '');
        }
      });
    });
  }

  // Auto-run on DOM ready
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initEyeKartRuntime);
    } else {
      initEyeKartRuntime();
    }
  }

  global.EyeKartRuntime = {
    init: initEyeKartRuntime,
    version: '2.0.0'
  };

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
