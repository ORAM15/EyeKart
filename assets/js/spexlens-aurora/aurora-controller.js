/* Spexlens Aurora Opening Experience — Playback & State Machine Controller (GO 02)
 *
 * Owns:
 *  - Clean global namespace `window.SpexlensAurora`
 *  - Deterministic gating policy (once/session, reduced-motion, deep-links, saveData, ?intro= / ?scene=)
 *  - Explicit state machine:
 *    INIT -> ARRIVAL -> DAYLIGHT -> TRANSITION_PREP -> TRANSITION -> AURORA -> HANDOVER / SKIPPED / FALLBACK
 *  - Multi-layer <video> preloading, decoded-frame gating, seamless transitions,
 *    hardware-decoder budget control (at most 2 decoders active), and stall/error recovery.
 *  - Full lifecycle cleanup & storefront handover (`eyekart:opening-finished`).
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var docEl = doc && doc.documentElement;

  var SESSION_KEY = 'spexlens_aurora_seen';
  var STALL_TIMEOUT_MS = 8000;
  var HANDOVER_DISSOLVE_MS = 780;
  var FALLBACK_AUTO_HANDOVER_MS = 1400;
  var RELEASE_AFTER_SWAP_MS = 240;

  var STATES = Object.freeze({
    INIT: 'INIT',
    ARRIVAL: 'ARRIVAL',
    DAYLIGHT: 'DAYLIGHT',
    TRANSITION_PREP: 'TRANSITION_PREP',
    TRANSITION: 'TRANSITION',
    AURORA: 'AURORA',
    HANDOVER: 'HANDOVER',
    SKIPPED: 'SKIPPED',
    FALLBACK: 'FALLBACK'
  });

  var ASSETS = Object.freeze({
    width: 1280,
    height: 720,
    fps: 24,
    videos: Object.freeze({
      daylight: '/assets/aurora/web/01-daylight-loop.mp4',
      transition: '/assets/aurora/web/02-optical-transition.mp4',
      aurora: '/assets/aurora/web/03-aurora-loop.mp4'
    }),
    posters: Object.freeze({
      coast: '/assets/aurora/web/01-daylight-coast.webp',
      daylight: '/assets/aurora/web/02-eyewear-discovery.webp',
      aurora: '/assets/aurora/web/03-aurora-coast.webp'
    }),
    eyewear: Object.freeze({
      staticBbox: Object.freeze({ x: 0.4665, y: 0.4421, w: 0.5054, h: 0.2912 }),
      envelopeBbox: Object.freeze({ x: 0.450, y: 0.380, w: 0.534, h: 0.355 }),
      frontCenter: Object.freeze({ x: 0.642, y: 0.565 }),
      focalDesktop: Object.freeze({ x: 0.50, y: 0.50 }),
      focalMobile: Object.freeze({ x: 0.64, y: 0.56 })
    })
  });

  var currentState = {
    state: STATES.INIT,
    prevState: null,
    scene: 0,
    activeLayer: 'none',
    posterSrc: ASSETS.posters.daylight,
    daylightDecoded: false,
    transitionReady: false,
    auroraReady: false,
    handoverComplete: false,
    isTerminal: false,
    reason: null,
    eyewearInteractive: false
  };

  var listeners = [];
  var mounted = false;
  var initialized = false;
  var gateResult = null;

  var refs = {
    root: null,
    daylightVideo: null,
    transitionVideo: null,
    auroraVideo: null
  };

  // Active async handles so teardown/skip cancels everything cleanly.
  var pendingTimers = new Set();
  var pendingIdleIds = new Set();
  var activeCancels = new Set();
  var videoCleanups = new WeakMap();
  var inertRecords = [];
  var savedScrollStyles = null;
  var transitionLock = false;
  var transitionFailed = false;
  var auroraFailed = false;
  var auroraPreloadStarted = false;
  var auroraHandoffStarted = false;
  var visibilityBound = false;
  var openingFinishedDispatched = false;
  var handoverDone = false;

  // Track active stall watchdogs so visibilitychange pauses/resets them cleanly.
  var activeWatchdogs = new Set();

  function cloneSnapshot() {
    return Object.freeze({
      state: currentState.state,
      prevState: currentState.prevState,
      scene: currentState.scene,
      activeLayer: currentState.activeLayer,
      posterSrc: currentState.posterSrc,
      daylightDecoded: currentState.daylightDecoded,
      transitionReady: currentState.transitionReady,
      auroraReady: currentState.auroraReady,
      handoverComplete: currentState.handoverComplete,
      isTerminal: currentState.isTerminal,
      reason: currentState.reason,
      eyewearInteractive: currentState.eyewearInteractive
    });
  }

  function notify() {
    var snap = cloneSnapshot();
    var copy = listeners.slice();
    for (var i = 0; i < copy.length; i++) {
      try {
        copy[i](snap);
      } catch (e) {
        /* isolate subscriber errors */
      }
    }
  }

  function syncDocumentDatasets() {
    if (!docEl || !docEl.dataset) return;
    var s = currentState.state;
    if (s === STATES.ARRIVAL || s === STATES.DAYLIGHT || s === STATES.TRANSITION_PREP ||
        s === STATES.TRANSITION || s === STATES.AURORA) {
      docEl.dataset.ekFilm = s === STATES.ARRIVAL ? 'loading' : 'playing';
      docEl.dataset.spexlensAurora = s.toLowerCase();
    } else if (s === STATES.HANDOVER) {
      if (currentState.handoverComplete) {
        delete docEl.dataset.ekFilm;
        docEl.dataset.spexlensAurora = 'done';
      } else {
        docEl.dataset.ekFilm = 'playing';
        docEl.dataset.spexlensAurora = 'handover';
      }
    } else if (s === STATES.SKIPPED) {
      delete docEl.dataset.ekFilm;
      docEl.dataset.spexlensAurora = 'skipped';
    } else if (s === STATES.FALLBACK) {
      if (currentState.isTerminal) {
        delete docEl.dataset.ekFilm;
        docEl.dataset.spexlensAurora = 'fallback';
      } else {
        docEl.dataset.ekFilm = 'playing';
        docEl.dataset.spexlensAurora = 'fallback';
      }
    }
  }

  // Keep GO 02 interactive, but also carry idle visitors through both looping scenes.
  // The normal transition/teardown clears these timers on manual input or skip.
  function advanceIdleScene(state) {
    if (state !== STATES.DAYLIGHT && state !== STATES.AURORA) return;
    addTimer(function () {
      if (currentState.state !== state || currentState.isTerminal) return;
      if (state === STATES.DAYLIGHT) onTriggerEyewear();
      else onExploreStorefront();
    }, state === STATES.DAYLIGHT ? 7000 : 5000);
  }

  function setState(patch) {
    var prev = currentState.state;
    var next = patch.state || prev;
    currentState.prevState = next !== prev ? prev : currentState.prevState;
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        currentState[key] = patch[key];
      }
    }
    if (next !== prev) advanceIdleScene(next);
    syncDocumentDatasets();
    notify();
  }

  function addTimer(fn, ms) {
    var id = global.setTimeout(function () {
      pendingTimers.delete(id);
      fn();
    }, ms);
    pendingTimers.add(id);
    return id;
  }

  function clearTimer(id) {
    if (id == null) return;
    pendingTimers.delete(id);
    try { global.clearTimeout(id); } catch (e) {}
  }

  function scheduleIdle(fn, fallbackMs) {
    if (typeof global.requestIdleCallback === 'function') {
      var idleId = global.requestIdleCallback(function () {
        pendingIdleIds.delete(idleId);
        fn();
      }, { timeout: 1500 });
      pendingIdleIds.add(idleId);
      return function () {
        pendingIdleIds.delete(idleId);
        try { global.cancelIdleCallback(idleId); } catch (e) {}
      };
    }
    var timerId = addTimer(fn, fallbackMs || 250);
    return function () { clearTimer(timerId); };
  }

  function clearAllTimersAndCancels() {
    pendingTimers.forEach(function (id) {
      try { global.clearTimeout(id); } catch (e) {}
    });
    pendingTimers.clear();

    pendingIdleIds.forEach(function (id) {
      try { global.cancelIdleCallback(id); } catch (e) {}
    });
    pendingIdleIds.clear();

    var cancels = Array.from(activeCancels);
    activeCancels.clear();
    for (var i = 0; i < cancels.length; i++) {
      try { cancels[i](); } catch (e) {}
    }

    activeWatchdogs.forEach(function (wd) {
      wd.stop();
    });
    activeWatchdogs.clear();
  }

  function createWatchdog(ms, onTimeout) {
    var timerId = null;
    var stopped = false;

    function arm() {
      if (stopped) return;
      if (timerId !== null) clearTimer(timerId);
      if (doc && doc.hidden) return;
      timerId = addTimer(function () {
        timerId = null;
        if (stopped) return;
        if (doc && doc.hidden) return;
        stopped = true;
        activeWatchdogs.delete(wd);
        onTimeout();
      }, ms);
    }

    function stop() {
      stopped = true;
      if (timerId !== null) {
        clearTimer(timerId);
        timerId = null;
      }
      activeWatchdogs.delete(wd);
    }

    var wd = {
      arm: arm,
      reset: arm,
      stop: stop,
      onVisible: function () {
        if (!stopped) arm();
      },
      onHidden: function () {
        if (timerId !== null) {
          clearTimer(timerId);
          timerId = null;
        }
      }
    };
    activeWatchdogs.add(wd);
    arm();
    return wd;
  }

  function isReducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function isSaveData() {
    try {
      return !!(global.navigator && global.navigator.connection && global.navigator.connection.saveData === true);
    } catch (e) {
      return false;
    }
  }

  function supportsHtml5Video() {
    if (!doc || !doc.createElement) return false;
    try {
      var v = doc.createElement('video');
      if (!v || typeof v.canPlayType !== 'function') return false;
      return v.canPlayType('video/mp4; codecs="avc1.64001f"') !== '' ||
        v.canPlayType('video/mp4') !== '';
    } catch (e) {
      return false;
    }
  }

  function getSessionSeen() {
    try {
      return global.sessionStorage && global.sessionStorage.getItem(SESSION_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function markSessionSeen() {
    try {
      if (global.sessionStorage) global.sessionStorage.setItem(SESSION_KEY, '1');
    } catch (e) {
      /* ignore storage restrictions */
    }
  }

  function evaluateGate() {
    if (docEl?.dataset?.auroraBypass === '1') return { play: false, reason: 'opening-timeout' };
    var search = '';
    var hash = '';
    try {
      search = global.location && global.location.search ? global.location.search : '';
      hash = global.location && global.location.hash ? global.location.hash : '';
    } catch (e) {}

    var params = null;
    try {
      params = new global.URLSearchParams(search);
    } catch (e) {
      params = null;
    }

    var introParam = params ? params.get('intro') : null;
    var skipIntroParam = params ? params.get('skip-intro') : null;
    var sceneParam = params ? params.get('scene') : null;

    if (introParam === '0' || skipIntroParam === '1' || skipIntroParam === 'true') {
      return { play: false, reason: 'query-skip', requestedScene: null, forceIntro: false };
    }

    var requestedScene = null;
    if (sceneParam !== null) {
      var n = parseInt(sceneParam, 10);
      if (n >= 1 && n <= 5 && String(n) === sceneParam.trim()) {
        requestedScene = n;
      }
    }

    var forceIntro = introParam === '1';

    if (!supportsHtml5Video()) {
      return { play: false, reason: 'unsupported-video', requestedScene: null, forceIntro: false };
    }

    if (isReducedMotion()) {
      return { play: false, reason: 'reduced-motion', requestedScene: null, forceIntro: false };
    }

    var hasDeepLinkParam = !!(params && (params.has('cat') || params.has('sku') || params.has('vto')));
    var hasDeepLinkHash = !!(hash && hash !== '#' && hash.toLowerCase() !== '#top');

    if ((hasDeepLinkParam || hasDeepLinkHash) && !forceIntro && !requestedScene) {
      return { play: false, reason: 'deep-link', requestedScene: null, forceIntro: false };
    }

    if (isSaveData() && !forceIntro && !requestedScene) {
      return { play: false, reason: 'save-data', requestedScene: null, forceIntro: false };
    }

    if (getSessionSeen() && !forceIntro && !requestedScene) {
      return { play: false, reason: 'session-seen', requestedScene: null, forceIntro: false };
    }

    return {
      play: true,
      reason: null,
      requestedScene: requestedScene,
      forceIntro: forceIntro
    };
  }

  function lockScroll() {
    if (!docEl) return;
    if (!savedScrollStyles) {
      savedScrollStyles = {
        docOverflow: docEl.style.overflow,
        docOverscroll: docEl.style.overscrollBehavior,
        bodyOverflow: doc.body ? doc.body.style.overflow : ''
      };
    }
    docEl.classList.add('spexlens-aurora-lock');
    docEl.style.overflow = 'hidden';
    docEl.style.overscrollBehavior = 'none';
    if (doc.body) doc.body.style.overflow = 'hidden';
    try {
      global.scrollTo(0, 0);
    } catch (e) {}
  }

  function unlockScroll() {
    if (!docEl) return;
    docEl.classList.remove('spexlens-aurora-lock');
    if (savedScrollStyles) {
      docEl.style.overflow = savedScrollStyles.docOverflow || '';
      docEl.style.overscrollBehavior = savedScrollStyles.docOverscroll || '';
      if (doc.body) doc.body.style.overflow = savedScrollStyles.bodyOverflow || '';
      savedScrollStyles = null;
    } else {
      docEl.style.overflow = '';
      docEl.style.overscrollBehavior = '';
      if (doc.body) doc.body.style.overflow = '';
    }
  }

  function setStorefrontInert(active) {
    if (!doc || !doc.body) return;
    if (active) {
      if (inertRecords.length) return;
      var rootEl = refs.root || doc.getElementById('spexlens-aurora-root');
      var children = doc.body.children;
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (!child || child === rootEl) continue;
        var tag = child.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK') continue;
        if (child.hasAttribute('data-aurora-live')) continue;
        inertRecords.push({
          el: child,
          hadInert: child.hasAttribute('inert'),
          prevAriaHidden: child.getAttribute('aria-hidden')
        });
        try { child.inert = true; } catch (e) {}
        child.setAttribute('inert', '');
        child.setAttribute('aria-hidden', 'true');
      }
    } else {
      for (var j = 0; j < inertRecords.length; j++) {
        var rec = inertRecords[j];
        if (!rec || !rec.el) continue;
        if (!rec.hadInert) {
          try { rec.el.inert = false; } catch (e) {}
          rec.el.removeAttribute('inert');
        }
        if (rec.prevAriaHidden === null) rec.el.removeAttribute('aria-hidden');
        else rec.el.setAttribute('aria-hidden', rec.prevAriaHidden);
      }
      inertRecords = [];

      // Also guard in case aurora-ui marked <header>/<main>/<footer> independently.
      var landmarks = doc.querySelectorAll('header, main, footer, section');
      for (var k = 0; k < landmarks.length; k++) {
        var lm = landmarks[k];
        if (refs.root && refs.root.contains(lm)) continue;
        if (lm.hasAttribute('inert')) {
          try { lm.inert = false; } catch (e) {}
          lm.removeAttribute('inert');
        }
        if (lm.getAttribute('aria-hidden') === 'true') {
          lm.removeAttribute('aria-hidden');
        }
      }
    }
  }

  function transferFocusToStorefront() {
    if (!doc) return;
    var active = doc.activeElement;
    var rootEl = refs.root || doc.getElementById('spexlens-aurora-root');
    // Transfer focus when focus was inside the overlay or fell to body/documentElement.
    var focusInsideOverlay = !!(rootEl && active && rootEl.contains(active));
    var focusLost = !active || active === doc.body || active === docEl;
    if (!focusInsideOverlay && !focusLost) return;

    var target = doc.querySelector('main') || doc.querySelector('header');
    if (!target) return;

    var hadTabIndex = target.hasAttribute('tabindex');
    if (!hadTabIndex) {
      target.setAttribute('tabindex', '-1');
      target.addEventListener('blur', function onBlur() {
        target.removeEventListener('blur', onBlur);
        if (target.getAttribute('tabindex') === '-1') {
          target.removeAttribute('tabindex');
        }
      });
    }
    try {
      target.focus({ preventScroll: true });
    } catch (e) {
      try { target.focus(); } catch (e2) {}
    }
  }

  function configureVideoEl(video, isLoop) {
    if (!video) return;
    video.muted = true;
    video.defaultMuted = true;
    video.volume = 0;
    video.playsInline = true;
    video.disableRemotePlayback = true;
    video.controls = false;
    video.preload = 'auto';
    video.loop = !!isLoop;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('disableRemotePlayback', '');
    video.setAttribute('preload', 'auto');
    if (isLoop) video.setAttribute('loop', '');
    else video.removeAttribute('loop');
  }

  function clearVideoListenerRecords(video) {
    var rec = videoCleanups.get(video);
    if (!rec) return;
    if (rec.rvfcId != null && typeof video.cancelVideoFrameCallback === 'function') {
      try { video.cancelVideoFrameCallback(rec.rvfcId); } catch (e) {}
    }
    for (var i = 0; i < rec.listeners.length; i++) {
      var item = rec.listeners[i];
      try { video.removeEventListener(item[0], item[1], item[2]); } catch (e) {}
    }
    videoCleanups.delete(video);
  }

  function trackVideoListener(video, type, fn, opts) {
    if (!video) return;
    var rec = videoCleanups.get(video);
    if (!rec) {
      rec = { listeners: [], rvfcId: null };
      videoCleanups.set(video, rec);
    }
    video.addEventListener(type, fn, opts);
    rec.listeners.push([type, fn, opts]);
  }

  function releaseVideoEl(video) {
    if (!video) return;
    clearVideoListenerRecords(video);
    try { video.pause(); } catch (e) {}
    try {
      if (video.hasAttribute('src') || video.src) {
        video.removeAttribute('src');
        video.load();
      }
    } catch (e) {}
  }

  function safePlay(video) {
    if (!video) return Promise.reject(new Error('No video element'));
    video.muted = true;
    video.volume = 0;
    try {
      var p = video.play();
      if (p && typeof p.then === 'function') return p;
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  /**
   * Wait until `video` begins playing AND has a decoded frame ready
   * (readyState >= 3 + requestVideoFrameCallback / playing / timeupdate).
   * Arms an 8s stall watchdog and immediately propagates media errors.
   */
  function startAndAwaitDecodedFrame(video, opts) {
    var settled = false;
    var rvfcId = null;
    var pollId = null;
    var wd = createWatchdog(STALL_TIMEOUT_MS, function () {
      if (settled) return;
      cleanup();
      if (opts && opts.onStall) opts.onStall();
    });

    function cleanup() {
      settled = true;
      wd.stop();
      activeCancels.delete(cancel);
      if (pollId !== null) {
        clearTimer(pollId);
        pollId = null;
      }
      if (rvfcId !== null && typeof video.cancelVideoFrameCallback === 'function') {
        try { video.cancelVideoFrameCallback(rvfcId); } catch (e) {}
        rvfcId = null;
      }
      video.removeEventListener('error', onError);
      video.removeEventListener('playing', checkReady);
      video.removeEventListener('canplay', checkReady);
      video.removeEventListener('canplaythrough', checkReady);
      video.removeEventListener('timeupdate', checkReady);
      video.removeEventListener('progress', onProgress);
      video.removeEventListener('stalled', onStalled);
      video.removeEventListener('waiting', onWaiting);
    }

    function cancel() {
      if (settled) return;
      cleanup();
    }

    function complete() {
      if (settled) return;
      cleanup();
      if (opts && opts.onReady) opts.onReady();
    }

    function onError() {
      if (settled) return;
      cleanup();
      if (opts && opts.onError) opts.onError();
    }

    function onProgress() {
      if (!settled) wd.reset();
    }

    function onStalled() {
      if (!settled) wd.arm();
    }

    function onWaiting() {
      if (!settled) wd.arm();
    }

    function checkReady() {
      if (settled) return;
      if (video.error) {
        onError();
        return;
      }
      if (video.readyState >= 3 && !video.paused) {
        if (typeof video.requestVideoFrameCallback === 'function' && !(doc && doc.hidden)) {
          if (rvfcId === null) {
            rvfcId = video.requestVideoFrameCallback(function () {
              rvfcId = null;
              complete();
            });
            // Safety poll in case rVFC is throttled (e.g. offscreen / headless frame pacing).
            pollId = addTimer(function () {
              pollId = null;
              if (!settled && video.readyState >= 3 && !video.paused) complete();
            }, 140);
          }
        } else {
          complete();
        }
      }
    }

    activeCancels.add(cancel);
    video.addEventListener('error', onError);
    video.addEventListener('playing', checkReady);
    video.addEventListener('canplay', checkReady);
    video.addEventListener('canplaythrough', checkReady);
    video.addEventListener('timeupdate', checkReady);
    video.addEventListener('progress', onProgress);
    video.addEventListener('stalled', onStalled);
    video.addEventListener('waiting', onWaiting);

    if (video.error) {
      onError();
      return cancel;
    }

    safePlay(video).then(function () {
      if (!settled) checkReady();
    }, function (err) {
      if (settled) return;
      // Ignore AbortError from deliberate skip/src clear; handle real playback failure.
      if (err && err.name === 'AbortError') return;
      cleanup();
      if (opts && opts.onError) opts.onError(err);
    });

    // If frame is already buffered and playing synchronously, check immediately.
    checkReady();
    return cancel;
  }

  function dispatchOpeningFinished(reason) {
    if (openingFinishedDispatched) return;
    openingFinishedDispatched = true;
    try {
      if (typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('eyekart:opening-finished', {
          detail: { reason: reason || currentState.state }
        }));
      } else if (doc && doc.createEvent) {
        var evt = doc.createEvent('CustomEvent');
        evt.initCustomEvent('eyekart:opening-finished', false, false, { reason: reason || currentState.state });
        global.dispatchEvent(evt);
      }
    } catch (e) {}
  }

  function teardown(terminalState, reason) {
    if (handoverDone && currentState.isTerminal) return;
    handoverDone = true;

    clearAllTimersAndCancels();

    releaseVideoEl(refs.daylightVideo);
    releaseVideoEl(refs.transitionVideo);
    releaseVideoEl(refs.auroraVideo);

    unlockScroll();
    setStorefrontInert(false);

    setState({
      state: terminalState,
      scene: 0,
      activeLayer: 'none',
      handoverComplete: true,
      isTerminal: true,
      reason: reason || currentState.reason || null,
      eyewearInteractive: false
    });

    transferFocusToStorefront();
    dispatchOpeningFinished(reason || terminalState);
  }

  function enterFallback(reason, posterSrc) {
    if (currentState.isTerminal || currentState.state === STATES.FALLBACK) return;
    clearAllTimersAndCancels();
    releaseVideoEl(refs.daylightVideo);
    releaseVideoEl(refs.transitionVideo);
    releaseVideoEl(refs.auroraVideo);

    markSessionSeen();

    setState({
      state: STATES.FALLBACK,
      activeLayer: posterSrc === ASSETS.posters.aurora ? 'poster-aurora' : 'poster-daylight',
      posterSrc: posterSrc || ASSETS.posters.daylight,
      eyewearInteractive: true,
      reason: reason || 'media-error'
    });

    // Never trap the user: auto-handover cleanly after a brief poster beat.
    addTimer(function () {
      if (!currentState.isTerminal && currentState.state === STATES.FALLBACK) {
        teardown(STATES.FALLBACK, reason || 'media-error');
      }
    }, FALLBACK_AUTO_HANDOVER_MS);
  }

  function startAuroraPreload() {
    if (auroraPreloadStarted || auroraFailed || !refs.auroraVideo) return;
    auroraPreloadStarted = true;
    var v = refs.auroraVideo;
    configureVideoEl(v, true);

    var onCanPlay = function () {
      if (currentState.isTerminal) return;
      if (!currentState.auroraReady) {
        setState({ auroraReady: true });
      }
    };
    var onErr = function () {
      auroraFailed = true;
    };

    trackVideoListener(v, 'canplay', onCanPlay);
    trackVideoListener(v, 'canplaythrough', onCanPlay);
    trackVideoListener(v, 'error', onErr);

    v.src = ASSETS.videos.aurora;
    v.load();
  }

  function enterAurora() {
    if (currentState.isTerminal || auroraHandoffStarted) return;
    auroraHandoffStarted = true;

    var auroraVideo = refs.auroraVideo;
    if (!auroraVideo || auroraFailed) {
      // Poster fallback inside Scene 04 keeps Explore Spexlens CTA interactive.
      releaseVideoEl(refs.transitionVideo);
      setState({
        state: STATES.AURORA,
        scene: 4,
        activeLayer: 'poster-aurora',
        posterSrc: ASSETS.posters.aurora,
        eyewearInteractive: false
      });
      return;
    }

    if (!auroraPreloadStarted) {
      startAuroraPreload();
    }

    startAndAwaitDecodedFrame(auroraVideo, {
      onReady: function () {
        if (currentState.isTerminal) return;
        setState({
          state: STATES.AURORA,
          scene: 4,
          activeLayer: 'aurora',
          posterSrc: ASSETS.posters.aurora,
          auroraReady: true,
          eyewearInteractive: false
        });
        addTimer(function () {
          releaseVideoEl(refs.transitionVideo);
        }, RELEASE_AFTER_SWAP_MS);
      },
      onError: function () {
        auroraFailed = true;
        if (currentState.isTerminal) return;
        releaseVideoEl(refs.transitionVideo);
        setState({
          state: STATES.AURORA,
          scene: 4,
          activeLayer: 'poster-aurora',
          posterSrc: ASSETS.posters.aurora,
          eyewearInteractive: false
        });
      },
      onStall: function () {
        auroraFailed = true;
        if (currentState.isTerminal) return;
        releaseVideoEl(refs.transitionVideo);
        setState({
          state: STATES.AURORA,
          scene: 4,
          activeLayer: 'poster-aurora',
          posterSrc: ASSETS.posters.aurora,
          eyewearInteractive: false
        });
      }
    });
  }

  function beginTransitionPlayback() {
    var tVideo = refs.transitionVideo;
    if (!tVideo || transitionFailed) {
      enterAurora();
      return;
    }

    configureVideoEl(tVideo, false);
    if (!tVideo.getAttribute('src')) {
      tVideo.src = ASSETS.videos.transition;
      tVideo.load();
    } else if (tVideo.readyState >= 1 && Math.abs(tVideo.currentTime) > 0.02) {
      try { tVideo.currentTime = 0; } catch (e) {}
    }

    startAndAwaitDecodedFrame(tVideo, {
      onReady: function () {
        if (currentState.isTerminal) return;
        setState({
          state: STATES.TRANSITION,
          scene: 3,
          activeLayer: 'transition',
          transitionReady: true,
          eyewearInteractive: false
        });

        // Release daylight video once transition has visibly taken over.
        addTimer(function () {
          releaseVideoEl(refs.daylightVideo);
        }, RELEASE_AFTER_SWAP_MS);

        // Preload 03-aurora-loop.mp4 immediately during Transition.
        startAuroraPreload();

        var handoffWd = createWatchdog(12000, function () {
          if (!currentState.isTerminal && currentState.state === STATES.TRANSITION) {
            enterAurora();
          }
        });

        trackVideoListener(tVideo, 'timeupdate', function () {
          if (currentState.isTerminal || currentState.state !== STATES.TRANSITION) return;
          handoffWd.reset();
          if (tVideo.duration && isFinite(tVideo.duration)) {
            var remaining = tVideo.duration - tVideo.currentTime;
            if (remaining <= 0.08 && !auroraHandoffStarted) {
              handoffWd.stop();
              enterAurora();
            }
          }
        });

        trackVideoListener(tVideo, 'ended', function () {
          handoffWd.stop();
          if (!currentState.isTerminal && currentState.state === STATES.TRANSITION) {
            enterAurora();
          }
        });

        trackVideoListener(tVideo, 'error', function () {
          handoffWd.stop();
          transitionFailed = true;
          if (!currentState.isTerminal && currentState.state === STATES.TRANSITION) {
            enterAurora();
          }
        });
      },
      onError: function () {
        transitionFailed = true;
        if (!currentState.isTerminal) enterAurora();
      },
      onStall: function () {
        transitionFailed = true;
        if (!currentState.isTerminal) enterAurora();
      }
    });
  }

  function idlePreloadTransition() {
    if (transitionFailed || !refs.transitionVideo) return;
    var cancelIdle = scheduleIdle(function () {
      if (currentState.isTerminal || currentState.state !== STATES.DAYLIGHT) return;
      var tVideo = refs.transitionVideo;
      if (!tVideo || tVideo.getAttribute('src')) return;
      configureVideoEl(tVideo, false);
      trackVideoListener(tVideo, 'canplay', function () {
        if (!currentState.isTerminal && !currentState.transitionReady) {
          setState({ transitionReady: true });
        }
      });
      trackVideoListener(tVideo, 'error', function () {
        transitionFailed = true;
      });
      tVideo.src = ASSETS.videos.transition;
      tVideo.load();
    }, 250);
    activeCancels.add(cancelIdle);
  }

  function startArrivalAndDaylight(holdAtArrival) {
    if (currentState.isTerminal) return;
    setState({
      state: STATES.ARRIVAL,
      scene: 1,
      activeLayer: 'poster-daylight',
      posterSrc: ASSETS.posters.daylight,
      eyewearInteractive: true
    });

    if (holdAtArrival) {
      // ?scene=1 inspection mode: keep Arrival poster stable until user triggers.
      return;
    }

    var dVideo = refs.daylightVideo;
    if (!dVideo) {
      enterFallback('missing-video-element', ASSETS.posters.daylight);
      return;
    }

    configureVideoEl(dVideo, true);
    dVideo.src = ASSETS.videos.daylight;
    dVideo.load();

    startAndAwaitDecodedFrame(dVideo, {
      onReady: function () {
        if (currentState.isTerminal || currentState.state !== STATES.ARRIVAL) return;
        setState({
          state: STATES.DAYLIGHT,
          scene: 2,
          activeLayer: 'daylight',
          daylightDecoded: true,
          eyewearInteractive: true
        });
        idlePreloadTransition();
      },
      onError: function () {
        enterFallback('media-error', ASSETS.posters.daylight);
      },
      onStall: function () {
        enterFallback('stall-timeout', ASSETS.posters.daylight);
      }
    });
  }

  function jumpToScene(sceneNum) {
    if (sceneNum === 1) {
      startArrivalAndDaylight(true);
      return;
    }
    if (sceneNum === 2) {
      startArrivalAndDaylight(false);
      return;
    }
    if (sceneNum === 3) {
      transitionLock = true;
      setState({
        state: STATES.TRANSITION_PREP,
        scene: 3,
        activeLayer: 'poster-daylight',
        posterSrc: ASSETS.posters.daylight,
        eyewearInteractive: false
      });
      beginTransitionPlayback();
      return;
    }
    if (sceneNum === 4) {
      transitionLock = true;
      setState({
        state: STATES.AURORA,
        scene: 4,
        activeLayer: 'poster-aurora',
        posterSrc: ASSETS.posters.aurora,
        eyewearInteractive: false
      });
      auroraHandoffStarted = false;
      enterAurora();
      return;
    }
    if (sceneNum === 5) {
      transitionLock = true;
      setState({
        state: STATES.AURORA,
        scene: 4,
        activeLayer: 'poster-aurora',
        posterSrc: ASSETS.posters.aurora,
        eyewearInteractive: false
      });
      onExploreStorefront();
    }
  }

  function bindVisibilityRecovery() {
    if (visibilityBound || !doc) return;
    visibilityBound = true;
    doc.addEventListener('visibilitychange', function () {
      if (currentState.isTerminal) return;
      if (doc.hidden) {
        activeWatchdogs.forEach(function (wd) { wd.onHidden(); });
        return;
      }

      activeWatchdogs.forEach(function (wd) { wd.onVisible(); });

      if (currentState.state === STATES.DAYLIGHT && refs.daylightVideo && refs.daylightVideo.paused) {
        safePlay(refs.daylightVideo).catch(function () {});
      } else if (currentState.state === STATES.TRANSITION && refs.transitionVideo) {
        if (refs.transitionVideo.ended) {
          enterAurora();
        } else if (refs.transitionVideo.paused) {
          safePlay(refs.transitionVideo).catch(function () { enterAurora(); });
        }
      } else if (currentState.state === STATES.AURORA && refs.auroraVideo && refs.auroraVideo.paused) {
        safePlay(refs.auroraVideo).catch(function () {});
      } else if (currentState.state === STATES.HANDOVER && !currentState.handoverComplete) {
        completeHandover();
      }
    });
  }

  function onTriggerEyewear() {
    if (currentState.isTerminal) return false;
    if (currentState.state === STATES.FALLBACK) {
      teardown(STATES.FALLBACK, currentState.reason || 'user-continue');
      return true;
    }
    if (transitionLock || (currentState.state !== STATES.ARRIVAL && currentState.state !== STATES.DAYLIGHT)) {
      return false;
    }
    transitionLock = true;

    // Cancel any Arrival frame waiter or idle transition preload before starting transition.
    clearAllTimersAndCancels();

    setState({
      state: STATES.TRANSITION_PREP,
      scene: 3,
      eyewearInteractive: false
    });
    beginTransitionPlayback();
    return true;
  }

  function completeHandover() {
    if (currentState.isTerminal) return;
    if (currentState.state !== STATES.HANDOVER) return;
    teardown(STATES.HANDOVER, 'completed');
  }

  function onExploreStorefront() {
    if (currentState.isTerminal) return false;
    if (currentState.state === STATES.FALLBACK) {
      teardown(STATES.FALLBACK, currentState.reason || 'user-continue');
      return true;
    }
    if (currentState.state === STATES.HANDOVER) return false;
    if (currentState.state !== STATES.AURORA && !(gateResult && gateResult.requestedScene === 5)) {
      return false;
    }

    clearAllTimersAndCancels();
    markSessionSeen();

    try { global.scrollTo(0, 0); } catch (e) {}

    // Hold last frame while UI dissolves smoothly, then strip media & release landmarks.
    if (refs.auroraVideo) {
      try { refs.auroraVideo.pause(); } catch (e) {}
    }

    setState({
      state: STATES.HANDOVER,
      scene: 5,
      eyewearInteractive: false
    });

    addTimer(function () {
      completeHandover();
    }, HANDOVER_DISSOLVE_MS);
    return true;
  }

  function onSkip(reason) {
    if (currentState.isTerminal) return false;
    if (gateResult && !gateResult.requestedScene) {
      markSessionSeen();
    } else if (!gateResult || !gateResult.requestedScene) {
      markSessionSeen();
    }
    teardown(STATES.SKIPPED, reason || 'user-skip');
    return true;
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.push(listener);
    try {
      listener(cloneSnapshot());
    } catch (e) {}
    return function unsubscribe() {
      var idx = listeners.indexOf(listener);
      if (idx !== -1) listeners.splice(idx, 1);
    };
  }

  /**
   * Project a video-normalized bounding box { x, y, w, h } onto container
   * coordinates under `object-fit: cover` and `object-position: (posX, posY)` in [0..1].
   */
  function projectEyewearRect(containerWidth, containerHeight, objectPosX, objectPosY, bbox) {
    var cw = Number(containerWidth) || 0;
    var ch = Number(containerHeight) || 0;
    if (cw <= 0 || ch <= 0) {
      return { left: 0, top: 0, width: 0, height: 0, centerX: 0, centerY: 0 };
    }
    var box = bbox || ASSETS.eyewear.envelopeBbox;
    var px = typeof objectPosX === 'number' ? objectPosX : (cw < ch ? ASSETS.eyewear.focalMobile.x : ASSETS.eyewear.focalDesktop.x);
    var py = typeof objectPosY === 'number' ? objectPosY : (cw < ch ? ASSETS.eyewear.focalMobile.y : ASSETS.eyewear.focalDesktop.y);

    var scale = Math.max(cw / ASSETS.width, ch / ASSETS.height);
    var wr = ASSETS.width * scale;
    var hr = ASSETS.height * scale;
    var offsetX = (cw - wr) * px;
    var offsetY = (ch - hr) * py;

    var rawLeft = offsetX + box.x * wr;
    var rawTop = offsetY + box.y * hr;
    var rawRight = rawLeft + box.w * wr;
    var rawBottom = rawTop + box.h * hr;

    var left = Math.max(0, Math.min(cw, rawLeft));
    var top = Math.max(0, Math.min(ch, rawTop));
    var right = Math.max(left, Math.min(cw, rawRight));
    var bottom = Math.max(top, Math.min(ch, rawBottom));

    return {
      left: left,
      top: top,
      width: right - left,
      height: bottom - top,
      centerX: (left + right) / 2,
      centerY: (top + bottom) / 2
    };
  }

  function resolveDomRefs(options) {
    var opts = options || {};
    var root = opts.root || (doc && doc.getElementById('spexlens-aurora-root')) || null;
    refs.root = root;
    var videos = opts.videos || {};
    refs.daylightVideo = opts.daylightVideo || videos.daylight || (root && root.querySelector('[data-aurora-video="daylight"]')) || null;
    refs.transitionVideo = opts.transitionVideo || videos.transition || (root && root.querySelector('[data-aurora-video="transition"]')) || null;
    refs.auroraVideo = opts.auroraVideo || videos.aurora || (root && root.querySelector('[data-aurora-video="aurora"]')) || null;
  }

  function startExperience() {
    if (currentState.isTerminal) return;
    if (!refs.root) resolveDomRefs();
    if (!refs.root) {
      // Never trap the user on a page without an Aurora container.
      teardown(STATES.FALLBACK, 'missing-root');
      return;
    }

    if (!gateResult.requestedScene) {
      markSessionSeen();
    }

    lockScroll();
    setStorefrontInert(true);
    bindVisibilityRecovery();

    if (gateResult.requestedScene) {
      jumpToScene(gateResult.requestedScene);
    } else {
      startArrivalAndDaylight(false);
    }
  }

  function mount(options) {
    resolveDomRefs(options);
    if (!initialized) {
      init();
    }
    if (currentState.isTerminal) {
      notify();
      return cloneSnapshot();
    }
    if (!mounted) {
      mounted = true;
      startExperience();
    } else {
      notify();
    }
    return cloneSnapshot();
  }

  function init() {
    if (initialized) return;
    initialized = true;
    gateResult = evaluateGate();

    if (!gateResult.play) {
      teardown(STATES.SKIPPED, gateResult.reason);
      return;
    }

    setState({
      state: STATES.ARRIVAL,
      scene: gateResult.requestedScene || 1,
      activeLayer: 'poster-daylight',
      posterSrc: gateResult.requestedScene === 4 || gateResult.requestedScene === 5
        ? ASSETS.posters.aurora
        : ASSETS.posters.daylight,
      eyewearInteractive: !gateResult.requestedScene || gateResult.requestedScene <= 2
    });

    if (doc && doc.readyState !== 'loading') {
      resolveDomRefs();
      if (refs.root && refs.daylightVideo && !mounted) {
        mounted = true;
        startExperience();
      }
    } else if (doc && doc.addEventListener) {
      doc.addEventListener('DOMContentLoaded', function onDomReady() {
        doc.removeEventListener('DOMContentLoaded', onDomReady);
        if (currentState.isTerminal || mounted) return;
        resolveDomRefs();
        if (refs.root && refs.daylightVideo) {
          mounted = true;
          startExperience();
        } else {
          // Give aurora-ui.js a microtask/tick to call mount(); never trap the page if UI script failed.
          addTimer(function () {
            if (currentState.isTerminal || mounted) return;
            resolveDomRefs();
            if (refs.root && refs.daylightVideo) {
              mounted = true;
              startExperience();
            } else {
              teardown(STATES.FALLBACK, refs.root ? 'missing-video-element' : 'missing-root');
            }
          }, 150);
        }
      });
    }
  }

  init();

  global.SpexlensAurora = Object.freeze({
    STATES: STATES,
    ASSETS: ASSETS,
    mount: mount,
    getState: cloneSnapshot,
    subscribe: subscribe,
    onTriggerEyewear: onTriggerEyewear,
    onExploreStorefront: onExploreStorefront,
    onSkip: onSkip,
    completeHandover: completeHandover,
    projectEyewearRect: projectEyewearRect
  });
})(typeof window !== 'undefined' ? window : this);
