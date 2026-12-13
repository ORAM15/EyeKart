'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { perform, renderMail } = require('../../server/src/services/google/mailOperations');
const { GmailProvider } = require('../../server/src/services/google/gmailProvider');

beforeEach(() => {
  Object.assign(process.env, {
    NODE_ENV: 'test', GOOGLE_MODE: 'sandbox', GOOGLE_GMAIL_ENABLED: 'true',
    GOOGLE_GMAIL_TEST_RECIPIENTS: 'QA@example.invalid,other@example.invalid',
    GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS: '', GOOGLE_GMAIL_DAILY_LIMIT: '20',
    GOOGLE_GMAIL_ALLOWLIST_ONLY: 'false'
  });
});

function fixture() {
  const state = { requests: [], claim: null, verified: false };
  const job = {
    id: '123', entity_id: '456', service: 'gmail', kind: 'sync',
    payload: { register: 'appointments', event: 'appointment_confirmed',
      to: 'private@example.invalid', notes: 'private-notes', order_number: 'private-order' }
  };
  const client = {
    async query(sql, args) {
      if (sql.includes('FROM google_payment_projection')) return { rows: state.verified ? [{}] : [] };
      assert.equal(args[0], job.id);
      if (sql.startsWith('SELECT google_claim_mail')) {
        assert.equal(args[1], 20);
        const claim = state.claim || 'CLAIMED';
        if (!state.claim) state.claim = 'UNKNOWN';
        return { rows: [{ claim }] };
      }
      if (sql.startsWith('DELETE')) state.claim = null;
      else if (sql.startsWith('UPDATE')) {
        if (state.crash) throw Error('write failed');
        state.claim = 'ACCEPTED:' + args[1];
      } else assert.fail('Unexpected query');
      return { rowCount: 1 };
    }
  };
  const fetchImpl = async (url, options) => {
    state.requests.push(Buffer.from(JSON.parse(options.body).raw, 'base64url').toString());
    if (state.timeout) throw Error('timeout');
    return state.response || { ok: true, json: async () => ({ id: 'gmail-1' }) };
  };
  return { state, job, send: () => perform({ client, job, token: 'unit-test', fetchImpl }) };
}

test('sandbox sends once to the first test mailbox, without private payload fields', async () => {
  const { state, job, send } = fixture();
  const content = renderMail(job);
  assert.match(content.html, /Spexlens/);
  assert.doesNotMatch(JSON.stringify(content), /private/);
  assert.deepEqual(await send(), { id: 'gmail-1' });
  assert.deepEqual(await send(), { id: 'gmail-1' });
  assert.equal(state.requests.length, 1);
  assert.match(state.requests[0], /To: qa@example.invalid\r\n/);
  assert.match(state.requests[0], /Message-ID: <go04-123@/);
  assert.doesNotMatch(state.requests[0], /private|other@example/);
});

test('mode, mailbox, suppression, quota and event gates all precede network access', async () => {
  const { state, job, send } = fixture();
  for (const [key, value] of [
    ['NODE_ENV', 'production'], ['GOOGLE_MODE', 'live'], ['GOOGLE_GMAIL_ENABLED', 'false'],
    ['GOOGLE_GMAIL_TEST_RECIPIENTS', ''], ['GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS', 'QA@example.invalid'],
    ['GOOGLE_GMAIL_TEST_RECIPIENTS', 'qa@example.invalid\r\nBcc: bad@example.invalid'],
    ['GOOGLE_GMAIL_DAILY_LIMIT', '101']
  ]) {
    const old = process.env[key];
    process.env[key] = value;
    await assert.rejects(send(), { status: key.endsWith('LIMIT') ? 400 : 403 });
    process.env[key] = old;
  }
  assert.equal(new GmailProvider().isConfigured(), false);
  assert.equal(state.claim, null);
  state.claim = 'QUOTA';
  await assert.rejects(send(), { status: 429 });
  job.payload.event = 'bulk_marketing';
  await assert.rejects(send(), { status: 400 });
  assert.equal(state.requests.length, 0);
});

test('payment and fulfilment require fresh verified order evidence', async () => {
  const { state, job, send } = fixture();
  job.payload = { register: 'orders', order_number: 'ORDER-123', payment_status: 'SUCCESS' };
  for (const event of ['dispatched', 'delivered', 'payment_verified']) {
    job.payload.event = event;
    await assert.rejects(send(), { status: 409 });
  }
  assert.equal(state.requests.length, 0);
  state.verified = true;
  assert.deepEqual(await send(), { id: 'gmail-1' });
});

test('timeouts, server failures, incomplete acknowledgements and failed persistence prevent replay', async () => {
  for (const options of [{ timeout: true }, { response: { ok: false, status: 503 } },
    { response: { ok: true, json: async () => ({}) } }, { crash: true }]) {
    const { state, send } = fixture();
    Object.assign(state, options);
    await assert.rejects(send(), { ambiguous: true });
    await assert.rejects(send(), { ambiguous: true, status: 409 });
    assert.equal(state.requests.length, 1);
  }
});

test('explicit HTTP 429 releases the claim for a delayed worker retry', async () => {
  const { state, send } = fixture();
  state.response = { ok: false, status: 429 };
  await assert.rejects(send(), { status: 429, ambiguous: false });
  state.response = null;
  assert.deepEqual(await send(), { id: 'gmail-1' });
  assert.equal(state.requests.length, 2);
});
