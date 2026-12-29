'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { perform, plan } = require('../../server/src/services/google/operations');
const { createHash } = require('node:crypto');
const { transport } = require('../../server/src/services/google/resourceStore');

test('Drive maps storage exhaustion and distinguishes uncertain creation from read failures', async () => {
  const quota = transport('mock', async () => Response.json({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, { status: 403 }));
  await assert.rejects(quota('mock', 'POST', {}, true), { status: 429, ambiguous: false });
  const offline = transport('mock', async () => { throw Error('outage'); });
  await assert.rejects(offline('mock', 'POST', {}, true), { status: 503, ambiguous: true });
  await assert.rejects(offline('mock'), { status: 503, ambiguous: false });
});

const database = process.env.GO04_TEST_DATABASE_URL;
test('private Drive provisioning, summary, payment verification and recovery with isolated PostgreSQL and mocked HTTP', { skip: !database }, async t => {
  const url = new URL(database);
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/\w+_test$/);
  assert.equal(url.search, '');
  const schema = 'providers_' + randomUUID().replaceAll('-', '');
  url.searchParams.set('options', '-c search_path=' + schema);
  Object.assign(process.env, { DATABASE_URL: url.href, DB_SSL: 'false', NODE_ENV: 'test', GOOGLE_MODE: 'sandbox' });
  const { Client } = require('../../server/node_modules/pg');
  const client = new Client({ connectionString: url.href });
  await client.connect();
  const db = require('../../server/src/db/pool');
  const sql = (query, params) => client.query(query, params);
  await sql('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await db.closePool();
    await sql('DROP SCHEMA ' + schema + ' CASCADE');
    await client.end();
  });
  assert.equal((await db.query('SELECT current_schema() AS sc')).rows[0].sc, schema);
  await require('../../server/src/db/schema').runMigrations();
  const run = (service, fetchImpl, extra = {}) => perform({
    token: 'mock', client, job: { service, kind: 'provision', ...extra }, fetchImpl
  });
  const files = new Map();
  let crash = true;
  let loseUpload = true;
  const uploads = [];
  assert.deepEqual(plan('gmail'),[]);
  assert.equal(plan('drive').length,3);
  const drive = async (href, options) => {
    const url = new URL(href);
    assert.equal(url.hostname,'www.googleapis.com');
    assert.equal(options.redirect,'error');
    if (options.method === 'PATCH') {
      const file = files.get(url.pathname.split('/').pop());
      assert.equal(url.searchParams.get('uploadType'),'media');
      assert.ok(url.pathname.startsWith('/upload/drive/v3/files/'));
      assert.equal(options.headers['Content-Type'],'text/plain; charset=utf-8');
      uploads.push(options.body);
      file.sha256Checksum = createHash('sha256').update(options.body).digest('hex');
      if (loseUpload) throw Error('reply lost');
      return Response.json(file);
    }
    if (options.method === 'POST') {
      const id = 'mock-' + files.size;
      files.set(id, { ...JSON.parse(options.body), id, ownedByMe: true, shared: false, trashed: false });
      if (crash) throw Error('lost HTTP acknowledgment');
      return Response.json({ id });
    }
    if (url.searchParams.has('q')) {
      const q = url.searchParams.get('q');
      return Response.json({ files: [...files.values()].filter(f => q.includes(f.appProperties?.spexlensSync)) });
    }
    return Response.json(files.get(url.pathname.split('/').pop()));
  };
  await assert.rejects(run('drive', drive), { ambiguous: true });
  crash = false;
  await assert.rejects(run('drive', drive, { reconcile: true }), { code: 'RESUME_PROVISIONING' });
  assert.equal(files.size, 1);
  const root = await run('drive', drive);
  assert.equal((await run('drive', drive)).id, root.id);
  assert.equal(files.size, plan('drive').length);
  files.get(root.id).shared = true;
  await assert.rejects(run('drive', drive), { status: 403 });
  files.get(root.id).shared = false;
  const quota = await run('drive', async () => Response.json({ storageQuota: { usage: '0', limit: '5' } }), { kind: 'quota' });
  assert.equal(quota.limit, '5');

  await sql(`
    INSERT INTO roles(name,description) VALUES ('CUSTOMER','Test customer') ON CONFLICT (name) DO NOTHING;
    INSERT INTO users(email,password_hash,full_name) VALUES ('private@example.invalid','private-password','private-name');
    INSERT INTO orders(order_number,user_id,subtotal,vat,total,delivery_address,customer_snapshot)
      SELECT 'DEMO-ORDER',id,5800,0,5800,'private-address','{"name":"private-name"}' FROM users;
    INSERT INTO products(sku,name,stock,base_price,shape,material,dimensions)
      VALUES ('DEMO-001','private-item',2,5800,'round','metal','50-18');
    INSERT INTO order_items(order_id,sku,name,variant,qty,frame_price,total_price,product_snapshot)
      SELECT id,'DEMO-001','private-item','private-variant',1,5800,5800,'{}' FROM orders;
  `);
  const order = { kind:'sync', entity_id:(await sql('SELECT id FROM orders')).rows[0].id,
    payload:{ register:'orders', order_number:'private-queued', payment_status:'SUCCESS' } };
  await assert.rejects(run('drive',drive,order),{ambiguous:true});
  assert.equal(uploads.length,1);
  assert.match(uploads[0],/DEMO-ORDER/);
  assert.match(uploads[0],/DEMO-001 × 1/);
  assert.match(uploads[0],/KES 5800.00/);
  assert.doesNotMatch(uploads[0],/SUCCESS/);
  loseUpload = false;
  const ref = await run('drive',drive,{...order,reconcile:true});
  assert.equal((await run('drive',drive,order)).id,ref.id);
  assert.equal(files.size,4);
  assert.equal(uploads.length,1);
  const file = files.get(ref.id);
  file.shared = true;
  await assert.rejects(run('drive',drive,order),{status:403});
  file.shared = false;
  const originalParent = file.parents;
  file.parents = ['moved'];
  await assert.rejects(run('drive',drive,order),{status:403});
  file.parents = originalParent;
  await sql(`INSERT INTO payment_attempts(order_id,provider,status,amount,metadata)
    SELECT id,'DEMO','SUCCESS',5800,'{}' FROM orders;
    UPDATE orders SET payment_status='SUCCESS',status='PAID'`);
  await assert.rejects(run('drive',drive,{...order,reconcile:true}),{code:'RESUME_PROVISIONING'});
  assert.equal(uploads.length,1);
  await run('drive',drive,order);
  assert.equal(uploads.length,2);
  assert.equal(files.size,4);
  assert.match(uploads[1],/DEMO_SUCCESS/);
  await sql(`UPDATE payment_attempts SET provider='MPESA_DARAJA',transaction_ref='private-ref',
    mpesa_receipt_number='private-ref',checkout_request_id='private-checkout',
    callback_received_at=now(),metadata='{"environment":"LIVE"}'`);
  await run('drive',drive,order);
  assert.equal(uploads.length,4);
  assert.equal(files.size,5);
  assert.match(uploads[3],/Internal payment record/);
  assert.doesNotMatch(uploads.join(' '),/private-|@example/);
  await run('drive',drive,order);
  assert.equal(uploads.length,4);
  Object.assign(process.env, { NODE_ENV:'production', GOOGLE_MODE:'live', GOOGLE_LIVE_APPROVED:'true' });
  await assert.rejects(run('drive',drive,order),{status:403});
  process.env.GOOGLE_MODE = 'disabled';
  await assert.rejects(run('drive',drive,order),{status:403});
});
