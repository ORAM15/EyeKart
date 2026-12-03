const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3324');
assert(['localhost', '127.0.0.1'].includes(origin.hostname), 'Use an isolated loopback application');

async function request(path, { method = 'GET', body, cookie, headers } = {}) {
  const result = await fetch(new URL(path, origin), {
    method,
    headers: {
      origin: origin.origin,
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: result.status, headers: result.headers, data: await result.json() };
}

async function register() {
  const result = await request('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'independent-qa-' + randomUUID() + '@example.invalid',
      password: 'Synthetic-QA-Passphrase-2026!',
      fullName: 'Independent Synthetic QA'
    }
  });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  return result.headers.get('set-cookie').split(';')[0];
}

before(async () => {
  const ready = await request('/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.data.mode, 'demo');
  assert.equal(ready.headers.get('x-eyekart-mode'), 'demo');
});

test('QA-01 authenticated profile works after a single fresh boot', async () => {
  const cookie = await register();
  const current = await request('/api/me', { cookie });
  assert.equal(current.status, 200, JSON.stringify(current.data));
  assert.equal(current.data.user.role, 'CUSTOMER');
});

test('QA-03 two distinct checkout quotes compete for the final unit', async () => {
  const sku = 'EK-915';
  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'dev-admin@eyekart.test', password: process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!' }
  });
  assert.equal(login.status, 200);
  const owner = login.headers.get('set-cookie').split(';')[0];
  const adjustment = await request('/api/admin/inventory/adjust', {
    method: 'POST', cookie: owner, body: { sku, newStock: 1, reason: 'Independent concurrency QA' }
  });
  assert.equal(adjustment.status, 200, JSON.stringify(adjustment.data));
  const product = (await request('/api/products/' + sku)).data.data;
  assert.equal(product.stock, 1, 'Start with a fresh disposable browser database');
  const customers = await Promise.all([register(), register()]);
  const quotes = await Promise.all(customers.map(cookie => request('/api/checkout/quote', {
    method: 'POST', cookie, body: { items: [{ sku, qty: 1, variant: product.variants[0].name }] }
  })));
  assert(quotes.every(quote => quote.status === 201), JSON.stringify(quotes.map(quote => quote.data)));
  const responses = await Promise.all(customers.map((cookie, index) => request('/api/orders', {
    method: 'POST', cookie, headers: { 'idempotency-key': 'qa-' + randomUUID() },
    body: { quoteId: quotes[index].data.quote.id, deliveryAddress: 'Synthetic QA delivery, Nairobi' }
  })));
  const statuses = responses.map(response => response.status).sort();
  assert.equal(statuses[0], 201, JSON.stringify(statuses));
  assert([400, 409].includes(statuses[1]), JSON.stringify(responses.map(result => [result.status, result.data.code])));
  assert.equal((await request('/api/products/' + sku)).data.data.stock, 0);
});

test('QA-12 new orders expose no invented fulfillment details', async () => {
  const cookie = await register();
  const product = (await request('/api/products/EK-001')).data.data;
  const quote = await request('/api/checkout/quote', {
    method: 'POST', cookie,
    body: { items: [{ sku: product.sku, qty: 1, variant: product.variants[0].name }] }
  });
  assert.equal(quote.status, 201, JSON.stringify(quote.data));
  const order = await request('/api/orders', {
    method: 'POST', cookie, headers: { 'idempotency-key': randomUUID() },
    body: { quoteId: quote.data.quote.id, deliveryAddress: 'Synthetic QA tracking, Nairobi' }
  });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  const result = await request('/api/orders/' + order.data.order.id + '/tracking', { cookie });
  assert.equal(result.status, 200);
  const { tracking } = result.data;
  assert.equal(tracking.status, 'AWAITING_FULFILLMENT');
  for (const field of ['carrier', 'trackingNumber', 'riderName', 'riderPhone', 'vehicleReg']) {
    assert(!tracking[field], 'Unexpected placeholder for ' + field);
  }
});
