// GO 02 — Spexlens Immersive Cinematic Opening Experience behavioral & integration tests.
// Runs directly under `node --test` (executed by CI on every PR without external deps).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..', '..');

function loadModule(relPath, sandbox) {
  const code = fs.readFileSync(path.join(root, relPath), 'utf8');
  vm.runInContext(code, sandbox, { filename: relPath });
}

function createBrowserStub(opts = {}) {
  const storage = new Map(Object.entries(opts.session || {}));
  const rootAttrs = { hidden: true };
  const rootClasses = new Set();
  const docClasses = new Set(opts.dark === false ? [] : ['dark']);
  const docEvents = [];
  const docListeners = new Map();
  const winListeners = new Map();
  let rafSeq = 1;
  const rafQueue = new Map();
  let timerSeq = 1;
  const timers = new Map();

  const rootEl = {
    hidden: true,
    clientWidth: opts.width || 1440,
    clientHeight: opts.height || 900,
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      add: (c) => rootClasses.add(c),
      remove: (...cs) => cs.forEach((c) => rootClasses.delete(c)),
      contains: (c) => rootClasses.has(c)
    },
    setAttribute: (k, v) => { rootAttrs[k] = String(v); },
    getAttribute: (k) => rootAttrs[k],
    querySelector: (sel) => (sel.includes('canvas') ? { tagName: 'CANVAS' } : null)
  };

  const docEl = {
    dataset: {},
    classList: {
      add: (c) => docClasses.add(c),
      remove: (...cs) => cs.forEach((c) => docClasses.delete(c)),
      contains: (c) => docClasses.has(c)
    }
  };

  const sandbox = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Promise,
    Error,
    URLSearchParams,
    CustomEvent: function CustomEvent(name, init) {
      this.type = name;
      this.detail = init && init.detail;
    },
    innerWidth: opts.width || 1440,
    innerHeight: opts.height || 900,
    devicePixelRatio: 1,
    location: {
      pathname: opts.pathname || '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html',
      search: opts.search || '',
      hash: opts.hash || ''
    },
    sessionStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    matchMedia: (q) => ({
      matches: q.includes('prefers-reduced-motion') ? Boolean(opts.reducedMotion) : false
    }),
    performance: { now: () => opts.nowMs || 1000 },
    setTimeout: (fn) => {
      const id = timerSeq++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
    requestAnimationFrame: (fn) => {
      const id = rafSeq++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (evt) => {
      docEvents.push(evt);
      for (const fn of winListeners.get(evt.type) || []) fn(evt);
      return true;
    },
    document: {
      hidden: false,
      documentElement: docEl,
      getElementById: (id) => (id === 'spexlens-opening-root' ? rootEl : null),
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => {
        docListeners.get(type)?.delete(fn);
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.global = sandbox;
  vm.createContext(sandbox);

  loadModule('assets/js/spexlens-opening/opening-shaders.js', sandbox);
  loadModule('assets/js/spexlens-opening/opening-timeline.js', sandbox);
  loadModule('assets/js/spexlens-opening/opening-controller.js', sandbox);

  return { sandbox, storage, docEl, rootEl, docClasses, docEvents, timers, rafQueue, winListeners };
}

test('GO 02 shaders export WebGL1-safe GLSL ES 1.00 strings and brushed titanium helper', () => {
  const { sandbox } = createBrowserStub();
  const Shaders = sandbox.SpexlensOpening.Shaders;
  for (const key of ['PORTRAIT_VERT', 'PORTRAIT_FRAG', 'BLUR_VERT', 'BLUR_FRAG', 'BACKDROP_VERT', 'BACKDROP_FRAG', 'LENS_VERT', 'LENS_FRAG']) {
    assert.equal(typeof Shaders[key], 'string', `${key} must be a shader string`);
    assert(!Shaders[key].includes('#version 300'), `${key} must remain WebGL1/GLSL ES 1.00 compatible`);
  }
  assert.equal(typeof Shaders.createBrushedTitaniumMaps, 'function');
});

test('GO 02 timeline maintains deterministic 5-scene progression, temple articulation, and mobile framing', () => {
  const { sandbox } = createBrowserStub();
  const Timeline = sandbox.SpexlensOpening.Timeline;
  assert.equal(Timeline.TOTAL_DURATION, 6.0);
  assert.equal(Timeline.SCENES.length, 5);

  const s1 = Timeline.sample(0.4, {}, false);
  const s2 = Timeline.sample(2.0, {}, false);
  const s3 = Timeline.sample(3.5, {}, false);
  const s4 = Timeline.sample(4.85, {}, false);
  const s5 = Timeline.sample(5.6, {}, false);

  assert.equal(s1.sceneIndex, 1);
  assert.equal(s2.sceneIndex, 2);
  assert.equal(s3.sceneIndex, 3);
  assert.equal(s4.sceneIndex, 4);
  assert.equal(s5.sceneIndex, 5);

  // Temples fold at ~82 deg in Scene 1 and lock open to 0 deg by Scene 3
  assert(s1.templeAngle > 1.3, 'Scene 1 starts with folded temples');
  assert(s2.templeAngle < s1.templeAngle && s2.templeAngle > 0, 'Scene 2 unfolds temples');
  assert.equal(s3.templeAngle, 0, 'Scene 3 temples are unfolded and locked');

  // Clarity stays strictly inside lenses in Scene 1..3 then blooms outward in Scene 4..5
  assert.equal(s1.ambientClarity, 0);
  assert.equal(s3.ambientClarity, 0);
  assert(s4.ambientClarity > 0.5 && s5.ambientClarity === 1.0);
  assert.equal(s4.diopterText, '0.00 D');

  // Camera passes forward past lenses in Scene 5 so rims clear viewport
  assert(s5.camPos[2] < 0.4, 'Scene 5 camera glides forward past rims');

  // Mobile Scene 3 pulls camera back farther + wider FOV than desktop
  const s3Mob = Timeline.sample(3.5, {}, true);
  assert(s3Mob.fov > s3.fov && s3Mob.camPos[2] > s3.camPos[2]);
});

test('GO 02 controller bypasses cleanly for reduced motion, returning visit, and deep links', () => {
  for (const scenario of [
    { name: 'reduced-motion', opts: { reducedMotion: true, search: '?intro=1' } },
    { name: 'returning-session', opts: { session: { spexlens_go02_seen: '1' } } },
    { name: 'noIntro-param', opts: { search: '?noIntro=1' } },
    { name: 'deep-link-cat', opts: { search: '?cat=eyeglasses' } },
    { name: 'deep-link-hash', opts: { hash: '#atelier-shelf' } }
  ]) {
    const env = createBrowserStub(scenario.opts);
    const snap = env.sandbox.SpexlensOpening.Controller.boot();
    assert.equal(snap.phase, 'SKIPPED', `${scenario.name} should skip cleanly`);
    assert.equal(env.docEl.dataset.ekFilm, 'done', `${scenario.name} unlocks EyeKartThree`);
    assert.equal(env.docClasses.has('spexlens-opening-active'), false);
    assert(env.docEvents.some((e) => e.type === 'eyekart:opening-finished'), `${scenario.name} emits opening-finished`);
  }
});

test('GO 02 controller state machine handles init -> interactive scrub -> skip -> disposal', async () => {
  const env = createBrowserStub({ search: '?intro=1' });
  let uiDestroyed = false;
  let sceneDisposed = false;
  let handoverCalls = 0;
  let lastRender = null;
  let capturedHandlers = null;

  env.sandbox.SpexlensOpening.createUI = function (_el, handlers) {
    capturedHandlers = handlers;
    return {
      mount() {},
      showLoading() {},
      update() {},
      showFallback() { return Promise.resolve(); },
      runHandover() { handoverCalls++; return Promise.resolve(); },
      setStatusText() {},
      destroy() { uiDestroyed = true; }
    };
  };

  env.sandbox.SpexlensOpening.createScene = function () {
    return {
      init() { return Promise.resolve({ ok: true, loadMs: 12 }); },
      setTheme() {},
      resize() {},
      renderState(s) { lastRender = s; return { lensL: { x: 0.36, y: 0.5 }, lensR: { x: 0.64, y: 0.5 } }; },
      dispose() { sceneDisposed = true; }
    };
  };

  const controller = env.sandbox.SpexlensOpening.Controller;
  const loadingSnap = controller.boot();
  assert.equal(loadingSnap.phase, 'LOADING');
  assert.equal(env.docEl.dataset.ekFilm, 'loading');

  // Allow scene.init() promise microtask to settle
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(controller.getState().phase, 'PLAYING');
  assert.equal(env.docEl.dataset.ekFilm, 'playing');
  assert.equal(lastRender.sceneIndex, 1);

  // Interactive focus scrub pauses auto-advance into INTERACTING
  capturedHandlers.onScrubStart();
  capturedHandlers.onFocusInput(0.75);
  assert.equal(controller.getState().phase, 'INTERACTING');
  assert.equal(controller.getState().uFocus, 0.75);

  // Jump scene inspection API works without production clutter
  const s4 = controller.jumpToScene(4, true);
  assert.equal(s4.sceneIndex, 4);
  assert.equal(s4.isPaused, true);

  // Skip during paused/interacting triggers smooth handover -> dispose -> finished
  capturedHandlers.onSkip();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(controller.getState().phase, 'SKIPPED');
  assert.equal(handoverCalls, 1);
  assert.equal(sceneDisposed, true);
  assert.equal(uiDestroyed, true);
  assert.equal(env.docEl.dataset.ekFilm, 'done');
  assert.equal(env.storage.get('spexlens_go02_seen'), '1');
});

test('GO 02 controller recovers cleanly into fallback and completes without stalling when WebGL fails', async () => {
  const env = createBrowserStub({ search: '?intro=1' });
  let fallbackShown = false;
  let sceneDisposed = false;

  env.sandbox.SpexlensOpening.createUI = function () {
    return {
      mount() {},
      showLoading() {},
      update() {},
      showFallback() { fallbackShown = true; return Promise.resolve(); },
      runHandover() { return Promise.resolve(); },
      setStatusText() {},
      destroy() {}
    };
  };

  env.sandbox.SpexlensOpening.createScene = function () {
    return {
      init() { return Promise.resolve({ ok: false, reason: 'webgl-unavailable' }); },
      dispose() { sceneDisposed = true; }
    };
  };

  const controller = env.sandbox.SpexlensOpening.Controller;
  controller.boot();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(fallbackShown, true);
  assert.equal(sceneDisposed, true);
  assert.equal(controller.getState().phase, 'COMPLETED');
  assert.equal(env.docEl.dataset.ekFilm, 'done');
  assert(env.docEvents.some((e) => e.type === 'eyekart:opening-finished'));
});

test('homepage code.html and spexlens-opening.css keep GO 02 wiring and storefront integrity intact', () => {
  const homeHtml = fs.readFileSync(path.join(root, 'Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'assets/css/spexlens-opening.css'), 'utf8');

  assert(homeHtml.includes('/assets/css/spexlens-opening.css'));
  assert(homeHtml.includes('id="spexlens-opening-root"'));
  assert(homeHtml.includes('/assets/js/spexlens-opening/opening-shaders.js'));
  assert(homeHtml.includes('/assets/js/spexlens-opening/opening-scene.js'));
  assert(homeHtml.includes('/assets/js/spexlens-opening/opening-timeline.js'));
  assert(homeHtml.includes('/assets/js/spexlens-opening/opening-ui.js'));
  assert(homeHtml.includes('/assets/js/spexlens-opening/opening-controller.js'));
  assert(css.includes('#ek-theme-toggle'), 'suppresses theme FAB while opening active');
  assert(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert(css.includes('env(safe-area-inset-bottom'), 'respects mobile safe-area insets');
});
