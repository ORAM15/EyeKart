'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { perform, renderMail } = require('../../server/src/services/google/mailOperations');
const { GmailProvider } = require('../../server/src/services/google/gmailProvider');

const initial = process.env;
afterEach(() => { process.env = initial; });
beforeEach(() => {
  process.env = { ...initial, GOOGLE_LIVE_APPROVED:'false', APP_MODE:'', DEMO_MODE:'false',
    NODE_ENV: 'test', GOOGLE_MODE: 'sandbox', GOOGLE_GMAIL_ENABLED: 'true',
    GOOGLE_GMAIL_TEST_RECIPIENTS: 'QA@example.invalid',
    GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS: '', GOOGLE_GMAIL_DAILY_LIMIT: '20',
  };
});

function fixture() {
  const state = { requests: [], claim: null, verified: false, status:'CREATED', recipient:'owner@example.invalid' };
  const job = {
    id: '123', created_at:new Date(), entity_id: '456', service: 'gmail', kind: 'sync',
    payload: { register: 'orders', event: 'order_created',
      to: 'private@example.invalid', notes: 'private-notes', order_number: 'EK-NBI-12345' }
  };
  const client = {
    async query(sql, args) {
      if (sql.includes('FROM orders')) {
        assert.equal(args[0], job.entity_id);
        assert.equal(args[1], job.payload.order_number);
        return { rows: state.removed ? [] : [state] };
      }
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

test('sandbox sends once to the consented test mailbox, without private payload fields', async () => {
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
    ['GOOGLE_GMAIL_TEST_RECIPIENTS', 'first@example.invalid,second@example.invalid'],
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
    state.fulfillment = event.toUpperCase();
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

test('stale, cancelled, missing, simulated and superseded events do not notify', async () => {
  Object.assign(process.env, { NODE_ENV:'production', GOOGLE_MODE:'live', GOOGLE_LIVE_APPROVED:'true' });
  for (const options of [
    {status:'CANCELLED'}, {status:'EXPIRED'}, {removed:true}, {simulated:true},
    {event:'dispatched', fulfillment:'DELIVERED',verified:true},
    {event:'delivered', fulfillment:'DELIVERED', simulated_fulfillment:true,verified:true},
    {event:'order_cancelled'}, {old:true}, {order_number:'DEMO-001'}
  ]) {
    const {state,job,send} = fixture();
    Object.assign(state, options);
    if (options.event) job.payload.event = options.event;
    if (options.old) job.created_at = new Date(Date.now() - 86401000);
    if (options.order_number) job.payload.order_number = options.order_number;
    assert.deepEqual(await send(), {skipped:true});
    assert.equal(state.requests.length,0);
    assert.equal(state.claim,null);
  }
});

test('live path requires explicit authorization and ignores untrusted recipient fields', async () => {
  Object.assign(process.env,{NODE_ENV:'production',GOOGLE_MODE:'live'});
  const {state,job,send} = fixture();
  await assert.rejects(send(),{status:403});
  process.env.GOOGLE_LIVE_APPROVED='true';
  process.env.GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS=state.recipient;
  await assert.rejects(send(),{status:403});
  process.env.GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS='';
  job.payload.customer_snapshot = {email:'private@example.invalid'};
  assert.doesNotMatch(JSON.stringify(renderMail(job)), /Sandbox|private/);
  await send();
  assert.equal(state.requests.length,1);
  assert.match(state.requests[0],/To: owner@example.invalid\r\n/);
  assert.doesNotMatch(state.requests[0],/private|qa@example.invalid/);
});

const database = process.env.GO04_TEST_DATABASE_URL;
test('PostgreSQL delivery uses only the active order owner and durable claims across retries', {
  skip: !database
}, async t => {
  const url = new URL(database);
  assert.match(url.hostname,/^(127\.0\.0\.1|localhost)$/);
  assert.match(url.pathname,/_test$/);
  assert.equal(url.search,'');
  const schema = 'mail_' + require('node:crypto').randomBytes(10).toString('hex');
  url.searchParams.set('options','-c search_path=' + schema);
  Object.assign(process.env, { DATABASE_URL:url.href, DB_SSL:'false', GOOGLE_MODE:'disabled' });
  const db = require('../../server/src/db/pool');
  const client = await db.getClient();
  await client.query('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await client.query('DROP SCHEMA ' + schema + ' CASCADE');
    client.release();
    await db.closePool();
  });
  await require('../../server/src/db/schema').runMigrations();
  await client.query(`INSERT INTO google_environment(environment) VALUES ('live');
    INSERT INTO roles(name,description) VALUES('CUSTOMER','test') ON CONFLICT (name) DO NOTHING;
    INSERT INTO users(email,password_hash,full_name) VALUES('owner@example.invalid','unused','Private');
    INSERT INTO orders(order_number,user_id,subtotal,vat,total,delivery_address,customer_snapshot)
      SELECT 'EK-NBI-12345',id,5000,0,5000,'private','{"email":"untrusted@example.invalid"}' FROM users`);
  // Only the code path varies. Every HTTP call below is intercepted.
  Object.assign(process.env,{ NODE_ENV:'production', GOOGLE_MODE:'live', GOOGLE_LIVE_APPROVED:'true' });
  const calls = [];
  const send = async event => {
    const {rows:[job]} = await client.query("SELECT * FROM google_jobs WHERE service='gmail' AND payload->>'event'=$1",[event]);
    assert.ok(job);
    return perform({client, job, token:'fixture', fetchImpl: async (_, options) => {
      calls.push(Buffer.from(JSON.parse(options.body).raw,'base64url').toString());
      return Response.json({id:'accepted-' + calls.length});
    }});
  };
  await client.query("UPDATE users SET is_active=false");
  assert.deepEqual(await send('order_created'), {skipped:true});
  await client.query("UPDATE users SET is_active=true");
  assert.deepEqual(await send('order_created'), {id:'accepted-1'});
  assert.deepEqual(await send('order_created'), {id:'accepted-1'});
  assert.equal(calls.length,1);
  assert.match(calls[0],/To: owner@example.invalid\r\n/);
  assert.doesNotMatch(calls[0],/untrusted|private|qa@example/);
  await client.query(`INSERT INTO payment_attempts(order_id,provider,status,amount,metadata,payment_rail)
     SELECT id,'DEMO','SUCCESS',5000,'{}','DEMO' FROM orders;
     UPDATE orders SET status='PAID',payment_status='SUCCESS'`);
  assert.equal((await client.query("SELECT * FROM google_jobs WHERE payload->>'event'='payment_verified'")).rowCount,0);
  await client.query(`UPDATE payment_attempts SET provider='MPESA_DARAJA',payment_rail='M-PESA',
    metadata='{"environment":"LIVE"}',transaction_ref='synthetic',mpesa_receipt_number='synthetic',
    checkout_request_id='synthetic',callback_received_at=now()`);
  assert.deepEqual(await send('payment_verified'),{id:'accepted-2'});
  await client.query("UPDATE orders SET status='CANCELLED'");
  assert.deepEqual(await send('order_cancelled'),{id:'accepted-3'});
  assert.equal(calls.length,3);
});
