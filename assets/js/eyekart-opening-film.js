/* EyeKart opening film — AR/005-style product film (free build).
 *
 * When someone opens the homepage, a full-screen dark film plays once
 * (~10 seconds) in the style of ThreeUI's AR/005 product film, then
 * fades out and reveals the site. Built from scratch on the repo's
 * vendored Three.js and our own GLBs — no ThreeUI Pro code.
 *
 * Shot 1 (~5s): the EK-902 in extreme close-up, diagonal, filling the
 * frame on pure black, with faint diagonal blue light shafts; small
 * spaced capitals lower-left, then huge bold white sans-serif type
 * sliding/fading in word by word ("Every curve." — "curve." in grey —
 * then "Considered."); the frame stays large and still while the text
 * animates; text fades and the shot dims toward black.
 * Shot 2 (~5s): hard cut to a 3x5 grid of 15 frames on black, tightly
 * packed, overlapping and floating; FOUR finishes of EK-902 shown at
 * once (the four catalog variant colours); the centre-front hero frame
 * (Matte Obsidian Black) carries glowing pink contour lines (a
 * wireframe overlay of the same model, pulsing); the grid drifts and
 * the camera pans slightly; big bold white text bottom-left
 * ("A new perspective."). Then the overlay fades out.
 *
 * Safety first: the film must never block the site. Loading failure,
 * missing WebGL, or a missing GLB removes the overlay and the site
 * shows normally. A "Skip" button (bottom-right) and the Esc key end
 * the film at once. prefers-reduced-motion skips it entirely.
 * It plays once per full page load of the homepage and never loops.
 *
 * Mount timing (fixed 2026-11-30 — the film was never observed live):
 * the overlay used to go up at DOMContentLoaded and then wait for the
 * window 'load' event before loading any GLB, while a 13s safety clock
 * was already ticking from DOMContentLoaded. On a slow load the clock
 * ate the film before the shots ever started, and a browser that only
 * looks after 'load' + settle never saw it at all. So now: the overlay
 * mounts synchronously the moment this script runs (it sits at the end
 * of <body>, so document.body exists), GLB loading starts at once
 * instead of waiting for 'load', and the 13s film clock starts only
 * when the shots actually begin. A separate 20s loading watchdog
 * covers GLBs that never arrive. A failed film still shows the
 * loading state for at least ~1.5s (so a fast failure cannot flash
 * and vanish before anyone can see it), unless Skip/Esc ends it.
 *
 * Diagnostic (added 2026-11-30 — the film STILL was not observed in
 * the cloud browser after the timing fix, on four loads, and no code
 * review found a definite cause): the film records its state machine
 * in a `data-ek-film` attribute on <html>, updated synchronously at
 * every transition, so a browser task can read it and tell us exactly
 * where the film stops. States: `mounted` (overlay appended),
 * `loading` (GLB loading started), `playing` (shots started),
 * `done` (film finished and faded out), `skipped-reduced-motion`
 * (reduced-motion path), `skipped-user` (Skip button or Esc), and
 * `failed:<reason>` for every failure path (no-shared-loader,
 * three-load-failed, hero-glb-failed, renderer-failed, render-error,
 * load-timeout, film-timeout, grid-timeout). The attribute lives on
 * <html>, not on the overlay, so it survives the overlay being
 * removed. Setting it changes no timing, shot, or behaviour.
 */
(function (global) {
  'use strict';

  var SHOT1_MS = 5000;
  var SHOT2_MS = 5000;
  var FADE_MS = 800;
  var SAFETY_MS = 13000; // wall-clock deadline from when the shots start
  var LOAD_TIMEOUT_MS = 20000; // watchdog: GLBs that never arrive
  var MIN_VISIBLE_MS = 1500; // a failed film still shows loading briefly
  var MAX_DPR = 2;

  // The four EK-902 finishes, shown at once in the grid (catalog variants).
  var FINISHES = [0xE5D7B7, 0x202224, 0xD1D5DB, 0x6B3E11];
  var HERO_FINISH = 0x202224; // Matte Obsidian Black — centre-front hero
  // Grid slots: 4 EK-902s (one per finish) + 11 other catalog frames.
  // Slot 7 is the centre of the 3x5 grid (row 1, col 2) and holds the
  // centre-front hero EK-902 in Matte Obsidian Black.
  var GRID_URLS = [
    '/assets/models/ek902.glb', '/assets/models/ek804.glb',
    '/assets/models/ek102.glb', '/assets/models/ek915.glb',
    '/assets/models/ek001.glb', '/assets/models/ek007.glb',
    '/assets/models/ek204.glb', '/assets/models/ek902.glb',
    '/assets/models/ek420.glb', '/assets/models/ek505.glb',
    '/assets/models/ek522.glb', '/assets/models/ek612.glb',
    '/assets/models/ek714.glb', '/assets/models/ek902.glb',
    '/assets/models/ek902.glb'
  ];
  // Grid slots holding the 4 EK-902 finishes, in FINISHES order: slot 0
  // Champagne, slot 7 Obsidian Black (the hero), slot 13 Platinum,
  // slot 14 Havana.
  var FINISH_SLOTS = [0, 7, 13, 14];

  var REDUCED = false;
  try {
    REDUCED = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    REDUCED = false;
  }

  var overlay = null;
  var canvas = null;
  var captionEl = null;
  var ended = false;
  var rafId = null;
  var safetyTimer = null;
  var loadWatchdog = null;
  var mountedAt = 0;
  var removalPending = false;
  var renderer = null;

  // Diagnostic state machine: records where the film stops, on <html>
  // (not on the overlay, so it survives the overlay being removed).
  // Set synchronously at every transition, before any async work.
  // removeOverlay() itself never sets the state — the call sites do,
  // so a late timer cannot overwrite a state that is already final
  // (e.g. the safety timer firing after a normal finish).
  function setState(s) {
    try {
      global.document.documentElement.setAttribute('data-ek-film', s);
    } catch (e) { /* no document — nothing to record */ }
  }

  // `force` (Skip / Esc) removes at once. Any other removal waits until
  // the loading state has been visible for MIN_VISIBLE_MS, so a fast
  // failure cannot flash the overlay away before anyone sees it.
  function removeOverlay(force) {
    if (ended) return;
    if (!force && mountedAt && Date.now() - mountedAt < MIN_VISIBLE_MS && !removalPending) {
      removalPending = true;
      setTimeout(function () { removeOverlay(true); }, MIN_VISIBLE_MS - (Date.now() - mountedAt));
      return;
    }
    ended = true;
    if (safetyTimer) { clearTimeout(safetyTimer); safetyTimer = null; }
    if (loadWatchdog) { clearTimeout(loadWatchdog); loadWatchdog = null; }
    if (rafId !== null) { try { global.cancelAnimationFrame(rafId); } catch (e) {} rafId = null; }
    if (renderer) {
      try { renderer.dispose(); } catch (e) {}
      renderer = null;
    }
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    canvas = null;
    captionEl = null;
    try { global.removeEventListener('keydown', onKey); } catch (e) {}
  }

  function onKey(e) {
    if (e && (e.key === 'Escape' || e.key === 'Esc')) {
      setState('skipped-user');
      removeOverlay(true);
    }
  }

  // Build the DOM shell: black overlay, loading bar + text, light shafts,
  // kinetic-type caption area, Skip button. Returns the elements.
  function buildOverlay() {
    var doc = global.document;
    overlay = doc.createElement('div');
    overlay.id = 'ek-opening-film';
    overlay.setAttribute('role', 'presentation');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:#000;overflow:hidden;';
    overlay.innerHTML =
      '<div data-ek-film-shafts style="position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(115deg,transparent 0 90px,rgba(96,140,255,0.05) 90px 96px,transparent 96px 220px);"></div>' +
      '<div data-ek-film-loader style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#000;">' +
        '<div data-ek-film-barwrap style="width:min(240px,60vw);height:2px;background:rgba(255,255,255,0.14);overflow:hidden;"><div data-ek-film-bar style="height:100%;width:8%;background:#c7d2fe;transition:width .3s ease;"></div></div>' +
        '<div style="font-family:\'Plus Jakarta Sans\',sans-serif;font-size:11px;letter-spacing:.35em;text-transform:uppercase;color:#8b93a3;">Loading EyeKart</div>' +
      '</div>' +
      '<div data-ek-film-caption style="position:absolute;left:6vw;bottom:9vh;max-width:80vw;pointer-events:none;font-family:\'Plus Jakarta Sans\',sans-serif;"></div>' +
      '<button type="button" data-ek-film-skip style="position:absolute;right:24px;bottom:24px;z-index:2;padding:10px 18px;border:1px solid rgba(255,255,255,0.35);border-radius:9999px;background:rgba(0,0,0,0.55);color:#fff;font-family:\'Plus Jakarta Sans\',sans-serif;font-size:13px;letter-spacing:.12em;cursor:pointer;">Skip</button>';
    doc.body.appendChild(overlay);
    var skip = overlay.querySelector('[data-ek-film-skip]');
    if (skip) skip.addEventListener('click', function () {
      setState('skipped-user');
      removeOverlay(true);
    });
    global.addEventListener('keydown', onKey);
    return overlay;
  }

  function setLoading(pct) {
    if (!overlay) return;
    var bar = overlay.querySelector('[data-ek-film-bar]');
    if (bar) bar.style.width = Math.max(8, Math.min(100, pct)) + '%';
  }

  function hideLoader() {
    if (!overlay) return;
    var loader = overlay.querySelector('[data-ek-film-loader]');
    if (loader) loader.style.display = 'none';
  }

  // Kinetic type: big bold white words appearing one by one. `lines` is
  // an array of { text, greyWord } — the greyWord (if any) renders in
  // mid-grey, the rest in white. Words get .ek-film-word-on one at a
  // time; the whole caption fades out at the end of the shot.
  function playCaption(lines, wordDelayMs, holdMs) {
    if (!captionEl) return;
    captionEl.innerHTML = '';
    var words = [];
    lines.forEach(function (line) {
      var div = global.document.createElement('div');
      div.style.cssText = 'font-size:clamp(38px,7.5vw,84px);line-height:1.05;font-weight:800;color:#fff;letter-spacing:-0.02em;';
      line.text.split(' ').forEach(function (w) {
        var span = global.document.createElement('span');
        span.textContent = w;
        span.style.cssText = 'display:inline-block;margin-right:.28em;opacity:0;transform:translateY(18px);transition:opacity .5s ease,transform .5s ease;' +
          (line.greyWord === w ? 'color:#8b93a3;' : '');
        div.appendChild(span);
        words.push(span);
      });
      captionEl.appendChild(div);
    });
    // Small spaced-capitals eyebrow above the big words.
    var eyebrow = global.document.createElement('div');
    eyebrow.textContent = 'EYEKART • NAIROBI ATELIER';
    eyebrow.style.cssText = 'font-size:11px;letter-spacing:.35em;text-transform:uppercase;color:#8b93a3;margin-bottom:14px;opacity:0;transition:opacity .5s ease;';
    captionEl.insertBefore(eyebrow, captionEl.firstChild);
    captionEl.style.transition = 'opacity .6s ease';
    captionEl.style.opacity = '1';
    words.forEach(function (span, i) {
      setTimeout(function () {
        if (!ended && span.isConnected) {
          span.style.opacity = '1';
          span.style.transform = 'translateY(0)';
        }
      }, 120 + i * wordDelayMs);
    });
    setTimeout(function () {
      if (eyebrow.isConnected) eyebrow.style.opacity = '1';
    }, 60);
    setTimeout(function () {
      if (captionEl) captionEl.style.opacity = '0';
    }, 120 + words.length * wordDelayMs + holdMs);
  }

  function clearCaption() {
    if (captionEl) { captionEl.innerHTML = ''; captionEl.style.opacity = '1'; }
  }

  // Mount the overlay at once and start loading the GLBs right away.
  // Nothing here waits for the window 'load' event: the film's clock
  // starts when the shots begin (in playFilm), not while the page is
  // still loading, and a slow 'load' can no longer eat the film.
  function start() {
    if (ended) return;
    var shared = global.EyeKartThree;
    if (!shared) {
      setState('failed:no-shared-loader');
      removeOverlay();
      return;
    }
    mountedAt = Date.now();
    buildOverlay();
    setState('mounted');
    captionEl = overlay.querySelector('[data-ek-film-caption]');
    // The watchdog records its own reason and never overwrites a state
    // that is already final (a load that already ended).
    loadWatchdog = setTimeout(function () {
      if (!ended) {
        setState('failed:load-timeout');
        removeOverlay();
      }
    }, LOAD_TIMEOUT_MS);
    loadAndPlay(shared);
  }

  function loadAndPlay(shared) {
    if (ended) return;
    setState('loading');
    setLoading(25);
    shared.load().then(function (THREE) {
      if (ended) return;
      if (!THREE) {
        setState('failed:three-load-failed');
        removeOverlay();
        return;
      }
      setLoading(45);
      shared.loadGlb('/assets/models/ek902.glb').then(function (heroModel) {
        if (ended) return;
        if (!heroModel) {
          setState('failed:hero-glb-failed');
          removeOverlay();
          return;
        }
        setLoading(70);
        // Load the grid models in the background; the film starts on the
        // hero alone if the grid is still loading, and the grid shot
        // waits for them (with a hard cap so the film never stalls).
        var gridPromise = Promise.all(GRID_URLS.map(function (u) { return shared.loadGlb(u); }));
        var gridModels = null;
        gridPromise.then(function (models) { gridModels = models; });
        setLoading(100);
        playFilm(THREE, shared, heroModel, function () { return gridModels; });
      });
    });
  }

  function playFilm(THREE, shared, heroModel, getGridModels) {
    if (ended) return;
    // The film clock starts HERE, when the shots begin — not at mount.
    if (loadWatchdog) { clearTimeout(loadWatchdog); loadWatchdog = null; }
    setState('playing');
    // Like the watchdog, the safety timer never overwrites a state
    // that is already final (the normal finish clears `ended` first
    // via removeOverlay, so a late fire is a no-op).
    safetyTimer = setTimeout(function () {
      if (!ended) {
        setState('failed:film-timeout');
        removeOverlay();
      }
    }, SAFETY_MS);
    hideLoader();
    var doc = global.document;
    var w = global.innerWidth || 1024;
    var h = global.innerHeight || 768;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch (e) {
      setState('failed:renderer-failed');
      removeOverlay();
      return;
    }
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, MAX_DPR));
    renderer.setSize(w, h, false);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    overlay.insertBefore(renderer.domElement, overlay.firstChild);
    canvas = renderer.domElement;

    // One lighting recipe for both shots: broad key, cooler edge light,
    // low fill, plus a soft ambient base (same recipe as the shelf).
    var scene1 = new THREE.Scene();
    scene1.background = new THREE.Color(0x000000);
    scene1.add(new THREE.AmbientLight(0xffffff, 0.5));
    var key = new THREE.DirectionalLight(0xffffff, 1.3);
    key.position.set(4, 6, 6);
    scene1.add(key);
    var edge = new THREE.DirectionalLight(0xdfe8ff, 0.9);
    edge.position.set(-5, 3, -6);
    scene1.add(edge);
    var fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(-3, -2, 4);
    scene1.add(fill);
    shared.applyEnvironment(renderer, scene1);

    // Fit a wide object in BOTH dimensions. frameObject() fits the
    // bounding sphere in the vertical field of view only; on a narrow
    // portrait screen the horizontal field of view is much smaller, so
    // a wide object (glasses, the 3x5 grid) is cropped at the sides.
    // The horizontal half-angle is tan(fov/2) * aspect, so the
    // distance that fits a given width is (width / 2) /
    // (tan(fov/2) * aspect), with a small margin so the object does
    // not touch the screen edges. `width` must be the object's
    // on-screen width AFTER its rotation is applied: the -0.6 yaw
    // swings the front (lenses) sideways, so the unrotated width
    // underestimates the on-screen width (the first attempt at this
    // fix used the unrotated width and still cropped the left lens
    // on a phone). Returns 0 when it cannot be computed.
    function fitWidthDistance(width, fovDeg, margin) {
      if (!(width > 0)) return 0;
      var aspect = w / Math.max(h, 1);
      var tanHalfH = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * aspect;
      if (!(tanHalfH > 0)) return 0;
      return (width / 2) / tanHalfH * (margin || 1.1);
    }

    // Shot 1: EK-902 extreme close-up, diagonal, filling the frame.
    shared.tintFrameMaterials(heroModel, HERO_FINISH);
    var cam1 = new THREE.PerspectiveCamera(42, w / Math.max(h, 1), 0.1, 100);
    var framed = shared.frameObject(heroModel, cam1, 42, 1.0);
    var dist1 = framed ? framed.distance * 0.52 : 4;
    var heroGroup = new THREE.Group();
    var heroInner = new THREE.Group();
    heroInner.rotation.y = -0.6;
    heroInner.rotation.x = 0.08;
    heroInner.add(heroModel);
    heroGroup.add(heroInner);
    scene1.add(heroGroup);
    // Narrow portrait screens only: at the close-up distance the wide
    // frame is cropped at the sides (on a phone only a temple arm and
    // part of a rim were visible). Measure the ROTATED bounding box
    // and pull the camera back until the whole frame fits width-wise.
    // Landscape/desktop keep the close-up: the frame is meant to
    // fill/bleed the frame there.
    if (w < h) {
      heroGroup.updateMatrixWorld(true);
      var heroBox = new THREE.Box3().setFromObject(heroGroup);
      var heroSize = heroBox.getSize(new THREE.Vector3());
      var fit1 = fitWidthDistance(heroSize.x, 42, 1.1);
      if (fit1 > dist1) dist1 = fit1;
    }
    cam1.position.set(dist1 * 0.32, dist1 * 0.14, dist1);
    cam1.lookAt(0, 0, 0);

    // Shot 2: the 3x5 grid (built lazily when the shot starts, from the
    // models loaded in the background).
    var scene2 = null;
    var cam2 = null;
    var gridGroup = null;
    var pinkWire = null;
    var gridReady = false;
    function buildGrid(models) {
      scene2 = new THREE.Scene();
      scene2.background = new THREE.Color(0x000000);
      scene2.add(new THREE.AmbientLight(0xffffff, 0.55));
      var k2 = new THREE.DirectionalLight(0xffffff, 1.25);
      k2.position.set(4, 6, 6);
      scene2.add(k2);
      var e2 = new THREE.DirectionalLight(0xdfe8ff, 0.85);
      e2.position.set(-5, 3, -6);
      scene2.add(e2);
      var f2 = new THREE.DirectionalLight(0xffffff, 0.35);
      f2.position.set(-3, -2, 4);
      scene2.add(f2);
      shared.applyEnvironment(renderer, scene2);
      gridGroup = new THREE.Group();
      var cols = 5, rows = 3, sx = 2.35, sy = 1.75;
      for (var i = 0; i < 15; i++) {
        var model = models[i];
        if (!model) continue;
        var col = i % cols, row = Math.floor(i / cols);
        var slot = new THREE.Group();
        var inner = new THREE.Group();
        inner.rotation.y = -0.45;
        inner.add(model);
        slot.add(inner);
        slot.position.set((col - 2) * sx, (1 - row) * sy, (i % 2 === 0 ? 0.35 : -0.35) + (i === 7 ? 0.9 : 0));
        gridGroup.add(slot);
        if (FINISH_SLOTS.indexOf(i) !== -1) {
          shared.tintFrameMaterials(model, FINISHES[FINISH_SLOTS.indexOf(i)]);
        }
        // Centre-front hero (slot 7): glowing pink contour lines — a
        // wireframe clone of the same model, pulsing.
        if (i === 7) {
          pinkWire = model.clone();
          pinkWire.traverse(function (child) {
            if (child.isMesh) {
              child.material = new THREE.MeshBasicMaterial({
                color: 0xff7eb6, wireframe: true, transparent: true, opacity: 0.6
              });
            }
          });
          pinkWire.scale.set(1.03, 1.03, 1.03);
          slot.add(pinkWire);
        }
      }
      cam2 = new THREE.PerspectiveCamera(40, w / Math.max(h, 1), 0.1, 200);
      var framedGrid = shared.frameObject(gridGroup, cam2, 40, 1.05);
      var dist2 = framedGrid ? framedGrid.distance : 16;
      // Same portrait correction as shot 1: the grid is 5 columns
      // wide, so on a phone the outer columns would be cropped at the
      // fitted distance. Pull back until the grid fits width-wise
      // (measured on the rotated grid, as in shot 1).
      gridGroup.updateMatrixWorld(true);
      var gridBox = new THREE.Box3().setFromObject(gridGroup);
      var gridSize = gridBox.getSize(new THREE.Vector3());
      var fit2 = fitWidthDistance(gridSize.x, 40, 1.1);
      if (fit2 > dist2) dist2 = fit2;
      cam2.position.set(0, 0, dist2);
      cam2.lookAt(0, 0, 0);
      // The grid was built and framed but never added to the scene,
      // so shot 2 rendered as a black frame on every screen. Add it.
      scene2.add(gridGroup);
      gridReady = true;
    }

    var t0 = null;
    var shot2Started = false;
    var shot2CaptionShown = false;
    var gridWaitUntil = null;

    function tick(now) {
      if (ended) return;
      if (t0 === null) t0 = now;
      var elapsed = now - t0;
      var t = elapsed / 1000;
      try {
        if (elapsed < SHOT1_MS) {
          // Shot 1: the frame stays large and still; a whisper of drift.
          heroGroup.rotation.y = Math.sin(t * 0.25) * 0.03;
          renderer.render(scene1, cam1);
        } else {
          // Shot 2: hard cut. Build the grid on first entry; if the
          // models are not ready yet, wait briefly (never past the
          // safety deadline) and keep the black frame.
          if (!shot2Started) {
            shot2Started = true;
            gridWaitUntil = now + 2500;
            clearCaption();
            var models = getGridModels();
            if (models && models.some(function (m) { return !!m; })) buildGrid(models);
          }
          if (!gridReady) {
            var m2 = getGridModels();
            if (m2 && m2.some(function (m) { return !!m; })) buildGrid(m2);
            if (!gridReady) {
              if (now > gridWaitUntil) {
                setState('failed:grid-timeout');
                removeOverlay();
                return;
              }
              renderer.render(scene1, cam1);
              rafId = global.requestAnimationFrame(tick);
              return;
            }
          }
          if (!shot2CaptionShown) {
            shot2CaptionShown = true;
            playCaption([{ text: 'A new perspective.', greyWord: null }], 260, 2600);
          }
          // Slow drift + a slight camera pan.
          gridGroup.rotation.y = Math.sin(t * 0.3) * 0.04;
          gridGroup.position.y = Math.sin(t * 0.5) * 0.12;
          cam2.position.x = Math.sin(t * 0.22) * 0.6;
          cam2.lookAt(0, 0, 0);
          if (pinkWire) {
            pinkWire.traverse(function (child) {
              if (child.isMesh && child.material) child.material.opacity = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.2));
            });
          }
          renderer.render(scene2, cam2);
        }
      } catch (e) {
        setState('failed:render-error');
        removeOverlay();
        return;
      }
      // End of the film: fade the overlay out, then remove it. The
      // film has finished playing at this point, so record `done`
      // before the fade — the attribute survives the removal.
      if (elapsed >= SHOT1_MS + SHOT2_MS) {
        setState('done');
        overlay.style.transition = 'opacity ' + FADE_MS + 'ms ease';
        overlay.style.opacity = '0';
        setTimeout(removeOverlay, FADE_MS + 60);
        return;
      }
      rafId = global.requestAnimationFrame(tick);
    }

    // Shot 1 kinetic type, word by word.
    playCaption([
      { text: 'Every curve.', greyWord: 'curve.' },
      { text: 'Considered.', greyWord: null }
    ], 300, 1400);
    rafId = global.requestAnimationFrame(tick);
  }

  // Entry: reduced motion skips the film entirely. Otherwise the
  // overlay mounts synchronously the moment this script runs — this
  // tag sits at the end of <body>, so document.body already exists
  // and the black screen is up before first paint of the page below.
  // (The DOMContentLoaded fallback only covers a script tag moved
  // into <head>; it never waits for the window 'load' event.)
  if (REDUCED) { setState('skipped-reduced-motion'); return; }
  var started = false;
  function startOnce() {
    if (started) return;
    started = true;
    start();
  }
  if (global.document.body) {
    startOnce();
  } else if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', function onDom() {
      global.document.removeEventListener('DOMContentLoaded', onDom);
      startOnce();
    });
  } else {
    startOnce();
  }
})(typeof window !== 'undefined' ? window : this);
