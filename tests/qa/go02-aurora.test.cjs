// GO 02 Spexlens Aurora Opening Experience — Unit, Contract, and Browser E2E Tests.
//
// Non-browser unit & contract tests run everywhere (including CI).
// Live Chromium Playwright tests run when QA_ORIGIN is set (e.g. http://127.0.0.1:3020).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { runInNewContext } = require('node:vm');

const root = path.join(__dirname, '..', '..');
const controllerPath = path.join(root, 'assets/js/spexlens-aurora/aurora-controller.js');
const uiPath = path.join(root, 'assets/js/spexlens-aurora/aurora-ui.js');
const cssPath = path.join(root, 'assets/css/spexlens-aurora.css');
const homePath = path.join(root, 'Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html');
const swPath = path.join(root, 'sw.js');

const controllerSrc = fs.readFileSync(controllerPath, 'utf8');
const homeHtml = fs.readFileSync(homePath, 'utf8');
const swSrc = fs.readFileSync(swPath, 'utf8');

function createControllerRuntime({
  search = '',
  hash = '',
  reducedMotion = false,
  saveData = false,
  sessionSeen = false,
  canPlayMp4 = 'probably',
} = {}) {
  const storage = new Map();
  if (sessionSeen) storage.set('spexlens_aurora_seen', '1');
  const events = [];
  const docElClasses = new Set();
  const docElDataset = {};

  function makeEl(tag, attrs = {}) {
    const el = {
      tagName: tag.toUpperCase(),
      _attrs: new Map(Object.entries(attrs)),
      style: {},
      children: [],
      listeners: new Map(),
      readyState: 4,
      paused: true,
      duration: 8,
      currentTime: 0,
      hasAttribute(k) { return this._attrs.has(k); },
      getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
      setAttribute(k, v) { this._attrs.set(k, String(v)); },
      removeAttribute(k) { this._attrs.delete(k); },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        const i = list.indexOf(fn);
        if (i !== -1) list.splice(i, 1);
      },
      contains(target) { return target === this || this.children.includes(target); },
      querySelector() { return null; },
      focus() { doc.activeElement = this; },
      play() { this.paused = false; return Promise.resolve(); },
      pause() { this.paused = true; },
      load() {},
      canPlayType() { return canPlayMp4; },
    };
    return el;
  }

  const header = makeEl('header');
  const main = makeEl('main');
  const footer = makeEl('footer');
  const auroraRoot = makeEl('div', { id: 'spexlens-aurora-root' });
  const daylightVideo = makeEl('video', { 'data-aurora-video': 'daylight' });
  const transitionVideo = makeEl('video', { 'data-aurora-video': 'transition' });
  const auroraVideo = makeEl('video', { 'data-aurora-video': 'aurora' });

  const doc = {
    readyState: 'complete',
    hidden: false,
    activeElement: auroraRoot,
    documentElement: {
      dataset: docElDataset,
      style: {},
      classList: {
        add(...cls) { cls.forEach(c => docElClasses.add(c)); },
        remove(...cls) { cls.forEach(c => docElClasses.delete(c)); },
        contains(c) { return docElClasses.has(c); },
      },
    },
    body: {
      style: {},
      children: [auroraRoot, header, main, footer],
    },
    getElementById(id) { return id === 'spexlens-aurora-root' ? auroraRoot : null; },
    querySelector(sel) {
      if (sel === 'main') return main;
      if (sel === 'header') return header;
      return null;
    },
    querySelectorAll() { return [header, main, footer]; },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {},
  };

  const timers = [];
  const win = {
    document: doc,
    location: { search, hash },
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init) { this.type = type; this.detail = init?.detail; }
    },
    sessionStorage: {
      getItem(k) { return storage.has(k) ? storage.get(k) : null; },
      setItem(k, v) { storage.set(k, String(v)); },
    },
    navigator: { connection: { saveData } },
    matchMedia: () => ({ matches: reducedMotion }),
    scrollTo() {},
    setTimeout(fn, ms) { const id = timers.length + 1; timers.push({ id, fn, ms }); return id; },
    clearTimeout() {},
    addEventListener() {},
    dispatchEvent(evt) { events.push(evt); },
  };
  win.window = win;

  runInNewContext(controllerSrc, win);
  return {
    api: win.SpexlensAurora,
    doc,
    header,
    main,
    footer,
    auroraRoot,
    daylightVideo,
    transitionVideo,
    auroraVideo,
    storage,
    events,
    docElDataset,
  };
}

test('GO 02 Aurora assets, homepage markup, and service worker precache contracts hold', () => {
  const requiredWeb = [
    '01-daylight-coast.webp',
    '02-eyewear-discovery.webp',
    '03-aurora-coast.webp',
    '01-daylight-loop.mp4',
    '02-optical-transition.mp4',
    '03-aurora-loop.mp4',
  ];
  for (const name of requiredWeb) {
    const webFile = path.join(root, 'assets/aurora/web', name);
    const origFile = path.join(root, 'assets/aurora/originals', name);
    assert(fs.existsSync(webFile) && fs.statSync(webFile).size > 0, `Missing web asset: ${name}`);
    assert(fs.existsSync(origFile) && fs.statSync(origFile).size > 0, `Missing original asset: ${name}`);
  }
  assert(fs.existsSync(controllerPath) && fs.existsSync(uiPath) && fs.existsSync(cssPath));

  assert(homeHtml.includes('id="spexlens-aurora-root"'), 'Homepage contains #spexlens-aurora-root');
  assert(homeHtml.includes('id="spexlens-aurora-status"'), 'Homepage contains aria-live status element');
  assert(homeHtml.includes('/assets/css/spexlens-aurora.css'), 'Homepage links spexlens-aurora.css');
  assert(homeHtml.includes('/assets/js/spexlens-aurora/aurora-controller.js'), 'Homepage loads aurora-controller.js');
  assert(homeHtml.includes('/assets/js/spexlens-aurora/aurora-ui.js'), 'Homepage loads aurora-ui.js');
  assert(
    homeHtml.indexOf('/assets/js/spexlens-aurora/aurora-controller.js') < homeHtml.indexOf('/assets/js/eyekart-three-shared.js'),
    'aurora-controller.js must load before eyekart-three-shared.js so GLBs are deferred on active intro'
  );

  assert(swSrc.includes("'/assets/css/spexlens-aurora.css'"), 'SW precaches spexlens-aurora.css');
  assert(swSrc.includes("'/assets/js/spexlens-aurora/aurora-controller.js'"), 'SW precaches aurora-controller.js');
  assert(swSrc.includes("'/assets/js/spexlens-aurora/aurora-ui.js'"), 'SW precaches aurora-ui.js');
  assert(!/PRECACHE_STATIC[\s\S]*\.mp4/.test(swSrc), 'SW must NOT precache large MP4 videos on install');
});

test('aurora-controller gating policy handles session, deep-links, reduced-motion, saveData, and query overrides', () => {
  const cases = [
    { name: 'fresh visit plays', opts: {}, expectState: 'ARRIVAL', expectReason: null, expectSkip: false },
    { name: 'returning session skips', opts: { sessionSeen: true }, expectState: 'SKIPPED', expectReason: 'session-seen', expectSkip: true },
    { name: 'reduced-motion skips', opts: { reducedMotion: true }, expectState: 'SKIPPED', expectReason: 'reduced-motion', expectSkip: true },
    { name: 'saveData skips', opts: { saveData: true }, expectState: 'SKIPPED', expectReason: 'save-data', expectSkip: true },
    { name: 'cat deep-link skips', opts: { search: '?cat=eyeglasses' }, expectState: 'SKIPPED', expectReason: 'deep-link', expectSkip: true },
    { name: 'sku deep-link skips', opts: { search: '?sku=EK-102' }, expectState: 'SKIPPED', expectReason: 'deep-link', expectSkip: true },
    { name: 'vto deep-link skips', opts: { search: '?vto=1' }, expectState: 'SKIPPED', expectReason: 'deep-link', expectSkip: true },
    { name: 'hash deep-link skips', opts: { hash: '#atelier-shelf' }, expectState: 'SKIPPED', expectReason: 'deep-link', expectSkip: true },
    { name: 'query ?intro=0 skips', opts: { search: '?intro=0' }, expectState: 'SKIPPED', expectReason: 'query-skip', expectSkip: true },
    { name: 'query ?skip-intro=1 skips', opts: { search: '?skip-intro=1' }, expectState: 'SKIPPED', expectReason: 'query-skip', expectSkip: true },
    { name: 'query ?intro=1 overrides sessionSeen', opts: { sessionSeen: true, search: '?intro=1' }, expectState: 'ARRIVAL', expectReason: null, expectSkip: false },
    { name: 'unsupported video skips', opts: { canPlayMp4: '' }, expectState: 'SKIPPED', expectReason: 'unsupported-video', expectSkip: true },
  ];
  for (const tc of cases) {
    const rt = createControllerRuntime(tc.opts);
    const snap = rt.api.getState();
    assert.equal(snap.state, tc.expectState, tc.name);
    assert.equal(snap.reason, tc.expectReason, tc.name);
    assert.equal(snap.isTerminal, tc.expectSkip, tc.name);
    if (tc.expectSkip) {
      assert.equal(rt.docElDataset.ekFilm, undefined, `${tc.name}: ekFilm unset`);
      assert(rt.events.some(e => e.type === 'eyekart:opening-finished'), `${tc.name}: opening-finished fired`);
    }
  }
});

test('aurora-controller projects eyewear bbox inside viewport across desktop and mobile aspect ratios', () => {
  const { api } = createControllerRuntime();
  for (const [w, h] of [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
    const rect = api.projectEyewearRect(w, h);
    assert(rect.width >= 200, `${w}x${h} projected width=${rect.width}`);
    assert(rect.height >= 150, `${w}x${h} projected height=${rect.height}`);
    assert(rect.left >= 0 && rect.left < w, `${w}x${h} left in bounds`);
    assert(rect.top >= 0 && rect.top < h, `${w}x${h} top in bounds`);
  }
});

test('aurora-controller prevents rapid re-triggers and cleans up inert/videos/listeners on skip', () => {
  const rt = createControllerRuntime();
  rt.api.mount({
    root: rt.auroraRoot,
    daylightVideo: rt.daylightVideo,
    transitionVideo: rt.transitionVideo,
    auroraVideo: rt.auroraVideo,
  });
  assert.equal(rt.header.hasAttribute('inert'), true);
  assert.equal(rt.main.hasAttribute('inert'), true);
  assert.equal(rt.api.onTriggerEyewear(), true);
  assert.equal(rt.api.onTriggerEyewear(), false, 'second rapid trigger must be ignored');
  assert.equal(rt.api.onSkip('escape-key'), true);
  const snap = rt.api.getState();
  assert.equal(snap.state, 'SKIPPED');
  assert.equal(snap.isTerminal, true);
  assert.equal(rt.header.hasAttribute('inert'), false);
  assert.equal(rt.main.hasAttribute('inert'), false);
  assert.equal(rt.docElDataset.ekFilm, undefined);
  assert.equal(rt.daylightVideo.paused, true);
  assert.equal(rt.transitionVideo.paused, true);
  assert.equal(rt.auroraVideo.paused, true);
});

const hasBrowserOrigin = !!process.env.QA_ORIGIN;
const HOME_ROUTE = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html';
let browser;

before(async () => {
  if (!hasBrowserOrigin) return;
  const { chromium } = require('playwright');
  require('./csp-wait.cjs');
  browser = await chromium.launch({
    executablePath: process.env.QA_CHROMIUM,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
});

after(() => browser?.close());

test('Chromium E2E: full Aurora journey, bypasses, skips, blocked-media fallback, and 7 viewports', {
  skip: !hasBrowserOrigin,
  timeout: 240000,
}, async () => {
  const base = new URL(process.env.QA_ORIGIN);

  // 1. Full desktop journey: Arrival -> Daylight -> Hotspot -> Transition -> Aurora -> Explore -> Handover
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await page.goto(new URL('/', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.SpexlensAurora?.getState().state === 'DAYLIGHT', null, { timeout: 30000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.ekFilm), 'playing');
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').filter(e => e.name.includes('.glb')).length), 0);

    await page.locator('[data-aurora-hotspot]').click();
    await page.waitForFunction(() => window.SpexlensAurora?.getState().state === 'TRANSITION', null, { timeout: 20000 });
    await page.waitForFunction(() => window.SpexlensAurora?.getState().state === 'AURORA', null, { timeout: 35000 });
    await page.locator('[data-aurora-cta="aurora"]').click();
    await page.waitForFunction(() => window.SpexlensAurora?.getState().isTerminal === true, null, { timeout: 20000 });

    const done = await page.evaluate(() => ({
      ekFilm: document.documentElement.dataset.ekFilm || null,
      mainInert: document.querySelector('main')?.hasAttribute('inert'),
      rootHidden: !!document.getElementById('spexlens-aurora-root')?.hidden,
      allPaused: [...document.querySelectorAll('#spexlens-aurora-root video')].every(v => v.paused && !v.hasAttribute('src')),
    }));
    assert.equal(done.ekFilm, null);
    assert.equal(done.mainInert, false);
    assert.equal(done.rootHidden, true);
    assert.equal(done.allPaused, true);
    if (await page.locator('html[data-spexlens-browse]').count()) {
      // A normal reload must not start GPU work for the offscreen shelves.
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.SpexlensAurora?.getState().reason === 'session-seen');
      await page.waitForTimeout(1000);
      assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
        .some(r => r.name.endsWith('.glb'))), false);
      assert.equal(await page.locator('#spexlens-preview').count(), 1);
    }
    assert.deepEqual(pageErrors, []);
    await ctx.close();
  }

  // 2. Bypasses: deep-link (?cat=, ?sku=) & reduced-motion
  for (const query of ['?cat=eyeglasses', '?sku=EK-102']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(new URL(HOME_ROUTE + query, base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('main h1', { timeout: 15000 });
    const st = await page.evaluate(() => window.SpexlensAurora.getState());
    assert.equal(st.state, 'SKIPPED');
    assert.equal(st.reason, 'deep-link');
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(new URL('/', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('main h1', { timeout: 15000 });
    const st = await page.evaluate(() => window.SpexlensAurora.getState());
    assert.equal(st.state, 'SKIPPED');
    assert.equal(st.reason, 'reduced-motion');
    await ctx.close();
  }

  // 3. Blocked .mp4 fallback recovers without trapping user
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.route('**/*.mp4', route => route.abort('failed'));
    await page.goto(new URL(HOME_ROUTE + '?intro=1', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.SpexlensAurora?.getState().isTerminal === true, null, { timeout: 20000 });
    const st = await page.evaluate(() => window.SpexlensAurora.getState());
    assert.equal(st.state, 'FALLBACK');
    await ctx.close();
  }

  // 4. Responsive eyewear hotspot stays inside viewport across all 7 viewports
  for (const [width, height, touch] of [[1920, 1080, false], [1440, 900, false], [1366, 768, false], [1024, 768, false], [768, 1024, true], [390, 844, true], [360, 800, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(new URL(HOME_ROUTE + '?intro=1', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.SpexlensAurora?.getState().state === 'DAYLIGHT', null, { timeout: 30000 });
    const box = await page.locator('[data-aurora-hotspot]').boundingBox();
    assert(box && box.width >= 44 && box.height >= 44, `${width}x${height} hotspot >= 44x44`);
    assert(box.x >= 0 && box.x + box.width <= width, `${width}x${height} hotspot inside X`);
    assert(box.y >= 0 && box.y + box.height <= height, `${width}x${height} hotspot inside Y`);
    await ctx.close();
  }
});

test('Aurora unlocks with a missing UI, denied playback or no interaction', {
  skip: !hasBrowserOrigin, timeout: 140000
}, async () => {
  for (const failure of ['missing-ui', 'denied-play', 'idle']) {
    const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    try {
      const page = await ctx.newPage();
      await page.route('**/api/**', route => route.abort());
      if (failure === 'missing-ui') await page.route('**/aurora-ui.js', route => route.abort());
      if (failure === 'denied-play') await page.addInitScript(() => {
        HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('Autoplay blocked','NotAllowedError'));
      });
      await page.goto(new URL('/',process.env.QA_ORIGIN).href, {waitUntil:'domcontentloaded'});
      await page.waitForFunction(() => !document.documentElement.classList.contains('spexlens-aurora-lock')
        && !document.documentElement.dataset.ekFilm && !document.querySelector('main').inert,
      null, {timeout:41000});
      const result = await page.evaluate(() => ({
        phase:window.SpexlensAurora.getState().state,
        visible:!!document.getElementById('spexlens-aurora-root').getClientRects().length,
        locked:getComputedStyle(document.documentElement).overflowY==='hidden'
      }));
      assert.equal(result.visible,false,failure);
      assert.equal(result.locked,false,failure);
      assert.equal(result.phase,{'missing-ui':'SKIPPED','denied-play':'FALLBACK',idle:'HANDOVER'}[failure],failure);
    } finally { await ctx.close(); }
  }
});
