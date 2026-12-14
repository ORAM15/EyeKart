const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { readdir, readFile, stat } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const uploadDir = mkdtempSync(join(tmpdir(), 'eyekart-test-upload-'));
const resetMailbox = mkdtempSync(join(tmpdir(), 'eyekart-test-reset-'));

process.env.NODE_ENV = 'test';
process.env.EYEKART_MODE = 'demo';
process.env.MPESA_ENVIRONMENT = 'DISABLED';
process.env.STORAGE_PROVIDER = 'LOCAL';
process.env.STORAGE_UPLOAD_DIR = uploadDir;
process.env.DEMO_RESET_MAILBOX = resetMailbox;
process.env.DB_SSL = 'false';

const { runMigrations, dropAllTables } = require('../src/db/schema');
const { closePool, query } = require('../src/db/pool');
const { seed } = require('../src/db/seed');
const { buildApp } = require('../src/app');

let app;
before(async () => {
  await dropAllTables();
  const results = await Promise.all([runMigrations(), runMigrations()]);
  assert.equal(results.filter(result => result.applied.length > 0).length, 1);
  await seed();
  app = buildApp({ logger: false });
});
after(async () => {
  await app?.close();
  await closePool();
  rmSync(uploadDir, { recursive: true, force: true });
  rmSync(resetMailbox, { recursive: true, force: true });
});

test('fresh install exposes a healthy demo and real catalog', async () => {
  for (const url of ['/health', '/ready', '/', '/api/products']) {
    const response = await app.inject(url);
    assert.equal(response.statusCode, 200, url);
  }
  assert.equal((await app.inject('/ready')).json().mode, 'demo');
  assert.deepEqual((await app.inject('/api/prescriptions/intake-status')).json(), { enabled: true, uploadsEnabled: true });
  const catalog = (await app.inject('/api/products')).json();
  assert.ok(catalog.data.length >= 13);
});

test('re-running migrations and seed preserves staff edits', async () => {
  const product = await query("SELECT sku, base_price FROM products ORDER BY sku LIMIT 1");
  const { sku, base_price: price } = product.rows[0];
  await query('UPDATE products SET base_price = 23456.50 WHERE sku = $1', [sku]);
  try {
    assert.deepEqual((await runMigrations()).applied, []);
    assert.equal((await seed()).alreadySeeded, true);
    const current = await query('SELECT base_price FROM products WHERE sku = $1', [sku]);
    assert.equal(current.rows[0].base_price, '23456.50');
  } finally {
    await query('UPDATE products SET base_price = $2 WHERE sku = $1', [sku, price]);
  }
});

test('unsafe production TLS configuration fails closed', () => {
  const command = 'require("./src/config/env")';
  const result = spawnSync(process.execPath, ['-e', command], {
    cwd: require('node:path').resolve(__dirname, '..'),
    encoding: 'utf8', env: {
      ...process.env, NODE_ENV: 'production', EYEKART_MODE: 'live',
      DB_SSL: 'true', DB_SSL_INSECURE_SKIP_VERIFY: 'true'
    }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /strict database TLS/);
});

test('live mode has no simulator fallback', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const { getPaymentProvider } = require('./src/services/payment');
    const { seed } = require('./src/db/seed');
    assert.throws(() => getPaymentProvider(), { code: 'PAYMENT_PROVIDER_DISABLED' });
    assert.throws(() => getPaymentProvider('DEMO'), { code: 'PAYMENT_PROVIDER_DISABLED' });
    assert.rejects(seed(), /Synthetic fixtures require/).catch(error => { throw error; });
  `], {
    cwd: require('node:path').resolve(__dirname, '..'),
    encoding: 'utf8', env: { ...process.env, EYEKART_MODE: 'live', STORAGE_PROVIDER: 'DISABLED' }
  });
  assert.equal(result.status, 0, result.stderr);
});

async function login(email, password) {
  const result = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  assert.equal(result.statusCode, 200, result.body);
  assert.match(result.headers['set-cookie'], /HttpOnly/);
  return { cookie: result.headers['set-cookie'].split(';')[0], origin: 'http://localhost:3000' };
}

test('owner dashboard reconciles successful simulated payments and requires owner access', async () => {
  assert.equal((await app.inject('/api/admin/overview')).statusCode, 401);
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  assert.equal((await app.inject({ url: '/api/admin/overview', headers: customer })).statusCode, 403);
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const response = await app.inject({ url: '/api/admin/overview?days=30', headers: admin });
  assert.equal(response.statusCode, 200, response.body);
  const stats = response.json();
  const payments = await query("SELECT sum(amount) AS amount FROM payment_attempts WHERE status = 'SUCCESS' AND provider = 'DEMO'");
  assert.equal(Number(stats.payments), Number(payments.rows[0].amount));
  assert.equal(stats.orders, 26);
  assert.equal(stats.appointments, 6);
  assert.equal(stats.series.length, 30);
});

test('owner edits are audited and published products appear in database search', async () => {
  const headers = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const created = await app.inject({
    method: 'POST', url: '/api/admin/products', headers,
    payload: { sku: 'DEMO-TEST-001', name: 'Ngong Studio Frame', brand: 'Spexlens',
      shape: 'Oval', material: 'Acetate', dimensions: '53 / 18 / 140 mm', basePrice: 5400 }
  });
  assert.equal(created.statusCode, 201, created.body);
  const product = '/api/products/DEMO-TEST-001';
  assert.equal((await app.inject(product)).statusCode, 404);
  const change = await app.inject({
    method: 'PATCH', url: '/api/admin/products/DEMO-TEST-001', headers, payload: { isActive: true, basePrice: 5600 }
  });
  assert.equal(change.statusCode, 200, change.body);
  const stock = await app.inject({
    method: 'POST', url: '/api/admin/inventory/adjust', headers,
    payload: { sku: 'DEMO-TEST-001', newStock: 8, reason: 'Synthetic stock intake' }
  });
  assert.equal(stock.statusCode, 200, stock.body);
  const result = await app.inject('/api/products?search=Ngong&limit=1');
  assert.equal(result.json().data[0].stock, 8);
  assert.equal(result.json().data[0].price, 5600);
  const audit = await query("SELECT action FROM audit_logs WHERE entity_id = 'DEMO-TEST-001'");
  assert.ok(audit.rows.some(row => row.action === 'PRODUCT_UPDATED'));
});

test('checkout reserves combined quantities, replays safely and records a simulated settlement', async () => {
  const headers = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const sku = 'EK-804';
  const beforeStock = await query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);
  const checkout = await app.inject({ method: 'POST', url: '/api/checkout/quote', headers,
    payload: { items: [{ sku, qty: 1 }, { sku, qty: 1 }] } });
  assert.equal(checkout.statusCode, 201, checkout.body);
  const quote = checkout.json().quote;
  const payload = { quoteId: quote.id, deliveryAddress: 'Synthetic Nairobi delivery address' };
  const orderHeaders = { ...headers, 'idempotency-key': 'checkout-demo-test' };
  const submit = () => app.inject({ method: 'POST', url: '/api/orders', headers: orderHeaders, payload });
  const [first, second] = await Promise.all([submit(), submit()]);
  assert.equal(first.statusCode, 201, first.body);
  assert.equal(second.statusCode, 201, second.body);
  const order = first.json().order;
  assert.equal(second.json().order.id, order.id);
  const reserved = await query('SELECT qty FROM inventory_reservations WHERE order_id = $1', [order.id]);
  assert.deepEqual(reserved.rows, [{ qty: 2 }]);
  const consumed = await app.inject({ method: 'POST', url: '/api/orders', headers, payload });
  assert.equal(consumed.statusCode, 409);
  const payment = await app.inject({ method: 'POST', url: '/api/payments/demo/initiate', headers,
    payload: { orderId: order.id } });
  assert.equal(payment.statusCode, 200, payment.body);
  const settle = await app.inject({ method: 'POST', url: '/api/payments/demo/confirm', headers,
    payload: { attemptId: payment.json().attempt.attemptId } });
  assert.equal(settle.statusCode, 200, settle.body);
  assert.equal(settle.json().status, 'SUCCESS');
  const stock = await query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);
  assert.equal(stock.rows[0].stock, beforeStock.rows[0].stock - 2);
  assert.equal(stock.rows[0].reserved_stock, beforeStock.rows[0].reserved_stock);
});

test('website copy appears on the public content API only when published', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const url = '/api/admin/site-content/footer-note';
  const copy = { title: 'Sample footer', body: 'Demonstration copy', published: false, expectedRevision: 0 };
  const save = payload => app.inject({ method: 'PUT', url, headers: admin, payload });
  assert.equal((await save(copy)).statusCode, 200);
  let publicContent = await app.inject('/api/site-content');
  assert.equal(publicContent.json().data.some(row => row.content_key === 'footer-note'), false);
  assert.equal((await save({ ...copy, published: true })).statusCode, 409);
  assert.equal((await save({ ...copy, published: true, expectedRevision: 1 })).statusCode, 200);
  publicContent = await app.inject('/api/site-content');
  assert.equal(publicContent.json().data.find(row => row.content_key === 'footer-note').body, copy.body);
});

test('promotion limits hold across concurrently submitted valid quotes', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const promo = await app.inject({ method: 'PUT', url: '/api/admin/promotions/DEMO-ONCE', headers: admin,
    payload: { label: 'One use test promotion', percent: 10, maxRedemptions: 1,
      expiresAt: new Date(Date.now() + 86400000).toISOString(), active: true } });
  assert.equal(promo.statusCode, 200, promo.body);
  const getQuote = async () => {
    const response = await app.inject({ method: 'POST', url: '/api/checkout/quote', headers: customer,
      payload: { items: [{ sku: 'EK-804', qty: 1 }], promotionCode: 'demo-once' } });
    assert.equal(response.statusCode, 201, response.body);
    const quote = response.json().quote;
    assert.ok(quote.discountAmount > 0);
    return quote;
  };
  const quotes = await Promise.all([getQuote(), getQuote()]);
  const orders = await Promise.all(quotes.map(quote => app.inject({ method: 'POST', url: '/api/orders', headers: customer,
    payload: { quoteId: quote.id, deliveryAddress: 'Synthetic address in Nairobi' } })));
  assert.deepEqual(orders.map(response => response.statusCode).sort(), [201, 409]);
  const saved = orders.find(response => response.statusCode === 201).json().order;
  assert.equal(saved.promotion_code, 'DEMO-ONCE');
  assert.equal(Number(saved.discount_amount), quotes[0].discountAmount);
});

test('a clinician can save versioned synthetic reports for assigned appointments', async () => {
  const clinician = await login('dev-optom@eyekart.test', 'EyeKartDevOptom2026!');
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const result = await query("SELECT id FROM appointments WHERE booking_reference = 'DEMO-EYE-2'");
  const url = '/api/optometrist/examination-reports/' + result.rows[0].id;
  const current = await app.inject({ url, headers: clinician });
  assert.equal(current.statusCode, 200, current.body);
  assert.equal(current.json().revisions[0].revision, 1);
  assert.equal((await app.inject({ url, headers: customer })).statusCode, 403);
  const payload = { findings: 'Synthetic revised observation', followUp: 'Demo follow-up', expectedRevision: 1, status: 'DRAFT' };
  const save = () => app.inject({ method: 'POST', url, headers: clinician, payload });
  assert.deepEqual((await Promise.all([save(), save()])).map(value => value.statusCode).sort(), [201, 409]);
  const updated = await app.inject({ url, headers: clinician });
  assert.deepEqual(updated.json().revisions.map(row => row.revision), [2, 1]);
  const queue = await app.inject({ url: '/api/optometrist/prescriptions?status=ALL', headers: clinician });
  assert.equal(queue.statusCode, 200, queue.body);
  assert.equal(queue.json().queue.length, 2);
});

test('the outbox recovers a timed-out simulated worker without duplicate delivery', async () => {
  const service = require('../src/services/notification/notificationService');
  const { withTransaction } = require('../src/db/pool');
  const key = 'recovery-demo-only';
  const notice = await withTransaction(client => service.enqueueOutbox({
    client, recipient: 'outbox-demo@eyekart.test', channel: 'EMAIL', templateId: 'ORDER_CREATED',
    payload: { orderNumber: 'DEMO-CI', total: 5400 }, idempotencyKey: key
  }));
  await query(`
    UPDATE notifications SET status = 'PROCESSING', attempt_count = 1, updated_at = CURRENT_TIMESTAMP - interval '6 minutes'
    WHERE id = $1
  `, [notice.notification.id]);
  await query(`
    UPDATE notification_outbox SET status = 'PROCESSING', lease_until = CURRENT_TIMESTAMP - interval '1 minute'
    WHERE notification_id = $1
  `, [notice.notification.id]);
  await Promise.all([service.processOutbox(), service.processOutbox()]);
  const recovered = await query(`
    SELECT n.status, n.attempt_count, o.status AS outbox_status
    FROM notifications n JOIN notification_outbox o ON n.id = o.notification_id WHERE n.id = $1
  `, [notice.notification.id]);
  assert.deepEqual(recovered.rows[0], { status: 'SENT', attempt_count: 2, outbox_status: 'COMPLETED' });
  assert.equal(service.testProvider.findEmailByRecipient('outbox-demo@eyekart.test').length, 1);
});

test('the owner can edit variant pricing without replacing historical order snapshots', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const url = '/api/admin/products/EK-804/variants/-DVR';
  const response = await app.inject({ method: 'PUT', url, headers: admin,
    payload: { name: 'Demo Viridian', colorHex: '#1d6957', priceDelta: 450, active: true } });
  assert.equal(response.statusCode, 200, response.body);
  const publicFrame = await app.inject('/api/products/EK-804');
  assert.equal(publicFrame.json().data.variants.find(row => row.skuSuffix === '-DVR').priceDelta, 450);
  const historic = await query("SELECT count(*)::int AS total FROM order_items WHERE sku = 'EK-804' AND variant = 'DEMO Viridian'");
  assert.equal(historic.rows[0].total, 0);
});

test('the owner can open appointment slots without double booking the clinician', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const response = await app.inject({ url: '/api/admin/appointment-options', headers: admin });
  assert.equal(response.statusCode, 200, response.body);
  const practitionerId = response.json().practitioners[0].id;
  const day = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
  const startsAt = day + 'T09:00:00+03:00';
  const create = clinicId => app.inject({ method: 'POST', url: '/api/admin/appointment-slots', headers: admin,
    payload: { clinicId, practitionerId, startsAt, minutes: 45 } });
  const results = await Promise.all([create('westlands'), create('sarit_centre')]);
  assert.deepEqual(results.map(row => row.statusCode).sort(), [201, 409]);
  const slot = results.find(row => row.statusCode === 201).json().data;
  const availability = await app.inject(`/api/appointments/availability?clinicId=${slot.clinic_id}&date=${day}`);
  assert.equal(availability.statusCode, 200, availability.body);
  assert.ok(availability.json().slots.some(row => row.id === slot.id));
});

test('a guest cart survives a browser reload through its own cookie', async () => {
  const add = await app.inject({ method: 'POST', url: '/api/cart/items',
    payload: { sku: 'EK-804', qty: 1 } });
  assert.equal(add.statusCode, 201, add.body);
  assert.match(add.headers['set-cookie'], /^eyekart_guest_cart=.*HttpOnly/);
  const cookie = add.headers['set-cookie'].split(';')[0];
  const reload = await app.inject({ url: '/api/cart', headers: { cookie } });
  assert.equal(reload.json().cart.id, add.json().cart.id);
  assert.equal(reload.json().cart.items[0].sku, 'EK-804');
  const independent = await app.inject('/api/cart');
  assert.deepEqual(independent.json().cart.items, []);
});

test('simulated dispatch is idempotent and preserves recorded timeline', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const order = await query("SELECT id FROM orders WHERE order_number = 'DEMO-NBI-0003'");
  const fulfillment = await query('SELECT id FROM fulfillments WHERE order_id = $1', [order.rows[0].id]);
  const id = fulfillment.rows[0].id;
  const advance = targetState => app.inject({ method: 'POST', url: `/api/fulfillments/${id}/transition`,
    headers: admin, payload: { targetState } });
  const dispatched = await Promise.all([advance('DISPATCHED'), advance('DISPATCHED')]);
  for (const result of dispatched) assert.equal(result.statusCode, 200, result.body);
  const events = await query("SELECT count(*)::int AS total FROM fulfillment_events WHERE fulfillment_id = $1 AND to_status = 'DISPATCHED'", [id]);
  assert.equal(events.rows[0].total, 1);
  const delivered = await advance('DELIVERED');
  assert.equal(delivered.statusCode, 200, delivered.body);
  assert.ok(delivered.json().fulfillment.delivered_at);
});

test('sample reviews require completed purchases and publish only after owner moderation', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const submit = await app.inject({ method: 'POST', url: '/api/products/EK-804/reviews', headers: customer,
    payload: { stars: 5, body: 'Synthetic customer feedback.' } });
  assert.equal(submit.statusCode, 403);
  const adminList = await app.inject({ url: '/api/admin/product-reviews', headers: admin });
  assert.equal(adminList.statusCode, 200, adminList.body);
  const pending = adminList.json().data.find(row => row.status === 'PENDING');
  const url = `/api/products/${pending.sku}/reviews`;
  const published = async () => (await app.inject(url)).json().reviews.some(row => row.id === pending.id);
  assert.equal(await published(), false);
  const approve = await app.inject({ method: 'PATCH', url: '/api/admin/product-reviews/' + pending.id, headers: admin,
    payload: { status: 'PUBLISHED' } });
  assert.equal(approve.statusCode, 200, approve.body);
  assert.equal(await published(), true);
});

test('Fastify serves storefront discovery files and returns a branded navigation 404', async () => {
  for (const [path, type] of [['/robots.txt', 'text/plain'], ['/sitemap.xml', 'application/xml'], ['/sw.js', 'application/javascript']]) {
    const response = await app.inject(path);
    assert.equal(response.statusCode, 200, path);
    assert.ok(response.headers['content-type'].startsWith(type), path);
  }
  const missing = await app.inject({ url: '/missing-page', headers: { accept: 'text/html' } });
  assert.equal(missing.statusCode, 404);
  assert.match(missing.body, /Spexlens/);
  const routeTarget = await app.inject('/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_page_not_found/code.html?from=missing');
  assert.equal(routeTarget.statusCode, 404);
  assert.match(routeTarget.body, /mailto:spexlens1@gmail.com/);
  const api = await app.inject('/api/missing');
  assert.equal(api.statusCode, 404);
  assert.equal(api.json().error, 'Not Found');
});

test('prelaunch discovery, admin cache policy and root allowlist stay fail-closed', async () => {
  const robots = await app.inject('/robots.txt');
  assert.equal(robots.body, 'User-agent: *\nDisallow: /\n');
  assert.equal(robots.headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal((await app.inject('/sw.js')).headers['cache-control'], 'no-cache');
  for (const path of ['/admin', '/assets/admin/admin.html', '/assets/admin/admin.js', '/Stitch/assets/admin/admin.html']) {
    const response = await app.inject(path);
    assert.equal(response.statusCode, 200, path);
    assert.equal(response.headers['cache-control'], 'no-store', path);
  }
  for (const path of ['/.env', '/.env.example', '/package.json', '/server/src/config/env.js', '/docs/enterprise/CONTRACTS.md']) {
    assert.equal((await app.inject(path)).statusCode, 404, path);
  }
});

test('live database mode does not activate search indexing', () => {
  const code = [
    "const assert = require('node:assert/strict');",
    "const { buildApp } = require('./src/app');",
    "const app = buildApp({ logger: false });",
    "(async () => { try {",
    "  const robots = await app.inject('/robots.txt');",
    "  assert.equal(robots.statusCode, 200);",
    "  assert.equal(robots.body, 'User-agent: *\\nDisallow: /\\n');",
    "  assert.equal(robots.headers['x-robots-tag'], 'noindex, nofollow');",
    "  assert.equal((await app.inject('/sw.js')).headers['cache-control'], 'no-cache');",
    "} finally { await app.close(); } })().catch(err => { console.error(err); process.exitCode = 1; });"
  ].join('\n');
  const result = spawnSync(process.execPath, ['-e', code], {
    cwd: join(__dirname, '..'),
    env: { ...process.env, EYEKART_MODE: 'live', STORAGE_PROVIDER: 'DISABLED', PUBLIC_SITE_ORIGIN: 'https://example.invalid' },
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
});

test('catalog search, filters, pagination and facets use sellable database inventory', async () => {
  const before = await query("SELECT * FROM products WHERE sku = 'EK-804'");
  const frame = before.rows[0];
  await query('UPDATE products SET reserved_stock = stock WHERE sku = $1', [frame.sku]);
  try {
    const parameters = new URLSearchParams({
      search: `${frame.sku.toLowerCase()}   ${frame.shape}`,
      shape: frame.shape.toUpperCase(),
      inStock: 'false',
      minPrice: frame.base_price,
      maxPrice: frame.base_price,
      sort: 'price-desc',
      limit: '1'
    });
    const response = await app.inject(`/api/products?${parameters}`);
    assert.equal(response.statusCode, 200, response.body);
    const result = response.json();
    assert.equal(result.total, 1);
    assert.equal(result.count, 1);
    assert.equal(result.data[0].sku, frame.sku);
    assert.equal(result.data[0].stock, 0);
    assert.equal(result.facets.shape[0].count, 1);
    assert.deepEqual(result.facets.availability, { inStock: 0, outOfStock: 1 });

    parameters.set('offset', '1');
    const page = (await app.inject(`/api/products?${parameters}`)).json();
    assert.equal(page.count, 0);
    assert.equal(page.total, result.total);
    assert.deepEqual(page.facets, result.facets);

    const disjunctive = (await app.inject('/api/products?shape=nonexistent')).json();
    assert.equal(disjunctive.total, 0);
    assert.ok(disjunctive.facets.shape.length > 0);
    assert.deepEqual(disjunctive.facets.material, []);

    const invalid = await app.inject('/api/products?minPrice=2000&maxPrice=1');
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().code, 'INVALID_PRICE_RANGE');
  } finally {
    await query('UPDATE products SET reserved_stock = $2 WHERE sku = $1', [frame.sku, frame.reserved_stock]);
  }
});

test('staff MFA revokes previous sessions and consumes TOTP and recovery codes once', async t => {
  const { provisionStaffMfa, totpCode } = require('../src/services/staffMfaService');
  const email = 'dev-admin@eyekart.test';
  const password = 'EyeKartDevAdmin2026!';
  const previous = await login(email, password);
  const { enrollmentUri, recoveryCodes } = await provisionStaffMfa(email);
  t.after(() => query('DELETE FROM staff_mfa_credentials WHERE user_id = (SELECT id FROM users WHERE email = $1)', [email]));
  const signIn = mfaCode => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password, mfaCode } });

  const revoked = await app.inject({ method: 'GET', url: '/api/me', headers: previous });
  assert.equal(revoked.statusCode, 401);
  const missing = await signIn();
  assert.equal(missing.statusCode, 401);
  assert.equal(missing.json().code, 'MFA_REQUIRED');
  assert.equal(missing.headers['set-cookie'], undefined);

  assert.equal(totpCode(Buffer.from('12345678901234567890'), 1), '287082');
  const base32Secret = new URL(enrollmentUri).searchParams.get('secret');
  const bits = [...base32Secret].map(ch => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g).map(byte => Number.parseInt(byte, 2)));
  const otp = totpCode(secret, Math.floor(Date.now() / 30_000));
  const authResults = await Promise.all([signIn(otp), signIn(otp)]);
  assert.deepEqual(authResults.map(res => res.statusCode).sort(), [200, 401]);

  const recovered = await signIn(recoveryCodes[0]);
  assert.equal(recovered.statusCode, 200);
  const session = recovered.cookies.find(cookie => cookie.name === 'eyekart_session');
  const profile = await app.inject({ url: '/api/me', headers: { cookie: `eyekart_session=${session.value}` } });
  assert.equal(profile.statusCode, 200);
  assert.equal((await signIn(recoveryCodes[0])).statusCode, 401);
  const { rows } = await query('SELECT code_hash FROM staff_mfa_recovery_codes');
  assert.equal(rows.length, recoveryCodes.length - 1);
  assert.ok(rows.every(row => !recoveryCodes.includes(row.code_hash)));
  await assert.rejects(provisionStaffMfa(email), /already has MFA/);
  await assert.rejects(provisionStaffMfa('dev-customer@eyekart.test'), /Active staff account required/);
});

test('payment expiry closes the order and releases its reservation in one transaction', async () => {
  const headers = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const sku = 'EK-804';
  const checkout = await app.inject({ method: 'POST', url: '/api/checkout/quote', headers,
    payload: { items: [{ sku, qty: 1 }] } });
  assert.equal(checkout.statusCode, 201);
  const orderResponse = await app.inject({ method: 'POST', url: '/api/orders', headers,
    payload: { quoteId: checkout.json().quote.id, deliveryAddress: 'Synthetic Nairobi address' } });
  assert.equal(orderResponse.statusCode, 201, orderResponse.body);
  const orderId = orderResponse.json().order.id;
  const payment = await app.inject({ method: 'POST', url: '/api/payments/demo/initiate', headers, payload: { orderId } });
  assert.equal(payment.statusCode, 200, payment.body);
  const attemptId = payment.json().attempt.attemptId;
  await query("UPDATE payment_attempts SET created_at = now() - interval '50 minutes' WHERE id = $1", [attemptId]);
  const { expirePendingPayments } = require('../src/services/payment/paymentService');
  const results = await Promise.all([expirePendingPayments(), expirePendingPayments()]);
  assert.equal(results.flatMap(result => result.expiredAttemptIds).filter(id => id === attemptId).length, 1);
  assert.equal((await query('SELECT status FROM orders WHERE id = $1', [orderId])).rows[0].status, 'EXPIRED');
  assert.equal((await query('SELECT status FROM inventory_reservations WHERE order_id = $1', [orderId])).rows[0].status, 'RELEASED');
  const late = await app.inject({ method: 'POST', url: '/api/payments/demo/confirm', headers, payload: { attemptId } });
  assert.ok(late.statusCode >= 400);
});

test('concurrent checkouts reserve mixed SKUs in the same order', { timeout: 10000 }, async () => {
  const headers = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const { rows: frames } = await query(`
    SELECT sku FROM products WHERE is_active AND stock - reserved_stock >= 3 ORDER BY sku LIMIT 2
  `);
  assert.equal(frames.length, 2);
  const items = frames.map(({ sku }) => ({ sku, qty: 1 }));
  const quotes = await Promise.all([items, [...items].reverse()].map(items => app.inject({
    method: 'POST', url: '/api/checkout/quote', headers, payload: { items }
  })));
  for (const result of quotes) assert.equal(result.statusCode, 201, result.body);
  const orders = await Promise.all(quotes.map(result => app.inject({
    method: 'POST', url: '/api/orders', headers,
    payload: { quoteId: result.json().quote.id, deliveryAddress: 'Synthetic Nairobi address' }
  })));
  for (const result of orders) assert.equal(result.statusCode, 201, result.body);
  const orderIds = orders.map(result => result.json().order.id);
  const { rows } = await query(`
    SELECT sku, sum(qty)::int AS qty FROM inventory_reservations
    WHERE order_id = ANY($1::uuid[]) AND status = 'RESERVED' GROUP BY sku ORDER BY sku
  `, [orderIds]);
  assert.deepEqual(rows, frames.map(({ sku }) => ({ sku, qty: 2 })));
});

test('synthetic prescription upload persists and concurrent review retries reuse the request', async () => {
  const headers = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const sample = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jElkAAAAASUVORK5CYII=';
  const intent = await app.inject({ method: 'POST', url: '/api/storage/upload-intent', headers,
    payload: { purpose: 'PRESCRIPTION', fileName: 'synthetic.png', mimeType: 'image/png', fileSize: Buffer.from(sample, 'base64').length } });
  assert.equal(intent.statusCode, 200, intent.body);
  const upload = await app.inject({ method: 'POST', url: '/api/storage/confirm-upload', headers,
    payload: { uploadToken: intent.json().intent.uploadToken, fileContentBase64: sample } });
  assert.equal(upload.statusCode, 201, upload.body);
  const documentId = upload.json().document.id;
  const results = await Promise.all([1, 2].map(() => app.inject({
    method: 'POST', url: '/api/prescriptions', headers,
    payload: { documentId, prescriptionMode: 'UPLOAD', source: 'CUSTOMER_UPLOAD', autoSubmit: true }
  })));
  for (const result of results) assert.equal(result.statusCode, 201, result.body);
  const [first, second] = results.map(result => result.json().prescription);
  assert.equal(first.id, second.id);
  assert.equal(first.status, 'PENDING_OPTOMETRIST_REVIEW');
  assert.equal(first.currentRevision.revision_number, 1);
});

test('live mode does not serve synthetic clinical or insurance prototype pages', () => {
  const testCode = `
    const assert = require('node:assert/strict');
    const { buildApp } = require('./src/app');
    const app = buildApp({ logger: false });
    const path = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_clinical_examination_report_precision_diopter_summary/code.html';
    app.inject(path).then(result => assert.equal(result.statusCode, 404)).finally(() => app.close());
  `;
  const result = spawnSync(process.execPath, ['-e', testCode], {
    cwd: join(__dirname, '..'), env: { ...process.env, EYEKART_MODE: 'live', STORAGE_PROVIDER: 'DISABLED' },
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
});

test('live clinical intake rejects prescription and upload mutations but preserves nonclinical commerce', async t => {
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const { provisionStaffMfa } = require('../src/services/staffMfaService');
  const email = 'dev-optom@eyekart.test';
  const { recoveryCodes } = await provisionStaffMfa(email);
  t.after(() => query('DELETE FROM staff_mfa_credentials WHERE user_id = (SELECT id FROM users WHERE email = $1)', [email]));
  const clinicianLogin = await app.inject({ method: 'POST', url: '/api/auth/login',
    payload: { email, password: 'EyeKartDevOptom2026!', mfaCode: recoveryCodes[0] } });
  assert.equal(clinicianLogin.statusCode, 200, clinicianLogin.body);
  const optometrist = { cookie: clinicianLogin.headers['set-cookie'].split(';')[0], origin: customer.origin };
  const clinicalQuote = await app.inject({ method: 'POST', url: '/api/checkout/quote', headers: customer,
    payload: { items: [{ sku: 'EK-915', qty: 1, lensConfig: { lensType: 'Single Vision', prescriptionMode: 'manual' } }] } });
  assert.equal(clinicalQuote.statusCode, 201, clinicalQuote.body);
  const counts = () => query(`SELECT
    (SELECT count(*) FROM prescriptions) AS prescriptions,
    (SELECT count(*) FROM stored_documents) AS documents,
    (SELECT count(*) FROM storage_upload_intents) AS upload_intents`);
  const before = await counts();
  const script = `
    const assert = require('node:assert/strict');
    const { buildApp } = require('./src/app');
    const { closePool } = require('./src/db/pool');
    const app = buildApp({ logger: false });
    const { customer, optometrist, oldQuoteId } = JSON.parse(process.argv[1]);
    (async () => {
      assert.deepEqual((await app.inject('/api/prescriptions/intake-status')).json(), { enabled: false, uploadsEnabled: false });
      const id = '00000000-0000-4000-a000-000000000001';
      const frame = { sku: 'EK-915', qty: 1 };
      const rxFrame = { ...frame, lensConfig: { prescriptionMode: 'manual' } };
      const blocked = [
        ['POST', '/api/prescriptions', { documentId: id }],
        ['PUT', '/api/prescriptions/' + id, { documentId: id }],
        ['POST', '/api/prescriptions/' + id + '/submit', {}],
        ['POST', '/api/prescriptions/' + id + '/clarification', {}],
        ['POST', '/api/storage/upload-intent', { purpose: 'OTHER', fileName: 'synthetic.png', mimeType: 'image/png' }],
        ['POST', '/api/storage/confirm-upload', { uploadToken: 'invalid', fileContentBase64: 'AA==' }],
        ['POST', '/api/cart/items', rxFrame],
        ['POST', '/api/checkout/quote', { items: [rxFrame] }],
        ['POST', '/api/orders', { prescriptionId: id }],
        ['POST', '/api/orders', { prescriptionSnapshot: { od_sph: 0 } }],
        ['POST', '/api/orders', { quoteId: oldQuoteId, deliveryAddress: 'Synthetic delivery' }],
        ['POST', '/api/optometrist/prescriptions/' + id + '/approve', {}, optometrist]
      ];
      for (const [method, url, payload, headers = customer] of blocked) {
        const result = await app.inject({ method, url, headers, payload });
        assert.equal(result.statusCode, 503, method + ' ' + url + ' ' + result.body);
        assert.equal(result.json().code, 'CLINICAL_INTAKE_DISABLED');
      }
      const request = (url, payload) => app.inject({ method: 'POST', url, headers: customer, payload });
      const nonclinical = { lensType: 'Blue Defense Plano', prescriptionMode: 'plano' };
      const plano = { ...frame, lensConfig: { ...nonclinical, cachedPrescription: { od_sph: 0.5 } } };
      const cart = await request('/api/cart/items', plano);
      assert.equal(cart.statusCode, 201, cart.body);
      assert.deepEqual(cart.json().cart.items.find(item => item.sku === frame.sku).lensConfig, nonclinical);
      const quote = await request('/api/checkout/quote', { items: [plano] });
      assert.equal(quote.statusCode, 201, quote.body);
      assert.deepEqual(quote.json().quote.items[0].lensConfig, nonclinical);
      const order = await request('/api/orders', { quoteId: quote.json().quote.id, deliveryAddress: 'Synthetic delivery' });
      assert.equal(order.statusCode, 201, order.body);
      assert.equal(order.json().order.requires_prescription_review, false);
      assert.equal((await app.inject({ url: '/api/prescriptions', headers: customer })).statusCode, 200);
      assert.equal((await app.inject('/api/appointments/availability')).statusCode, 200);
    })().finally(async () => { await app.close(); await closePool(); })
      .catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const result = spawnSync(process.execPath, ['-e', script, JSON.stringify({
    customer, optometrist, oldQuoteId: clinicalQuote.json().quote.id
  })], { cwd: join(__dirname, '..'), env: { ...process.env, EYEKART_MODE: 'live',
    STORAGE_PROVIDER: 'DISABLED', LIVE_CLINICAL_INTAKE_ENABLED: 'false' }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual((await counts()).rows, before.rows);
});

test('live clinical intake requires explicit opt-in and configured private storage', () => {
  const env = { ...process.env, EYEKART_MODE: 'live', LIVE_CLINICAL_INTAKE_ENABLED: 'true',
    S3_BUCKET: '', S3_ACCESS_KEY_ID: '', S3_SECRET_ACCESS_KEY: '' };
  function start(script, overrides = {}) {
    return spawnSync(process.execPath, ['-e', script], { cwd: join(__dirname, '..'), encoding: 'utf8',
      env: { ...env, ...overrides } });
  }

  const config = 'require("./src/config/env")';
  for (const [provider, error] of [['LOCAL', /only in development demo mode/], ['DISABLED', /requires configured private S3/],
    ['S3', /S3 storage requires/]]) {
    const result = start(config, { STORAGE_PROVIDER: provider });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
  }

  const configured = start(`
    const assert = require('node:assert/strict');
    const { getStorageProvider } = require('./src/services/storage');
    const { buildApp } = require('./src/app');
    const app = buildApp({ logger: false });
    (async () => {
      assert.throws(() => getStorageProvider('LOCAL'), { code: 'LOCAL_STORAGE_FORBIDDEN' });
      assert.deepEqual((await app.inject('/api/prescriptions/intake-status')).json(), { enabled: true, uploadsEnabled: true });
      const request = await app.inject({ method: 'POST', url: '/api/prescriptions', payload: {} });
      assert.equal(request.statusCode, 401);
    })().finally(() => app.close()).catch(error => { console.error(error); process.exitCode = 1; });
  `, { STORAGE_PROVIDER: 'S3', S3_BUCKET: 'synthetic-config-test', S3_ACCESS_KEY_ID: 'test-only', S3_SECRET_ACCESS_KEY: 'test-only' });
  assert.equal(configured.status, 0, configured.stderr);
});

test('only owners can edit lens prices and checkout reads the changed database rate', async () => {
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const option = { kind: 'index', option: '1.56', priceMinor: 234567 };
  const patch = (headers, body = option) => app.inject({ method: 'PATCH', url: '/api/admin/lens-prices', headers, payload: body });
  assert.equal((await patch(customer)).statusCode, 403);
  const updated = await patch(admin);
  assert.equal(updated.statusCode, 200, updated.body);
  try {
    const rates = await app.inject('/api/pricing/lens-options');
    assert.equal(rates.json().pricesMinor.index['1.56'], option.priceMinor);
    const quote = await app.inject({ method: 'POST', url: '/api/checkout/quote', headers: customer,
      payload: { items: [{ sku: 'EK-804', qty: 1, lensConfig: { lensType: 'Single Vision',
        index: '1.56', coatings: ['Anti-Glare AR', 'Anti-Glare AR'], prescriptionMode: 'manual', lensPrice: 0 } }] } });
    assert.equal(quote.statusCode, 201, quote.body);
    assert.equal(quote.json().quote.items[0].lensPrice, 3845.67);
  } finally {
    await patch(admin, { kind: 'index', option: '1.56', priceMinor: 240000 });
  }
});

test('the VTO model loader can fetch same-origin assets on a nondefault loopback port', async () => {
  const testOrigin = 'http://127.0.0.1:3015';
  const path = '/assets/models/ek902.glb';
  const local = await app.inject({ url: path, headers: { host: '127.0.0.1:3015', origin: testOrigin } });
  assert.equal(local.statusCode, 200);
  assert.equal(local.headers['access-control-allow-origin'], testOrigin);
  const external = await app.inject({ url: path, headers: { host: '127.0.0.1:3015', origin: 'https://other.example' } });
  assert.equal(external.headers['access-control-allow-origin'], undefined);
});

test('demo password reset is neutral, validates a private one-time code and revokes existing sessions', async () => {
  const root = '/api/auth/password-reset';
  const email = 'password-recovery@eyekart.test';
  const password = 'SyntheticBeforeReset2026!';
  const changedPassword = 'SyntheticAfterReset2026!';
  const reset = (route, payload) => app.inject({ method: 'POST', url: root + route, payload, remoteAddress: '127.0.0.21' });
  assert.deepEqual((await app.inject(root + '/status')).json(), { enabled: true });
  const registered = await app.inject({ method: 'POST', url: '/api/auth/register',
    payload: { email, password, fullName: 'Synthetic Recovery Customer' } });
  assert.equal(registered.statusCode, 201, registered.body);
  const userId = registered.json().user.id;
  const prior = await login(email, password);

  const unknown = await reset('/request', { email: 'unknown-recovery@eyekart.test' });
  const known = await reset('/request', { email: email.toUpperCase() });
  assert.equal(unknown.statusCode, 202);
  assert.equal(known.statusCode, 202);
  assert.equal(unknown.body, known.body);
  const mailbox = await readdir(resetMailbox);
  assert.equal(mailbox.length, 1);
  const messagePath = join(resetMailbox, mailbox[0]);
  if (process.getuid) assert.equal((await stat(messagePath)).mode & 0o777, 0o600);
  const firstMessage = await readFile(messagePath, 'utf8');
  const message = JSON.parse(firstMessage);
  assert.equal(message.recipient, email);
  assert.match(message.token, /^[a-f0-9]{64}$/);
  assert(!known.body.includes(message.token));
  assert.equal((await reset('/request', { email })).statusCode, 202);
  assert.equal(await readFile(messagePath, 'utf8'), firstMessage);
  const stored = await query('SELECT token_hash FROM password_reset_tokens WHERE user_id = $1', [userId]);
  assert.equal(stored.rows[0].token_hash, createHash('sha256').update(message.token).digest('hex'));

  await query("UPDATE password_reset_tokens SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE user_id = $1", [userId]);
  assert.equal((await reset('/confirm', { token: message.token, newPassword: changedPassword })).json().code, 'INVALID_RESET_TOKEN');
  assert.equal((await reset('/request', { email })).statusCode, 202);
  const { token } = JSON.parse(await readFile(messagePath, 'utf8'));
  assert.notEqual(token, message.token);
  const crossOrigin = await app.inject({ method: 'POST', url: root + '/confirm',
    headers: { origin: 'https://unrelated.test' }, payload: { token, newPassword: changedPassword } });
  assert.equal(crossOrigin.statusCode, 403);
  const results = await Promise.all([
    reset('/confirm', { token, newPassword: changedPassword }),
    reset('/confirm', { token, newPassword: changedPassword })
  ]);
  assert.deepEqual(results.map(result => result.statusCode).sort(), [200, 400]);
  assert.equal(results.find(result => result.statusCode === 400).json().code, 'INVALID_RESET_TOKEN');
  assert.equal((await app.inject({ url: '/api/me', headers: prior })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })).statusCode, 401);
  await login(email, changedPassword);
  const audit = await query("SELECT metadata FROM audit_logs WHERE entity_id = $1 AND action = 'PASSWORD_RESET'", [userId]);
  assert.deepEqual(audit.rows.map(row => row.metadata), [{ revokedSessions: 2 }]);
});

test('live mode leaves password recovery delivery disabled even with a demo mailbox configured', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const { buildApp } = require('./src/app');
    const app = buildApp({ logger: false });
    (async () => {
      const root = '/api/auth/password-reset';
      assert.deepEqual((await app.inject(root + '/status')).json(), { enabled: false });
      const request = await app.inject({ method: 'POST', url: root + '/request', payload: { email: 'dev-admin@eyekart.test' } });
      assert.equal(request.statusCode, 202);
      const confirm = await app.inject({ method: 'POST', url: root + '/confirm',
        payload: { token: '3'.repeat(64), newPassword: 'Testing2026!' } });
      assert.equal(confirm.json().code, 'INVALID_RESET_TOKEN');
    })().finally(() => app.close()).catch(error => { console.error(error); process.exitCode = 1; });
  `], { cwd: require('node:path').resolve(__dirname, '..'), encoding: 'utf8',
    env: { ...process.env, EYEKART_MODE: 'live', STORAGE_PROVIDER: 'DISABLED' }
  });
  assert.equal(result.status, 0, result.stderr);
});

test('a staff password reset preserves enrolled MFA and consumes no authenticator recovery code', async () => {
  const { provisionStaffMfa } = require('../src/services/staffMfaService');
  const { hashPassword } = require('../src/services/authService');
  const email = 'staff-recovery@eyekart.test';
  const password = 'SyntheticBeforeStaffReset!';
  const newPassword = 'SyntheticAfterStaffReset!';
  const { rows: [staff] } = await query(
    "INSERT INTO users (email, full_name, role, password_hash) VALUES ($1, 'Synthetic Staff Recovery', 'ADMIN', $2) RETURNING id",
    [email, await hashPassword(password)]
  );
  const { recoveryCodes } = await provisionStaffMfa(email);
  const signIn = (password, mfaCode) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password, mfaCode } });
  const before = await signIn(password, recoveryCodes[0]);
  assert.equal(before.statusCode, 200);
  const reset = (route, payload) => app.inject({ method: 'POST',
    url: '/api/auth/password-reset/' + route, payload, remoteAddress: '127.0.0.22' });
  assert.equal((await reset('request', { email })).statusCode, 202);
  const { token } = JSON.parse(await readFile(join(resetMailbox, createHash('sha256').update(email).digest('hex') + '.json'), 'utf8'));
  assert.equal((await reset('confirm', { token, newPassword })).statusCode, 200);
  const session = before.cookies.find(cookie => cookie.name === 'eyekart_session');
  assert.equal((await app.inject({ url: '/api/me', headers: { cookie: `eyekart_session=${session.value}` } })).statusCode, 401);
  assert.equal((await signIn(newPassword)).json().code, 'MFA_REQUIRED');
  assert.equal((await signIn(newPassword, recoveryCodes[1])).statusCode, 200);
  const codes = await query('SELECT 1 FROM staff_mfa_recovery_codes WHERE user_id = $1', [staff.id]);
  assert.equal(codes.rowCount, recoveryCodes.length - 2);
});
