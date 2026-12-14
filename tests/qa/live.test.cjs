const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

test('QA-04 production-mode HTTP payment routes fail closed with providers disabled', async () => {
  const origin = new URL(process.env.QA_LIVE_ORIGIN);
  assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Use a disposable loopback live-shaped server');
  const health = await fetch(new URL('/health', origin));
  assert.equal(health.headers.get('x-eyekart-mode'), 'live');
  assert(health.headers.has('strict-transport-security'));
  async function post(path, body, cookie) {
    return fetch(new URL(path, origin), {
      method: 'POST',
      headers: { origin: origin.origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body)
    });
  }
  const register = await post('/api/auth/register', {
    email: 'synthetic-live-qa-' + randomUUID() + '@example.invalid',
    password: 'Synthetic-Live-QA-Passphrase-2026!',
    fullName: 'Synthetic Live QA'
  });
  assert.equal(register.status, 201, await register.text());
  const session = register.headers.get('set-cookie');
  assert.match(session, /Secure/i);
  assert.match(session, /HttpOnly/i);
  const cookie = session.split(';')[0];
  const orderId = randomUUID();
  const disabled = await post('/api/payments/initiate', { orderId }, cookie);
  const response = await disabled.json();
  assert(disabled.status >= 400, JSON.stringify(response));
  assert.equal(response.code, 'PAYMENT_PROVIDER_DISABLED');
  for (const path of ['/api/payments/demo/initiate', '/api/payments/demo/confirm', '/api/payments/demo/transition']) {
    const result = await post(path, { orderId }, cookie);
    assert([403, 404].includes(result.status), path + ' returned ' + result.status);
  }
});
