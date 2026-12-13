'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { perform, plan } = require('../../server/src/services/google/operations');
const { cells, headers } = require('../../server/src/services/google/registers');
const { transport } = require('../../server/src/services/google/resourceStore');

test('registers allow only expected fields, use literal strings and reject unsafe amounts', () => {
  const row = cells('inventory', '+sku', { name: ' \t=bad()', base_price: '50.50', address: 'private' });
  assert.deepEqual(row.slice(0, 5), ["'+sku", '', "' \t=bad()", '', 50.5]);
  assert(!row.includes('private'));
  assert.throws(() => cells('orders', 'k', { total: '=123' }), { code: 'INVALID_NUMBER' });
});

test('Drive maps storage exhaustion and distinguishes uncertain creation from read failures', async () => {
  const quota = transport('mock', async () => Response.json({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, { status: 403 }));
  await assert.rejects(quota('mock', 'POST', {}, true), { status: 429, ambiguous: false });
  const offline = transport('mock', async () => { throw Error('outage'); });
  await assert.rejects(offline('mock', 'POST', {}, true), { status: 503, ambiguous: true });
  await assert.rejects(offline('mock'), { status: 503, ambiguous: false });
});

const database = process.env.GO04_TEST_DATABASE_URL;
test('sandbox providers with isolated PostgreSQL and mocked Google HTTP', { skip: !database }, async t => {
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
  const drive = async (href, options) => {
    const url = new URL(href);
    if (options.method === 'POST') {
      const id = 'mock-' + files.size;
      files.set(id, { ...JSON.parse(options.body), id, ownedByMe: true, shared: false });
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
    INSERT INTO roles(name,description) VALUES ('CUSTOMER','Test customer');
    INSERT INTO users(email,password_hash,full_name) VALUES ('private@example.invalid','private-password','private-name');
    INSERT INTO orders(order_number,user_id,subtotal,vat,total,delivery_address,customer_snapshot)
      SELECT 'DEMO-ORDER',id,5800,0,5800,'private-address','{"name":"private-name"}' FROM users;
    INSERT INTO clinics(id,name,address) VALUES ('test','Demo','private-address');
    INSERT INTO appointment_types(id,name) VALUES ('test','private-service');
    INSERT INTO appointments(booking_reference,user_id,clinic_id,appointment_type_id,start_time,end_time,
      patient_name,patient_phone,patient_email,notes,status)
      SELECT 'TEST-BOOKING',id,'test','test',now(),now()+interval '30 min',
      'private-name','private-phone','private@example.invalid','private-note','CONFIRMED' FROM users;
  `);
  const order = { kind: 'sync', entity_id: (await sql('SELECT id FROM orders')).rows[0].id, payload: { register: 'orders' } };
  let summary;
  const documents = [];
  const docs = async (href, options) => {
    if (href.includes('/drive/')) return drive(href, options);
    if (options.method === 'GET') return Response.json({ revisionId: 'test', body: { content: [{ endIndex: 2 }] } });
    summary = JSON.parse(options.body).requests[0].insertText.text;
    documents.push(summary);
    return Response.json({});
  };
  await run('docs', docs);
  assert.equal(plan('docs').length,11);
  await run('docs',docs,{kind:'summaries'});
  assert.match(summary,/Inventory report/);
  assert.doesNotMatch(summary,/{{|private-/);
  order.payload.event = 'order_created';
  const ref = await run('docs', docs, order);
  const docKeys = (await sql("SELECT resource_key FROM google_resources WHERE service='docs'")).rows.map(r => r.resource_key);
  assert.ok(docKeys.includes('acknowledgment:'+order.entity_id));
  assert.ok(!docKeys.includes('receipt:'+order.entity_id));
  assert.match(summary, /DEMO-ORDER/);
  assert.match(summary, /KES 5800/);
  assert.doesNotMatch(summary, /private-/);
  assert.equal((await run('docs', docs, order)).id, ref.id);
  await sql(`INSERT INTO payment_attempts(order_id,provider,status,amount,metadata)
    SELECT id,'DEMO','SUCCESS',5800,'{}' FROM orders;
    UPDATE orders SET payment_status='SUCCESS',status='PAID'`);
  await run('docs', docs, order);
  assert.ok(!documents.some(text=>text.includes('Verified amount KES 5800')));
  await sql(`UPDATE payment_attempts SET provider='MPESA_DARAJA',transaction_ref='private-ref',
    mpesa_receipt_number='private-ref',checkout_request_id='private-checkout',
    callback_received_at=now(),metadata='{"environment":"LIVE"}'`);
  await run('docs', docs, order);
  const receipt = documents.find(text=>text.includes('Verified amount KES 5800'));
  assert.match(receipt,/not an eTIMS tax invoice/);
  assert.doesNotMatch(receipt,/private-|{{/);
  assert.equal((await sql("SELECT * FROM google_resources WHERE resource_key LIKE 'receipt:%'")).rowCount,1);
  let write;
  const book = async (href, options) => {
    if (href.includes('/drive/')) return drive(href, options);
    if (href.includes('values:batchGet')) return Response.json({ valueRanges: [
      { values: [headers('orders')] }, { values: [['record_id'], ['another'], [order.entity_id]] }
    ] });
    if (options.method === 'GET') return Response.json({ sheets: [] });
    write = JSON.parse(options.body);
    return Response.json({ totalUpdatedRows: 1 });
  };
  await run('sheets', book);
  assert(write.requests.some(r => r.addSheet?.properties.title === 'orders'));
  await run('sheets', book, order);
  assert.equal(write.valueInputOption, 'RAW');
  assert.equal(write.data[0].range, 'orders!A3');
  assert.equal(write.data[0].values[0].at(-1), ref.url);
  assert.doesNotMatch(JSON.stringify(write), /private-/);

  const booking = { kind: 'sync', entity_id: (await sql('SELECT id FROM appointments')).rows[0].id, payload: { register: 'appointments' } };
  let calendar;
  let event;
  const changes = [];
  const schedule = async (href, options) => {
    if (href.includes('calendarList')) return Response.json({ items: [] });
    if (!href.includes('/events')) {
      if (options.method === 'POST') calendar = { ...JSON.parse(options.body), id: 'mock-calendar' };
      return Response.json(calendar);
    }
    if (options.method === 'GET') return event ? Response.json(event) : new Response(null, { status: 404 });
    assert.match(href, /sendUpdates=none/);
    changes.push(options.method);
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    event = { id: event?.id, ...JSON.parse(options.body) };
    return Response.json(event);
  };
  await run('calendar', schedule);
  await run('calendar', schedule, booking);
  assert.equal(event.start.timeZone, 'Africa/Nairobi');
  assert.equal(event.visibility, 'private');
  assert.deepEqual(event.attendees, []);
  assert.doesNotMatch(JSON.stringify(event), /private-|@example/);
  const previous = event;
  await sql("UPDATE appointments SET start_time=start_time+interval '1 day',end_time=end_time+interval '1 day'");
  await run('calendar', schedule, booking);
  assert.equal(previous.id, event.id);
  assert.notEqual(previous.start.dateTime, event.start.dateTime);
  await sql("UPDATE appointments SET status='CANCELLED'");
  await run('calendar', schedule, booking);
  assert.deepEqual(changes, ['POST', 'PUT', 'DELETE']);

  const rating = { answer: 'ignore', textAnswers: { answers: [{ value: '4' }] } };
  const submitted = new Date(Date.now() - 5000).toISOString();
  let formInfo, question;
  const feedback = async (href, options) => {
    if (href.includes('/drive/')) return drive(href, options);
    if (options.method === 'POST') {
      if (href.includes(':batchUpdate')) {
        question = JSON.parse(options.body).requests[1].createItem.item;
        return Response.json({});
      }
      formInfo = JSON.parse(options.body).info;
      assert.match(href, /unpublished=true/);
      files.set('mock-form', { mimeType: 'application/vnd.google-apps.form', ownedByMe: true, shared: false });
      return Response.json({ formId: 'mock-form' });
    }
    if (href.includes('/responses')) return Response.json({ responses: [
      { responseId: 'valid', lastSubmittedTime: submitted, answers: { '42a7bc01': rating } },
      { responseId: 'invalid', lastSubmittedTime: submitted, answers: {} }
    ] });
    return Response.json({ revisionId: 'initial', info: formInfo, items: question ? [question] : [] });
  };
  await run('forms', feedback);
  assert.equal((await run('forms', feedback, { kind: 'ingest' })).count, 1);
  assert.equal((await run('forms', feedback, { kind: 'ingest' })).count, 0);
  const ratings = await sql("SELECT payload FROM google_jobs WHERE payload->>'register'='feedback'");
  assert.equal(ratings.rows.length,1);
  assert.deepEqual(Object.keys(ratings.rows[0].payload).sort(),["event","rating","register","submitted_at"]);
  assert.deepEqual((await sql('SELECT rating,response_id FROM google_feedback')).rows, [{ rating: 4, response_id: 'valid' }]);
});
