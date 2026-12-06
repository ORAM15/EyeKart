const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');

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
  try { await run(await context.newPage(), context); }
  finally { await context.close(); }
}
const visit = (page, route = '/') => page.goto(new URL(route, base).href, { waitUntil: 'commit' });
const filmState = page => page.evaluate(() => document.documentElement.dataset.ekFilm);
const stateIs = (page, state) => page.waitForFunction(expected => document.documentElement.dataset.ekFilm === expected, state);

test('opening lens runs on entry, completes, and does not replay on reload', { timeout: 45000 }, async () => {
  await withPage({ viewport: { width: 1440, height: 900 } }, async page => {
    await page.addInitScript(() => {
      const transitions = window.filmTransitions = [];
      new MutationObserver(records => {
        for (const { target } of records) transitions.push({ state: target.dataset.ekFilm, at: performance.now() });
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ek-film'] });
    });
    await visit(page);
    await stateIs(page, 'done');
    const states = await page.evaluate(() => window.filmTransitions);
    const start = states.find(entry => entry.state === 'playing');
    const done = states.find(entry => entry.state === 'done');
    assert(start && done);
    assert(done.at - start.at < 2500, 'The intro should complete without a long render stall');
    assert.equal(await page.locator('#ek-opening-film').count(), 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await filmState(page), 'skipped-navigation');
  });
});

test('intro exposes a keyboard skip and safely falls back when reduced or WebGL is disabled', { timeout: 65000 }, async () => {
  await withPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, async page => {
    await visit(page);
    const skip = page.getByRole('button', { name: 'Skip intro' });
    await skip.press('Enter');
    assert.equal(await filmState(page), 'skipped-user');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'MAIN');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
  await withPage({ reducedMotion: 'reduce' }, async page => {
    await visit(page);
    await stateIs(page, 'skipped-reduced-motion');
    assert.equal(await page.locator('#ek-opening-film').count(), 0);
  });
  await withPage({}, async page => {
    await withoutWebGL(page);
    await visit(page);
    await page.waitForFunction(() => document.documentElement.dataset.ekFilm?.startsWith('failed:'));
    assert.equal(await page.locator('#ek-opening-film').count(), 0);
    await page.getByRole('link', { name: /Explore 3D Catalog/ }).click();
    await page.waitForURL(url => url.pathname === catalog);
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
