/* Spexlens coastal entrance — homepage integration controller (Worker C).
 *
 * Classic script (not a module): it runs synchronously at parse time, in
 * the homepage's script order, right after eyekart-three-shared.js and
 * right before eyekart-opening-film.js. Being classic matters — the
 * Fastify CORS validator 500s module scripts whose Origin is not listed
 * in CORS_ORIGIN, and this controller must run on every homepage load
 * regardless of that setting. The WebGPU module itself is loaded later,
 * with a dynamic import, only when the entrance is actually shown.
 *
 * What it does, in order:
 *  1. Decides whether the entrance shows (first homepage visit per
 *     session; deep links to a product/detail view bypass it; the old
 *     opening film is retired while the entrance is wired — its file is
 *     NOT deleted, its session key is simply pre-set below so it never
 *     mounts; removing this script restores the film on fresh sessions).
 *  2. Defers the storefront's two WebGL owners (eyekart-feature-shelf.js
 *     and eyekart-section-3d.js — both init eagerly on DOMContentLoaded
 *     and create their own WebGL renderers + RAF loops) until the
 *     entrance exits, so the entrance owns the GPU while it runs. Their
 *     static tags were removed from the homepage; this controller injects
 *     them, in the original order, when the entrance is skipped or exits.
 *     Both modules init immediately when injected after DOMContentLoaded
 *     (they check document.readyState), and neither exports a global,
 *     so nothing else can observe the deferral.
 *  3. Mounts the coastal scene + branding, and on entry runs the
 *     cinematic exit (fade + dolly + iris), stops the animation,
 *     releases ALL GPU resources via stop()/dispose(), removes the node,
 *     then starts the storefront 3D.
 *
 * Test hooks (query params): ?coastal=off forces skip; ?coastal=1 forces
 * show (ignores the session gate); ?fallback=1 forces the poster path
 * (simulates no WebGPU); ?reduced-motion=1 emulates the reduced-motion
 * media query. Probe for tests: window.__coastalEntrance.
 */
(function (window, document) {
  'use strict';

  var SESSION_KEY = 'spexlens:coastal-seen';
  var FILM_KEY = 'eyekart-opening-seen'; // the old opening film's session key
  var SHELF_SRC = '/assets/js/eyekart-feature-shelf.js';
  var SECTION3D_SRC = '/assets/js/eyekart-section-3d.js';
  var EXIT_FALLBACK_MS = 800; // must exceed branding.css's 650 ms transition

  var root = document.documentElement;
  var params = new URLSearchParams(window.location.search);
  var shown = false;
  var exited = false;
  var entrance = null; // CoastalEntrance instance, once mounted
  var mount = null;
  var stageEl = null;
  var threeLoaded = false;

  /* --- small helpers (never throw: the homepage must survive us) --- */
  function storeGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function storeSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (e) { /* private mode etc. */ }
  }
  function setState(state) {
    try { root.dataset.coastalEntrance = state; } catch (e) { /* ignore */ }
  }
  function probe() { return window.__coastalEntrance; }

  /* --- storefront 3D: inject the two deferred scripts, original order --- */
  function loadStorefront3D() {
    if (threeLoaded) return;
    threeLoaded = true;
    [SHELF_SRC, SECTION3D_SRC].forEach(function (src) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false; // preserve execution order (shelf, then section-3d)
      s.setAttribute('data-coastal-deferred', '1');
      document.body.appendChild(s);
    });
  }

  /* --- deep-link bypass: any URL that means "take me to a product" --- */
  function isDeepLink() {
    var q = params;
    if (q.has('sku') || q.has('product') || q.has('view') || q.has('path') || q.has('panel')) return true;
    var hash = window.location.hash || '';
    if (/(product|detail|checkout|cart|vto|try-on|sku=|lens|clinic|account)/i.test(hash)) return true;
    // In-site navigation (e.g. back home from the catalog or a product
    // panel) must not replay the intro — same rule the film used.
    try {
      if (document.referrer) {
        var ref = new URL(document.referrer);
        if (ref.origin === window.location.origin &&
            ref.pathname !== '/' && ref.pathname !== '/index.html') return true;
      }
    } catch (e) { /* malformed referrer: ignore */ }
    return false;
  }

  function shouldShow() {
    if (params.get('coastal') === 'off') return { show: false, reason: 'coastal=off' };
    if (params.get('coastal') === '1') return { show: true, reason: 'coastal=1' };
    if (storeGet(SESSION_KEY)) return { show: false, reason: 'session-seen' };
    if (isDeepLink()) return { show: false, reason: 'deep-link' };
    if (window.scrollY > 0) return { show: false, reason: 'scrolled' };
    return { show: true, reason: 'first-visit' };
  }

  /* --- the old opening film: retire it while the entrance is wired ---
   * Its file stays on disk and its script tag stays in the page; pre-setting
   * its session key here (this script runs before the film's tag) makes the
   * film skip on every visit. Removing this integration restores the film
   * on fresh sessions. */
  storeSet(FILM_KEY, '1');

  var decision = shouldShow();

  /* --- probe object (created before any async work, for the tests) --- */
  window.__coastalEntrance = {
    shown: false,
    state: 'idle',
    reason: decision.reason,
    dataSource: null,
    getStats: function () { return entrance ? entrance.getStats() : null; },
    get entrance() { return entrance; },
    exit: function (reason) { exit(reason || 'probe'); },
    loadStorefront3D: loadStorefront3D,
  };

  if (!decision.show) {
    setState('skipped:' + decision.reason);
    probe().state = 'skipped:' + decision.reason;
    loadStorefront3D();
    return;
  }

  mount = document.getElementById('coastal-entrance');
  if (!mount) {
    // Fail safe: no mount node, no entrance — the homepage must still work.
    setState('skipped:no-mount');
    probe().state = 'skipped:no-mount';
    loadStorefront3D();
    return;
  }

  /* --- show: mark seen now (like the film did), so a mid-intro reload
   * does not replay the entrance in the same session. --- */
  storeSet(SESSION_KEY, '1');
  shown = true;
  probe().shown = true;
  setState('showing');
  probe().state = 'showing';
  mount.hidden = false; // the mount ships hidden so a skipped entrance never flashes
  root.classList.add('coastal-open');

  stageEl = mount.querySelector('.coastal-stage');
  var exploreBtn = document.getElementById('coastal-explore');
  var skipBtn = document.getElementById('coastal-skip');
  var noteEl = document.getElementById('coastal-note');
  var badgeEl = document.getElementById('coastal-data-badge');

  function setNote(text) { if (noteEl) noteEl.textContent = text; }

  /* --- test hooks: applied BEFORE the module is imported --- */
  if (params.get('fallback') === '1') {
    try {
      Object.defineProperty(window.navigator, 'gpu', { value: undefined, configurable: true });
    } catch (e) { /* already absent: nothing to hide */ }
  }
  if (params.get('reduced-motion') === '1') {
    try {
      var origMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = function (q) {
        if (String(q).indexOf('prefers-reduced-motion') !== -1) {
          return { matches: true, media: q, addEventListener: function () {}, removeEventListener: function () {} };
        }
        return origMatchMedia(q);
      };
    } catch (e) { /* leave the real media query alone */ }
  }

  /* --- exit: stop rendering, iris out, dispose everything, then start 3D ---
   * The storefront 3D scripts are injected in finish(), AFTER the
   * transition — not here. Injecting them at exit start was measured
   * (2026-12-08, VM probe) to put a ~2.9 s main-thread block (three.js
   * parse + WebGLRenderer creation + hero GLB) right across the 650 ms
   * iris, so the transition never advanced and the finish timeout fired
   * late. Starting 3D after the reveal costs the hero ~0.8 s of GLB
   * load (its static fallback shows in the interim) and keeps the
   * transition smooth on slow devices. */
  function exit(reason) {
    if (exited) return;
    exited = true;
    if (entrance) {
      try { entrance.stop(); } catch (e) { /* already stopped */ }
    }
    mount.classList.add('coastal-exiting');
    setState('exiting:' + reason);
    probe().state = 'exiting:' + reason;

    var done = false;
    function finish() {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey);
      if (entrance) {
        try { entrance.dispose(); } catch (e) { /* already disposed */ }
        entrance = null;
      }
      mount.remove();
      root.classList.remove('coastal-open');
      setState('done:' + reason);
      probe().state = 'done:' + reason;
      probe().shown = false;
      // Now that the transition is over and the node is gone, start the
      // storefront 3D (GLB fetches begin here; the hero shows its static
      // fallback until its model loads).
      loadStorefront3D();
      try {
        window.dispatchEvent(new window.CustomEvent('spexlens:coastal-done', { detail: { reason: reason } }));
      } catch (e) { /* old browsers: skip the event */ }
      // Return focus to the page, like the film did.
      var main = document.querySelector('main');
      if (main) {
        if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
        try { main.focus({ preventScroll: true }); } catch (e) { main.focus(); }
      }
    }
    mount.addEventListener('transitionend', function onEnd(e) {
      if (e.propertyName === 'clip-path' || e.propertyName === 'opacity') finish();
    });
    window.setTimeout(finish, EXIT_FALLBACK_MS);
  }

  if (exploreBtn) exploreBtn.addEventListener('click', function () { exit('explore'); });
  if (skipBtn) skipBtn.addEventListener('click', function () { exit('skip'); });
  function onKey(e) {
    if (e.key === 'Escape' && shown && !exited) exit('esc');
  }
  document.addEventListener('keydown', onKey);

  /* --- load the coastal module; the poster (mount background + the
   * module's own fallback) carries the entrance if this fails. --- */
  function mountEntrance() {
    setNote('Loading the coast…');
    import('/assets/js/coastal-entrance/coastal.js').then(function (mod) {
      if (exited) return; // user already left via Explore/Skip/Esc
      entrance = new mod.CoastalEntrance({
        onState: function (state, info) {
          if (exited) return;
          probe().state = state;
          probe().dataSource = entrance ? entrance.dataSource : null;
          setState(state + (info && info.reason ? ':' + info.reason : ''));
          if (state === 'poster') {
            setNote('Coastal entrance (still image — live view unavailable)');
          } else if (state === 'live') {
            setNote('Live coastal scene');
          }
          if (entrance && entrance.dataSource === 'synthetic' && badgeEl) {
            badgeEl.hidden = false;
          }
        },
      });
      return entrance.mount(stageEl);
    }).then(function () {
      if (!entrance || exited) return;
      probe().dataSource = entrance.dataSource;
      if (entrance.dataSource === 'synthetic' && badgeEl) badgeEl.hidden = false;
    }).catch(function (err) {
      // Module or GPU init failed: the poster + entry controls still work.
      try { console.warn('[coastal] entrance module failed, staying on poster:', err); } catch (e) { /* ignore */ }
      probe().state = 'poster:module-error';
      setState('poster:module-error');
      setNote('Coastal entrance (still image — live view unavailable)');
    });
  }

  mountEntrance();

  // Keyboard users land on the primary action as soon as it exists.
  if (exploreBtn) {
    try { exploreBtn.focus({ preventScroll: true }); } catch (e) { exploreBtn.focus(); }
  }
})(window, document);
