/* EyeKart hero film — AR/005-style opening product film (free build).
 *
 * On page load, the EK-902 GLB plays a short (~8 second) film inside the
 * hero photo box: four shots with smooth eased camera moves and kinetic
 * typography (a DOM overlay inside the stage box only, bottom-left — it
 * never touches the left-column headline). After the film it settles into
 * a gentle idle slow rotation; pointer drag rotates the frame by hand
 * (implemented manually — OrbitControls is never loaded).
 *
 * Buttons overlaid on the stage: "Replay film" restarts the sequence;
 * "See it worn" hides the canvas and shows the original photo again, and
 * toggling back shows the film's settled pose. The four finish dots
 * re-tint the live 3D frame (delegated listener on #hero-finish-dots,
 * so it survives the photo-hero script rebuilding the dot buttons).
 *
 * Reduced motion: the sequence is skipped and the composed pose is shown
 * immediately, with no idle rotation. Failure mode: the photo is the
 * default visible state — the canvas is only added once THREE +
 * GLTFLoader + the GLB have all loaded successfully. If anything fails,
 * the hero stays exactly as it is today (photo + dots + labels).
 */
(function (global) {
  'use strict';

  var SKU = 'EK-902';
  var FALLBACK_MODEL_URL = '/assets/models/ek902.glb';
  var SEGMENT_MS = 2000; // 4 shots x 2s = ~8s film
  var FILM_MS = SEGMENT_MS * 4;
  var IDLE_RATE = 0.12; // rad/s gentle idle rotation after the film
  var DRAG_SPEED = 0.008; // radians per pointer pixel
  var IDLE_RESUME_MS = 2500; // idle resumes this long after a drag ends
  var FOV = 45;
  var MAX_DPR = 2;

  // Finish name -> frame colour, used only when CatalogService is absent.
  var FALLBACK_FINISHES = {
    'Brushed Champagne Titanium': 0xE5D7B7,
    'Matte Obsidian Black': 0x202224,
    'Raw Brushed Platinum': 0xD1D5DB,
    'Havana Tortoise & Rose Titanium': 0x6B3E11
  };

  var REDUCED = false;
  try {
    REDUCED = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    REDUCED = false;
  }

  // Shot keyframes. Camera positions are multiples of the fitted distance
  // d; yaw is the model's turntable angle. P4 is the settled hero pose.
  function posesFor(d) {
    return [
      { cx: 0.30 * d, cy: 0.10 * d, cz: 1.05 * d, yaw: -0.25 }, // wide
      { cx: 0.45 * d, cy: 0.12 * d, cz: 0.95 * d, yaw: -0.55 }, // three-quarter
      { cx: 0.95 * d, cy: 0.10 * d, cz: 0.45 * d, yaw: -1.05 }, // temple push-in
      { cx: 0, cy: 0.05 * d, cz: 0.92 * d, yaw: 0 }, // front
      { cx: 0.42 * d, cy: 0.12 * d, cz: 0.95 * d, yaw: -0.55 } // settled pose
    ];
  }
  var CAPTIONS = ['EK-902', 'Japanese Beta-Titanium', 'Kibera Minimalist', ''];

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function init() {
    var shared = global.EyeKartThree;
    if (!shared) return; // shared loader tag missing — hero stays a photo
    var wrapper = document.getElementById('hero-photo-wrapper');
    var img = document.getElementById('hero-photo-img');
    if (!wrapper || !img) return;
    var photoBox = img.parentElement;
    if (!photoBox) return;

    bindFinishDots();

    var modelUrl = FALLBACK_MODEL_URL;
    var svc = global.CatalogService;
    if (svc && svc.getBySku) {
      try {
        var prod = svc.getBySku(SKU);
        if (prod && prod.asset3D && prod.asset3D.modelUrl) {
          modelUrl = shared.resolveAssetUrl(prod.asset3D.modelUrl);
        }
      } catch (e) {
        /* keep the fallback URL */
      }
    }

    shared.load().then(function (THREE) {
      if (!THREE) return; // photo stays
      shared.loadGlb(modelUrl).then(function (model) {
        if (!model) return; // photo stays
        buildStage(THREE, model);
      });
    });

    // Re-tint the live frame when a finish dot is picked. Delegated on
    // the container, so it survives eyekart-photo-hero.js rebuilding the
    // dot buttons, and it coexists with that script's own listeners.
    function bindFinishDots() {
      var dots = document.getElementById('hero-finish-dots');
      if (!dots) return;
      dots.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.swatch-btn') : null;
        if (!btn) return;
        var name = btn.getAttribute('data-finish');
        if (!name || !state.model) return;
        var hex = finishHex(name);
        if (hex == null) return;
        shared.tintFrameMaterials(state.model, hex);
      });
    }

    function finishHex(name) {
      var svc2 = global.CatalogService;
      if (svc2 && svc2.getBySku) {
        try {
          var prod = svc2.getBySku(SKU);
          if (prod && Array.isArray(prod.variants)) {
            for (var i = 0; i < prod.variants.length; i++) {
              if (prod.variants[i].name === name && prod.variants[i].colorHex) {
                return parseInt(String(prod.variants[i].colorHex).replace('#', ''), 16);
              }
            }
          }
        } catch (e) {
          /* fall through to the local map */
        }
      }
      return FALLBACK_FINISHES[name] != null ? FALLBACK_FINISHES[name] : null;
    }

    var state = {
      model: null,
      showingFilm: false,
      filmPlaying: false,
      filmDone: false,
      filmElapsed: 0,
      idleYaw: 0,
      dragYaw: 0,
      dragging: false,
      idlePauseUntil: 0,
      visible: true,
      dirty: true
    };

    var renderer = null;
    var scene = null;
    var camera = null;
    var pivot = null;
    var canvas = null;
    var captionEl = null;
    var captionToken = 0;
    var captionIndex = -1;
    var toggleBtn = null;
    var poses = null;
    var rafId = null;
    var lastNow = 0;

    function buildStage(THREE, model) {
      state.model = model;
      photoBox.style.position = 'relative';

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, MAX_DPR));
      renderer.setClearColor(0x000000, 0);
      canvas = renderer.domElement;
      canvas.className = 'absolute inset-0 w-full h-full';
      canvas.style.zIndex = '1';
      canvas.style.touchAction = 'none';
      canvas.setAttribute('aria-label', '3D film of the EK-902 frame');
      photoBox.appendChild(canvas);

      scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 0.55));
      var key = new THREE.DirectionalLight(0xffffff, 1.2);
      key.position.set(4, 6, 6);
      scene.add(key);
      var edge = new THREE.DirectionalLight(0xdfe8ff, 0.8);
      edge.position.set(-5, 3, -6);
      scene.add(edge);
      var fill = new THREE.DirectionalLight(0xffffff, 0.35);
      fill.position.set(-3, -2, 4);
      scene.add(fill);
      shared.applyEnvironment(renderer, scene);

      camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
      var framed = shared.frameObject(model, camera, FOV, 1.15);
      if (!framed) {
        photoBox.removeChild(canvas);
        state.model = null;
        return; // photo stays
      }
      poses = posesFor(framed.distance);
      camera.position.set(poses[4].cx, poses[4].cy, poses[4].cz);
      camera.lookAt(0, 0, 0);

      pivot = new THREE.Group();
      var inner = new THREE.Group();
      inner.add(model);
      pivot.add(inner);
      scene.add(pivot);

      // Kinetic typography overlay: inside the stage box only, bottom-left.
      captionEl = document.createElement('div');
      captionEl.className = 'absolute bottom-4 left-4 z-10 pointer-events-none select-none';
      captionEl.style.transition = 'opacity .45s ease, transform .45s ease';
      captionEl.style.opacity = '0';
      var capSpan = document.createElement('span');
      capSpan.className = 'font-headline-lg text-headline-lg text-primary font-bold';
      capSpan.style.textShadow = '0 1px 12px rgba(255,255,255,0.9)';
      captionEl.appendChild(capSpan);
      photoBox.appendChild(captionEl);

      // Stage buttons: replay the film, or go back to the worn photo.
      var btnWrap = document.createElement('div');
      btnWrap.className = 'absolute top-3 right-3 z-10 flex gap-2';
      var replayBtn = document.createElement('button');
      replayBtn.type = 'button';
      replayBtn.textContent = 'Replay film';
      replayBtn.className = 'px-2.5 py-1 rounded-full bg-optical-white/90 backdrop-blur font-label-sm text-label-sm text-primary shadow-sm hover:bg-optical-white transition-colors';
      replayBtn.addEventListener('click', function () { showFilm(); startFilm(); });
      toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.textContent = 'See it worn';
      toggleBtn.className = 'px-2.5 py-1 rounded-full bg-optical-white/90 backdrop-blur font-label-sm text-label-sm text-primary shadow-sm hover:bg-optical-white transition-colors';
      toggleBtn.addEventListener('click', function () {
        if (state.showingFilm) showPhoto();
        else showFilm();
      });
      btnWrap.appendChild(replayBtn);
      btnWrap.appendChild(toggleBtn);
      photoBox.appendChild(btnWrap);

      bindDrag();
      observeVisibility();
      observeResize();
      sizeStage();

      // Apply the finish the visitor already picked (if any) to the 3D frame.
      applySelectedFinish();

      showFilm();
      if (REDUCED) {
        applyPose(poses[4]); // composed pose immediately, no sequence
        state.filmDone = true;
        state.filmPlaying = false;
        renderOnce();
      } else {
        startFilm();
      }
    }

    function applySelectedFinish() {
      var name = null;
      try {
        if (global.EyeKartStore && global.EyeKartStore.getActiveVariant) {
          name = global.EyeKartStore.getActiveVariant();
        }
      } catch (e) {
        name = null;
      }
      if (!name) {
        var dots = document.getElementById('hero-finish-dots');
        var sel = dots ? dots.querySelector('.swatch-btn.ring-2') : null;
        if (sel) name = sel.getAttribute('data-finish');
      }
      if (name && state.model) {
        var hex = finishHex(name);
        if (hex != null) shared.tintFrameMaterials(state.model, hex);
      }
    }

    function applyPose(pose) {
      camera.position.set(pose.cx, pose.cy, pose.cz);
      camera.lookAt(0, 0, 0);
      pivot.rotation.y = pose.yaw + state.idleYaw + state.dragYaw;
    }

    function startFilm() {
      state.filmElapsed = 0;
      state.filmPlaying = true;
      state.filmDone = false;
      state.idleYaw = 0;
      state.dragYaw = 0;
      state.idlePauseUntil = 0;
      captionIndex = -1;
      setCaption(0);
      wake();
    }

    function setCaption(index) {
      if (!captionEl || index === captionIndex) return;
      captionIndex = index;
      var text = CAPTIONS[index] || '';
      var token = ++captionToken;
      captionEl.style.opacity = '0';
      captionEl.style.transform = 'translateY(6px)';
      if (!text) return; // final shot: the words fade and stay gone
      setTimeout(function () {
        if (token !== captionToken || !captionEl) return;
        captionEl.firstChild.textContent = text;
        captionEl.style.opacity = '1';
        captionEl.style.transform = 'translateY(0)';
      }, 240);
    }

    function showFilm() {
      state.showingFilm = true;
      if (img) img.style.opacity = '0';
      if (canvas) canvas.style.display = 'block';
      if (toggleBtn) toggleBtn.textContent = 'See it worn';
      state.dirty = true;
      wake();
    }

    function showPhoto() {
      state.showingFilm = false;
      state.filmPlaying = false;
      state.filmDone = true;
      if (captionEl) captionEl.style.opacity = '0';
      if (img) img.style.opacity = '';
      if (canvas) canvas.style.display = 'none';
      if (toggleBtn) toggleBtn.textContent = 'See it in 3D';
      // The loop stops: nothing animates while the photo is showing.
    }

    function bindDrag() {
      var startX = 0;
      var startDragYaw = 0;
      canvas.addEventListener('pointerdown', function (e) {
        // Grabbing the frame takes control: end the film at the settled pose.
        if (state.filmPlaying) {
          state.filmPlaying = false;
          state.filmDone = true;
          state.filmElapsed = FILM_MS;
          applyPose(poses[4]);
          if (captionEl) captionEl.style.opacity = '0';
          captionIndex = 3;
        }
        state.dragging = true;
        startX = e.clientX;
        startDragYaw = state.dragYaw;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch (err) {
          /* pointer capture is best-effort */
        }
        wake();
      });
      canvas.addEventListener('pointermove', function (e) {
        if (!state.dragging) return;
        state.dragYaw = startDragYaw + (e.clientX - startX) * DRAG_SPEED;
        wake();
      });
      function endDrag() {
        if (!state.dragging) return;
        state.dragging = false;
        state.idlePauseUntil = (global.performance ? global.performance.now() : Date.now()) + IDLE_RESUME_MS;
        wake();
      }
      canvas.addEventListener('pointerup', endDrag);
      canvas.addEventListener('pointercancel', endDrag);
    }

    function observeVisibility() {
      if (typeof IntersectionObserver === 'undefined') return;
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          state.visible = !!entries[i].isIntersecting;
          if (state.visible) wake();
        }
      });
      io.observe(photoBox);
    }

    function observeResize() {
      if (typeof ResizeObserver !== 'undefined') {
        var ro = new ResizeObserver(function () {
          sizeStage();
          wake();
        });
        ro.observe(photoBox);
        return;
      }
      global.addEventListener('resize', function () {
        sizeStage();
        wake();
      });
    }

    function sizeStage() {
      if (!renderer || !camera) return;
      var w = photoBox.clientWidth;
      var h = photoBox.clientHeight;
      if (w < 2 || h < 2) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      state.dirty = true;
    }

    function wake() {
      if (rafId !== null) return;
      lastNow = 0;
      rafId = global.requestAnimationFrame(tick);
    }

    function renderOnce() {
      if (!renderer || !scene || !camera) return;
      renderer.render(scene, camera);
    }

    function tick(now) {
      rafId = null;
      if (!state.visible || !state.showingFilm) {
        lastNow = 0;
        return; // paused offscreen, or the photo is showing — no frames
      }
      var dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
      lastNow = now;

      var keepGoing = false;
      if (state.filmPlaying) {
        state.filmElapsed += dt * 1000;
        var seg = Math.min(Math.floor(state.filmElapsed / SEGMENT_MS), 3);
        var local = (state.filmElapsed - seg * SEGMENT_MS) / SEGMENT_MS;
        var e = easeInOutCubic(Math.min(local, 1));
        var a = poses[seg];
        var b = poses[seg + 1];
        camera.position.set(
          a.cx + (b.cx - a.cx) * e,
          a.cy + (b.cy - a.cy) * e,
          a.cz + (b.cz - a.cz) * e
        );
        camera.lookAt(0, 0, 0);
        pivot.rotation.y = a.yaw + (b.yaw - a.yaw) * e + state.dragYaw;
        setCaption(seg);
        if (state.filmElapsed >= FILM_MS) {
          state.filmPlaying = false;
          state.filmDone = true;
          applyPose(poses[4]);
          setCaption(3); // fade the words out
        }
        keepGoing = true;
      } else if (state.filmDone) {
        if (!REDUCED && now >= state.idlePauseUntil) {
          state.idleYaw += IDLE_RATE * dt;
        }
        applyPose(poses[4]);
        keepGoing = state.dragging || (!REDUCED && state.showingFilm);
      }

      renderOnce();
      if (keepGoing) {
        rafId = global.requestAnimationFrame(tick);
      } else {
        lastNow = 0;
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
