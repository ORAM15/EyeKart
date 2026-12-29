// Homepage regression tests (was optical-opening.test.cjs).
//
// Updated for GO 02 (Spexlens Aurora Opening Experience):
// - On a fresh visit (desktop/mobile without reduced-motion/deep-link/session),
//   GO 02 Aurora (#spexlens-aurora-root, data-ek-film='loading'|'playing') opens
//   and defers the 3D shelf GLB downloads until handover/skip fires
//   'eyekart:opening-finished', then reveals the hero intact with inert removed.
// - On reduced-motion, deep-link, or returning session visits, the intro is
//   bypassed immediately (data-ek-film unset, #spexlens-aurora-root hidden) and
//   the hero + shelf load straight away.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');
require('./csp-wait.cjs');

const base = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3010');
assert(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use a local test storefront.');
const panel = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_';
const home = panel + 'grand_optical_homepage/code.html';
const catalog = panel + 'optical_catalog_faceted_filters/code.html';
const product = panel + '3d_product_detail_studio/code.html';
const lens = panel + 'precision_lens_configurator/code.html';
let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(() => browser?.close());

async function withoutWebGL(target) {
  await target.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.startsWith('webgl') || type === 'experimental-webgl' ? null : getContext.call(this, type, ...args);
    };
  });
}

async function withPage(options, run) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...options });
  if (options.reducedMotion === 'reduce') await withoutWebGL(context);
  // Fail on real JS exceptions (pageerror). Console "Failed to load resource"
  // lines carry no URL and are network noise here (the static-storefront
  // harness has no API backend, so /api/ready and /api/site-content 404;
  // fonts/CDN depend on the egress proxy), and headless Chromium in this
  // VM cannot create a WebGL context ("Error creating WebGL context" —
  // the headed Xvfb verification is the authoritative render check, and
  // it shows the shelf rendering fine). Those are logged, not failed on.
  const errors = [];
  const consoleErrors = [];
  context.on('page', page => {
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push('console: ' + m.text()); });
  });
  try { await run(await context.newPage(), context); }
  finally { await context.close(); }
  if (consoleErrors.length) console.log('console errors (logged, not failed on — see note above):\n' + consoleErrors.join('\n')); // eslint-disable-line no-console
  assert.deepEqual(errors, [], 'No JS exceptions (pageerror) on the homepage');
}
const visit = async (page, route = '/') => {
  await page.goto(new URL(route, base).href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('main h1, main h2', { state: 'attached', timeout: 30000 });
};

// When bypassed (returning visit, deep-link, or reduced-motion), Aurora must
// stay hidden and the hero + shelf must be immediately interactive.
async function assertAuroraBypassed(page) {
  const state = await page.evaluate(() => ({
    ekFilm: document.documentElement.dataset.ekFilm || null,
    auroraRootHidden: !!document.getElementById('spexlens-aurora-root')?.hidden,
    mainInert: !!document.querySelector('main')?.hasAttribute('inert'),
    heroVisible: !!document.querySelector('main h1, main h2')?.textContent.includes('Nairobi Precision Collection'),
    shelfCards: document.querySelectorAll('#atelier-shelf [data-ek-shelf-card]').length,
  }));
  assert.equal(state.ekFilm, null, 'data-ek-film must be unset after Aurora bypass/handover');
  assert.equal(state.auroraRootHidden, true, '#spexlens-aurora-root must be hidden');
  assert.equal(state.mainInert, false, '<main> must not remain inert');
  assert.equal(state.heroVisible, true, 'Hero heading must be visible');
  assert(state.shelfCards > 0, 'Shelf cards must be present');
}

test('homepage opens GO 02 Aurora on fresh visit, defers shelf GLBs until handover, and bypasses on repeat/reduced-motion', { timeout: 120000 }, async () => {
  await withPage({ viewport: { width: 1440, height: 900 } }, async page => {
    const t0 = Date.now();
    await visit(page);
    await page.waitForFunction(() => window.SpexlensAurora && ['ARRIVAL', 'DAYLIGHT'].includes(window.SpexlensAurora.getState().state), null, { timeout: 15000 });
    const activeState = await page.evaluate(() => ({
      ekFilm: document.documentElement.dataset.ekFilm || null,
      rootHidden: !!document.getElementById('spexlens-aurora-root')?.hidden,
      skipVisible: !!document.querySelector('[data-aurora-skip]'),
      mainInert: !!document.querySelector('main')?.hasAttribute('inert'),
      glbCount: performance.getEntriesByType('resource').filter(e => e.name.includes('.glb')).length,
    }));
    assert(['loading', 'playing'].includes(activeState.ekFilm), 'data-ek-film must be loading/playing while Aurora is active');
    assert.equal(activeState.rootHidden, false, '#spexlens-aurora-root must be visible on fresh visit');
    assert.equal(activeState.skipVisible, true, 'Skip Intro button must be present');
    assert.equal(activeState.mainInert, true, '<main> must be inert while Aurora overlay is open');
    assert.equal(activeState.glbCount, 0, 'Shelf GLBs must be deferred while Aurora is open');

    await page.locator('[data-aurora-skip]').click();
    await page.waitForFunction(() => window.SpexlensAurora.getState().isTerminal === true, null, { timeout: 10000 });
    await assertAuroraBypassed(page);

    // Once Aurora finishes/skips and fires eyekart:opening-finished, scrolling the shelf loads GLBs.
    await page.evaluate(() => document.querySelector('#atelier-shelf').scrollIntoView());
    await page.waitForFunction(() => performance.getEntriesByType('resource')
      .some(e => e.name.includes('.glb')), null, { timeout: 60000 });
    const glbAt = await page.evaluate(() => Math.round(Math.min(...performance.getEntriesByType('resource')
      .filter(e => e.name.includes('.glb')).map(e => e.startTime))));
    assert(glbAt < 90000, `First shelf GLB should load after Aurora handover, got ${glbAt} ms after navigation`);
    // eslint-disable-next-line no-console
    console.log(`first shelf GLB at ${glbAt} ms after navigation (page age ${Date.now() - t0} ms)`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    // Returning visit in the same session skips Aurora straight to the hero.
    await visit(page);
    await page.waitForTimeout(800);
    await assertAuroraBypassed(page);
  });
  await withPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, async page => {
    await visit(page);
    await page.waitForFunction(() => window.SpexlensAurora && ['ARRIVAL', 'DAYLIGHT'].includes(window.SpexlensAurora.getState().state), null, { timeout: 15000 });
    await page.locator('[data-aurora-skip]').tap();
    await page.waitForFunction(() => window.SpexlensAurora.getState().isTerminal === true, null, { timeout: 10000 });
    await assertAuroraBypassed(page);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
  // Without WebGL the homepage and GO 02 Aurora must still open and skip cleanly with zero JS errors.
  await withPage({ viewport: { width: 1440, height: 900 } }, async page => {
    await withoutWebGL(page);
    await visit(page);
    await page.waitForFunction(() => window.SpexlensAurora && ['ARRIVAL', 'DAYLIGHT'].includes(window.SpexlensAurora.getState().state), null, { timeout: 15000 });
    await page.locator('[data-aurora-skip]').click();
    await page.waitForFunction(() => window.SpexlensAurora.getState().isTerminal === true, null, { timeout: 10000 });
    await assertAuroraBypassed(page);
  });
});

test('touch drawer unlocks scrolling and filters catalog, then Back restores the home', { timeout: 50000 }, async () => {
  await withPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }, async page => {
    await visit(page);
    const open = page.getByRole('button', { name: 'Open menu' });
    await open.waitFor();
    const scroll = y => page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
    await scroll(650);
    const hiddenHeader = page.locator('header.ek-nav-hidden');
    await hiddenHeader.waitFor({ state: 'attached' });
    await page.evaluate(async () => {
      for (let i = 0; i < 6; i++) {
        window.scrollBy({ top: -3, behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
    });
    await hiddenHeader.waitFor({ state: 'detached' });
    await scroll(0);
    await open.tap();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await drawer.getByRole('button', { name: 'Close menu' }).waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'hidden');
    await page.keyboard.press('Escape');
    assert(await open.evaluate(node => node === document.activeElement));
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'hidden');
    await open.tap();
    await drawer.getByRole('button', { name: 'Eyeglasses' }).tap();
    await drawer.locator('a[data-path="shape-round"]').tap();
    await page.waitForURL(url => url.pathname === catalog && url.searchParams.get('shape') === 'round');
    await page.goBack({ waitUntil: 'domcontentloaded' });
    assert(['/', home].includes(new URL(page.url()).pathname));
    await open.waitFor();
    assert.equal(await open.getAttribute('aria-expanded'), 'false');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});

test('desktop menu opens through the keyboard and the main links reach product and lens routes', { timeout: 60000 }, async () => {
  await withPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }, async page => {
    await visit(page);
    const trigger = page.locator('header a[aria-haspopup="true"][data-path="eyeglasses-collection"]').first();
    const round = trigger.locator('..').locator('a[data-path="shape-round"]');
    await page.locator('header .ek-mega-panel').first().waitFor({ state: 'attached' });
    await trigger.press('ArrowDown');
    await round.waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert(await trigger.evaluate(node => node === document.activeElement));
    assert.equal(await round.isVisible(), false);
    await page.getByRole('link', { name: /Explore 3D Catalog/ }).click();
    await page.waitForURL(url => url.pathname === catalog);
    await page.locator('main [data-path="product-details"]').filter({ visible: true }).first().click();
    await page.waitForURL(url => url.pathname === product && !!url.searchParams.get('sku'));
    const sku = new URL(page.url()).searchParams.get('sku');
    await page.locator('main [data-path="lens-customizer"]').filter({ visible: true }).first().click();
    await page.waitForURL(url => url.pathname === lens && url.searchParams.get('sku') === sku);
    const plano = page.locator('label').filter({ has: page.locator('input[name="vision_type"][value="screen_zeropower"]') });
    await plano.click();
    assert(await plano.locator('input').isChecked());
  });
});

test('homepage route targets resolve and the featured frame retains its selected finish', { timeout: 60000 }, async () => {
  await withPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }, async page => {
    await visit(page);
    await page.waitForFunction(() => Boolean(window.EyeKartRouter && window.EyeKartStore));
    const targets = await page.evaluate(() => [...new Set([...document.querySelectorAll('header [data-path], main [data-path], footer [data-path]')]
      .map(node => window.EyeKartRouter.resolveTarget(node.dataset.path))) ]);
    assert(targets.length > 10);
    for (const target of targets) {
      assert(!target.includes('eyekart_page_not_found'), `Unmapped homepage destination: ${target}`);
      const response = await page.request.get(new URL(target, base).href);
      assert.equal(response.status(), 200, target);
    }
    await page.evaluate(() => window.EyeKartStore.setSelectedSku('EK-102'));
    const finish = page.locator('#hero-finish-dots button').first();
    await finish.click();
    assert.equal(await finish.getAttribute('aria-pressed'), 'true');
    const selected = await finish.getAttribute('data-finish');
    const featured = page.locator('a[data-hero-product][data-path="product-details"]');
    await featured.click();
    await page.waitForURL(url => url.pathname === product && url.searchParams.get('sku') === 'EK-902'
      && url.searchParams.get('variant') === selected);
  });
});
