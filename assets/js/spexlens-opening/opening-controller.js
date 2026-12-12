/* Spexlens GO 02 — Opening Experience State Machine & Lifecycle Controller
 *
 * Plain browser IIFE module (no ES imports/exports).
 * Exposes window.SpexlensOpening.Controller:
 *   - STATES: IDLE, LOADING, PLAYING, INTERACTING, HANDOVER, COMPLETED, SKIPPED, FALLBACK
 *   - boot(), skip(), completeHandover(), getState(), jumpToScene(n, paused)
 */
(function (global) {
  'use strict';

  var NS = global.SpexlensOpening = global.SpexlensOpening || {};

  var STATES = Object.freeze({
    IDLE: 'IDLE',
    LOADING: 'LOADING',
    PLAYING: 'PLAYING',
    INTERACTING: 'INTERACTING',
    HANDOVER: 'HANDOVER',
    COMPLETED: 'COMPLETED',
    SKIPPED: 'SKIPPED',
    FALLBACK: 'FALLBACK'
  });

  var STORAGE_KEY = 'spexlens_go02_seen';
  var PORTRAIT_URL = '/assets/img/hero-carousel-01-gold-titanium-woman.jpg';
  var MODEL_URL = '/assets/models/ek902.glb';
  var SCENE_INIT_TIMEOUT_MS = 3500;
  var CONTROLLER_INIT_GUARD_MS = 4500;
  var MAX_DT = 0.16;
  var HANDOVER_START_SEC = 5.2;
  var UI_HANDOVER_TRIGGER_SEC = 5.55;

  var phase = STATES.IDLE;
  var timelineTime = 0;
  var isPaused = false;
  var isMobile = false;
  var isDark = false;

  var userState = {
    focusOverride: null,
    parallaxX: 0,
    parallaxY: 0,
    activeScrub: false
  };
  var targetFocusOverride = null;
  var targetParallaxX = 0;
  var targetParallaxY = 0;
  var releasingFocusBlend = false;

  var lastFrameState = null;
  var ui = null;
  var scene = null;
  var rootEl = null;

  var rafId = null;
  var lastRafTime = 0;
  var initGuardTimer = null;
  var fallbackTimer = null;
  var themeObserver = null;
  var listenersBound = false;
  var handoverCalled = false;
  var finishedEventDispatched = false;
  var hasFinished = false;
  var bootGeneration = 0;

  function getTimeline() {
    return NS.Timeline;
  }

  function clamp(v, min, max) {
    if (v < min) return min;
    if (v > max) return max;
    return v;
  }

  function detectMobile() {
    var w = global.innerWidth || 1280;
    var h = global.innerHeight || 800;
    var aspect = w / Math.max(1, h);
    return w < 768 || aspect < 0.85;
  }

  function detectDark() {
    try {
      return Boolean(global.document && global.document.documentElement.classList.contains('dark'));
    } catch (e) {
      return false;
    }
  }

  function parseQueryParams() {
    var search = '';
    try {
      search = global.location && global.location.search ? global.location.search : '';
      return new URLSearchParams(search);
    } catch (e) {
      return null;
    }
  }

  function isDeepLinkRoute(params) {
    try {
      var pathname = global.location && global.location.pathname ? global.location.pathname : '';
      if (pathname.indexOf('eyekart_') !== -1 && pathname.indexOf('eyekart_grand_optical_homepage') === -1) {
        return true;
      }
      var hash = global.location && global.location.hash ? global.location.hash : '';
      if (hash && hash.length > 1) {
        return true;
      }
      if (params) {
        var deepKeys = ['cat', 'sku', 'id', 'tab', 'route', 'from', 'order'];
        for (var i = 0; i < deepKeys.length; i++) {
          if (params.has(deepKeys[i])) return true;
        }
      }
    } catch (e) {
      return false;
    }
    return false;
  }

  function isReducedMotion() {
    try {
      return Boolean(
        global.matchMedia &&
        global.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch (e) {
      return false;
    }
  }

  function hasSeenIntro() {
    try {
      return Boolean(global.sessionStorage && global.sessionStorage.getItem(STORAGE_KEY) === '1');
    } catch (e) {
      return false;
    }
  }

  function markSeenIntro() {
    try {
      if (global.sessionStorage) {
        global.sessionStorage.setItem(STORAGE_KEY, '1');
      }
    } catch (e) {
      /* ignore storage restriction */
    }
  }

  function dispatchFinishedOnce() {
    if (finishedEventDispatched) return;
    finishedEventDispatched = true;
    try {
      var evt;
      if (typeof global.CustomEvent === 'function') {
        evt = new global.CustomEvent('eyekart:opening-finished', {
          detail: { phase: phase }
        });
      } else if (global.document && global.document.createEvent) {
        evt = global.document.createEvent('CustomEvent');
        evt.initCustomEvent('eyekart:opening-finished', false, false, { phase: phase });
      }
      if (evt && global.dispatchEvent) {
        global.dispatchEvent(evt);
      }
    } catch (e) {
      /* ignore dispatch issues in non-browser stubs */
    }
  }

  function clearAllTimers() {
    if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (initGuardTimer !== null) {
      global.clearTimeout(initGuardTimer);
      initGuardTimer = null;
    }
    if (fallbackTimer !== null) {
      global.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  }

  function unbindListeners() {
    if (themeObserver) {
      try { themeObserver.disconnect(); } catch (e) {}
      themeObserver = null;
    }
    if (!listenersBound) return;
    listenersBound = false;
    try {
      global.removeEventListener('resize', handleResize);
      global.removeEventListener('orientationchange', handleResize);
      global.removeEventListener('keydown', handleKeyDown);
      if (global.document) {
        global.document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    } catch (e) {
      /* ignore cleanup errors */
    }
  }

  function bindListeners() {
    if (listenersBound) return;
    listenersBound = true;
    try {
      global.addEventListener('resize', handleResize);
      global.addEventListener('orientationchange', handleResize);
      global.addEventListener('keydown', handleKeyDown);
      if (global.document) {
        global.document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof global.MutationObserver === 'function' && global.document && global.document.documentElement) {
        themeObserver = new global.MutationObserver(function () {
          var nextDark = detectDark();
          if (nextDark !== isDark) {
            isDark = nextDark;
            if (scene && typeof scene.setTheme === 'function') {
              try { scene.setTheme(isDark); } catch (e) {}
            }
            if (isPaused) {
              renderCurrentFrame();
            }
          }
        });
        themeObserver.observe(global.document.documentElement, {
          attributes: true,
          attributeFilter: ['class']
        });
      }
    } catch (e) {
      /* ignore listener errors */
    }
  }

  function buildStateSnapshot() {
    return Object.freeze({
      phase: phase,
      time: timelineTime,
      normalized: lastFrameState ? lastFrameState.normalized : clamp(timelineTime / 6.0, 0, 1),
      sceneIndex: lastFrameState ? lastFrameState.sceneIndex : 1,
      isPaused: isPaused,
      isMobile: isMobile,
      isDark: isDark,
      uFocus: lastFrameState ? lastFrameState.uFocus : 0.06,
      focusOverride: userState.focusOverride,
      activeScrub: userState.activeScrub,
      frameState: lastFrameState
    });
  }

  function renderCurrentFrame() {
    var Timeline = getTimeline();
    if (!Timeline) return null;

    lastFrameState = Timeline.sample(timelineTime, userState, isMobile);

    if (scene && typeof scene.renderState === 'function' && (phase === STATES.PLAYING || phase === STATES.INTERACTING || phase === STATES.HANDOVER)) {
      try {
        scene.renderState(lastFrameState);
      } catch (e) {
        enterFallback('render-error');
        return lastFrameState;
      }
    }

    if (ui && typeof ui.update === 'function') {
      try {
        ui.update(lastFrameState, buildStateSnapshot());
      } catch (e) {
        /* UI update guard */
      }
    }
    return lastFrameState;
  }

  function scheduleTick() {
    if (rafId !== null) return;
    if (hasFinished || isPaused) return;
    if (phase !== STATES.PLAYING && phase !== STATES.INTERACTING && phase !== STATES.HANDOVER) return;
    if (typeof global.requestAnimationFrame !== 'function') return;
    rafId = global.requestAnimationFrame(tick);
  }

  function tick(now) {
    rafId = null;
    if (hasFinished || isPaused) return;
    if (phase !== STATES.PLAYING && phase !== STATES.INTERACTING && phase !== STATES.HANDOVER) return;

    if (global.document && global.document.hidden) {
      lastRafTime = now;
      return;
    }

    var rawDt = lastRafTime > 0 ? (now - lastRafTime) / 1000 : 0;
    lastRafTime = now;
    var dt = rawDt > 0 ? Math.min(rawDt, MAX_DT) : 0;

    var Timeline = getTimeline();
    if (!Timeline) {
      finish(STATES.SKIPPED);
      return;
    }

    // Critically damped pointer parallax smoothing
    userState.parallaxX = Timeline.damp(userState.parallaxX, targetParallaxX, 8.5, dt);
    userState.parallaxY = Timeline.damp(userState.parallaxY, targetParallaxY, 8.5, dt);

    // Smooth focus override interpolation
    if (userState.activeScrub && targetFocusOverride !== null) {
      var currentFocus = userState.focusOverride !== null ? userState.focusOverride : (lastFrameState ? lastFrameState.uFocus : 0.32);
      userState.focusOverride = Timeline.damp(currentFocus, targetFocusOverride, 14.0, dt);
    } else if (releasingFocusBlend && userState.focusOverride !== null) {
      var autoTarget = Timeline.sample(timelineTime, { parallaxX: userState.parallaxX, parallaxY: userState.parallaxY }, isMobile).uFocus;
      userState.focusOverride = Timeline.damp(userState.focusOverride, autoTarget, 7.0, dt);
      if (Math.abs(userState.focusOverride - autoTarget) < 0.004) {
        userState.focusOverride = null;
        targetFocusOverride = null;
        releasingFocusBlend = false;
      }
    }

    // Advance clock only when PLAYING or HANDOVER (never while INTERACTING/paused)
    if (phase === STATES.PLAYING || phase === STATES.HANDOVER) {
      timelineTime = Math.min(Timeline.TOTAL_DURATION, timelineTime + dt);

      if (timelineTime >= HANDOVER_START_SEC && phase === STATES.PLAYING) {
        phase = STATES.HANDOVER;
      }
      if (timelineTime >= UI_HANDOVER_TRIGGER_SEC && phase === STATES.HANDOVER && !handoverCalled) {
        handoverCalled = true;
        if (ui && typeof ui.runHandover === 'function') {
          try { ui.runHandover(); } catch (e) {}
        }
      }
      if (timelineTime >= Timeline.TOTAL_DURATION) {
        renderCurrentFrame();
        finish(STATES.COMPLETED);
        return;
      }
    }

    renderCurrentFrame();
    scheduleTick();
  }

  function handleResize() {
    isMobile = detectMobile();
    if (scene && typeof scene.resize === 'function' && rootEl) {
      var w = rootEl.clientWidth || global.innerWidth || 1280;
      var h = rootEl.clientHeight || global.innerHeight || 800;
      try { scene.resize(w, h); } catch (e) {}
    }
    if (isPaused) {
      renderCurrentFrame();
    }
  }

  function handleVisibilityChange() {
    if (global.document && global.document.hidden) {
      if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(rafId);
        rafId = null;
      }
      return;
    }
    lastRafTime = typeof global.performance !== 'undefined' && global.performance.now
      ? global.performance.now()
      : Date.now();
    scheduleTick();
  }

  function stepFocusByKeyboard(delta) {
    if (phase !== STATES.PLAYING && phase !== STATES.INTERACTING) return;
    var current = userState.focusOverride !== null
      ? userState.focusOverride
      : (lastFrameState ? lastFrameState.uFocus : 0.32);
    var next = clamp(current + delta, 0, 1);

    userState.activeScrub = true;
    releasingFocusBlend = false;
    targetFocusOverride = next;
    userState.focusOverride = next;

    if (timelineTime < 2.7) {
      timelineTime = 2.9;
    } else if (timelineTime >= 4.3 && next < 0.94) {
      timelineTime = 4.15;
    }

    phase = STATES.INTERACTING;
    if (next >= 0.94) {
      enterFocusLock();
      return;
    }
    renderCurrentFrame();
  }

  function handleKeyDown(event) {
    if (hasFinished || phase === STATES.IDLE || phase === STATES.COMPLETED || phase === STATES.SKIPPED) {
      return;
    }
    var key = event && event.key;
    if (key === 'Escape') {
      if (event.preventDefault) event.preventDefault();
      skip();
      return;
    }
    if (key === 'ArrowLeft') {
      if (event.preventDefault) event.preventDefault();
      stepFocusByKeyboard(-0.08);
      return;
    }
    if (key === 'ArrowRight') {
      if (event.preventDefault) event.preventDefault();
      stepFocusByKeyboard(0.08);
      return;
    }
    if (key === 'Enter') {
      var target = event.target;
      var tag = target && target.tagName ? String(target.tagName).toUpperCase() : '';
      if (tag === 'BUTTON' || tag === 'A') {
        return;
      }
      if (event.preventDefault) event.preventDefault();
      onEnter();
    }
  }

  function enterFocusLock() {
    if (hasFinished) return;
    userState.activeScrub = false;
    targetFocusOverride = null;
    userState.focusOverride = null;
    releasingFocusBlend = false;
    isPaused = false;
    if (timelineTime < 4.3) {
      timelineTime = 4.32;
    }
    phase = timelineTime >= HANDOVER_START_SEC ? STATES.HANDOVER : STATES.PLAYING;
    lastRafTime = typeof global.performance !== 'undefined' && global.performance.now
      ? global.performance.now()
      : Date.now();
    renderCurrentFrame();
    scheduleTick();
  }

  function onSkip() {
    skip();
  }

  function onEnter() {
    if (hasFinished) return;
    if (phase === STATES.FALLBACK || phase === STATES.HANDOVER || timelineTime >= 4.3) {
      completeHandover();
      return;
    }
    if (phase === STATES.PLAYING || phase === STATES.INTERACTING) {
      enterFocusLock();
    }
  }

  function onScrubStart() {
    if (hasFinished) return;
    if (phase !== STATES.PLAYING && phase !== STATES.INTERACTING && phase !== STATES.HANDOVER) return;
    phase = STATES.INTERACTING;
    userState.activeScrub = true;
    releasingFocusBlend = false;
    if (targetFocusOverride === null) {
      targetFocusOverride = lastFrameState ? lastFrameState.uFocus : 0.35;
      userState.focusOverride = targetFocusOverride;
    }
    if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(rafId);
      rafId = null;
    }
    renderCurrentFrame();
  }

  function onFocusInput(val) {
    if (hasFinished) return;
    if (phase !== STATES.PLAYING && phase !== STATES.INTERACTING && phase !== STATES.HANDOVER) return;
    var clamped = clamp(Number.isFinite(Number(val)) ? Number(val) : 0, 0, 1);
    phase = STATES.INTERACTING;
    userState.activeScrub = true;
    releasingFocusBlend = false;
    if (userState.focusOverride === null) {
      userState.focusOverride = lastFrameState ? lastFrameState.uFocus : clamped;
    }
    targetFocusOverride = clamped;
    userState.focusOverride = clamped;
    if (timelineTime >= 4.3 && clamped < 0.94) {
      timelineTime = 4.15;
    }
    renderCurrentFrame();
  }

  function onScrubEnd() {
    if (hasFinished) return;
    if (phase !== STATES.INTERACTING) return;
    userState.activeScrub = false;

    var releaseFocus = targetFocusOverride !== null
      ? targetFocusOverride
      : (userState.focusOverride !== null ? userState.focusOverride : 0);

    if (releaseFocus >= 0.94) {
      enterFocusLock();
      return;
    }

    releasingFocusBlend = true;
    isPaused = false;
    phase = STATES.PLAYING;
    lastRafTime = typeof global.performance !== 'undefined' && global.performance.now
      ? global.performance.now()
      : Date.now();
    renderCurrentFrame();
    scheduleTick();
  }

  function onPointerParallax(nx, ny) {
    if (hasFinished) return;
    targetParallaxX = clamp(Number.isFinite(Number(nx)) ? Number(nx) : 0, -1, 1);
    targetParallaxY = clamp(Number.isFinite(Number(ny)) ? Number(ny) : 0, -1, 1);
    if (isPaused) {
      userState.parallaxX = targetParallaxX;
      userState.parallaxY = targetParallaxY;
      renderCurrentFrame();
    }
  }

  function enterFallback(reason) {
    if (hasFinished || phase === STATES.FALLBACK) return;
    clearAllTimers();
    phase = STATES.FALLBACK;

    if (scene && typeof scene.dispose === 'function') {
      try { scene.dispose(); } catch (e) {}
      scene = null;
    }

    if (global.document && global.document.documentElement) {
      global.document.documentElement.dataset.ekFilm = 'playing';
    }

    var fbResult = null;
    if (ui && typeof ui.showFallback === 'function') {
      try {
        fbResult = ui.showFallback(reason || 'fallback');
      } catch (e) {
        fbResult = null;
      }
    } else {
      finish(STATES.COMPLETED);
      return;
    }

    if (fbResult && typeof fbResult.then === 'function') {
      var settled = false;
      fallbackTimer = global.setTimeout(function () {
        if (!settled && phase === STATES.FALLBACK) {
          settled = true;
          finish(STATES.COMPLETED);
        }
      }, 2600);
      fbResult.then(function () {
        if (!settled && phase === STATES.FALLBACK) {
          settled = true;
          finish(STATES.COMPLETED);
        }
      }, function () {
        if (!settled && phase === STATES.FALLBACK) {
          settled = true;
          finish(STATES.COMPLETED);
        }
      });
    } else {
      fallbackTimer = global.setTimeout(function () {
        if (phase === STATES.FALLBACK) {
          finish(STATES.COMPLETED);
        }
      }, 1250);
    }
  }

  function finish(targetPhase, options) {
    if (hasFinished) return;
    hasFinished = true;

    var finalPhase = targetPhase === STATES.SKIPPED ? STATES.SKIPPED : STATES.COMPLETED;
    var opts = options || {};
    phase = finalPhase;
    isPaused = false;
    userState.activeScrub = false;

    clearAllTimers();
    unbindListeners();
    markSeenIntro();

    if (global.document && global.document.documentElement) {
      var docEl = global.document.documentElement;
      docEl.classList.remove('spexlens-opening-active');
      docEl.dataset.ekFilm = 'done';
    }

    if (rootEl) {
      try { rootEl.style.pointerEvents = 'none'; } catch (e) {}
    }

    // Wake downstream 3D / shelf immediately so handover leaves the storefront ready
    dispatchFinishedOnce();

    function cleanupAfterHandover() {
      if (scene && typeof scene.dispose === 'function') {
        try { scene.dispose(); } catch (e) {}
      }
      scene = null;

      if (ui && typeof ui.destroy === 'function') {
        try { ui.destroy(); } catch (e) {}
      }
      ui = null;

      if (rootEl) {
        try { rootEl.hidden = true; } catch (e) {}
      }
    }

    var waitHandover = !opts.immediate && ui && typeof ui.runHandover === 'function' && !opts.instantDestroy;
    if (waitHandover) {
      handoverCalled = true;
      var cleaned = false;
      var safeCleanup = function () {
        if (cleaned) return;
        cleaned = true;
        cleanupAfterHandover();
      };
      var fallbackTimeout = global.setTimeout(safeCleanup, 520);
      try {
        Promise.resolve(ui.runHandover()).then(function () {
          global.clearTimeout(fallbackTimeout);
          safeCleanup();
        }, function () {
          global.clearTimeout(fallbackTimeout);
          safeCleanup();
        });
      } catch (e) {
        global.clearTimeout(fallbackTimeout);
        safeCleanup();
      }
      return;
    }

    cleanupAfterHandover();
  }

  function skip() {
    if (hasFinished) return;
    if (phase === STATES.IDLE) {
      finish(STATES.SKIPPED, { immediate: true });
      return;
    }
    finish(STATES.SKIPPED);
  }

  function completeHandover() {
    if (hasFinished) return;
    var Timeline = getTimeline();
    if (Timeline) {
      timelineTime = Timeline.TOTAL_DURATION;
    }
    finish(STATES.COMPLETED);
  }

  function jumpToScene(n, paused) {
    var Timeline = getTimeline();
    if (!Timeline || hasFinished) return null;

    var sceneId = clamp(parseInt(n, 10) || 1, 1, Timeline.SCENES.length);
    var targetScene = Timeline.getScene(sceneId);
    timelineTime = (targetScene.start + targetScene.end) * 0.5;
    userState.focusOverride = null;
    userState.activeScrub = false;
    targetFocusOverride = null;
    releasingFocusBlend = false;
    handoverCalled = false;

    isPaused = Boolean(paused);
    phase = sceneId === 5 ? STATES.HANDOVER : STATES.PLAYING;

    if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(rafId);
      rafId = null;
    }

    renderCurrentFrame();
    if (!isPaused) {
      lastRafTime = typeof global.performance !== 'undefined' && global.performance.now
        ? global.performance.now()
        : Date.now();
      scheduleTick();
    }
    return buildStateSnapshot();
  }

  function boot() {
    if (phase !== STATES.IDLE || hasFinished) {
      return buildStateSnapshot();
    }

    var params = parseQueryParams();
    var noIntro = params ? (params.get('noIntro') === '1' || params.get('noIntro') === 'true') : false;
    var forceIntro = params ? (params.get('intro') === '1' || params.get('intro') === 'true') : false;
    var sceneRaw = params ? params.get('go02Scene') : null;
    var parsedScene = sceneRaw !== null && sceneRaw !== '' ? parseInt(sceneRaw, 10) : NaN;
    var hasValidScene = Number.isFinite(parsedScene) && parsedScene >= 1 && parsedScene <= 5;
    var pausedParam = params ? (params.get('go02Paused') === '1' || params.get('go02Paused') === 'true') : false;

    var shouldSkipImmediate =
      noIntro ||
      isReducedMotion() ||
      (!forceIntro && !hasValidScene && (hasSeenIntro() || isDeepLinkRoute(params)));

    rootEl = global.document ? global.document.getElementById('spexlens-opening-root') : null;

    if (shouldSkipImmediate || !rootEl || !getTimeline()) {
      finish(STATES.SKIPPED, { immediate: true });
      return buildStateSnapshot();
    }

    var currentGeneration = ++bootGeneration;
    phase = STATES.LOADING;
    isMobile = detectMobile();
    isDark = detectDark();
    timelineTime = 0;
    isPaused = false;
    handoverCalled = false;

    var docEl = global.document.documentElement;
    docEl.dataset.ekFilm = 'loading';
    docEl.classList.add('spexlens-opening-active');
    rootEl.hidden = false;

    bindListeners();

    if (typeof NS.createUI === 'function') {
      try {
        ui = NS.createUI(rootEl, {
          onSkip: onSkip,
          onEnter: onEnter,
          onFocusInput: onFocusInput,
          onPointerParallax: onPointerParallax,
          onScrubStart: onScrubStart,
          onScrubEnd: onScrubEnd
        });
        if (ui && typeof ui.mount === 'function') ui.mount();
        if (ui && typeof ui.showLoading === 'function') ui.showLoading();
      } catch (e) {
        ui = null;
      }
    }

    var canvas = rootEl.querySelector('[data-go02-canvas]') || rootEl.querySelector('canvas');
    if (!canvas || typeof NS.createScene !== 'function') {
      enterFallback('scene-module-unavailable');
      return buildStateSnapshot();
    }

    try {
      scene = NS.createScene({
        canvas: canvas,
        isDark: isDark,
        isMobile: isMobile,
        portraitUrl: PORTRAIT_URL,
        modelUrl: MODEL_URL,
        timeoutMs: SCENE_INIT_TIMEOUT_MS,
        onContextLost: function () {
          if (currentGeneration === bootGeneration && !hasFinished) {
            enterFallback('webgl-context-lost');
          }
        }
      });
    } catch (e) {
      scene = null;
      enterFallback('scene-create-error');
      return buildStateSnapshot();
    }

    if (!scene || typeof scene.init !== 'function') {
      enterFallback('scene-init-missing');
      return buildStateSnapshot();
    }

    var initResolved = false;
    initGuardTimer = global.setTimeout(function () {
      if (!initResolved && currentGeneration === bootGeneration && phase === STATES.LOADING && !hasFinished) {
        initResolved = true;
        enterFallback('scene-init-timeout');
      }
    }, CONTROLLER_INIT_GUARD_MS);

    Promise.resolve(scene.init()).then(function (result) {
      if (initResolved) return;
      initResolved = true;
      if (initGuardTimer !== null) {
        global.clearTimeout(initGuardTimer);
        initGuardTimer = null;
      }

      if (currentGeneration !== bootGeneration || hasFinished || phase !== STATES.LOADING) {
        if (scene && typeof scene.dispose === 'function') {
          try { scene.dispose(); } catch (e) {}
          scene = null;
        }
        return;
      }

      if (!result || !result.ok) {
        enterFallback((result && result.reason) || 'scene-init-failed');
        return;
      }

      phase = STATES.PLAYING;
      docEl.dataset.ekFilm = 'playing';

      handleResize();

      if (hasValidScene) {
        jumpToScene(parsedScene, pausedParam);
      } else {
        timelineTime = 0;
        lastRafTime = typeof global.performance !== 'undefined' && global.performance.now
          ? global.performance.now()
          : Date.now();
        renderCurrentFrame();
        scheduleTick();
      }
    }, function () {
      if (initResolved) return;
      initResolved = true;
      if (initGuardTimer !== null) {
        global.clearTimeout(initGuardTimer);
        initGuardTimer = null;
      }
      if (currentGeneration === bootGeneration && !hasFinished && phase === STATES.LOADING) {
        enterFallback('scene-init-rejected');
      }
    });

    return buildStateSnapshot();
  }

  NS.Controller = {
    STATES: STATES,
    boot: boot,
    skip: skip,
    completeHandover: completeHandover,
    getState: buildStateSnapshot,
    jumpToScene: jumpToScene
  };
})(typeof window !== 'undefined' ? window : this);
