const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');

const base = new URL(process.env.QA_STOREFRONT_ORIGIN || 'http://127.0.0.1:3330');
assert(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use an isolated loopback application');
const root = '/Stitch/stitch_eyekart_optical_commerce_platform/';
const home = root + 'eyekart_grand_optical_homepage/code.html';
const catalog = root + 'eyekart_optical_catalog_faceted_filters/code.html';
let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
});
after(() => browser?.close());

async function withPage(width, run) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.goto(new URL(home, base).href, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await run(page);
  } finally { await context.close(); }
}

test('F02 Escape dismisses the visible mega-menu and returns keyboard focus', () => withPage(1440, async page => {
  const trigger = page.locator('header a[aria-haspopup=true][data-path=eyeglasses-collection]').first();
  const panelLink = trigger.locator('..').locator('a[data-path=shape-round]');
  await page.locator('header .ek-mega-panel').first().waitFor({ state: 'attached' });
  await trigger.waitFor({ state: 'visible' });
  await trigger.press('ArrowDown');
  await panelLink.waitFor({ state: 'visible', timeout: 4500 });
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  await panelLink.focus();
  await page.keyboard.press('Escape');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert(await trigger.evaluate(node => node === document.activeElement));
  assert.equal(await panelLink.isVisible(), false, 'Escape marked the menu collapsed but left its links visible');
}));

test('F02 submenu opens filtered catalog with a working breadcrumb', () => withPage(1440, async page => {
  const trigger = page.locator('header a[aria-haspopup=true][data-path=eyeglasses-collection]').first();
  await trigger.hover();
  await trigger.locator('..').locator('a[data-path=shape-round]').click();
  await page.waitForURL(url => url.pathname === catalog && url.searchParams.get('shape') === 'round');
  const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
  await breadcrumb.waitFor({ state: 'visible' });
  const cards = page.locator('main div.group[data-sku]').filter({ visible: true });
  assert(await cards.count() > 0);
  const shapes = await cards.evaluateAll(nodes => nodes.map(node =>
    window.CatalogService.getBySku(node.dataset.sku)?.shape?.toLowerCase()));
  assert(shapes.every(shape => shape?.includes('round')), JSON.stringify(shapes));
  await breadcrumb.getByRole('link', { name: 'Home' }).click();
  await page.waitForURL(url => url.pathname === home || url.pathname === '/');
}));

test('F02 mobile home and catalog remain within a 360 px viewport', () => withPage(360, async page => {
  for (const path of [home, catalog]) {
    await page.goto(new URL(path, base).href, { waitUntil: 'load', timeout: 15000 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
  }
}));
