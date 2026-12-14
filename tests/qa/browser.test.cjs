const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');
const { source: axe } = require('axe-core');
require('./csp-wait.cjs');

const base = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3324');
assert(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use an isolated loopback application');
const root = '/Stitch/stitch_eyekart_optical_commerce_platform/';
const paths = {
  catalog: 'eyekart_optical_catalog_faceted_filters',
  product: 'eyekart_3d_product_detail_studio',
  checkout: 'eyekart_desktop_m_pesa_express_checkout',
  mobile: 'eyekart_mobile_m_pesa_stk_push_checkout',
  booking: 'eyekart_clinic_appointment_28_point_eye_exam_booking',
  account: 'eyekart_customer_account_orders_prescriptions_management',
  rx: 'eyekart_precision_lens_configurator',
  vto: 'eyekart_live_camera_virtual_try_on_vto_studio',
  missing: 'eyekart_page_not_found'
};
let browser;
before(async () => {
  const ready = await (await fetch(new URL('/ready', base))).json();
  assert.equal(ready.mode, 'demo');
  assert.equal(ready.ready, true);
  browser = await chromium.launch({
    executablePath: process.env.QA_CHROMIUM,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  });
});
after(() => browser?.close());

async function withPage(fn) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try { await fn(await context.newPage(), context); }
  finally { await context.close(); }
}
function visit(page, name, query = '') {
  return page.goto(new URL(root + paths[name] + '/code.html' + query, base).href, {
    waitUntil: 'domcontentloaded', timeout: 15000
  });
}
const get = (path, headers) => fetch(new URL(path, base), { headers });

test('W1-01 discovery assets and a controlling service worker', () => withPage(async page => {
  for (const path of ['/robots.txt', '/sitemap.xml', '/sw.js', '/favicon.ico']) {
    assert.equal((await get(path)).status, 200, path);
  }
  await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, {}, { timeout: 8000 });
}));

test('W1-04 missing storefront URL is branded and has real HTTP 404', async () => {
  const response = await get('/qa-unknown-test-route', { accept: 'text/html' });
  assert.equal(response.status, 404);
  assert.match(await response.text(), /This page isn't here/);
  const target = await get(root + paths.missing + '/code.html?from=qa-unknown-test-route');
  assert.equal(target.status, 404, 'Router fallback itself must not return a soft 404');
});

test('W1-05 offline page retains required design tokens without HTTP cache', () => withPage(async (page, context) => {
  await page.goto(base.href, { waitUntil: 'load', timeout: 16000 });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, {}, { timeout: 8000 });
  const token = () => page.evaluate(() => getComputedStyle(document.documentElement)
    .getPropertyValue('--ek-color-alert-clinical').trim());
  assert(await token(), 'Online homepage must load the design system');
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.goto(new URL('/qa-offline-fallback', base).href, { waitUntil: 'load', timeout: 15000 });
  assert(await token(), 'Offline homepage lost the design system');
}));

test('W1-06 branded fallback uses verified support contact', async () => {
  const response = await get('/qa-unknown-test-route', { accept: 'text/html' });
  assert.doesNotMatch(await response.text(), /href=["']tel:/i, 'Current business authority has no approved telephone');
});

test('QA-05/W1-02 both checkout pages persist payment online and prevent offline confirmation', async t => {
  for (const name of ['checkout', 'mobile']) {
    await t.test(name, () => withPage(async (page, context) => {
      await visit(page, 'product', '?sku=EK-001');
      await page.getByRole('button', { name: /buy frame only/i }).first().click({ timeout: 7000 });
      await visit(page, name);
      const login = page.locator('#checkout-login');
      await login.locator('[name=email]').fill('dev-customer@eyekart.test');
      await login.locator('[name=password]').fill(process.env.QA_CUSTOMER_PASSWORD || 'EyeKartDevCustomer2026!');
      await login.locator('button[type=submit]').click();
      const quote = page.locator('#checkout-quote');
      await quote.locator('[name=address]').fill('Synthetic QA test delivery, Nairobi');
      await quote.locator('button[type=submit]').click();
      const pay = page.locator('#checkout-pay');
      await pay.waitFor({ state: 'visible', timeout: 8000 });
      const writes = [];
      page.on('request', request => {
        if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/orders') writes.push(request.url());
      });
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      await pay.click();
      await page.waitForFunction(() => /reconnect|offline/i.test(document.getElementById('checkout-status').textContent));
      assert.equal(writes.length, 0);
      await context.setOffline(false);
      await page.waitForFunction(() => navigator.onLine);
      await pay.click();
      await page.waitForFunction(() => /simulated payment recorded/i.test(document.getElementById('checkout-status').textContent));
      assert.equal(writes.length, 1);
      const { orders } = await page.evaluate(async () => (await fetch('/api/orders')).json());
      assert(orders.some(order => order.payment_status === 'SUCCESS'));
    }));
  }
});

test('QA-09/W1-03 booking persists online, rejects offline, and is visible in the account', () => withPage(async (page, context) => {
  await visit(page, 'booking');
  const login = page.locator('#customer-login');
  await login.locator('[name=email]').fill('dev-customer@eyekart.test', { timeout: 6000 });
  await login.locator('[name=password]').fill(process.env.QA_CUSTOMER_PASSWORD || 'EyeKartDevCustomer2026!');
  await login.locator('button[type=submit]').click();
  const form = page.locator('#customer-data');
  await form.locator('[name=name]').fill('Synthetic QA customer');
  await form.locator('[name=phone]').fill('+254700000096');
  const slots = await page.evaluate(async () => (await (await fetch('/api/appointments/availability')).json()).slots);
  assert(slots.length > 0, 'Seed a fresh demo database with appointment availability');
  await form.locator('[name=date]').fill(slots[0].date_eat);
  await form.locator('[name=slot]').selectOption(slots[0].id);
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await form.locator('button[type=submit]').click();
  await page.waitForFunction(() => /reconnect|offline/i.test(document.getElementById('customer-status').textContent));
  await context.setOffline(false);
  await page.waitForFunction(() => navigator.onLine);
  await form.locator('button[type=submit]').click();
  await page.waitForFunction(() => /Appointment .* recorded/.test(document.getElementById('customer-status').textContent), {}, { timeout: 5000 });
  const reference = (await page.locator('#customer-status').innerText()).split(' ')[1];
  await visit(page, 'account');
  await page.locator('#customer-appointments').getByText(reference, { exact: false }).waitFor();
  await page.locator('#customer-logout').click();
  await page.locator('#customer-login').waitFor({ state: 'visible' });
}));

test('QA-06 disabled storage never claims clinical review', () => withPage(async page => {
  await visit(page, 'account');
  const login = page.locator('#customer-login');
  await login.locator('[name=email]').fill('dev-customer@eyekart.test');
  await login.locator('[name=password]').fill(process.env.QA_CUSTOMER_PASSWORD || 'EyeKartDevCustomer2026!');
  await login.locator('button[type=submit]').click();
  await page.locator('#customer-logout').waitFor();
  await visit(page, 'rx', '?tab=upload');
  await page.locator('[data-method=upload]').click();
  await page.locator('#rx-upload-input').setInputFiles({
    name: 'synthetic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% Synthetic QA\n%%EOF')
  });
  await page.getByRole('button', { name: 'Retry prescription submission' }).waitFor({ state: 'visible', timeout: 5000 });
  const text = await page.locator('#rx-upload-status').innerText();
  assert.doesNotMatch(text, /optometrist will review|review requested/i);
}));

test('QA-09 account requires an authenticated customer', () => withPage(async page => {
  await visit(page, 'account');
  await page.locator('#customer-login').waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await page.locator('#customer-status').innerText(), /sign in|log in/i);
}));

test('QA-15 camera stays off before explicit activation', () => withPage(async (page, context) => {
  await context.addInitScript(() => {
    window.qaCameraCalls = 0;
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (...args) => { window.qaCameraCalls++; return getUserMedia(...args); };
  });
  await visit(page, 'vto');
  await page.locator('#vtoLiveStatus').waitFor();
  assert.equal(await page.evaluate(() => window.qaCameraCalls), 0);
}));

test('QA-16 no serious or critical automated WCAG violations in core views', () => withPage(async page => {
  const violations = [];
  for (const name of ['catalog', 'product', 'booking', 'checkout', 'rx', 'vto']) {
    await visit(page, name);
    await page.evaluate(axe);
    const result = await page.evaluate(async () => (await window.axe.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    })).violations.filter(x => ['critical', 'serious'].includes(x.impact))
      .map(x => ({ rule: x.id, impact: x.impact, nodes: x.nodes.length })));
    violations.push(...result.map(item => ({ name, ...item })));
  }
  assert.equal(violations.length, 0, JSON.stringify(violations));
}));

test('QA-07 owner-edited price reaches the frame CTA and cart', () => withPage(async (page, context) => {
  const endpoint = new URL('/api/admin/products/EK-001', base).href;
  const product = new URL('/api/products/EK-001', base).href;
  const original = (await (await get('/api/products/EK-001')).json()).data.price;
  const owner = await context.request.post(new URL('/api/auth/login', base).href, {
    data: { email: 'dev-admin@eyekart.test', password: process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!' }
  });
  assert.equal(owner.status(), 200);
  const edit = price => context.request.patch(endpoint, {
    headers: { origin: base.origin },
    data: { basePrice: price }
  });
  const updated = 37654.25;
  assert.equal((await edit(updated)).status(), 200);
  try {
    assert.equal((await (await context.request.get(product)).json()).data.price, updated);
    await visit(page, 'product', '?sku=EK-001');
    const button = page.getByRole('button', { name: /buy frame only/i }).first();
    const shown = await button.innerText();
    await button.click({ timeout: 6000 });
    const price = await page.evaluate(() => window.EyeKartStore.getCart().items[0]?.framePrice);
    assert.equal(price, updated, 'The local cart should use the edited price');
    assert(shown.includes('37,654.25'), 'The frame CTA should display the exact edited price: ' + shown);
  } finally {
    assert.equal((await edit(original)).status(), 200);
  }
}));

async function signInStaff(page, email, password) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(new URL('/admin', base).href);
  const login = page.locator('#login');
  await login.locator('[name=email]').fill(email);
  await login.locator('[name=password]').fill(password);
  await login.locator('button[type=submit]').click();
  await page.locator('#workspace').waitFor({ state: 'visible', timeout: 6000 });
}

test('QA-14 owner creates and publishes a frame using the admin UI', () => withPage(async page => {
  await signInStaff(page, 'dev-admin@eyekart.test', process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!');
  await page.locator('#nav').getByText('Products', { exact: true }).click();
  await page.getByRole('button', { name: 'New frame', exact: true }).click();
  const dialog = page.locator('#editor');
  const sku = 'AQA-' + Date.now();
  for (const [name, value] of Object.entries({
    sku, name: 'Synthetic QA Frame', shape: 'Round', material: 'Acetate',
    dimensions: '50-20-140', basePrice: '15000'
  })) await dialog.locator('[name=' + name + ']').fill(value);
  await dialog.getByRole('button', { name: 'Create draft' }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 6000 });
  assert.equal((await get('/api/products/' + sku)).status, 404);
  const row = page.getByRole('row').filter({ hasText: sku });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog.locator('[name=isActive]').selectOption('true');
  await dialog.locator('[name=basePrice]').fill('15123.45');
  await dialog.getByRole('button', { name: 'Save frame' }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 6000 });
  const data = await (await get('/api/products/' + sku)).json();
  assert.equal(data.data?.price, 15123.45);
  await visit(page, 'catalog', '?q=' + encodeURIComponent(sku));
  const card = page.locator('main div[data-sku="' + sku + '"]').filter({ visible: true });
  await card.first().waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await card.first().innerText(), /Synthetic QA Frame/);
  assert.match(await card.first().innerText(), /15,123/);
}));

test('Clinical demonstration saves a synthetic examination revision from staff UI', () => withPage(async page => {
  await signInStaff(page, 'dev-optom@eyekart.test', process.env.QA_OPTOMETRIST_PASSWORD || 'EyeKartDevOptom2026!');
  await page.locator('#nav').getByText('Appointments', { exact: true }).click();
  const open = page.getByRole('button', { name: 'Exam report', exact: true }).first();
  await open.click({ timeout: 9000 });
  const editor = page.locator('#editor');
  const findings = 'Synthetic QA observation ' + Date.now();
  await editor.locator('[name=findings]').fill(findings);
  await editor.getByRole('button', { name: 'Save revision' }).click();
  await editor.waitFor({ state: 'hidden', timeout: 6000 });
  await open.click({ timeout: 9000 });
  assert.equal(await editor.locator('[name=findings]').inputValue(), findings);
}));

test('A03r historical homepage legal links open public content', async t => {
  for (const [route, heading] of [
    ['privacy-policy', /privacy/i],
    ['terms-conditions', /terms|disclaimers/i],
    ['warranty-protocol', /warranty/i]
  ]) {
    await t.test(route, () => withPage(async page => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(base.href, { waitUntil: 'domcontentloaded' });
      await page.locator('footer a[data-path="' + route + '"]').first().click({ timeout: 8000 });
      await page.getByRole('heading', { name: heading }).first().waitFor({ state: 'visible', timeout: 5000 });
    }));
  }
});

test('QA-06 enabled local storage persists a synthetic upload and review request', {
  skip: process.env.QA_ENABLED_STORAGE !== '1'
}, () => withPage(async page => {
  await visit(page, 'account');
  const login = page.locator('#customer-login');
  await login.locator('[name=email]').fill('dev-customer@eyekart.test');
  await login.locator('[name=password]').fill(process.env.QA_CUSTOMER_PASSWORD || 'EyeKartDevCustomer2026!');
  await login.locator('button[type=submit]').click();
  await page.locator('#customer-logout').waitFor();
  await visit(page, 'rx', '?tab=upload');
  await page.locator('[data-method=upload]').click();
  const response = page.waitForResponse(res => new URL(res.url()).pathname === '/api/prescriptions'
    && res.request().method() === 'POST', { timeout: 8000 });
  await page.locator('#rx-upload-input').setInputFiles({
    name: 'Synthetic-Patient-QA.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTpkAAAAASUVORK5CYII=', 'base64')
  });
  const saved = await response;
  assert.equal(saved.status(), 201, await saved.text());
  const record = (await saved.json()).prescription;
  assert(record?.id);
  await page.getByText('Prescription saved. Optometrist review requested.', { exact: true }).waitFor({ timeout: 5000 });
  await visit(page, 'account');
  const list = page.locator('#customer-prescriptions');
  await list.getByText(/pending optometrist review/i).first().waitFor({ timeout: 6000 });
  const fresh = await page.request.get(new URL('/api/prescriptions', base).href);
  const rows = (await fresh.json()).prescriptions;
  assert(rows.some(data => data.id === record.id && data.status === 'PENDING_OPTOMETRIST_REVIEW'));
}));

test('Owner demonstration carries browser checkout through dispatch and customer tracking', () => withPage(async customer => {
  await visit(customer, 'product', '?sku=EK-102');
  await customer.getByRole('button', { name: /buy frame only/i }).first().click({ timeout: 7000 });
  await visit(customer, 'checkout');
  const login = customer.locator('#checkout-login');
  await login.locator('[name=email]').fill('dev-customer@eyekart.test');
  await login.locator('[name=password]').fill(process.env.QA_CUSTOMER_PASSWORD || 'EyeKartDevCustomer2026!');
  await login.locator('button[type=submit]').click();
  const quote = customer.locator('#checkout-quote');
  await quote.locator('[name=address]').fill('Synthetic QA dispatch address, Nairobi');
  await quote.locator('button[type=submit]').click();
  const write = customer.waitForResponse(response => new URL(response.url()).pathname === '/api/orders'
    && response.request().method() === 'POST', { timeout: 8000 });
  await customer.locator('#checkout-pay').click();
  const { order } = await (await write).json();
  assert(order?.order_number);
  await customer.getByText(/simulated payment recorded/i).waitFor({ timeout: 8000 });

  await withPage(async owner => {
    await signInStaff(owner, 'dev-admin@eyekart.test', process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!');
    await owner.locator('#nav').getByText('Orders', { exact: true }).click();
    const row = owner.getByRole('row').filter({ hasText: order.order_number });
    const editor = owner.locator('#editor');
    async function delivery() {
      await row.getByRole('button', { name: 'Open', exact: true }).click();
      await editor.getByRole('button', { name: /Delivery (?:details|& fulfilment)/i }).click();
    }
    await delivery();
    await editor.getByRole('button', { name: 'Create delivery record' }).click();
    await editor.waitFor({ state: 'hidden', timeout: 6000 });
    for (const step of ['processing', 'production', 'quality check', 'packed', 'dispatched']) {
      await delivery();
      await editor.getByRole('button', { name: 'Mark ' + step, exact: true }).click({ timeout: 5000 });
      await editor.waitFor({ state: 'hidden', timeout: 6000 });
    }
  });

  await visit(customer, 'account');
  await customer.getByRole('link', { name: new RegExp(order.order_number) }).click();
  await customer.getByText('Status: dispatched', { exact: true }).waitFor({ timeout: 8000 });
  assert.match(await customer.locator('#tracking-details').innerText(), /tracking reference/i);
}));

test('Clinician completes a demo appointment and prints its saved final report', () => withPage(async (page, context) => {
  await context.addInitScript(() => { window.print = () => { window.qaPrintRequested = true; }; });
  await signInStaff(page, 'dev-optom@eyekart.test', process.env.QA_OPTOMETRIST_PASSWORD || 'EyeKartDevOptom2026!');
  await page.locator('#nav').getByText('Appointments', { exact: true }).click();
  const row = page.getByRole('row').filter({ has: page.getByText('DEMO-EYE-2', { exact: true }) });
  const editor = page.locator('#editor');
  await row.getByRole('button', { name: 'Open', exact: true }).click();
  await editor.locator('[name=action]').selectOption('complete', { timeout: 5000 });
  await editor.getByRole('button', { name: 'Save changes', exact: true }).click();
  await editor.waitFor({ state: 'hidden', timeout: 6000 });
  await row.getByRole('button', { name: 'Exam report', exact: true }).click();
  const findings = 'Final synthetic QA examination, fictional observations only.';
  await editor.locator('[name=findings]').fill(findings);
  await editor.locator('[name=status]').selectOption('FINAL');
  await editor.getByRole('button', { name: 'Save revision' }).click();
  await editor.waitFor({ state: 'hidden', timeout: 6000 });
  await row.getByRole('button', { name: 'Exam report', exact: true }).click();
  assert.equal(await editor.locator('[name=findings]').inputValue(), findings);
  await editor.getByText(/saved revision/i).click();
  await editor.getByRole('button', { name: 'Print saved report' }).click();
  await editor.getByText(findings, { exact: true }).waitFor();
  assert.match(await editor.innerText(), /synthetic document · demo use only/i);
  await editor.getByRole('button', { name: 'Print or save as PDF' }).click();
  assert.equal(await page.evaluate(() => window.qaPrintRequested), true);
}));
