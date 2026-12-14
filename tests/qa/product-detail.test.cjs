const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');

const base = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3018');
assert(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use an isolated local demo');
const productPage = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_3d_product_detail_studio/code.html';
let browser;

before(async () => {
  const health = await (await fetch(new URL('/ready', base))).json();
  assert.equal(health.mode, 'demo');
  assert.equal(health.ready, true);
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM, args: ['--disable-webgl'] });
});
after(() => browser?.close());

async function withPage(action) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  try { await action(await context.newPage(), context); }
  finally { await context.close(); }
}

async function visit(page, sku) {
  const url = new URL(productPage, base);
  url.searchParams.set('sku', sku);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
}

test('QA-07 exact database product loads even when omitted from the catalog list', () => withPage(async page => {
  const sku = 'EK-902';
  const listed = new URL('/api/products?limit=1', base);
  const listing = await (await fetch(listed)).json();
  assert(listing.data.length && listing.data.every(frame => frame.sku !== sku));
  const detail = await (await fetch(new URL('/api/products/' + sku, base))).json();
  await page.route(new URL('/api/products', base).href, route => route.continue({ url: listed.href }));
  const exact = page.waitForResponse(response => new URL(response.url()).pathname === '/api/products/' + sku);
  await visit(page, sku);
  assert.equal((await exact).status(), 200);
  await page.getByRole('heading', { name: detail.data.name, exact: true }).waitFor();
  const price = `KSh ${detail.data.price.toLocaleString('en-KE')}`;
  assert.equal(await page.locator('[data-frame-price-panel] [data-frame-only-price]').innerText(), price);
  assert.equal(await page.locator('#ek-sticky-price').innerText(), price);
  assert.equal(await page.locator('[data-product-reviews]').getAttribute('data-sku'), sku);
  const variant = detail.data.variants[1];
  await page.getByRole('button', { name: variant.name, exact: true }).click();
  await page.locator('#product-add-frame').click();
  const cart = await page.evaluate(() => window.EyeKartStore.getCart().items[0]);
  assert.deepEqual({ sku: cart.sku, variant: cart.variant, price: cart.framePrice },
    { sku, variant: variant.name, price: detail.data.price + variant.priceDelta });
}));

test('QA-07 unpublished frame never falls back to its preview or another purchasable frame', () => withPage(async (page, context) => {
  const sku = 'EK-902';
  const login = await context.request.post(new URL('/api/auth/login', base).href, {
    data: { email: 'dev-admin@eyekart.test', password: process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!' }
  });
  assert.equal(login.status(), 200);
  const setPublication = isActive => context.request.patch(new URL(`/api/admin/products/${sku}`, base).href, {
    headers: { origin: base.origin }, data: { isActive }
  });
  assert.equal((await setPublication(false)).status(), 200);
  try {
    const exact = page.waitForResponse(response => new URL(response.url()).pathname === '/api/products/' + sku);
    await visit(page, sku);
    assert.equal((await exact).status(), 404);
    await page.getByRole('heading', { name: 'Frame unavailable' }).waitFor();
    assert.equal(await page.locator('#product-studio-details').isVisible(), false);
    assert.equal(await page.locator('#ek-sticky-buy').isVisible(), false);
    assert.equal(await page.locator('#product-add-frame').isDisabled(), true);
    assert.equal(await page.locator('[data-product-reviews]').getAttribute('data-sku'), null);
  } finally {
    assert.equal((await setPublication(true)).status(), 200);
  }
}));

test('QA-07 unreachable exact endpoint serves only a clearly marked matching preview', () => withPage(async page => {
  const sku = 'EK-902';
  await page.route(new URL('/api/products/' + sku, base).href, route => route.abort());
  await visit(page, sku);
  await page.getByText(/Catalog preview only/).waitFor();
  assert.equal(await page.locator('#product-studio-details').isVisible(), true);
  assert.equal(await page.locator('[data-frame-price-panel]').isVisible(), false);
  assert.equal(await page.locator('#product-purchase-actions').isVisible(), false);
  assert.equal(await page.locator('#ek-sticky-buy').isVisible(), false);
  assert.equal(await page.locator('#product-add-frame').isDisabled(), true);
  assert.equal(await page.evaluate(() => window.EyeKartStore.getCartCount()), 0);
}));

const lensPage = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_precision_lens_configurator/code.html';

test('QA-07 lens configurator keeps an exact SKU and variant price through the bag', () => withPage(async (page, context) => {
  const sku = 'EK-902';
  const listed = new URL('/api/products?limit=1', base);
  const { data: frame } = await (await fetch(new URL('/api/products/' + sku, base))).json();
  const variant = frame.variants[1];
  const login = await context.request.post(new URL('/api/auth/login', base).href, {
    data: { email: 'dev-admin@eyekart.test', password: process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!' }
  });
  assert.equal(login.status(), 200);
  const changeDelta = priceDelta => context.request.put(new URL(`/api/admin/products/${sku}/variants/${variant.skuSuffix}`, base).href, {
    headers: { origin: base.origin },
    data: { name: variant.name, colorHex: variant.colorHex, priceDelta, active: true }
  });
  const changed = 432.25;
  assert.equal((await changeDelta(changed)).status(), 200);
  try {
    await page.route(new URL('/api/products', base).href, route => route.continue({ url: listed.href }));
    const product = page.waitForResponse(response => new URL(response.url()).pathname === '/api/products/' + sku);
    const url = new URL(lensPage, base);
    url.search = new URLSearchParams({ sku, variant: variant.name });
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    assert.equal((await product).status(), 200);
    await page.getByText(`SKU: ${sku}`, { exact: true }).waitFor();
    const expected = frame.price + changed;
    assert.equal(await page.locator('[data-lens-frame-price]').first().innerText(), `KSh ${expected.toLocaleString('en-KE')}`);
    assert.equal(await page.locator('[data-lens-frame-variant]').first().innerText(), `${variant.name} · ${frame.material}`);
    assert.equal(await page.locator('[data-method="whatsapp"]').count(), 0);
    assert.equal(await page.locator('[data-method="manual"]').isVisible(), true);
    assert.equal(await page.locator('[data-method="upload"]').isVisible(), true);
    await page.locator('#lens-checkout').click();
    await page.waitForURL(/eyekart_desktop_m_pesa_express_checkout/);
    const item = await page.evaluate(() => window.EyeKartStore.getCart().items[0]);
    assert.deepEqual({ sku: item.sku, variant: item.variant, price: item.framePrice }, { sku, variant: variant.name, price: expected });
  } finally {
    assert.equal((await changeDelta(variant.priceDelta)).status(), 200);
  }
}));

test('QA-07 lens configurator cannot add an unknown frame', () => withPage(async page => {
  const url = new URL(lensPage, base);
  url.searchParams.set('sku', 'NONEXISTENT-OPTICAL-FRAME');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.getByText(/This frame is no longer in the catalog/).waitFor();
  assert.equal(await page.locator('[data-lens-frame-price]').first().innerText(), 'Unavailable');
  assert.equal(await page.locator('#lens-checkout').isDisabled(), true);
  assert.equal(await page.evaluate(() => window.EyeKartStore.getCartCount()), 0);
}));
