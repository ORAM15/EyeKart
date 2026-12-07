/* EyeKart live 3D for every section — Saltmere-style "3D Feature Objects"
 * generalised from the Atelier Shelf (free build, 2026-11-30).
 *
 * Saltmere puts a live interactive 3D object in nearly every section:
 * specimens that turn slowly and respond to the pointer. This module is
 * the same proven engine as the shelf, extended to any stage on the page:
 * one SHARED transparent WebGL renderer draws each dirty, visible stage
 * on a reusable canvas and copies the result to that stage's 2D canvas
 * (drawImage). Each object keeps an independent camera and pose, the
 * starting three-quarter pose lives on an inner group inside a neutral
 * turntable pivot, and one lighting recipe is used across the set.
 *
 * Stages are plain markup: <div data-ek-3d data-model="…glb"
 * data-tint="#202224" data-ek-3d-mode="turntable|drag"> with a
 * <canvas data-ek-3d-canvas>, a <div data-ek-3d-fallback> and optional
 * <button data-ek-3d-turn> step buttons inside. Modes:
 *  - turntable: the frame turns slowly on its own (0.12 rad/s) and
 *    speeds up while hovered (pointer x -> +/-0.7 rad yaw + 0.58 rad/s
 *    drift, smoothing 1-exp(-10*dt), shortest-path return).
 *  - drag: pointer drag rotates the frame (yaw + clamped pitch); it
 *    turns slowly when untouched. Used by the hero specimen.
 * A stage marked data-ek-3d-hero re-tints its frame when a hero finish
 * dot (#hero-finish-dots .swatch-btn) is picked.
 *
 * HERO-1: a stage may carry data-ek-3d-fit="0.9" for tighter framing
 * than the default 1.06 (the bounding-sphere fit is rotation-invariant,
 * so a 0.9 margin still fits at every yaw — it only makes the frame
 * project larger). The hero stage uses it; tiles keep 1.0, other
 * stages keep 1.06. showFallback also hides the stage's hint label
 * ([data-ek-3d-hint], "Drag to rotate" / "Hover to turn") — before,
 * the hint stayed visible over the grey fallback text.
 *
 * Reduced motion: composed pose only, no auto-rotation; the step
 * buttons (where present) turn the frame instantly. If WebGL or a
 * stage's GLB fails, that stage shows its static fallback and the
 * others keep working. DPR is capped at 2; offscreen stages are
 * skipped via IntersectionObserver.
 */
(function (global) {
  'use strict';

  var BASE_YAW = -0.55; // starting three-quarter pose on the inner group
  var POINTER_YAW = 0.7; // +/- radians mapped from pointer x in the stage
  var DRIFT_RATE = 0.58; // rad/s of gentle rotation while hovered
  var IDLE_RATE = 0.12; // rad/s of slow turn while merely visible
  var SMOOTH = 10; // smoothing factor: 1 - exp(-10 * dt)
  var STEP = 0.6; // radians per turn-button tap
  var FOV = 45;
  var MAX_DPR = 2;
  var MAX_PITCH = 0.5; // radians of tilt allowed while dragging

  // Catalog default finishes (same map as the shelf): the catalog's
  // first variant is NOT always the default finish (EK-902's first
  // variant is pale champagne; its default is Matte Obsidian Black).
  var DEFAULT_TINTS = {
    'EK-902': 0x202224, 'EK-804': 0xE5C158,
    'EK-102': 0x6E3900, 'EK-915': 0xD4AF37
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

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // Same clock as the rAF timestamp (performance.now), so drag timing
  // in tick() compares like with like. (Date.now is a different clock
  // and would make the "recently dragged" check wrong forever.)
  function nowMs() {
    try {
      return global.performance && global.performance.now ? global.performance.now() : Date.now();
    } catch (e) {
      return Date.now();
    }
  }

  // Parse a CSS colour ("#202224" or "rgb(32, 34, 36)") to a hex int.
  function parseHexColour(s) {
    if (!s) return null;
    s = String(s).trim();
    var m = s.match(/^#([0-9a-fA-F]{6})$/);
    if (m) return parseInt(m[1], 16);
    m = s.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
    if (m) return (parseInt(m[1], 10) << 16) | (parseInt(m[2], 10) << 8) | parseInt(m[3], 10);
    return null;
  }

  // The finish colour of a hero dot. The dots carry it in a Tailwind
  // class (bg-[#E5D7B7]), not an inline style — el.style.background is
  // empty for class-based colours, so read the class first, then the
  // computed style, then any inline style / data-color.
  function dotColour(btn) {
    var m = /bg-\[#([0-9a-fA-F]{6})\]/.exec(btn.className || '');
    if (m) return parseInt(m[1], 16);
    var cs = null;
    try { cs = global.getComputedStyle(btn).backgroundColor; } catch (e) { /* no computed style */ }
    var hex = parseHexColour(cs || '');
    if (hex !== null) return hex;
    return parseHexColour(btn.style.background || btn.getAttribute('data-color') || '');
  }

  function init() {
    var shared = global.EyeKartThree;
    if (!shared) return; // shared loader tag missing — stages stay static
    var stageEls = document.querySelectorAll('[data-ek-3d]');
    if (!stageEls.length) return;

    var stages = [];
    for (var i = 0; i < stageEls.length; i++) {
      var el = stageEls[i];
      var url = el.getAttribute('data-model') || '';
      if (!url) continue;
      var canvas2d = el.querySelector('[data-ek-3d-canvas]');
      if (!canvas2d) continue;
      var tintAttr = el.getAttribute('data-tint') || '';
      var tint = tintAttr ? parseHexColour(tintAttr) : null;
      // HERO-1: optional per-stage framing margin (data-ek-3d-fit).
      // Clamped to a sane band; out-of-range or unparseable falls back
      // to the default (tile 1.0 / stage 1.06, see buildStageScene).
      var fitAttr = parseFloat(el.getAttribute('data-ek-3d-fit') || '');
      var fit = (fitAttr >= 0.9 && fitAttr <= 1.12) ? fitAttr : null;
      stages.push({
        el: el,
        url: shared.resolveAssetUrl(url),
        tint: tint,
        fit: fit,
        mode: el.getAttribute('data-ek-3d-mode') === 'drag' ? 'drag' : 'turntable',
        hero: el.hasAttribute('data-ek-3d-hero'),
        canvas2d: canvas2d,
        ctx2d: null,
        fallback: el.querySelector('[data-ek-3d-fallback]'),
        hint: el.querySelector('[data-ek-3d-hint]'),
        turnBtns: el.querySelectorAll('[data-ek-3d-turn]'),
        scene: null,
        camera: null,
        pivot: null,
        model: null,
        yaw: 0,
        pitch: 0,
        nudge: 0,
        lastNudgeAt: 0, // last turn-button tap (ms clock) — keeps taps responsive
        pointerYaw: 0,
        drift: 0,
        dragging: false,
        lastDragAt: 0,
        hovered: false,
        visible: true,
        ready: false,
        failed: false,
        dirty: true,
        w: 0,
        h: 0
      });
    }
    if (!stages.length) return;

    // Turn buttons work even when 3D never loads: in reduced-motion mode
    // they are the only way to turn a frame, and they also serve
    // keyboard/touch users in normal mode.
    stages.forEach(function (stage) {
      for (var b = 0; b < stage.turnBtns.length; b++) {
        (function (btn) {
          btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var dir = parseFloat(btn.getAttribute('data-ek-3d-turn') || '1') || 1;
            stage.nudge += dir * STEP;
            stage.lastNudgeAt = nowMs();
            if (REDUCED) {
              stage.yaw = stage.nudge;
              if (stage.pivot) stage.pivot.rotation.y = stage.yaw;
              stage.dirty = true;
            }
            // QA12: a tap is a need — load this stage's model now if it
            // has not started yet (no-op until THREE is ready; the
            // approach observer below is the normal trigger).
            requestStageModel(stage);
            wake();
          });
        })(stage.turnBtns[b]);
      }
    });

    // Hero specimen: re-tint the live frame when a finish dot is picked.
    // (GO01 frame-contrast: a dot pick is an explicit user choice — it
    // re-tints to the picked finish in matte form, and the next theme
    // flip re-asserts the black/white contrast tint.)
    var heroStage = null;
    stages.forEach(function (stage) { if (stage.hero) heroStage = stage; });
    if (heroStage) {
      var dots = document.getElementById('hero-finish-dots');
      if (dots) {
        dots.addEventListener('click', function (e) {
          var btn = e.target && e.target.closest ? e.target.closest('.swatch-btn') : null;
          if (!btn) return;
          var hex = dotColour(btn);
          if (hex === null) return;
          heroStage.tint = hex;
          if (heroStage.model && shared.tintFrameMaterials) {
            try { shared.tintFrameMaterials(heroStage.model, hex); } catch (err) { /* keep the old tint */ }
            heroStage.dirty = true;
            wake();
          }
        });
      }
    }

    // GO01 frame-contrast (Oram 2026-12-07): the theme toggle flips the
    // `dark` class LIVE (no reload — eyekart-theme.js dispatches
    // 'eyekart:theme-change' from apply()), so re-tint every loaded model
    // to the new theme's contrast colour and re-render. Models that have
    // not loaded yet read the theme at load (buildStageScene), so they
    // are correct by construction. A hero finish-dot pick is an explicit
    // user choice and is NOT re-applied here — the next theme flip
    // re-asserts the contrast tint over it.
    if (typeof global.document !== 'undefined' && global.document.addEventListener) {
      global.document.addEventListener('eyekart:theme-change', function () {
        if (!shared.applyContrastTint) return;
        stages.forEach(function (stage) {
          if (!stage.model || !stage.ready) return;
          try { shared.applyContrastTint(stage.model); } catch (e) { /* keep the old tint */ }
          stage.dirty = true;
        });
        wake();
      });
    }

    // QA12: load one stage's GLB only when needed. The hero stage loads
    // on entry (it is the visible hero — see TASKS.md QA12); every other
    // stage loads when it approaches the viewport (600px rootMargin, so
    // it is ready before the user reaches it) or when the user interacts
    // with it first. Until then the stage keeps its static fallback and
    // no GLB is fetched. On the homepage the opening film already
    // fetches 12 of the 13 GLBs, so this saves the 13th (ek308) on
    // entry plus the duplicate requests — and the full saving if the
    // film is ever skipped. No-op until THREE + the renderer exist.
    var threeCtx = null;
    function requestStageModel(stage) {
      if (stage._loadStarted || !threeCtx) return;
      stage._loadStarted = true;
      var THREE = threeCtx.THREE;
      var renderer = threeCtx.renderer;
      shared.loadGlb(stage.url).then(function (model) {
        if (!model) {
          showFallback(stage);
          return;
        }
        // GO01 frame-contrast (Oram 2026-12-07): NO catalog tint here.
        // The frame is tinted in buildStageScene AFTER enhanceFrameMaterials
        // (shared.applyContrastTint) — black on the dark theme's ivory
        // stage, white on the light theme's slate stage — because enhance
        // would otherwise re-raise the env reflection on dark frames and
        // the tint alone cannot show (measured: #202224 still rendered at
        // ink luminance 0.88). data-tint stays in the markup, unused for
        // the render while the contrast rule is in effect.
        buildStageScene(THREE, renderer, stage, model);
      });
    }

    shared.load().then(function (THREE) {
      if (!THREE) {
        stages.forEach(showFallback);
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
        stages.forEach(showFallback);
        return;
      }
      renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, MAX_DPR));
      renderer.setClearColor(0x000000, 0); // transparent: stage bg shows through
      // FRM-1: sRGB output + ACES tone mapping (guarded for
      // the jsdom stub renderer in the ghosting suite, which has none of
      // these properties). Theme is read live at build time; flips are
      // handled by the 'eyekart:theme-change' listener below, not by a
      // reload (the old "theme changes reload the page" note was wrong —
      // eyekart-theme.js toggles the class live).
      var isDarkAtBuild = false;
      try { isDarkAtBuild = document.documentElement.classList.contains('dark'); } catch (e) { isDarkAtBuild = false; }
      if (shared.configureRenderer) shared.configureRenderer(renderer, isDarkAtBuild);
      threeCtx = { THREE: THREE, renderer: renderer };

      stages.forEach(function (stage) {
        try {
          stage.ctx2d = stage.canvas2d.getContext('2d');
        } catch (e) {
          stage.ctx2d = null;
        }
        bindPointer(stage);
        observeVisibility(stage);
        observeResize(stage);
        resizeStage(stage);
        // QA12: hero loads now (visible on entry); other stages load
        // when they approach the viewport, or immediately where
        // IntersectionObserver is unavailable (today's behaviour).
        if (stage.hero) { requestStageModel(stage); return; }
        if (typeof IntersectionObserver === 'undefined') { requestStageModel(stage); return; }
        var io = new IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].isIntersecting) { io.disconnect(); requestStageModel(stage); }
          }
        }, { rootMargin: '600px 0px' });
        io.observe(stage.el);
      });
      wake();
    });

    // ---- scroll throttle (added 2026-11-30 — scrolling was heavy with
    // ~18 live stages all rendering at 60fps): while the page is
    // scrolling, idle turntable stages freeze (no drift, no render) so
    // the main thread is free for the scroll; ~150ms after scrolling
    // settles they resume. Idle stages also render every other frame
    // (30fps) when they are not hovered, dragged, or just tapped —
    // the drift is dt-based, so their turning speed does not change,
    // only the frame rate. Hover, drag and step buttons stay live at
    // full rate. Reduced motion is untouched (its renders are already
    // on-demand only, so there is nothing to throttle).
    var scrolling = false;
    var scrollTimer = null;
    var frameCount = 0;
    global.addEventListener('scroll', function () {
      scrolling = true;
      if (scrollTimer) { try { global.clearTimeout(scrollTimer); } catch (e) {} }
      scrollTimer = setTimeout(function () {
        scrolling = false;
        scrollTimer = null;
        wake();
      }, 150);
    }, { passive: true });

    // ---- render loop: runs only while a visible stage is animating ----
    var rafId = null;
    var lastNow = 0;

    function wake() {
      if (rafId !== null) return;
      lastNow = 0;
      rafId = global.requestAnimationFrame(tick);
    }

    function tick(now) {
      rafId = null;
      frameCount++;
      var dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
      lastNow = now;
      var keepGoing = false;
      // This frame, idle stages rest (every other frame) — active
      // stages (hovered, dragged, just tapped) render every frame.
      var restFrame = (frameCount % 2 === 0);
      for (var i = 0; i < stages.length; i++) {
        var stage = stages[i];
        if (!stage.ready || stage.failed || !stage.visible) continue;
        // Keep the loop alive while any visible stage is still turning.
        if (!REDUCED && stage.visible) keepGoing = true;
        // Active = the user is interacting with this stage right now,
        // or just did: a drag that just ended still needs its final
        // frames (the pivot catching up to the dragged yaw), and a tap
        // needs its smoothing to complete. Active stages render at full
        // rate even while the page scrolls; every other stage freezes.
        // (lastDragAt is 0 until the first drag, so the > 0 guard keeps
        // a never-dragged stage from counting as "just dragged".)
        var active = stage.dragging || stage.hovered ||
          (now - (stage.lastNudgeAt || 0) < 800) ||
          (stage.mode === 'drag' && stage.lastDragAt > 0 && now - stage.lastDragAt < 2000);
        // Scrolling: idle stages freeze — no drift, no render, no lost
        // work (dirty stays set, so they re-render when scrolling ends).
        if (!REDUCED && scrolling && !active) continue;
        // Idle stages render every other frame; active stages every frame.
        if (!REDUCED && !active && restFrame) continue;
        var target = stage.nudge;
        if (!REDUCED) {
          // Slow idle turn always; faster while hovered (turntable) or
          // while untouched for a while (drag).
          var rate = stage.hovered ? DRIFT_RATE : IDLE_RATE;
          if (stage.mode === 'drag' && (stage.dragging || now - stage.lastDragAt < 2000)) rate = 0;
          stage.drift += rate * dt;
          target = stage.nudge + stage.pointerYaw + stage.drift;
        }
        var delta = shortestAngle(target - stage.yaw);
        if (Math.abs(delta) > 0.0005 || stage.hovered || !REDUCED) {
          stage.yaw += delta * (1 - Math.exp(-SMOOTH * dt));
          stage.pivot.rotation.y = stage.yaw;
          stage.pivot.rotation.x = stage.pitch;
          stage.dirty = true;
        }
        if (stage.dirty) {
          renderStage(stage);
          stage.dirty = false;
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
    // renderer draws every stage, and stages differ in size (hero
    // 536x260, tiles ~120px), so the gate must compare against the
    // renderer's last-applied size — NOT per-stage last values, which
    // would miss a switch back to a differently-sized stage. Sizing
    // itself still lives in resizeStage (ResizeObserver / init);
    // renderStage only pushes it to the renderer when it changed.
    var appliedSize = { w: 0, h: 0, dpr: 0 };
    function renderStage(stage) {
      var renderer = rendererRef.current;
      if (!renderer || !stage.ctx2d) return;
      try {
        var dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
        if (stage.w !== appliedSize.w || stage.h !== appliedSize.h || dpr !== appliedSize.dpr) {
          if (dpr !== appliedSize.dpr && renderer.setPixelRatio) renderer.setPixelRatio(dpr);
          renderer.setSize(stage.w, stage.h, false);
          appliedSize.w = stage.w;
          appliedSize.h = stage.h;
          appliedSize.dpr = dpr;
        }
        renderer.render(stage.scene, stage.camera);
        // Transparent WebGL pixels must replace, not blend over, the previous pose.
        // Clear the full backing buffer (including high-DPR pixels) before copying.
        stage.ctx2d.clearRect(0, 0, stage.canvas2d.width, stage.canvas2d.height);
        stage.ctx2d.drawImage(renderer.domElement, 0, 0, stage.canvas2d.width, stage.canvas2d.height);
      } catch (e) {
        showFallback(stage);
      }
    }

    function buildStageScene(THREE, renderer, stage, model) {
      rendererRef.current = renderer;
      var scene = new THREE.Scene();
      // Theme-gated lighting (RC5): the old recipe was tuned for dark
      // frosted cards and never adapted. In light theme raise the ambient
      // base and strengthen + warm the rim light, so pale gold gets a warm
      // edge against a light stage. Dark path keeps the old values
      // byte-identical. Build-time gating only sets the LIGHTS; the frame
      // colour follows live flips via the 'eyekart:theme-change' listener
      // below (the toggle does not reload the page).
      var isDark = false;
      try { isDark = document.documentElement.classList.contains('dark'); } catch (e) { isDark = false; }
      // One lighting recipe across the set — slightly stronger than the
      // shelf's, so thin frames read against the dark frosted cards.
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
      // FRM-1: two more lights so the frame reads from above and below,
      // not just from the front — a top light for the brow line / top
      // rim, and a warm bounce from below-front so the lower rim and
      // temples never fall to black at steep yaw.
      var topLight = new THREE.DirectionalLight(0xffffff, isDark ? 0.45 : 0.6);
      topLight.position.set(0, 8, 3);
      scene.add(topLight);
      var bounce = new THREE.DirectionalLight(0xffe9c4, isDark ? 0.2 : 0.3);
      bounce.position.set(0, -4, 5);
      scene.add(bounce);
      shared.applyEnvironment(renderer, scene);

      var camera = new THREE.PerspectiveCamera(FOV, stage.w / Math.max(stage.h, 1), 0.1, 100);
      // Closer framing for the small tile stages only (RC4): the 120 px
      // tiles fit the whole bounding sphere (temples included), so the
      // front rim projects to ~2-4 px. Margin 1.12 -> 1.0 when the stage
      // is a tile (height <= 130 px); hero / shelf / Try @ Home keep
      // 1.06 (FRM-1: tightened from 1.12 — the sphere still fits with
      // 6% headroom at every yaw, and the frame projects ~6% larger)
      // so their temples never clip at extreme yaw. HERO-1: a stage
      // may override with data-ek-3d-fit (the hero stage uses 0.9 —
      // the sphere fit is rotation-invariant, so it still fits at
      // every yaw and the frame projects ~19% larger again; the
      // glasses' widest projected extent is ~0.95× the sphere and
      // their tallest ~0.5×, so 0.9 keeps headroom at every yaw and
      // pitch the drag allows — verified visually, see HERO-1.md).
      var fitMargin = stage.fit !== null && stage.fit !== undefined ? stage.fit :
        ((stage.h && stage.h <= 130) ? 1.0 : 1.06);
      var framed = shared.frameObject(model, camera, FOV, fitMargin);
      if (!framed) {
        showFallback(stage);
        return;
      }
      camera.position.set(0, 0, framed.distance);
      camera.lookAt(0, 0, 0);
      // FRM-1: per-material treatment (metal/acetate/lens read) on the
      // loaded model, before it is posed.
      if (shared.enhanceFrameMaterials) {
        try { shared.enhanceFrameMaterials(model, isDark); } catch (e) { /* keep the baked materials */ }
      }
      // GO01 frame-contrast (Oram 2026-12-07): AFTER enhance — the frame
      // is black on the dark theme's ivory stage, white on the light
      // theme's slate stage. Must run after enhance, which would otherwise
      // re-raise the env reflection and undo the matte pass. Overrides the
      // catalog finish (data-tint) while the contrast rule is in effect.
      if (shared.applyContrastTint) {
        try { shared.applyContrastTint(model); } catch (e) { /* keep the enhanced materials */ }
      }

      // Starting three-quarter pose on an inner group, inside a neutral
      // turntable pivot that carries the pointer/drag yaw.
      var pivot = new THREE.Group();
      var inner = new THREE.Group();
      inner.rotation.y = BASE_YAW;
      inner.add(model);
      pivot.add(inner);
      scene.add(pivot);
      // GO01 (2026-12-07): contact shadow removed — no shadow plane under
      // the frame (it read as a dark blob on the solid display stages).

      stage.scene = scene;
      stage.camera = camera;
      stage.pivot = pivot;
      stage.model = model;
      stage.ready = true;
      stage.dirty = true;
      wake();
    }

    function resizeStage(stage) {
      var w = stage.el.clientWidth;
      var h = stage.el.clientHeight;
      if (w < 2 || h < 2) return;
      var dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
      stage.w = w;
      stage.h = h;
      stage.canvas2d.width = Math.round(w * dpr);
      stage.canvas2d.height = Math.round(h * dpr);
      if (stage.camera) {
        stage.camera.aspect = w / h;
        stage.camera.updateProjectionMatrix();
      }
      stage.dirty = true;
    }

    function bindPointer(stage) {
      if (stage.mode === 'drag') {
        // Drag to rotate: pointer down captures the drag; horizontal
        // movement turns the frame, vertical movement tilts it (clamped).
        // The stage keeps touch-action: pan-y so a vertical swipe still
        // scrolls the page.
        stage.el.addEventListener('pointerdown', function (e) {
          if (REDUCED) return;
          // QA12: a drag is a need — load this stage's model now if it
          // has not started yet.
          requestStageModel(stage);
          stage.dragging = true;
          stage.lastDragAt = nowMs();
          stage.dragX = e.clientX;
          stage.dragY = e.clientY;
          stage.dragYaw = stage.yaw;
          stage.dragPitch = stage.pitch;
          try { stage.el.setPointerCapture(e.pointerId); } catch (err) { /* no capture */ }
          wake();
        });
        stage.el.addEventListener('pointermove', function (e) {
          if (!stage.dragging || REDUCED) return;
          var rect = stage.el.getBoundingClientRect();
          if (!rect.width) return;
          stage.yaw = stage.dragYaw + ((e.clientX - stage.dragX) / rect.width) * 2.4;
          stage.pitch = clamp(stage.dragPitch + ((e.clientY - stage.dragY) / Math.max(rect.height, 1)) * 1.2, -MAX_PITCH, MAX_PITCH);
          stage.nudge = stage.yaw;
          stage.drift = 0;
          stage.lastDragAt = nowMs();
          stage.dirty = true;
          wake();
        });
        function endDrag() {
          if (!stage.dragging) return;
          stage.dragging = false;
          stage.lastDragAt = nowMs();
          stage.pointerYaw = 0;
          wake();
        }
        stage.el.addEventListener('pointerup', endDrag);
        stage.el.addEventListener('pointercancel', endDrag);
        return;
      }
      // Turntable: hover maps pointer x to yaw and speeds the drift.
      if (REDUCED) return; // composed pose only; turn buttons do the turning
      stage.el.addEventListener('pointerenter', function () {
        stage.hovered = true;
        wake();
      });
      stage.el.addEventListener('pointermove', function (e) {
        var rect = stage.el.getBoundingClientRect();
        if (!rect.width) return;
        var u = clamp01((e.clientX - rect.left) / rect.width);
        stage.pointerYaw = (u - 0.5) * 2 * POINTER_YAW;
      });
      function leave() {
        stage.hovered = false;
        stage.pointerYaw = 0;
        wake();
      }
      stage.el.addEventListener('pointerleave', leave);
      stage.el.addEventListener('pointercancel', leave);
    }

    function observeVisibility(stage) {
      if (typeof IntersectionObserver === 'undefined') return;
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          stage.visible = !!entries[i].isIntersecting;
          if (stage.visible && stage.dirty) wake();
        }
      });
      io.observe(stage.el);
    }

    function observeResize(stage) {
      if (typeof ResizeObserver !== 'undefined') {
        var ro = new ResizeObserver(function () {
          resizeStage(stage);
          wake();
        });
        ro.observe(stage.el);
        return;
      }
      global.addEventListener('resize', function () {
        resizeStage(stage);
        wake();
      });
    }

    function showFallback(stage) {
      if (stage.failed) return;
      stage.failed = true;
      stage.ready = false;
      if (stage.canvas2d) stage.canvas2d.style.display = 'none';
      for (var b = 0; b < stage.turnBtns.length; b++) {
        stage.turnBtns[b].style.display = 'none';
      }
      // HERO-1: the hint ("Drag to rotate" / "Hover to turn") must not
      // linger over the fallback — it describes an interaction that
      // is not available when the 3D stage failed.
      if (stage.hint) stage.hint.style.display = 'none';
      if (stage.fallback) {
        stage.fallback.classList.remove('hidden');
        stage.fallback.classList.add('flex');
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
