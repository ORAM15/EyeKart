/* EyeKart Atelier Shelf — Saltmere-style "3D Feature Objects" (free build).
 *
 * Follows the open-sourced Saltmere interaction skill (MengTo/Skills,
 * 3d-feature-objects): each card keeps its heading, price and actions in
 * the DOM and shows one lit 3D frame in a bounded 2D canvas. One SHARED
 * WebGL renderer draws each dirty, visible card on a reusable transparent
 * WebGL canvas and copies the result to that card's 2D canvas
 * (drawImage). Each object keeps an independent camera and pose: the
 * starting three-quarter pose lives on an inner group inside a neutral
 * turntable pivot, and one lighting recipe (broad key, cooler edge light,
 * low fill) is used across the set. The camera is fitted for the
 * narrowest card with room left for the longest diagonal during a turn.
 *
 * Turntable (per the skill): pointer movement inside a card's artwork
 * rectangle maps to about +/-0.7 radians of yaw; while hovered, a gentle
 * 0.58 rad/s rotation is added so the frame still moves when the pointer
 * pauses; the yaw smooths toward its target with 1-exp(-10*dt); on
 * leave/cancel the frame returns along the shortest angular path
 * (atan2(sin(delta), cos(delta))). Rendering stops once angles settle.
 * Reduced motion: composed pose only, no auto-rotation; the ‹ › buttons
 * step the yaw instantly (they also serve keyboard/touch users).
 * If WebGL or a card's GLB fails, that card shows its static fallback and
 * the other cards keep working.
 */
(function (global) {
  'use strict';

  var BASE_YAW = -0.55; // starting three-quarter pose on the inner group
  var POINTER_YAW = 0.7; // +/- radians mapped from pointer x in the stage
  var DRIFT_RATE = 0.58; // rad/s of gentle rotation while hovered
  var SMOOTH = 10; // smoothing factor: 1 - exp(-10 * dt)
  var STEP = 0.6; // radians per turn-button tap
  var FOV = 45;
  var MAX_DPR = 2;

  // Real catalog frames, used only when CatalogService is unavailable.
  // tint: each frame's catalog default finish (first variant colorHex),
  // so the frame reads clearly on the white card. EK-902's baked GLB
  // colour is pale champagne and was faint on white; its default finish
  // is Matte Obsidian Black (#202224), the same dark finish the hero
  // film uses.
  var FALLBACK_FRAMES = {
    'EK-902': { name: 'Kibera Minimalist Titanium', price: 18500, modelUrl: '/assets/models/ek902.glb', tint: 0x202224 },
    'EK-804': { name: 'The Westlands Octagonal', price: 13800, modelUrl: '/assets/models/ek804.glb', tint: 0xE5C158 },
    'EK-102': { name: 'The Karen Round Acetate', price: 11200, modelUrl: '/assets/models/ek102.glb', tint: 0x6E3900 },
    'EK-915': { name: 'The Safari Aviator Wire', price: 15200, modelUrl: '/assets/models/ek915.glb', tint: 0xD4AF37 }
  };

  var REDUCED = false;
  try {
    REDUCED = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    REDUCED = false;
  }

  function shortestAngle(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function init() {
    var shared = global.EyeKartThree;
    if (!shared) return; // shared loader tag missing — shelf stays static
    var section = document.getElementById('atelier-shelf');
    if (!section) return;
    var cardEls = section.querySelectorAll('[data-ek-shelf-card]');
    if (!cardEls.length) return;

    var cards = [];
    var svc = global.CatalogService;
    for (var i = 0; i < cardEls.length; i++) {
      var el = cardEls[i];
      var sku = el.getAttribute('data-sku') || el.getAttribute('data-ek-shelf-card') || '';
      var frame = FALLBACK_FRAMES[sku] || null;
      if (svc && svc.getBySku) {
        try {
          var prod = svc.getBySku(sku);
          if (prod) {
            frame = {
              name: prod.name || (frame && frame.name) || sku,
              price: prod.price,
              modelUrl: prod.asset3D && prod.asset3D.modelUrl ? prod.asset3D.modelUrl : (frame && frame.modelUrl),
              // Keep the shelf tint from FALLBACK_FRAMES on purpose: the
              // catalog's first variant is NOT always the default finish
              // (EK-902's first variant is pale champagne; its default is
              // Matte Obsidian Black, the finish the hero shows).
              tint: frame && frame.tint
            };
          }
        } catch (e) {
          /* keep the fallback frame */
        }
      }
      if (!frame || !frame.modelUrl) continue;
      var stage = el.querySelector('[data-ek-shelf-stage]');
      var canvas2d = stage ? stage.querySelector('[data-ek-shelf-canvas]') : null;
      if (!stage || !canvas2d) continue;
      cards.push({
        sku: sku,
        url: shared.resolveAssetUrl(frame.modelUrl),
        tint: frame.tint || null, // catalog default finish colour
        el: el,
        stage: stage,
        canvas2d: canvas2d,
        ctx2d: null,
        fallback: stage.querySelector('[data-ek-shelf-fallback]'),
        turnBtns: stage.querySelectorAll('[data-ek-shelf-turn]'),
        scene: null,
        camera: null,
        pivot: null,
        model: null,
        yaw: 0, // current turntable yaw on the pivot
        nudge: 0, // resting yaw set by the turn buttons
        pointerYaw: 0, // yaw from the pointer position, +/-0.7
        drift: 0, // accumulated gentle rotation while hovered
        hovered: false,
        visible: true,
        ready: false,
        failed: false,
        dirty: true,
        w: 0,
        h: 0
      });
    }
    if (!cards.length) return;

    // Turn buttons work even when 3D never loads: in reduced-motion mode
    // they are the only way to turn a frame, and they also serve
    // keyboard/touch users in normal mode.
    cards.forEach(function (card) {
      for (var b = 0; b < card.turnBtns.length; b++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var dir = parseFloat(btn.getAttribute('data-ek-shelf-turn') || '1') || 1;
            card.nudge += dir * STEP;
            if (REDUCED) {
              card.yaw = card.nudge;
              if (card.pivot) card.pivot.rotation.y = card.yaw;
              card.dirty = true;
            }
            // QA12: a tap is a need — load this card's model now if it
            // has not started yet (no-op until THREE is ready; the
            // approach observer below is the normal trigger).
            requestCardModel(card);
            wake();
          });
        })(card.turnBtns[b]);
      }
    });

    // GO01 frame-contrast (Oram 2026-12-07): the theme toggle flips the
    // `dark` class LIVE (no reload — eyekart-theme.js dispatches
    // 'eyekart:theme-change' from apply()), so re-tint every loaded card
    // to the new theme's contrast colour and re-render. Cards that have
    // not loaded yet read the theme at load (buildCardScene), so they are
    // correct by construction.
    if (typeof global.document !== 'undefined' && global.document.addEventListener) {
      global.document.addEventListener('eyekart:theme-change', function () {
        if (!shared.applyContrastTint) return;
        cards.forEach(function (card) {
          if (!card.model || !card.ready) return;
          try { shared.applyContrastTint(card.model); } catch (e) { /* keep the old tint */ }
          card.dirty = true;
        });
        wake();
      });
    }

    // QA12: load one card's GLB only when needed. The shelf sits below
    // the fold, so each card loads when it approaches the viewport
    // (600px rootMargin, so it is ready before the user reaches it) or
    // when the user interacts with it first. Until then the card keeps
    // its static fallback and no GLB is fetched. On the homepage the
    // opening film already fetches these 4 GLBs, so the entry saving
    // is the duplicate requests — and the full saving if the film is
    // ever skipped. No-op until THREE + the renderer exist.
    var threeCtx = null;
    function requestCardModel(card) {
      if (card._loadStarted || !threeCtx) return;
      card._loadStarted = true;
      var THREE = threeCtx.THREE;
      var renderer = threeCtx.renderer;
      shared.loadGlb(card.url).then(function (model) {
        if (!model) {
          showFallback(card);
          return;
        }
        // GO01 frame-contrast (Oram 2026-12-07): NO catalog tint here.
        // The frame is tinted in buildCardScene AFTER enhanceFrameMaterials
        // (shared.applyContrastTint) — black on the dark theme's ivory
        // stage, white on the light theme's slate stage — because enhance
        // would otherwise re-raise the env reflection on dark frames and
        // the tint alone cannot show (measured: #202224 still rendered at
        // ink luminance 0.88). card.tint stays on the record, unused for
        // the render while the contrast rule is in effect.
        buildCardScene(THREE, renderer, card, model);
      });
    }

    shared.load().then(function (THREE) {
      if (!THREE) {
        cards.forEach(showFallback);
        return;
      }
      var renderer = null;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true // drawImage must read a kept buffer
        });
      } catch (e) {
        renderer = null;
      }
      if (!renderer) {
        cards.forEach(showFallback);
        return;
      }
      renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, MAX_DPR));
      renderer.setClearColor(0x000000, 0); // transparent: card bg shows through
      // FRM-1: sRGB output + ACES tone mapping (guarded for
      // the jsdom stub renderer in the ghosting suite). Theme is read live
      // at build time; flips are handled by the 'eyekart:theme-change'
      // listener below, not by a reload (the old "theme changes reload the
      // page" note was wrong — eyekart-theme.js toggles the class live).
      var isDarkAtBuild = false;
      try { isDarkAtBuild = document.documentElement.classList.contains('dark'); } catch (e) { isDarkAtBuild = false; }
      if (shared.configureRenderer) shared.configureRenderer(renderer, isDarkAtBuild);
      threeCtx = { THREE: THREE, renderer: renderer };

      cards.forEach(function (card) {
        try {
          card.ctx2d = card.canvas2d.getContext('2d');
        } catch (e) {
          card.ctx2d = null;
        }
        bindPointer(card);
        observeVisibility(card);
        observeResize(card);
        resizeCard(card);
        // QA12: load when the card approaches the viewport, or
        // immediately where IntersectionObserver is unavailable
        // (today's behaviour).
        if (typeof IntersectionObserver === 'undefined') { requestCardModel(card); return; }
        var io = new IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].isIntersecting) { io.disconnect(); requestCardModel(card); }
          }
        }, { rootMargin: '600px 0px' });
        io.observe(card.stage);
      });
      wake();
    });

    // ---- render loop: runs only while a visible card is dirty/hovered ----
    var rafId = null;
    var lastNow = 0;

    function wake() {
      if (rafId !== null) return;
      lastNow = 0;
      rafId = global.requestAnimationFrame(tick);
    }

    function tick(now) {
      rafId = null;
      var dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
      lastNow = now;
      var keepGoing = false;
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        if (!card.ready || card.failed || !card.visible) continue;
        var target = card.nudge;
        if (card.hovered && !REDUCED) {
          card.drift += DRIFT_RATE * dt;
          target = card.nudge + card.pointerYaw + card.drift;
        }
        var delta = shortestAngle(target - card.yaw);
        if (Math.abs(delta) > 0.0005 || card.hovered) {
          card.yaw += delta * (1 - Math.exp(-SMOOTH * dt));
          card.pivot.rotation.y = card.yaw;
          card.dirty = true;
        }
        if (card.dirty) {
          renderCard(card);
          card.dirty = false;
        }
        if (card.hovered || Math.abs(shortestAngle(target - card.yaw)) > 0.0005) {
          keepGoing = true;
        }
      }
      if (keepGoing) {
        rafId = global.requestAnimationFrame(tick);
      } else {
        lastNow = 0;
      }
    }

    var rendererRef = { current: null }; // the shared renderer, once created
    // PERF-1A: size currently applied to the SHARED renderer. One
    // renderer draws every card, and cards differ in size, so the gate
    // must compare against the renderer's last-applied size — NOT
    // per-card last values, which would miss a switch back to a
    // differently-sized card. Sizing itself still lives in resizeCard
    // (ResizeObserver / init); renderCard only pushes it to the
    // renderer when it changed.
    var appliedSize = { w: 0, h: 0, dpr: 0 };
    function renderCard(card) {
      var renderer = rendererRef.current;
      if (!renderer || !card.ctx2d) return;
      try {
        var dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
        if (card.w !== appliedSize.w || card.h !== appliedSize.h || dpr !== appliedSize.dpr) {
          if (dpr !== appliedSize.dpr && renderer.setPixelRatio) renderer.setPixelRatio(dpr);
          renderer.setSize(card.w, card.h, false);
          appliedSize.w = card.w;
          appliedSize.h = card.h;
          appliedSize.dpr = dpr;
        }
        renderer.render(card.scene, card.camera);
        // Transparent WebGL pixels must replace, not blend over, the previous pose.
        // Clear the full backing buffer (including high-DPR pixels) before copying.
        card.ctx2d.clearRect(0, 0, card.canvas2d.width, card.canvas2d.height);
        card.ctx2d.drawImage(renderer.domElement, 0, 0, card.canvas2d.width, card.canvas2d.height);
      } catch (e) {
        showFallback(card);
      }
    }

    function buildCardScene(THREE, renderer, card, model) {
      rendererRef.current = renderer;
      var scene = new THREE.Scene();
      // Theme-gated lighting (RC5) — same change as buildStageScene in
      // eyekart-section-3d.js: light theme gets a higher ambient base and
      // a stronger, warmer rim light; the dark path keeps the old values
      // byte-identical. Build-time gating only sets the LIGHTS; the frame
      // colour follows live flips via the 'eyekart:theme-change' listener
      // below (the toggle does not reload the page).
      var isDark = false;
      try { isDark = document.documentElement.classList.contains('dark'); } catch (e) { isDark = false; }
      // One lighting recipe across the set: broad key, cooler edge light,
      // low fill, plus a soft ambient base — strengthened 2026-11-30 so
      // the thin frames read against the dark frosted cards (same recipe
      // as the section-3D stages). Tints are unchanged.
      scene.add(new THREE.AmbientLight(0xffffff, isDark ? 0.55 : 0.85));
      var key = new THREE.DirectionalLight(0xffffff, 1.45);
      key.position.set(4, 6, 6);
      scene.add(key);
      var edge = new THREE.DirectionalLight(0xdfe8ff, 0.95);
      edge.position.set(-5, 3, -6);
      scene.add(edge);
      var fill = new THREE.DirectionalLight(0xffffff, 0.35);
      fill.position.set(-3, -2, 4);
      scene.add(fill);
      var rim = new THREE.DirectionalLight(isDark ? 0xc7d2fe : 0xffd9a0, isDark ? 0.5 : 0.9);
      rim.position.set(0, 4, -7);
      scene.add(rim);
      // FRM-1: top light + warm bounce (same recipe as the section-3d
      // stages) so the frame reads from above and below, not just front.
      var topLight = new THREE.DirectionalLight(0xffffff, isDark ? 0.45 : 0.6);
      topLight.position.set(0, 8, 3);
      scene.add(topLight);
      var bounce = new THREE.DirectionalLight(0xffe9c4, isDark ? 0.2 : 0.3);
      bounce.position.set(0, -4, 5);
      scene.add(bounce);
      shared.applyEnvironment(renderer, scene);

      var camera = new THREE.PerspectiveCamera(FOV, card.w / Math.max(card.h, 1), 0.1, 100);
      // FRM-1: framing tightened 1.12 -> 1.08 (sphere still fits with 8%
      // headroom at every yaw; the frame projects larger on the card).
      // HERO-1: 1.08 -> 1.02, with the stage taller (h-44 -> h-56) —
      // the sphere fit is rotation-invariant, so the frame still fits
      // at every yaw; it projects ~6% larger on a ~27% taller stage.
      var framed = shared.frameObject(model, camera, FOV, 1.02);
      if (!framed) {
        showFallback(card);
        return;
      }
      camera.position.set(0, 0, framed.distance);
      camera.lookAt(0, 0, 0);
      // FRM-1: per-material treatment (metal/acetate/lens read).
      if (shared.enhanceFrameMaterials) {
        try { shared.enhanceFrameMaterials(model, isDark); } catch (e) { /* keep the baked materials */ }
      }
      // GO01 frame-contrast (Oram 2026-12-07): AFTER enhance — the frame
      // is black on the dark theme's ivory stage, white on the light
      // theme's slate stage. Must run after enhance, which would otherwise
      // re-raise the env reflection and undo the matte pass. Overrides the
      // catalog finish (card.tint) while the contrast rule is in effect.
      if (shared.applyContrastTint) {
        try { shared.applyContrastTint(model); } catch (e) { /* keep the enhanced materials */ }
      }

      // Starting three-quarter pose on an inner group, inside a neutral
      // turntable pivot that carries the pointer/drift yaw.
      var pivot = new THREE.Group();
      var inner = new THREE.Group();
      inner.rotation.y = BASE_YAW;
      inner.add(model);
      pivot.add(inner);
      scene.add(pivot);
      // GO01 (2026-12-07): contact shadow removed — no shadow plane under
      // the frame (it read as a dark blob on the solid display stages).

      card.scene = scene;
      card.camera = camera;
      card.pivot = pivot;
      card.model = model; // GO01 frame-contrast: theme-flip re-tint target
      card.ready = true;
      card.dirty = true;
      wake();
    }

    function resizeCard(card) {
      var w = card.stage.clientWidth;
      var h = card.stage.clientHeight;
      if (w < 2 || h < 2) return;
      var dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
      card.w = w;
      card.h = h;
      card.canvas2d.width = Math.round(w * dpr);
      card.canvas2d.height = Math.round(h * dpr);
      if (card.camera) {
        card.camera.aspect = w / h;
        card.camera.updateProjectionMatrix();
      }
      card.dirty = true;
    }

    function bindPointer(card) {
      if (REDUCED) return; // composed pose only; turn buttons do the turning
      card.stage.addEventListener('pointerenter', function () {
        card.hovered = true;
        wake();
      });
      card.stage.addEventListener('pointermove', function (e) {
        var rect = card.stage.getBoundingClientRect();
        if (!rect.width) return;
        var u = clamp01((e.clientX - rect.left) / rect.width);
        card.pointerYaw = (u - 0.5) * 2 * POINTER_YAW;
      });
      function leave() {
        card.hovered = false;
        card.pointerYaw = 0;
        card.drift = 0;
        wake(); // ease back to the resting yaw along the shortest path
      }
      card.stage.addEventListener('pointerleave', leave);
      card.stage.addEventListener('pointercancel', leave);
    }

    function observeVisibility(card) {
      if (typeof IntersectionObserver === 'undefined') return;
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          card.visible = !!entries[i].isIntersecting;
          if (card.visible && card.dirty) wake();
        }
      });
      io.observe(card.stage);
    }

    function observeResize(card) {
      if (typeof ResizeObserver !== 'undefined') {
        var ro = new ResizeObserver(function () {
          resizeCard(card);
          wake();
        });
        ro.observe(card.stage);
        return;
      }
      global.addEventListener('resize', function () {
        resizeCard(card);
        wake();
      });
    }

    function showFallback(card) {
      if (card.failed) return;
      card.failed = true;
      card.ready = false;
      if (card.canvas2d) card.canvas2d.style.display = 'none';
      for (var b = 0; b < card.turnBtns.length; b++) {
        card.turnBtns[b].style.display = 'none';
      }
      if (card.fallback) {
        card.fallback.classList.remove('hidden');
        card.fallback.classList.add('flex');
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
